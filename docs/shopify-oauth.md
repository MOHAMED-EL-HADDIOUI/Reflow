# Shopify : configuration et limites

Reflow utilise l’intégration Shopify headless configurée au niveau du projet pour son storefront et ses appels commerce. Cette configuration ne nécessite pas de secret OAuth custom dans le dépôt et le build reste fonctionnel sans ces variables.

Pour activer ultérieurement un flux OAuth Shopify personnalisé pour plusieurs boutiques, renseigner uniquement dans l’environnement de développement et de production :

| Variable | Usage | Obligatoire pour le storefront headless |
|---|---|---:|
| `SHOPIFY_API_KEY` | Identifiant public de la Shopify App utilisée pour initier l’autorisation | Non |
| `SHOPIFY_API_SECRET` | Secret serveur utilisé pour vérifier le callback et échanger le code | Non |
| `SHOPIFY_STORE_DOMAIN` | Domaine de la boutique headless configurée | Oui pour le storefront connecté |
| `SHOPIFY_STOREFRONT_API_ACCESS_TOKEN` | Jeton Storefront utilisé par les procédures commerce | Oui pour le storefront connecté |

Les secrets ne doivent pas être ajoutés à Git, à `client/` ou à un fichier `.env` distribué. Le webhook Reflow accepte déjà les événements signés Shopify, normalise les retours et applique une déduplication par marchand et `externalId`. Le flux OAuth custom est optionnel tant qu’une seule boutique headless est utilisée ; la revendication de la boutique configurée se fait depuis les paramètres d’intégration du projet.

## Vérification fonctionnelle en fin de développement

Le script `scripts/functional-load.mjs` exerce le dashboard, la liste des retours, l’import CSV et le webhook Shopify. Depuis un environnement privé, renseigner `BASE_URL`, `SESSION_COOKIE`, `MERCHANT_ID` et `WEBHOOK_SECRET`, puis lancer `ITERATIONS=40 node scripts/functional-load.mjs`. Le script retourne le nombre de requêtes, le taux d’erreur et les percentiles p50, p95 et p99. Sans ces variables, il se termine volontairement en mode `skipped` plutôt que d’utiliser des identifiants fictifs.

## Charge multi-instance

Pour répartir la charge entre plusieurs déploiements, utiliser `BASE_URLS=https://instance-a,https://instance-b` à la place de `BASE_URL`. Chaque requête est affectée à une instance et le résultat JSON expose les requêtes, erreurs, taux d’erreur et p95 par URL, en plus des p50/p95/p99 globaux. La table `rateLimitBuckets` rend les fenêtres de limitation atomiques et communes aux instances lorsque `DATABASE_URL` est disponible ; le repli mémoire n’est utilisé qu’en mode sans base.

En fin de développement, conserver ces variables uniquement dans un fichier `.env` local non versionné : `BASE_URLS` (URLs séparées par des virgules), `SESSION_COOKIE`, `MERCHANT_ID`, `WEBHOOK_SECRET` et éventuellement `ITERATIONS`. Exécuter ensuite `set -a; . ./.env; set +a; node scripts/functional-load.mjs`. Le script émet un JSON avec les métriques globales et par instance. Sans ces variables, il termine volontairement avec `skipped: true`.
