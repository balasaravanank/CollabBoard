#!/usr/bin/env bash
# Follow our logs. One service, or all of them.
#   ./scripts/logs.sh            everything
#   ./scripts/logs.sh room       one service
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
set -a; . ./.env; set +a
if [ $# -gt 0 ]; then
  exec docker compose -f docker-compose.yml logs -f --tail=200 "$@"
fi
exec docker compose -f docker-compose.yml logs -f --tail=100
