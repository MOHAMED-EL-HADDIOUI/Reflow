# Reflow — Rapport d’audit multidisciplinaire

**Date de l’audit :** 15 août 2026  
**Périmètre :** architecture logicielle, sécurité, données, exploitation, IA/ML, expérience UI/UX, accessibilité et responsive.  
**Auditeur :** Manus AI

## 1. Executive summary

Reflow dispose d’une base technique solide pour un prototype avancé : le projet est structuré autour de React 19, Express, tRPC, Drizzle et MySQL/TiDB ; les parcours de retours, l’ingestion CSV/webhook, la séparation par `merchantId`, les rôles Admin/Analyst, l’audit persistant et le rate limiting distribué sont représentés dans le code. La validation observée au moment de l’audit est également favorable : `pnpm check`, `pnpm test` et `pnpm build` passent ; la suite compte **47 tests passants et 1 test ignoré répartis dans 14 fichiers**. Le build révèle toutefois un bundle frontend de **879,71 kB minifiés**, supérieur au seuil de recommandation Vite de 500 kB.

La plateforme n’est pas encore au niveau d’une mise en production sans réserve. Le risque le plus important est la gestion du secret webhook : la procédure d’intégration renvoie `webhookSecret` au client dans sa réponse (`server/routers.ts:197-212`), alors que ce secret sert ensuite à authentifier les webhooks (`server/routers.ts:81-100`). En outre, le webhook public accepte un `merchantId` fourni par l’appelant et utilise un repli vers `RETURN_WEBHOOK_SECRET` ou `JWT_SECRET` (`server/routers.ts:85-86`). Ce mécanisme élargit inutilement le rayon d’impact d’une fuite de secret et doit être corrigé avant production.

Le deuxième axe majeur concerne l’IA. Malgré un positionnement « AI-driven », le moteur actuel est un système déterministe de règles pondérées (`shared/returns.ts:21-59`) ; aucun modèle ML/LLM, pipeline d’inférence, jeu d’évaluation, calibration, monitoring de précision ou mécanisme de dérive n’a été identifié. Cette approche est parfaitement adaptée à une première version explicable, mais le produit doit la présenter comme un **moteur de décision assistée par règles** tant qu’une véritable couche d’apprentissage n’est pas disponible. Les éléments d’interface tels que « Confiance 86 % » et « modèle v1.4 » sont actuellement statiques dans la fiche retour (`client/src/pages/ReturnDetail.tsx:16-18`) et créent un risque de fausse précision.

L’expérience utilisateur est visuellement cohérente et professionnelle, mais plusieurs affordances donnent l’impression d’être fonctionnelles alors qu’elles ne le sont pas encore. La navigation contient plusieurs entrées qui renvoient toutes vers `/app`, une route `/app/returns` utilisée par le dashboard n’est pas enregistrée, le compteur « 12 » est codé en dur, et les boutons « Voir le raisonnement », « Signaler », « Choisir une autre action », « Notifications » et « Centre d’aide » ne déclenchent pas de parcours métier complet (`DashboardLayout.tsx:11-28`, `ReturnDetail.tsx:15-18`). Cela touche directement la confiance des marchands dans un outil de décision opérationnelle.

### Synthèse des priorités

| Priorité | Domaine | Constat | Niveau | Décision recommandée |
|---|---|---|---|---|
| P0 | Sécurité | Secret webhook retourné au frontend et repli possible vers `JWT_SECRET` | Critical | Corriger avant toute exposition publique |
| P0 | Sécurité / API | Webhook public indexé par `merchantId` fourni par le client | High | Utiliser une URL d’intégration opaque ou un identifiant signé |
| P1 | IA / confiance | Confiance et version de modèle statiques, absence d’évaluation | High | Remplacer les claims statiques par des métriques calculées et auditables |
| P1 | Produit / UX | Parcours de décision partiellement non fonctionnels et route cassée | High | Fermer les boucles d’action avant pilote élargi |
| P1 | Scalabilité | Import CSV en mémoire et insertion ligne par ligne | High | Batch transactionnel, limites explicites, idempotence formalisée |
| P1 | Exploitation | Audit persistant en « best effort » et monitoring non activé par défaut | High | Garantir la livraison ou la mise en file, puis activer le job planifié |
| P2 | Performance | Bundle frontend de 879,71 kB et requêtes de retours filtrées en mémoire | Medium | Code-splitting et filtrage/pagination SQL |
| P2 | Gouvernance | Rétention manuelle, payloads d’audit non bornés et potentiellement sensibles | Medium | Politique par défaut, minimisation et export borné |

## 2. État de validation observé

Les commandes exécutées durant l’audit donnent le résultat suivant :

| Contrôle | Résultat | Observations |
|---|---|---|
| `pnpm check` | Pass | TypeScript sans erreur bloquante |
| `pnpm test` | Pass | 47 tests passants, 1 ignoré, 14 fichiers |
| `pnpm build` | Pass avec avertissement | Bundle JS minifié de 879,71 kB ; avertissement de code-splitting |
| Shopify smoke test | Pass dans l’environnement disponible | Vérifie au moins un produit, image et prix non nul |
| Charge authentifiée multi-instance | Non exécutée | Variables privées `.env` absentes par choix de configuration |
| Vérification déployée du cron health-monitor | Non exécutée | Requiert publication et job planifié réel |

Les journaux ont aussi montré un épisode de transformation Vite échouée dans `server/db.ts` ainsi qu’une erreur de websocket HMR. Les validations actuelles étant repassées, ces incidents semblent historiques ou corrigés, mais ils justifient la conservation d’un contrôle de démarrage et d’un smoke HTTP après chaque migration serveur.

## 3. Audit software engineering

### 3.1 Architecture, organisation et maintenabilité

**Forces.** Le découpage tRPC/DB/logique partagée est adapté à une application full-stack typée. `server/db.ts` centralise les accès persistants, `server/routers.ts` expose des contrats tRPC et `shared/returns.ts` contient des règles réutilisables. Le projet dispose également de migrations Drizzle et de tests d’intégration ciblant l’isolation et l’idempotence.

**Finding SE-01 — High : routeur principal trop dense.** `server/routers.ts` regroupe auth, dashboard, retours, ingestion, règles, équipe, intégration, audit et onboarding. La taille et la concentration des responsabilités augmentent le risque de régression et rendent les revues plus difficiles. Recommandation : extraire `routers/returns.ts`, `routers/ingestion.ts`, `routers/team.ts`, `routers/audit.ts` et `routers/integration.ts`, puis composer un routeur racine mince.

**Finding SE-02 — Medium : absence de frontières transactionnelles dans les opérations composées.** L’import parcourt les lignes et effectue un pré-contrôle puis une insertion (`server/db.ts:185-204`). La collision concurrente est traitée, ce qui est positif, mais une erreur inattendue sur une ligne ultérieure peut laisser un import partiellement appliqué. Les mises à jour de décision écrivent une décision puis modifient le retour (`server/db.ts:207-215`) sans transaction visible. Recommandation : utiliser une transaction par lot ou documenter explicitement la sémantique « best effort » et ajouter un statut d’import.

**Finding SE-03 — Medium : filtrage des retours en mémoire.** `getReturnsForMerchant` récupère tous les retours du marchand puis applique recherche, statut et risque en JavaScript (`server/db.ts:147-157`). Ce choix dégrade la latence et la mémoire à mesure que le volume augmente. Recommandation : déplacer les filtres, la pagination et le tri dans SQL ; ajouter des index sur `(merchantId, status)`, `(merchantId, riskBand)` et `(merchantId, createdAt)`.

### 3.2 API, erreurs et observabilité

**Finding SE-04 — High : erreurs métier exprimées comme `Error` générique.** Plusieurs procédures lancent `new Error(...)` au lieu de codes `TRPCError` structurés (`routers.ts:68-78`, `102-121`, `157-187`). Le frontend reçoit donc des messages difficiles à catégoriser. Recommandation : définir des codes stables (`FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `PRECONDITION_FAILED`) et des messages orientés action.

**Finding SE-05 — Medium : audit asynchrone non bloquant sans queue durable.** `audit` et `auditError` écrivent stdout puis appellent `persistAuditLog` sans attendre le résultat (`observability.ts:10-27`). Cette décision protège la latence, mais les événements peuvent être perdus lors d’un crash, d’un arrêt ou d’une indisponibilité DB. Recommandation : adopter une table outbox ou une file durable avec retry et métrique de backlog.

**Finding SE-06 — Medium : rate limiting distribué avec fallback mémoire silencieux.** Le provider DB est utilisé lorsque la base est disponible, puis un compteur local prend le relais (`observability.ts:29-55`). Le fallback est raisonnable pour la résilience, mais il ne fournit plus une limite globale en multi-instance. Recommandation : exposer un signal de dégradation, ajouter des headers `Retry-After`, et distinguer clairement le mode distribué du mode secours dans les métriques.

### 3.3 Sécurité, authentification et isolation

**Finding SEC-01 — Critical : secret webhook exposé au client.** `integration.configure` renvoie `webhookSecret` (`routers.ts:205-212`). Un secret d’authentification ne doit pas être renvoyé par défaut dans une réponse applicative, surtout si la configuration peut être déclenchée par un Analyst. Il faut afficher le secret une seule fois dans un flux explicite de provisioning, ou mieux, ne jamais le rendre au frontend et le distribuer via un canal secret contrôlé.

**Finding SEC-02 — Critical : repli de signature vers `JWT_SECRET`.** Le webhook choisit le secret marchand puis `RETURN_WEBHOOK_SECRET` puis `JWT_SECRET` (`routers.ts:85-86`). Une compromission de la clé de session pourrait donc permettre de forger des retours. Recommandation : supprimer ce fallback en production, exiger un secret marchand dédié, refuser le webhook si aucun secret n’est configuré et faire tourner les secrets.

**Finding SEC-03 — High : identifiant marchand contrôlé par l’appelant sur le webhook public.** Le contrat public accepte `merchantId` dans le corps (`routers.ts:81`). La signature limite l’exploitation si le secret est bien cloisonné, mais l’énumération de marchands et la surface d’attaque restent inutiles. Recommandation : utiliser une URL par intégration contenant un identifiant opaque, ou signer `merchantId` dans le message et appliquer une limite par clé d’intégration.

**Finding SEC-04 — Medium : contrôles d’accès répétitifs et partiellement non centralisés.** Les procédures utilisent directement des tests de rôle, tandis que `adminProcedure` existe dans `server/_core/trpc.ts:30-45`. Recommandation : créer `adminProcedure`/`merchantProcedure` spécialisés et imposer une politique uniforme. L’isolation par `merchantId` est globalement bien appliquée dans les helpers, ce qui constitue une force importante.

**Finding SEC-05 — Medium : secrets et PII dans les journaux.** Les payloads d’audit sont sérialisés sans schéma de redaction (`db.ts:18-40`). Selon l’appelant, ils peuvent contenir des emails, identifiants, données de webhook ou détails de décision. Recommandation : redacter emails, tokens, signatures et données client ; définir une allow-list de champs auditables et une taille maximale de payload.

**Finding SEC-06 — Medium : durcissement HTTP non visible dans le bootstrap.** Le serveur Express monte les parsers et routes, mais aucun middleware explicite de headers sécurisés, de limitation globale, de taille uniforme ou de graceful shutdown n’a été identifié dans le bootstrap. Recommandation : ajouter une politique de headers, des limites de body par route, une gestion SIGTERM et une stratégie de proxy/trust proxy documentée.

### 3.4 Données et intégrité

Le schéma protège correctement l’idempotence webhook par un index unique `(merchantId, externalId)` (`drizzle/schema.ts:30-55`) et sépare les données par marchand sur les principales tables. En revanche, les relations n’exposent pas de foreign keys visibles entre `returns`, `returnEvents`, `returnDecisions`, `users`, `merchants` et `auditLogs`. Sans contraintes relationnelles, des lignes orphelines sont possibles. Les valeurs financières sont stockées en `decimal`, ce qui est approprié, mais les conversions en `Number` (`db.ts:143-145`) peuvent introduire des arrondis dans des calculs de valeur récupérable. Recommandation : conserver des décimaux jusqu’à la présentation et ajouter contraintes, index et tests d’intégrité.

## 4. Audit AI/ML

### 4.1 Nature réelle du système d’IA

Le moteur actuel est un score déterministe : historique client 35 %, fréquence 25 %, valeur 15 %, signal cross-account 15 % et anomalie temporelle 10 % (`shared/returns.ts:21-37`). Les pondérations sont configurables et versionnées (`fraudRules`, `fraudRuleVersions`), ce qui est une bonne base d’explicabilité et de gouvernance. Aucun appel LLM, modèle entraîné, pipeline de features online, registry de modèles ou système d’évaluation offline n’a été trouvé dans le périmètre audité.

**Finding AI-01 — High : promesse produit supérieure à l’implémentation IA observée.** Le produit se présente comme « AI-driven », alors que l’inférence est actuellement une fonction déterministe. Ce n’est pas un défaut technique en soi, mais c’est un risque de positionnement, de conformité et de confiance si l’interface laisse croire à un modèle appris. Recommandation : parler de « scoring explicable » dans la version actuelle et planifier un vrai pipeline ML seulement avec données labellisées.

**Finding AI-02 — High : confiance et version statiques.** La fiche affiche « Confiance 86 % » et « modèle explicable · v1.4 » sans valeur provenant d’un calcul ou d’un registre (`ReturnDetail.tsx:16-18`). Ces éléments peuvent être interprétés comme une probabilité calibrée. Recommandation : supprimer ces chiffres statiques ou afficher une confiance calculée, une date de calibration, les seuils actifs et un lien vers la version de règle utilisée.

**Finding AI-03 — Medium : incohérence possible entre score affiché et règles configurables.** `enrichReturn` reconstruit le breakdown avec des coefficients fixes (`routers.ts:14-31`), alors que les pondérations sont configurables dans `fraudRules`. Le score persisté peut donc ne plus correspondre au détail présenté après modification des règles. Recommandation : persister la version de règle et les contributions exactes au moment de l’inférence, puis afficher ces contributions plutôt que de recalculer avec des constantes.

**Finding AI-04 — Medium : pas d’évaluation de performance ni de biais.** Aucun dataset de vérité terrain, matrice de confusion, calibration, analyse par segment, monitoring de drift ou procédure de contestation n’a été identifié. Les signaux `customerReturnRate`, `crossAccountSignal` et fréquence peuvent produire des effets disproportionnés selon les profils ou les comportements d’achat. Recommandation : créer un protocole de revue humaine, mesurer précision/rappel par segment, documenter les limites et interdire toute décision irréversible automatique.

**Finding AI-05 — Medium : récupération de valeur non calibrée.** `estimateRecovery` utilise des multiplicateurs statiques par action et un facteur de condition (`returns.ts:49-59`). Sans comparaison avec la valeur effectivement récupérée, il s’agit d’une estimation heuristique. Recommandation : enregistrer estimation, valeur réalisée et délai ; suivre MAE/MAPE et recalibrer par catégorie, canal et état.

### 4.2 Fallbacks, coûts et opérations IA

Le moteur déterministe n’a pas de coût de tokens ni dépendance à un fournisseur externe, ce qui est un avantage opérationnel immédiat. En revanche, il n’existe pas de feature flag, de version de décision, de journal d’explication structuré ou de mécanisme de rollback de modèle comparable à un registry. Avant d’introduire un LLM, il faudra isoler les données sensibles, définir un budget par retour, imposer des sorties structurées validées par schéma, prévoir timeout/retry/circuit breaker et conserver une décision de secours déterministe.

## 5. Audit UI/UX

### 5.1 Points forts

La direction visuelle est cohérente : palette claire lavande, hiérarchie typographique marquée, cartes sobres, actions primaires identifiables et composants Radix/shadcn réutilisés. Les états de chargement et certaines notifications toast existent, et la fiche de retour expose une timeline ainsi qu’un breakdown compréhensible. L’usage d’un layout persistant avec sidebar est adapté à un outil marchand interne.

### 5.2 Findings UX et accessibilité

**Finding UX-01 — High : navigation trompeuse et route cassée.** Dans `DashboardLayout.tsx:11-17`, « Retours », « Fraude & risque » et « Métriques pilote » pointent tous vers `/app`, tandis que le dashboard utilise aussi `/app/returns`, route absente de `App.tsx`. L’utilisateur ne peut pas déduire clairement la destination et peut rencontrer une page 404. Recommandation : créer des routes dédiées ou remplacer les entrées par des ancres/onglets réels ; tester chaque item par navigation automatisée.

**Finding UX-02 — High : actions critiques incomplètes.** Dans `ReturnDetail.tsx:15-18`, « Signaler », « Voir le raisonnement » et « Choisir une autre action » sont des boutons sans gestion d’action. Dans un outil de décision, un bouton visuellement disponible mais inactif dégrade fortement la confiance. Recommandation : implémenter modal, mutation ou état disabled explicite avec message « bientôt disponible ».

**Finding UX-03 — High : données de présentation codées en dur.** Le compteur de retours « 12 », le rôle affiché « Administrateur », l’email `client@exemple.com`, la confiance 86 % et le modèle v1.4 ne sont pas systématiquement issus des données (`DashboardLayout.tsx:28`, `ReturnDetail.tsx:16-18`). Cela peut afficher des informations fausses à un marchand réel. Recommandation : retirer tout contenu fictif du chemin production et afficher des états `N/A` documentés.

**Finding UX-04 — Medium : onboarding promet une calibration qui n’est pas persistée.** Le choix `priority` est affiché dans le résumé mais n’est pas envoyé à `onboarding.complete`, qui ne reçoit que `storeName` et `industry` (`Onboarding.tsx:15-21`, `routers.ts:236-241`). En mode non authentifié, le parcours redirige vers `/app` sans persister l’espace. Recommandation : persister la priorité, bloquer la fin si l’authentification est requise et afficher clairement le point de reprise.

**Finding UX-05 — Medium : états de chargement et d’erreur incomplets.** Le dashboard ne semble pas fournir un état détaillé pour chaque requête KPI/retours ; une absence de données peut ressembler à un espace vide plutôt qu’à une erreur. Recommandation : utiliser skeletons par carte, erreurs contextualisées avec retry, et messages distincts entre « aucune donnée » et « service indisponible ».

**Finding UX-06 — Medium : responsive et accessibilité à renforcer.** Le CSS utilise plusieurs largeurs fixes et une mise en page dense (`index.css:25-68`), notamment une preview de 535 px et des grids multi-colonnes. La sidebar mobile existe, mais aucune preuve d’audit clavier, lecteur d’écran, contraste automatisé ou viewport mobile n’a été enregistrée dans les validations fournies. Recommandation : ajouter axe-core/Lighthouse, tests clavier, labels explicites, focus visible, `aria-current`, `aria-live` pour toasts et contrôle des tables sur petits écrans.

**Finding UX-07 — Low : accessibilité sémantique et micro-interactions inégales.** Plusieurs éléments utilisent des `button` natifs sans libellé accessible, ou des icônes sans contexte lorsque le texte est masqué en sidebar compacte. Les transitions sont présentes et généralement courtes, mais il faut vérifier `prefers-reduced-motion` et éviter les mouvements qui modifient la perception des scores de risque.

## 6. DevOps, performance et qualité de livraison

Le projet possède les scripts essentiels de typecheck, test, build, développement et smoke Shopify. Le lancement de charge authentifié est correctement différé vers `.env`, ce qui évite les secrets dans le dépôt. Le point faible est l’absence apparente de pipeline CI/CD, de rapport de couverture, de tests E2E navigateur, de scans SAST/dependances et de contrôle de migration automatisé. Le champ `pnpm` de `package.json` est également signalé comme ignoré par la version de pnpm utilisée ; les overrides doivent être déplacés vers un fichier de configuration supporté.

**Finding OPS-01 — High : pas de preuve de CI reproductible.** Les validations sont exécutables localement, mais aucune pipeline versionnée n’a été identifiée dans le périmètre. Recommandation : CI sur pull request avec typecheck, tests, build, migration dry-run, audit dépendances et artefact de rapport.

**Finding OPS-02 — Medium : absence de test E2E et de budget performance.** Les 47 tests sont majoritairement backend/intégration ; ils ne couvrent pas la navigation, les rôles réels dans le navigateur, l’import de fichier, le téléchargement CSV et les parcours mobile. Le bundle JS de 879,71 kB justifie un budget et du code-splitting par page.

**Finding OPS-03 — Medium : gestion du cycle de vie serveur incomplète.** Le bootstrap documente le démarrage et le healthz, mais pas de fermeture gracieuse, drainage des requêtes, métrique de saturation ou stratégie explicite de retry DB. Recommandation : gérer SIGTERM/SIGINT, fermer le pool, et exposer métriques de requêtes, erreurs, rate limits et latence.

## 7. Prioritized recommendations

### P0 — avant toute mise en production

1. Supprimer le retour de `webhookSecret` dans les réponses normales et supprimer le fallback vers `JWT_SECRET`.
2. Remplacer le `merchantId` public du webhook par une clé d’intégration opaque/signée, avec rotation et révocation.
3. Retirer toutes les données fictives et claims statiques du chemin réel : compteur, email, confiance, version de modèle et rôle de démonstration.
4. Corriger la route `/app/returns`, les destinations de sidebar et les actions critiques inactives.

### P1 — avant un pilote marchand élargi

1. Persister la version de règle et les contributions de score calculées au moment de l’ingestion.
2. Déplacer filtres, pagination et agrégations de retours dans SQL ; ajouter les index correspondants.
3. Mettre les imports et décisions composées sous transaction ou expliciter leur sémantique partielle.
4. Ajouter une CI reproductible, des tests E2E des parcours Admin/Analyst et un rapport de couverture.
5. Mettre en place une file/outbox pour les audit logs et activer le job de health-monitor après publication.
6. Ajouter une évaluation offline du score : précision, rappel, calibration, faux positifs par segment et revue humaine.

### P2 — industrialisation

1. Fractionner le routeur et les composants UI monolithiques.
2. Implémenter code-splitting, budgets de bundle et pagination serveur.
3. Ajouter headers de sécurité, scans de dépendances, SAST, rotation des secrets et procédures de réponse à incident.
4. Ajouter axe-core/Lighthouse, tests clavier, tests mobile et vérification `prefers-reduced-motion`.
5. Remplacer la rétention manuelle par une politique par défaut configurable, avec métriques de suppression et archivage si nécessaire.

## 8. Quick wins

| Effort | Quick win | Bénéfice |
|---|---|---|
| Très faible | Retirer `webhookSecret` de la réponse `integration.configure` | Réduit immédiatement le risque de fuite |
| Très faible | Refuser tout webhook sans secret marchand dédié | Supprime le fallback dangereux |
| Faible | Remplacer le compteur `12` par la longueur d’une requête réelle ou le masquer | Évite une information trompeuse |
| Faible | Rendre les boutons non implémentés explicitement disabled avec tooltip | Améliore la confiance et l’accessibilité |
| Faible | Ajouter une route `/app/returns` ou corriger le lien | Élimine une rupture de navigation |
| Faible | Ajouter `aria-current`, `aria-label` et `aria-live` aux zones interactives | Améliore WCAG et lecteurs d’écran |
| Faible | Déplacer les filtres de retours vers SQL avec `limit/offset` | Réduit mémoire et latence |
| Moyen | Configurer un seuil de bundle et un premier `dynamic import` des pages secondaires | Améliore le temps de chargement initial |

## 9. Verdict d’audit

**Verdict : prêt pour poursuite de développement et démonstration contrôlée ; non recommandé pour exposition production sans correction des findings P0.** La plateforme possède une architecture cohérente, des règles métier explicables, une bonne base d’isolation par marchand et une couverture backend supérieure à celle d’un simple prototype. Elle doit maintenant transformer ses garanties implicites en garanties opérationnelles : secrets réellement cloisonnés, données non fictives, parcours UI complets, preuves E2E, évaluation du score et exploitation automatisée.

La maturité actuelle peut être résumée ainsi : **Software Engineering : 7/10 ; AI/ML : 4/10 ; UI/UX : 6/10 ; Production readiness : 5/10.** Ces notes reflètent le niveau de preuve observé, et non la qualité visuelle ou l’ambition du produit.

## Références internes

[1]: `drizzle/schema.ts` — schéma des utilisateurs, marchands, retours, règles, rate limiting et audit logs.  
[2]: `server/db.ts` — accès DB, isolation merchant, import, audit, health check et rate limiting distribué.  
[3]: `server/routers.ts` — contrats tRPC, webhook, intégrations, rôles, audit et onboarding.  
[4]: `server/_core/observability.ts` — logs structurés, persistance best effort et limitation de débit.  
[5]: `shared/returns.ts` — scoring déterministe, recommandation et estimation de récupération.  
[6]: `client/src/components/DashboardLayout.tsx` — navigation et shell workspace.  
[7]: `client/src/pages/ReturnDetail.tsx` — explicabilité affichée et actions de décision.  
[8]: `client/src/pages/Onboarding.tsx` — parcours de configuration marchand.  
[9]: `client/src/App.tsx` — routes frontend.  
[10]: `client/src/index.css` — tokens, layout, responsive et micro-interactions.  
[11]: `package.json` et sorties de validation du 15 août 2026 — scripts, tests et build.
