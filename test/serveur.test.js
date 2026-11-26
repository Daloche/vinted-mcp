// Tests hors ligne : aucune requête n'est envoyée à Vinted.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { analyserPrix, statistiques, versCsv } from "../src/analyse.js";
import { lireConfig } from "../src/config.js";
import { creerServeur } from "../src/serveur.js";
import { creerStock } from "../src/stock.js";
import { BlocageVinted, creerClientVinted } from "../src/vinted.js";

const dossier = () => fs.mkdtemp(path.join(os.tmpdir(), "vinted-test-"));
const base = "https://www.vinted.fr";

function fauxFetch(reponses) {
  const appels = [];
  const fetch = async (url) => {
    appels.push(String(url));
    return reponses.shift()();
  };
  return { fetch, appels };
}
const accueil = () => new Response("ok", { headers: { "set-cookie": "s=1; Path=/" } });
const json = (v) => () => new Response(JSON.stringify(v));
const client = (fetch, horloge = { t: 0 }) =>
  creerClientVinted({ base, fetch, maintenant: () => horloge.t, attendre: async () => {} });

async function connecter(vinted) {
  const config = lireConfig({ VINTED_STOCK_FILE: path.join(await dossier(), "stock.json") });
  const server = creerServeur({ config, vinted, stock: creerStock(config.fichierStock) });
  const c = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), c.connect(b)]);
  const appeler = async (name, args = {}) => {
    const r = await c.callTool({ name, arguments: args });
    return { erreur: !!r.isError, texte: r.content[0].text };
  };
  return { c, appeler, config };
}

test("configuration : domaine hors Vinted refusé", () => {
  assert.throws(() => lireConfig({ VINTED_DOMAIN: "exemple.com" }));
  assert.throws(() => lireConfig({ VINTED_DOMAIN: "www.vinted.fr.exemple.com" }));
  assert.equal(lireConfig({ VINTED_DOMAIN: "www.vinted.be" }).base, "https://www.vinted.be");
});

test("recherche : lecture puis cache", async () => {
  const { fetch, appels } = fauxFetch([accueil, json({ items: [{ id: 1, title: "a", price: { amount: "12.5", currency_code: "EUR" } }] })]);
  const v = client(fetch);
  assert.equal((await v.rechercher({ recherche: "a" }))[0].prix, 12.5);
  await v.rechercher({ recherche: "a" });
  assert.equal(appels.length, 2);
});

test("blocage : aucune nouvelle requête pendant la pause, puis reprise", async () => {
  const horloge = { t: 0 };
  const { fetch, appels } = fauxFetch([accueil, () => new Response("<html>", { status: 403 }), json({ items: [] })]);
  const v = client(fetch, horloge);
  await assert.rejects(v.rechercher({ recherche: "a" }), BlocageVinted);
  await assert.rejects(v.rechercher({ recherche: "b" }), BlocageVinted);
  assert.equal(appels.length, 2);
  horloge.t = 11 * 60_000;
  assert.deepEqual(await v.rechercher({ recherche: "b" }), []);
});

test("blocage : le serveur propose la voie manuelle", async () => {
  const { fetch } = fauxFetch([() => new Response("non", { status: 403 })]);
  const { appeler } = await connecter(client(fetch));
  const r = await appeler("analyser_prix", { recherche: "affiche maroc" });
  assert.equal(r.erreur, true);
  assert.match(r.texte, /analyser_prix_saisis/);
  assert.match(r.texte, /catalog\?search_text=affiche\+maroc/);
});

test("analyse : les prix aberrants sont écartés", () => {
  const r = analyserPrix([10, 11, 12, 13, 14, 15, 16, 17, 999], { cout: 5 });
  assert.equal(r.prix_aberrants_ecartes, 1);
  assert.equal(r.prix_median, 13.5);
  assert.equal(r.marge_au_prix_median, 8.5);
  assert.throws(() => analyserPrix([]));
});

test("statistiques : marge sans les coûts inconnus, filtre par période", () => {
  const articles = [
    { statut: "vendu", prix_vente: 30, cout: 10, frais: 2, vendu_le: "2026-11-02" },
    { statut: "vendu", prix_vente: 50, vendu_le: "2026-11-03" },
    { statut: "vendu", prix_vente: 99, cout: 1, vendu_le: "2026-10-01" },
  ];
  const r = statistiques(articles, { depuis: "2026-11-01" });
  assert.equal(r.chiffre_affaires, 80);
  assert.equal(r.marge, 18);
  assert.equal(r.ventes_sans_cout_exclues_de_la_marge, 1);
});

test("CSV : formules neutralisées et guillemets échappés", () => {
  const csv = versCsv([{ id: 1, nom: "=1+1", notes: 'a;"b"', prix_vente: 12.5 }]);
  assert.match(csv, /'=1\+1/);
  assert.match(csv, /"a;""b"""/);
  assert.match(csv, /12,5/);
});

test("stock : un fichier corrompu n'est jamais écrasé", async () => {
  const f = path.join(await dossier(), "stock.json");
  await fs.writeFile(f, "{ cassé");
  await assert.rejects(creerStock(f).modifier((s) => s.articles.push({ id: 1, prix_vente: 1 })), /illisible/);
  assert.equal(await fs.readFile(f, "utf8"), "{ cassé");
});

test("stock : deux serveurs en parallèle ne perdent aucun article", async () => {
  const f = path.join(await dossier(), "stock.json");
  const [a, b] = [creerStock(f), creerStock(f)];
  const ajouter = (s) => s.modifier((d) => d.articles.push({ id: d.prochainId++, prix_vente: 1 }));
  await Promise.all(Array.from({ length: 20 }, (_, i) => ajouter(i % 2 ? a : b)));
  const { articles } = await a.lire();
  assert.equal(new Set(articles.map((x) => x.id)).size, 20);
});

test("stock : lit le format de la version 1 et refuse d'ignorer la copie", async () => {
  const f = path.join(await dossier(), "stock.json");
  await fs.writeFile(f, JSON.stringify({ articles: [{ id: 4, nom: "v1", prix_vente: 9, statut: "en_vente" }], prochainId: 5 }));
  const s = creerStock(f);
  assert.equal((await s.lire()).articles[0].nom, "v1");
  await s.modifier(() => {});
  await fs.rm(f);
  await assert.rejects(s.lire(), /copie existe/);
});

test("outils : cycle complet d'un article", async () => {
  const { c, appeler } = await connecter({});
  assert.equal((await c.listTools()).tools.length, 11);
  assert.equal((await appeler("ajouter_article", { nom: "Affiche", prix_vente: 35, cout: 12, quantite: 2 })).erreur, false);
  assert.equal((await appeler("ajouter_article", { nom: "x", prix_vente: -1 })).erreur, true);
  assert.equal((await appeler("marquer_vendu", { id: 1, prix_final: 30 })).erreur, false);
  assert.equal((await appeler("marquer_vendu", { id: 1 })).erreur, true);
  assert.equal(JSON.parse((await appeler("statistiques_ventes")).texte).marge, 18);
  await appeler("modifier_article", { id: 1, statut: "en_vente" });
  assert.equal(JSON.parse((await appeler("statistiques_ventes")).texte).articles_vendus, 0);
  assert.equal((await appeler("supprimer_article", { id: 2, confirmer: false })).erreur, true);
  assert.equal((await appeler("supprimer_article", { id: 2, confirmer: true })).erreur, false);
  assert.equal(JSON.parse((await appeler("lister_stock")).texte).length, 1);
  assert.equal((await appeler("exporter_stock")).erreur, false);
});
