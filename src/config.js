import os from "node:os";
import path from "node:path";

const DOMAINE_VALIDE = /^www\.vinted\.(fr|be|es|it|de|nl|pt|pl|lu|at|cz|sk|lt|se|dk|fi|ro|hu|gr|hr|ie|com|co\.uk)$/;

export function lireConfig(env = process.env) {
  const domaine = (env.VINTED_DOMAIN || "www.vinted.fr").trim().toLowerCase();
  if (!DOMAINE_VALIDE.test(domaine)) {
    throw new Error(`VINTED_DOMAIN invalide : « ${domaine} » (exemple attendu : www.vinted.fr)`);
  }
  const fichierStock = path.resolve(
    env.VINTED_STOCK_FILE || path.join(os.homedir(), ".vinted-mcp", "stock.json")
  );
  return { domaine, base: `https://${domaine}`, fichierStock };
}
