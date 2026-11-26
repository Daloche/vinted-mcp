// Lecture des annonces publiques via l'API interne de Vinted (non officielle).
// Principe : rester sobre (cache, délai entre requêtes) et, si Vinted bloque,
// s'arrêter au lieu d'insister.

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const TRIS = {
  pertinence: "relevance",
  recents: "newest_first",
  prix_croissant: "price_low_to_high",
  prix_decroissant: "price_high_to_low",
};

export class BlocageVinted extends Error {}

export function lienRecherche(base, { recherche, prix_min, prix_max, tri }) {
  const url = new URL("/catalog", base);
  url.searchParams.set("search_text", recherche);
  if (prix_min !== undefined) url.searchParams.set("price_from", String(prix_min));
  if (prix_max !== undefined) url.searchParams.set("price_to", String(prix_max));
  if (tri) url.searchParams.set("order", TRIS[tri]);
  return url.href;
}

export function simplifier(item, base) {
  const p = item.price;
  const prix = Number(p && typeof p === "object" ? p.amount : p);
  return {
    id: item.id,
    titre: item.title ?? "",
    prix: Number.isFinite(prix) ? prix : null,
    devise: p?.currency_code || item.currency || "EUR",
    marque: item.brand_title || null,
    taille: item.size_title || null,
    etat: item.status || null,
    favoris: item.favourite_count ?? null,
    vues: item.view_count ?? null,
    vendeur: item.user?.login || null,
    photo: item.photo?.url || null,
    lien: item.url || `${base}/items/${item.id}`,
  };
}

export function creerClientVinted({
  base,
  fetch: requete = globalThis.fetch,
  maintenant = Date.now,
  attendre = (ms) => new Promise((r) => setTimeout(r, ms)),
  delaiMinMs = 2000,
  dureeCacheMs = 5 * 60_000,
  pauseBlocageMs = 10 * 60_000,
  timeoutMs = 15_000,
}) {
  let cookie = null;
  let cookieDate = 0;
  let derniere = -Infinity;
  let bloqueJusqua = 0;
  let file = Promise.resolve();
  const cache = new Map();

  function bloquer(motif, dureeMs = pauseBlocageMs) {
    bloqueJusqua = maintenant() + dureeMs;
    return new BlocageVinted(`Vinted a bloqué la requête (${motif}).`);
  }

  async function appeler(url, headers) {
    const attente = derniere + delaiMinMs - maintenant();
    if (attente > 0) await attendre(attente);
    derniere = maintenant();
    try {
      return await requete(url, {
        headers: { "User-Agent": USER_AGENT, ...headers },
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      if (e.name === "TimeoutError") throw new Error("Vinted n'a pas répondu à temps.");
      throw new Error(`Connexion à Vinted impossible : ${e.cause?.code || e.message}`);
    }
  }

  function verifierBlocage(res) {
    if (res.status === 403) throw bloquer("HTTP 403");
    if (res.status === 429) {
      const s = Number(res.headers.get("retry-after"));
      throw bloquer("trop de requêtes", s > 0 ? s * 1000 : pauseBlocageMs);
    }
  }

  async function session(forcer) {
    if (cookie && !forcer && maintenant() - cookieDate < 30 * 60_000) return cookie;
    const res = await appeler(`${base}/`, { Accept: "text/html" });
    verifierBlocage(res);
    const cookies = res.headers.getSetCookie?.() ?? [];
    if (cookies.length === 0) throw bloquer(`aucune session, HTTP ${res.status}`);
    cookie = cookies.map((c) => c.split(";")[0]).join("; ");
    cookieDate = maintenant();
    return cookie;
  }

  async function lireJson(url) {
    for (let essai = 0; essai < 2; essai++) {
      const res = await appeler(url, { Accept: "application/json", Cookie: await session(essai > 0) });
      if (res.status === 401 && essai === 0) continue; // session expirée : un seul nouvel essai
      verifierBlocage(res);
      if (!res.ok) throw new Error(`Vinted a répondu HTTP ${res.status}.`);
      try {
        return JSON.parse(await res.text());
      } catch {
        throw bloquer("réponse illisible, probablement une protection anti-robots");
      }
    }
    throw new Error("Session Vinted refusée.");
  }

  async function rechercher({ recherche, prix_min, prix_max, tri = "pertinence", nombre = 20, page = 1 }) {
    const url = new URL("/api/v2/catalog/items", base);
    const params = {
      search_text: recherche,
      price_from: prix_min,
      price_to: prix_max,
      order: TRIS[tri],
      per_page: nombre,
      page,
    };
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }

    // Les requêtes passent une par une pour que le délai et la pause soient respectés.
    const tache = file.then(async () => {
      const connu = cache.get(url.href);
      if (connu && maintenant() - connu.date < dureeCacheMs) return connu.items;
      if (maintenant() < bloqueJusqua) {
        const min = Math.ceil((bloqueJusqua - maintenant()) / 60_000);
        throw new BlocageVinted(`Pause après un blocage de Vinted : réessaie dans ${min} min.`);
      }
      const data = await lireJson(url);
      if (!Array.isArray(data.items)) {
        throw new Error("Format de réponse inattendu : l'API de Vinted a peut-être changé.");
      }
      const items = data.items.map((i) => simplifier(i, base));
      if (cache.size >= 100) cache.delete(cache.keys().next().value);
      cache.set(url.href, { date: maintenant(), items });
      return items;
    });
    file = tache.catch(() => {});
    return tache;
  }

  return { rechercher };
}
