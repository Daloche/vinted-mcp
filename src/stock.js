// Stock local en JSON. Garanties :
//  - un fichier illisible n'est jamais écrasé ;
//  - écriture atomique, avec copie de la version précédente (stock.json.bak) ;
//  - verrou entre processus (Claude Desktop peut lancer plusieurs serveurs).
import fs from "node:fs/promises";
import path from "node:path";

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const existe = (f) => fs.access(f).then(() => true, () => false);

export function creerStock(fichier, { attenteVerrouMs = 5000, verrouPerimeMs = 30_000 } = {}) {
  const verrou = `${fichier}.lock`;
  const copie = `${fichier}.bak`;

  async function lire() {
    let brut;
    try {
      brut = await fs.readFile(fichier, "utf8");
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      if (await existe(copie)) {
        throw new Error(`Le stock a disparu mais une copie existe : ${copie}. Renomme-la en ${path.basename(fichier)} pour la restaurer.`);
      }
      return { articles: [], prochainId: 1 };
    }
    let stock;
    try {
      stock = JSON.parse(brut.replace(/^﻿/, ""));
    } catch {
      stock = null;
    }
    const valide =
      Array.isArray(stock?.articles) &&
      stock.articles.every((a) => a && Number.isInteger(a.id) && typeof a.prix_vente === "number");
    if (!valide) {
      throw new Error(`Fichier de stock illisible : ${fichier}. Rien n'a été modifié. Copie précédente éventuelle : ${copie}`);
    }
    const idMax = stock.articles.reduce((m, a) => Math.max(m, a.id), 0);
    stock.prochainId = Math.max(Number(stock.prochainId) || 1, idMax + 1);
    return stock;
  }

  async function prendreVerrou() {
    await fs.mkdir(path.dirname(fichier), { recursive: true });
    const limite = Date.now() + attenteVerrouMs;
    for (;;) {
      try {
        await (await fs.open(verrou, "wx")).close();
        return;
      } catch (e) {
        if (!["EEXIST", "EPERM"].includes(e.code)) throw e;
        const info = await fs.stat(verrou).catch(() => null);
        if (info && Date.now() - info.mtimeMs > verrouPerimeMs) {
          await fs.rm(verrou, { force: true }); // verrou abandonné par un processus arrêté
          continue;
        }
        if (Date.now() > limite) throw new Error("Le stock est occupé, réessaie dans quelques secondes.");
        await pause(25 + Math.random() * 50);
      }
    }
  }

  async function ecrire(stock) {
    const temporaire = `${fichier}.${process.pid}.tmp`;
    await fs.writeFile(temporaire, JSON.stringify(stock, null, 2), "utf8");
    if (await existe(fichier)) await fs.copyFile(fichier, copie);
    for (let essai = 0; ; essai++) {
      try {
        await fs.rename(temporaire, fichier);
        return;
      } catch (e) {
        // Sous Windows, un antivirus peut tenir le fichier un court instant.
        if (essai >= 5 || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e;
        await pause(50 * (essai + 1));
      }
    }
  }

  // Si fn lève une erreur, rien n'est écrit.
  async function modifier(fn) {
    await prendreVerrou();
    try {
      const stock = await lire();
      const resultat = await fn(stock);
      await ecrire(stock);
      return resultat;
    } finally {
      await fs.rm(verrou, { force: true });
    }
  }

  return { lire, modifier, fichier };
}
