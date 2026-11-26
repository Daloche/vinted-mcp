export const arrondir = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// Quantile avec interpolation linéaire sur une liste déjà triée.
function quantile(tries, p) {
  const pos = (tries.length - 1) * p;
  const bas = Math.floor(pos);
  const haut = Math.ceil(pos);
  return tries[bas] + (tries[haut] - tries[bas]) * (pos - bas);
}

// Écarte les prix aberrants (règle de 1,5 × l'écart interquartile).
function sansAberrants(tries) {
  if (tries.length < 8) return tries;
  const q1 = quantile(tries, 0.25);
  const q3 = quantile(tries, 0.75);
  const marge = 1.5 * (q3 - q1);
  return tries.filter((p) => p >= q1 - marge && p <= q3 + marge);
}

export function analyserPrix(prix, { cout } = {}) {
  const tries = prix.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
  if (tries.length === 0) throw new Error("Aucun prix exploitable.");
  const gardes = sansAberrants(tries);
  const conseille = arrondir(quantile(gardes, 0.5));
  const resultat = {
    prix_analyses: gardes.length,
    prix_aberrants_ecartes: tries.length - gardes.length,
    prix_min: gardes[0],
    prix_median: conseille,
    prix_moyen: arrondir(gardes.reduce((a, b) => a + b, 0) / gardes.length),
    prix_max: gardes.at(-1),
    fourchette_conseillee: {
      basse: arrondir(quantile(gardes, 0.25)),
      haute: arrondir(quantile(gardes, 0.75)),
    },
  };
  if (cout !== undefined) resultat.marge_au_prix_median = arrondir(conseille - cout);
  if (gardes.length < 8) resultat.avertissement = "Peu d'annonces : résultat peu fiable.";
  return resultat;
}

export function statistiques(articles, { depuis, jusqua } = {}) {
  const vendus = articles.filter(
    (a) =>
      a.statut === "vendu" &&
      (!depuis || (a.vendu_le ?? "") >= depuis) &&
      (!jusqua || (a.vendu_le ?? "9999") <= jusqua)
  );
  const enVente = articles.filter((a) => a.statut === "en_vente");
  const somme = (liste, f) => liste.reduce((s, a) => s + f(a), 0);
  const prixObtenu = (a) => a.prix_final ?? a.prix_vente;
  const avecCout = vendus.filter((a) => a.cout !== undefined);
  const ca = somme(vendus, prixObtenu);

  // La marge ne porte que sur les ventes dont le coût est connu.
  const parCategorie = {};
  for (const a of vendus) {
    const c = (parCategorie[a.categorie || "sans catégorie"] ??= { ventes: 0, chiffre_affaires: 0 });
    c.ventes += 1;
    c.chiffre_affaires = arrondir(c.chiffre_affaires + prixObtenu(a));
  }

  return {
    periode: { depuis: depuis ?? null, jusqua: jusqua ?? null },
    articles_vendus: vendus.length,
    chiffre_affaires: arrondir(ca),
    panier_moyen: vendus.length ? arrondir(ca / vendus.length) : 0,
    marge: arrondir(somme(avecCout, (a) => prixObtenu(a) - a.cout - (a.frais ?? 0))),
    ventes_sans_cout_exclues_de_la_marge: vendus.length - avecCout.length,
    ventes_par_categorie: parCategorie,
    articles_en_vente: enVente.length,
    valeur_stock_en_vente: arrondir(somme(enVente, (a) => a.prix_vente)),
  };
}

export function versCsv(articles) {
  const colonnes = ["id", "nom", "categorie", "statut", "prix_vente", "cout", "frais", "prix_final", "ajoute_le", "vendu_le", "lien_vinted", "notes"];
  const cellule = (v) => {
    if (v === undefined || v === null) return "";
    if (typeof v === "number") return String(v).replace(".", ",");
    // L'apostrophe empêche Excel d'exécuter un texte comme une formule.
    const t = /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
    return /[;"\r\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
  };
  const lignes = [colonnes.join(";"), ...articles.map((a) => colonnes.map((c) => cellule(a[c])).join(";"))];
  return "﻿" + lignes.join("\r\n") + "\r\n";
}
