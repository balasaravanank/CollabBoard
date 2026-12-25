#!/usr/bin/env bash
# What is running, and what each health endpoint actually says.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
set -a; . ./.env; set +a
BASE="${COLLABBOARD_BASE_PORT:-7400}"

echo "== containers =="
docker compose -f docker-compose.yml ps
echo
echo "== health =="
check() {
  local name="$1" url="$2"
  if curl -fsS --max-time 3 "$url" >/tmp/collabboard-health.$$ 2>/dev/null; then
    echo "  ok    ${name}  $(head -c 160 /tmp/collabboard-health.$$)"
  else
    echo "  down  ${name}  ${url}"
  fi
  rm -f /tmp/collabboard-health.$$
}
check room "http://127.0.0.1:$((BASE + 1))/health"
check board "http://127.0.0.1:$((BASE + 2))/health"
check auth "http://127.0.0.1:$((BASE + 6))/health"
check gateway "http://127.0.0.1:$((BASE + 4))/health"
check web "http://127.0.0.1:${BASE}/config.js"
echo
echo "Public: ${WEB_PUBLIC_URL:-not configured}"
