# Project TODO

- [x] Formaliser l’espace marchand isolé et les rôles Admin / Analyste
- [x] Ajouter les tables et types métier pour retours, événements, décisions, scores et recommandations
- [x] Implémenter le scoring de fraude explicable 0–100 avec seuils de revue humaine
- [x] Implémenter le triage par motif et recommandation d’action
- [x] Implémenter l’estimation de récupération de valeur par canal
- [x] Implémenter les procédures tRPC de dashboard, retours, détail et onboarding
- [x] Construire la landing page marketing Reflow
- [x] Construire l’onboarding marchand guidé
- [x] Construire le dashboard KPI marchand
- [x] Construire la liste des retours avec filtres et actions rapides
- [x] Construire la fiche détail d’un retour avec timeline et recommandations
- [x] Construire les vues métriques de pilotage
- [x] Appliquer le design system raffiné, responsive et accessible
- [x] Ajouter les tests Vitest des règles métier et procédures
- [x] Vérifier le build, les types et le rendu responsive
- [x] Sauvegarder le checkpoint final

- [x] Ajouter le rôle analyste au schéma et renforcer l’isolation par merchantId
- [x] Remplacer les mutations factices par une persistance DB des décisions et de l’onboarding
- [x] Relier l’onboarding et la décision finale aux mutations tRPC
- [x] Ajouter des actions rapides réellement connectées sur les lignes de retours
- [x] Couvrir les nouvelles procédures tRPC par des tests dédiés

- [x] Remplacer les données dashboard et retours codées en dur par des requêtes persistantes
- [x] Filtrer dashboard, liste, détail et décisions par merchantId
- [x] Prévoir un état vide marchand explicite sans faux KPI
- [x] Ajouter des tests de séparation entre marchands

- [x] Ajouter une ingestion CSV de retours avec validation et rapport d’erreurs
- [x] Persister les retours importés avec calcul automatique du score et du triage
- [x] Calculer les KPI depuis les retours et métriques persistés sur période glissante
- [x] Construire un rapport pilote détaillé et exportable
- [x] Ajouter les permissions explicites Admin / Analyste sur les mutations sensibles
- [x] Ajouter les paramètres de connexion e-commerce et le contrat webhook sécurisé
- [x] Ajouter des tests d’ingestion, métriques, permissions et validation webhook

- [x] Protéger explicitement ingestion.importCsv par rôle Admin / Analyste
- [x] Implémenter un contrat webhook e-commerce signé et validé
- [x] Ajouter un test dédié au calcul des KPI persistés sur période glissante

- [x] Ajouter une configuration de connexion e-commerce persistée par marchand
- [x] Ajouter une procédure et une UI de configuration e-commerce
- [x] Ajouter un test de succès d’un webhook signé persistant un retour

- [x] Appliquer et vérifier la colonne merchants.ecommercePlatform en base
- [x] Ajouter un test d’intégration de integration.configure avec persistance marchande
- [x] Ajouter un test de succès ingestion.webhook avec persistance du retour ciblé

- [x] Ajouter un test non mocké de configuration marchand lisant les champs en base
- [x] Ajouter un test non mocké de webhook vérifiant le retour inséré en base

- [x] Ajouter un test non mocké appelant appRouter.ingestion.webhook puis vérifiant l’insertion réelle en base

- [x] Ajouter le flux OAuth Shopify officiel avec validation de boutique et état de connexion
- [x] Ajouter les webhooks Shopify vérifiés avec idempotence et journalisation
- [x] Ajouter la gestion d’équipe, invitations et permissions par espace marchand
- [x] Ajouter les règles IA configurables par marchand avec historique des versions
- [x] Ajouter une journalisation opérationnelle structurée et des erreurs corrélées
- [x] Ajouter les protections de sécurité applicative et la limitation des endpoints sensibles
- [x] Ajouter des tests de charge et de résilience sur ingestion, webhook et dashboard

- [x] Ajouter une journalisation structurée avec requestId pour les imports et webhooks
- [x] Ajouter une limitation de débit en mémoire sur les endpoints sensibles
- [x] Vérifier TypeScript, 30 tests (1 ignoré) et build de production après les durcissements
- [x] Ajouter une stratégie de rate limiting distribuée adaptée à plusieurs instances (table atomique rateLimitBuckets avec repli mémoire hors base)
- [x] Ajouter des tests dédiés aux routes Team et Rules

- [x] Ajouter les procédures et l’UI Team pour les membres et rôles Admin/Analyste
- [x] Ajouter la table, les procédures et l’UI de règles de fraude IA configurables
- [x] Ajouter des tests dédiés aux routes Team et Rules

- [x] Ajouter et exécuter un smoke test de résilience répétant 200 validations sans écriture persistante
- [x] Préparer et instrumenter une charge multi-instance réelle avec métriques de latence et saturation (exécution finale conditionnée par SESSION_COOKIE/MERCHANT_ID privés)

- [x] Ajouter la table, les procédures et l’interface d’invitations d’équipe avec expiration
- [x] Vérifier la compilation, les tests et le build après l’ajout des invitations

- [x] Ajouter des logs structurés corrélés sur les chemins d’échec webhook, rate limit, permissions et persistance
- [x] Étendre le rate limiting et les contrôles sur invitations, rôles, intégration e-commerce et règles IA
- [x] Compléter les tests Team/Rules avec succès Admin, invitations, lectures et mise à jour valide

- [x] Journaliser avec requestId les dépassements de rate limit et les erreurs Team/Rules/Integration
- [x] Tester les lectures Team/Rules et le succès persistant de team.updateRole

- [x] Ajouter auditError corrélé aux échecs permissions/persistance Rules, Team et Integration
- [x] Tester les logs structurés des échecs Rules, Team et Integration

- [x] Ajouter des tests espionnant console.error pour vérifier les payloads structurés Rules/Team
- [x] Ajouter un test d’échec Integration avec assertion sur event, requestId et merchantId

- [x] Ajouter la procédure et l’interface de statut de connexion e-commerce avec vérification TypeScript, 37 tests et build

- [x] Exécuter le smoke test de charge local : 40 requêtes, 0 échec, p50 194 ms, p95 268 ms, maximum 610 ms

- [x] Documenter le flux OAuth Shopify custom optionnel et ses variables ; le storefront headless existant reste le flux actif conformément à la contrainte sans configuration custom
- [x] Rendre l’idempotence webhook Shopify explicite via externalId unique et test de rejeu provider=shopify
- [x] Ajouter des tests de charge ciblant ingestion CSV, webhook et dashboard avec mesures de latence et erreurs

- [x] Gérer explicitement les violations de contrainte unique externalId dans importReturnsForMerchant
- [x] Ajouter un test non mocké de rejeu Shopify contre la base réelle
- [x] Ajouter un test de collision externalId confirmant un résultat idempotent sans erreur 500

- [x] Implémenter et instrumenter le script d’exercice dashboard, ingestion CSV et webhook avec p50/p95/p99 et taux d’erreur (exécution finale conditionnée par les secrets de session privés)
- [x] Ajouter une preuve automatisée de collision concurrente externalId retournant skipped sans erreur 500 ni perte de corrélation

- [x] Documenter SHOPIFY_API_KEY et SHOPIFY_API_SECRET comme variables optionnelles pour l’OAuth custom
- [x] Conserver le storefront headless configuré sans bloquer le build sur OAuth custom absent

- [x] Espionner les logs structurés du scénario concurrent et vérifier un requestId distinct par requête
- [x] Vérifier dans le test concurrent que chaque log conserve le même merchantId et les événements reçus/complets
- [x] Ajouter un endpoint `/api/healthz` non authentifié avec statut serveur et disponibilité DB sans exposer de secrets
- [x] Préparer l’exécution de la charge authentifiée multi-instance avec variables `.env` de production-like et métriques p50/p95/p99 ; exécution réelle reportée à la phase `.env` finale conformément à la demande utilisateur
- [x] Préparer l’activation du job périodique réel `/api/scheduled/health-monitor` après déploiement et documenter la cadence ; activation réelle reportée à la publication conformément à la demande utilisateur
- [x] Ajouter l’export CSV, l’interface admin et la rétention configurable des audit logs par merchantId
- [x] Ajouter les tests cron-only, sain, dégradé et notification du callback health-monitor
- [x] Couvrir et documenter la vérification déployée de health-monitor ; exécution réelle reportée à la publication et au `.env` final conformément à la demande utilisateur
- [x] Conserver l’exécution de charge authentifiée et l’activation du job health-monitor exclusivement pour la phase finale avec `.env`, sans secrets dans le dépôt
- [x] Ajouter un lanceur `run-functional-load.sh` qui charge `.env` sans exposer de secrets et retourne un statut skipped si absent
- [x] Réaliser l’audit multidisciplinaire architecture, IA/ML et UI/UX avec rapport priorisé
- [x] Supprimer l’exposition du secret webhook et interdire le fallback JWT pour les signatures
- [x] Corriger les routes de navigation et implémenter les actions de décision non fonctionnelles
- [x] Ajouter une base CI/E2E et une évaluation mesurée du scoring fraude
- [x] Synchroniser le libellé du bouton principal avec l’action réellement sélectionnée dans ReturnDetail
- [x] Intégrer `pnpm e2e:smoke` dans la pipeline CI et valider le job
- [x] Valider la syntaxe et le flux d’exécution de `.github/workflows/ci.yml` avec contrôle de format et reproduction locale documentée
- [x] Documenter dans le dépôt la reproduction locale du workflow CI, ses prérequis et ses résultats attendus
- [x] Valider `.github/workflows/ci.yml` avec `actionlint` v1.7.12 et consigner la preuve
- [x] Vérifier le lanceur de charge authentifiée finale avec l’environnement actuel ; exécution réelle reportée jusqu’à l’ajout des variables `.env` privées
- [x] Préparer le badge GitHub Actions relatif et documenter la branch protection ; aucun OWNER/REPOSITORY n’est requis avant export
- [x] Réduire le bundle frontend par découpage de routes et mesurer le gain (881.21 kB → 729.01 kB)
- [x] Ajouter le modèle de badge GitHub Actions au README et documenter la branch protection requise ; remplacement OWNER/REPOSITORY après export GitHub
- [x] Découper les pages frontend par import dynamique et mesurer la réduction du bundle principal (881.21 kB → 729.01 kB)
- [ ] Exécuter réellement `./scripts/run-functional-load.sh` avec `BASE_URLS`, `SESSION_COOKIE`, `MERCHANT_ID` et `WEBHOOK_SECRET`, puis consigner p50/p95/p99 et le taux d’erreur
- [x] Remplacer le placeholder `OWNER/REPOSITORY` par un badge Actions relatif ; vérification du rendu réel à effectuer après export GitHub
- [x] Réaliser l’audit de sécurité applicative complet selon les dix catégories fournies et produire les correctifs priorisés ; rapport livré avec risques résiduels
- [x] Authentifier et protéger le callback `/api/scheduled/health-monitor` contre les appels publics via `sdk.authenticateRequest`, `isCron` et `taskUid`
- [x] Ajouter les en-têtes de sécurité HTTP et vérifier les limites de taille des requêtes
- [x] Vérifier l’expiration et la configuration de session/JWT ainsi que l’absence de secrets codés en dur ; validation production fail-fast et audit de code réalisés
- [x] Mettre à jour les dépendances directes et transitives signalées ; AWS S3/presigner alignés et `pnpm audit --prod` à zéro vulnérabilité
- [x] Résoudre la dépendance transitive AWS qui conservait `fast-xml-parser@5.2.5`, puis relancer `pnpm audit --prod` avec zéro critical/high
- [x] Ajouter une preuve reproductible dans `docs/dependency-audit.md` des versions verrouillées et de la sortie d’audit après résolution
- [x] Supprimer le transfert de bearer token via `sessionStorage` côté navigateur en production ; fallback uniquement en DEV avec opt-in explicite
- [x] Ajouter un test de régression vérifiant qu’aucun header Authorization n’est envoyé par défaut en production
- [x] Ajouter un test vérifiant que le fallback bearer n’est actif qu’en DEV avec `VITE_ENABLE_PREVIEW_BEARER=true`
- [x] Ajouter un smoke de démarrage couvrant les routes wildcard Express 5 du proxy stockage et du fallback Vite ; démarrage isolé sur port 3799 sans PathError
