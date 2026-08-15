#!/usr/bin/env bash
set -euo pipefail

if [[ ! -f .env ]]; then
  echo '{"skipped":true,"reason":".env absent"}'
  exit 0
fi

set -a
source ./.env
set +a
exec node scripts/functional-load.mjs
