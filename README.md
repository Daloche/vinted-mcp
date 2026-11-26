# MCP Vinted

Serveur MCP qui permet à Claude d'analyser des prix et de gérer ton stock Vinted.

| Outil | Ce qu'il fait | Contacte Vinted |
|---|---|---|
| `rechercher_annonces` | Annonces publiques (prix, état, favoris, lien) | oui |
| `analyser_prix` | Médiane et fourchette conseillée sur 96 annonces max | oui |
| `analyser_prix_saisis` | Même analyse sur des prix relevés à la main | non |
| `lien_recherche` | Lien à ouvrir dans ton navigateur | non |
| `ajouter_article` | Ajoute un ou plusieurs exemplaires | non |
| `lister_stock` | Filtre par statut, catégorie, mot-clé ; âge des invendus | non |
| `modifier_article` | Modifie un article ou annule une vente | non |
| `marquer_vendu` | Prix obtenu, frais, date | non |
| `supprimer_article` | Suppression avec confirmation | non |
| `statistiques_ventes` | CA, marge, catégories, période | non |
| `exporter_stock` | Fichier CSV pour Excel | non |

## Installation

Node.js 20 ou plus, puis dans ce dossier :

```bash
npm install
npm test
```

Dans `claude_desktop_config.json` :

```json
{
  "mcpServers": {
    "vinted": { "command": "node", "args": ["C:\\CHEMIN\\vinted-mcp\\index.js"] }
  }
}
```

Redémarre complètement Claude Desktop.

Variables optionnelles : `VINTED_DOMAIN` (défaut `www.vinted.fr`), `VINTED_STOCK_FILE`.

## Tes données

- Stock : `~/.vinted-mcp/stock.json`
- Version précédente, créée avant chaque modification : `stock.json.bak`
- Un fichier illisible n'est jamais écrasé : le serveur s'arrête avec un message.

## Limites

- Vinted n'a **pas d'API publique officielle**. La recherche peut être bloquée à tout moment,
  et les conditions d'utilisation de Vinted peuvent interdire l'accès automatisé.
- En cas de blocage, le serveur fait une pause de 10 minutes et ne cherche pas à le contourner.
  Utilise `lien_recherche` puis `analyser_prix_saisis`.
- Les prix analysés sont des prix **demandés**, pas des ventes constatées.
- Le serveur ne publie pas d'annonces et ne se connecte pas à ton compte.

## Avertissement

Projet personnel, non officiel, sans aucun lien avec Vinted ni approbation de sa part.
Vinted est une marque de son propriétaire. Tu es responsable du respect des conditions
d'utilisation du site.

## Licence

[MIT](LICENSE)
