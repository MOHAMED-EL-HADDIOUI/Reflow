# Preuve d’audit des dépendances

Date de vérification : 15 août 2026.

Commandes exécutées depuis la racine du projet :

```bash
pnpm install --lockfile-only
pnpm why fast-xml-parser --recursive
pnpm audit --prod --json
pnpm check
pnpm test
pnpm build
```

Résultat de résolution : `@aws-sdk/client-s3` et `@aws-sdk/s3-request-presigner` sont alignés sur `3.1111.0`. Le chemin AWS ne conserve plus `fast-xml-parser@5.2.5`; `pnpm why fast-xml-parser --recursive` ne laisse que `fast-xml-parser@5.10.1`.

Résultat de sécurité : `pnpm audit --prod --json` retourne `info=0`, `low=0`, `moderate=0`, `high=0`, `critical=0`.

Résultat fonctionnel du cycle : `pnpm check` passe, la suite Vitest passe avec 50 tests réussis et 1 ignoré, et le build de production passe. Cette preuve doit être régénérée à chaque mise à jour du lockfile et bloquer les pull requests si une vulnérabilité `high` ou `critical` réapparaît.
