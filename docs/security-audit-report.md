# Reflow — Rapport d’audit sécurité applicative

**Date d’audit :** 15 août 2026  
**Périmètre :** serveur Express/tRPC, OAuth/session, webhook Shopify, ingestion CSV, monitoring, stockage, audit logs, dépendances et scripts d’exploitation.  
**Méthode :** revue statique ciblée, lecture des routes et garde-fous, tests de régression, `pnpm check`, `pnpm test`, `pnpm build`, smoke HTTP et `pnpm audit --prod`.

## 1. Synthèse exécutive

Reflow dispose désormais de plusieurs contrôles solides : validation HMAC du webhook, idempotence par `merchantId`/`externalId`, isolation métier par marchand, rôles Admin/Analyst, rate limiting distribué, journalisation corrélée par `requestId`, réponse health-monitor non verbeuse, validation production des secrets, `SameSite=Lax` pour le cookie de session, headers de sécurité et limites de corps HTTP.

Le niveau de maturité est **bon pour une préproduction**, mais la plateforme ne doit pas être déclarée production-ready sans traiter les points ci-dessous. Le risque le plus important encore présent est la **surface de dépendances XML transitive** : `pnpm audit --prod` signale encore une vulnérabilité critique et plusieurs vulnérabilités élevées dans `fast-xml-parser@5.2.5`, tiré par un chemin AWS S3/presigner. Les mises à jour directes de `fast-xml-parser`, Axios, Express, tRPC, Drizzle et AWS S3 ont été appliquées ; la copie transitive AWS reste toutefois résolue en version vulnérable dans le lockfile actuel.

| Sévérité | Constat | État |
|---|---|---|
| **Critique** | `fast-xml-parser@5.2.5` via AWS S3/presigner : entity/DOCTYPE injection et DoS | **Ouvert — priorité 0** |
| **Élevée** | Versions transitives AWS/S3 non homogènes et résolution lockfile à durcir | Ouvert |
| **Élevée** | Validation externe de l’authentification cron et de la cadence non encore réalisée en déploiement | Ouvert — environnement |
| **Moyenne** | Transfert d’un bearer token en `sessionStorage` côté client | À réduire |
| **Moyenne** | Absence de preuve d’analyse DAST, SAST et scans secrets dans CI | À ajouter |
| **Faible** | Alerte `pnpm` : les champs `pnpm.overrides`/`patchedDependencies` du `package.json` sont ignorés par pnpm 10 | À corriger |

## 2. Méthode et preuves

Les vérifications reproductibles exécutées dans le dépôt sont les suivantes :

```bash
pnpm check
pnpm test
pnpm build
pnpm audit --prod --json
node --check scripts/functional-load.mjs
./scripts/run-functional-load.sh
```

État observé lors du dernier cycle : **TypeScript OK, 15 fichiers de tests passés, 50 tests passés, 1 test ignoré, build production OK**. Le smoke Shopify live reste dépendant de la disponibilité de la boutique de test. Le lanceur de charge se comporte correctement en mode sûr lorsque les variables privées sont absentes, mais la charge authentifiée réelle n’a pas été exécutée.

## 3. Findings détaillés

### 3.1 Injection SQL — faible risque applicatif actuel, garde-fou à maintenir

Les requêtes DB auditées utilisent Drizzle et des opérateurs paramétrés (`eq`, `and`, `lt`, `desc`, etc.). Le ping healthz est fixe (`SELECT 1`). Aucun assemblage de SQL à partir d’une entrée HTTP n’a été identifié dans les chemins métier inspectés. Le risque provient surtout de la dépendance historique `drizzle-orm@0.44.6`, signalée pour l’échappement d’identifiants ; elle a été mise à jour vers `0.45.2` et les tests d’intégration passent.

**Recommandation :** interdire dans une règle de revue tout `sql.raw()` alimenté par une valeur utilisateur, et ajouter un test statique ou CodeQL sur les appels SQL dynamiques.

### 3.2 XSS — moyen

Les surfaces React échappent le texte par défaut. Le risque résiduel se trouve dans les composants de rendu Markdown/streaming et dans les exportations ou prévisualisations de contenu externe. Aucune preuve d’un sink `dangerouslySetInnerHTML` exploitable n’a été retenue dans le périmètre inspecté, mais une politique CSP ne remplace pas l’encodage au niveau du sink.

**Recommandation :** conserver DOMPurify autour de tout HTML généré, interdire `dangerouslySetInnerHTML` par lint, et ajouter des tests avec payloads `<script>`, attributs événementiels et URLs `javascript:`.

### 3.3 RCE — moyen à élevé selon la chaîne de dépendances

Aucune utilisation applicative de `eval`, `Function` dynamique ou exécution de commande à partir d’une entrée HTTP n’a été identifiée. En revanche, le projet utilise des dépendances de build et des scripts d’installation ; la CI doit empêcher les scripts de dépendances non approuvés et exécuter un scan de lockfile. L’installation pnpm récente a signalé des scripts de build ignorés (`@tailwindcss/oxide`, `esbuild`), ce qui doit être traité explicitement dans la politique de build reproductible.

**Recommandation :** conserver une allowlist `onlyBuiltDependencies`, exécuter les builds dans un environnement isolé et ajouter un scan de secrets/SCA sur chaque pull request.

### 3.4 SSRF — moyen

Les intégrations serveur effectuent des appels sortants vers des services configurés. Le health-monitor ne prend pas une URL arbitraire en entrée, ce qui réduit le risque direct. Les domaines Shopify, Forge et stockage doivent néanmoins être validés par configuration et non par entrée marchand libre. Tout futur connecteur URL doit appliquer une allowlist de schémas (`https`), domaines et ports, avec blocage des plages privées, loopback, metadata endpoints et redirections inter-domaines.

**Recommandation :** créer un helper `safeOutboundUrl()` partagé et tester `127.0.0.1`, `169.254.169.254`, IPv6 loopback, encodages alternatifs et redirections.

### 3.5 Authentification et sessions — moyen

Le serveur valide désormais les secrets requis en production et le cookie de session utilise `SameSite=Lax`, `Secure` en production et des options alignées dans OAuth/logout. Le fallback dangereux du webhook vers des secrets de session a été supprimé. Le client conserve toutefois un chemin de transfert d’un bearer token via `sessionStorage` (`client/src/main.tsx`, commentaires et middleware d’en-tête). Cela augmente l’impact d’un XSS ou d’une extension compromise.

**Recommandation :** préférer exclusivement le cookie HttpOnly de session pour le navigateur, supprimer le transfert bearer côté client en production et réserver tout mode preview à un flag explicitement non production.

### 3.6 CSRF — faible à moyen

Le passage de `SameSite=None` à `SameSite=Lax` réduit la surface CSRF pour la session. Les mutations tRPC restent protégées principalement par session et rôles ; aucun token CSRF explicite n’a été identifié pour les mutations cookie-authenticated.

**Recommandation :** ajouter une protection CSRF double-submit ou vérification stricte `Origin`/`Referer` pour les mutations sensibles, particulièrement les changements d’équipe, règles fraude et actions de décision.

### 3.7 Security headers — amélioré, à vérifier en déploiement

Le serveur envoie maintenant une CSP restrictive, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, ainsi que les headers de protection usuels et des limites de corps HTTP. La CSP autorise toutefois `style-src 'unsafe-inline'`, compromis courant avec Tailwind/runtime mais à réduire si possible par nonce ou hash.

**Recommandation :** capturer les headers depuis l’URL publiée et vérifier HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, absence de `Server` verbeux et CSP effective sur toutes les routes.

### 3.8 Dépendances vulnérables — critique

Le dernier `pnpm audit --prod` observé après mise à jour signale **1 critique, 3 élevées, 2 modérées et 1 faible**. Les avis restants concernent principalement `fast-xml-parser@5.2.5`, résolu transitivement via `@aws-sdk/s3-request-presigner`/`@aws-sdk/core` dans le lockfile. Les versions corrigées commencent à `5.3.5` et jusqu’à `5.7.0` selon l’avis. Les versions directes de `fast-xml-parser`, Axios, Express, tRPC, Drizzle et AWS S3 ont été mises à jour, mais l’arbre transitive reste incohérent.

**Impact :** parser XML exposé à un flux non fiable pourrait subir injection DOCTYPE/entity ou déni de service. Le risque est surtout lié aux appels AWS et aux réponses XML externes ; il doit être traité avant production.

**Correctif recommandé :** normaliser toutes les versions AWS sur une même génération récente, faire appliquer un override pnpm réellement reconnu par pnpm 10, régénérer le lockfile, vérifier que `pnpm list` ne contient plus `fast-xml-parser@5.2.5`, puis exécuter `pnpm audit --prod` avec seuil bloquant sur critical/high.

### 3.9 Secrets exposés — faible preuve de fuite, risque de conception moyen

La revue n’a pas identifié de secret littéral dans le code source. Les secrets sont lus depuis l’environnement et le secret webhook n’est plus retourné par l’API d’intégration. Les logs d’erreur health-monitor sont génériques côté HTTP et l’erreur détaillée est envoyée au logger structuré.

**Recommandation :** ajouter Gitleaks/TruffleHog en CI, vérifier l’historique Git, redacter systématiquement les headers `Authorization`, cookies, HMAC, tokens et URLs signées, et utiliser un gestionnaire de secrets en déploiement.

### 3.10 Accès non autorisés et exposition de données — moyen

Les helpers DB filtrent les ressources par `merchantId`, et les procédures d’équipe, règles et audit vérifient le rôle Admin/Analyst. L’export audit est isolé par marchand. Le callback health-monitor est monté publiquement mais appelle `sdk.authenticateRequest()` et exige `isCron` ainsi qu’un `taskUid`; la vérification doit être confirmée après publication avec un appel non authentifié, un bearer invalide et un cron valide.

**Recommandation :** ajouter des tests HTTP de non-authentification du callback, une politique d’allowlist d’issuer/audience pour les tokens cron, et une alerte sur répétitions d’échecs d’authentification.

## 4. Correctifs appliqués pendant l’audit

| Correctif | Preuve |
|---|---|
| Suppression de l’exposition du secret webhook | Route integration + test de non-exposition |
| Suppression du fallback JWT/session pour HMAC | Tests webhook avec secret absent et signature invalide |
| Authentification cron et réponse health-monitor générique | `server/health-monitor.ts`, tests de régression |
| CSP, headers HTTP et limites de corps | `server/_core/index.ts` |
| Validation fail-fast des secrets production | `server/_core/env.ts` + test de régression |
| Cookie `SameSite=Lax` et options OAuth/logout cohérentes | `cookies.ts`, `oauth.ts`, `auth.logout.test.ts` |
| Mises à jour Axios, Express, tRPC, Drizzle, nanoid, AWS S3, fast-xml-parser, lodash | `package.json`, `pnpm-lock.yaml` |
| Tests et build | 50 tests passés, check et build passés |

## 5. Plan de remédiation priorisé

### P0 — avant production

1. Corriger la résolution transitive `fast-xml-parser@5.2.5` et obtenir zéro avis critical/high exploitable dans `pnpm audit --prod`.
2. Supprimer le bearer token en `sessionStorage` pour le parcours navigateur production.
3. Vérifier en déploiement l’authentification cron, le rejet d’un appel public et la notification sur DB dégradée.
4. Ajouter un scan secrets et un SCA avec seuil bloquant dans CI.

### P1 — avant premier marchand réel

1. Ajouter Origin/CSRF defense pour toutes les mutations cookie-authenticated.
2. Ajouter tests HTTP E2E pour headers, tailles de corps, webhook, cron et isolation inter-marchands.
3. Ajouter un helper SSRF-safe avant tout connecteur URL configurable.
4. Mettre en place rotation documentée des secrets, révocation de session et audit des changements d’administration.

### P2 — durcissement continu

1. Activer HSTS uniquement après confirmation HTTPS partout.
2. Réduire `unsafe-inline` avec nonce/hash CSP.
3. Ajouter SAST/CodeQL et un rapport SBOM signé.
4. Mesurer les faux positifs/négatifs du scoring fraude par cohorte, pays, canal et historique marchand.

## 6. Conclusion

Reflow possède une base de sécurité applicative sérieuse et plusieurs corrections importantes sont déjà intégrées. Le résultat actuel doit être qualifié **préproduction durcie**, pas production finale, tant que la dépendance XML transitive critique, le transfert bearer côté navigateur et la vérification post-déploiement du cron ne sont pas clôturés. Les tests fonctionnels sont verts ; ils ne remplacent pas une validation DAST, un run GitHub Actions réel, un scan de secrets et une vérification avec les secrets de production.
