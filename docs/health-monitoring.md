# Monitoring healthz Reflow

Reflow expose `GET /api/healthz`, qui exécute un `SELECT 1` et renvoie `200` lorsque le service et la base sont disponibles, ou `503` lorsque la base est indisponible. Aucun secret ni détail de connexion n’est inclus dans la réponse.

Le callback périodique `POST /api/scheduled/health-monitor` est réservé aux identités cron Manus. Il vérifie la même disponibilité SQL et appelle la notification propriétaire lorsque le contrôle est dégradé. Le callback est idempotent côté métier : il ne modifie aucune donnée applicative.

Après publication du checkpoint, créer le job depuis l’environnement de gestion avec une expression UTC à six champs, par exemple `0 */5 * * * *` pour un contrôle toutes les cinq minutes. Le site doit être déployé avant la création du job, car les callbacks périodiques ne ciblent pas le serveur de développement.

Une réponse `403` indique une requête non cron. Une réponse `503` indique un état dégradé et déclenche l’alerte propriétaire. Une réponse `200` confirme que le contrôle est sain.
## Vérification post-déploiement

Après publication, créer le job périodique `health-monitor` ciblant `POST /api/scheduled/health-monitor` avec la cadence UTC `0 */5 * * * *`. Depuis l’interface de gestion, relever le `taskUid` du job et conserver sa cadence dans le journal d’exploitation. Une exécution saine doit produire un statut HTTP `200`, un champ `ok: true` et le même `taskUid` dans la réponse. Pour tester le chemin dégradé sans supprimer de données, rendre temporairement la base indisponible dans un environnement de staging uniquement ; l’exécution doit alors produire HTTP `503`, `ok: false` et une notification propriétaire. Confirmer l’alerte en vérifiant la notification reçue et en rapprochant son horodatage du `taskUid` et du dernier historique d’exécution du job. Restaurer ensuite la base de staging et confirmer le retour à HTTP `200` avant toute utilisation en production.
