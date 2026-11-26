#!/usr/bin/env node
// Serveur MCP Vinted
// Vinted n'a pas d'API publique officielle : la recherche utilise l'API interne
// du site (lecture seule). Elle peut changer ou bloquer sans prévenir.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { lireConfig } from "./src/config.js";
import { creerServeur } from "./src/serveur.js";
import { creerStock } from "./src/stock.js";
import { creerClientVinted } from "./src/vinted.js";

const config = lireConfig();
const server = creerServeur({
  config,
  vinted: creerClientVinted({ base: config.base }),
  stock: creerStock(config.fichierStock),
});

await server.connect(new StdioServerTransport());
console.error(`MCP Vinted prêt (${config.domaine}) — stock : ${config.fichierStock}`);
