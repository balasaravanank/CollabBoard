#!/usr/bin/env bash
# Stop our containers only. Their data stays, their network stays, nothing else on this box is touched.
#
#   ./scripts/down.sh            stop the stack, keep data
#   ./scripts/down.sh --wipe     also delete our volume (this deletes boards, threads and stored keys)
set -euo pipefail
cd "$(dirname "$0")/.."

WIPE="no"
for arg in "$@"; do
  case "$arg" in
    --wipe) WIPE="yes" ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

# shellcheck disable=SC1091
set -a; . ./.env; set +a
PROJECT="${COLLABBOARD_PROJECT:-collabboard}"

if [ "$WIPE" = "yes" ]; then
  echo "This deletes the ${PROJECT} volume: boards, threads and stored provider keys. Nothing else."
  read -r -p "Type the project name to confirm: " answer
  if [ "$answer" != "$PROJECT" ]; then
    echo "Not wiping."
    exit 1
  fi
  docker compose -f docker-compose.yml --profile ai --profile shared-model --profile tunnel down --volumes --remove-orphans
  echo "Stopped and removed ${PROJECT} containers, network and volume."
else
  docker compose -f docker-compose.yml --profile ai --profile shared-model --profile tunnel down --remove-orphans
  echo "Stopped ${PROJECT}. Data kept in the ${PROJECT}_room-data volume."
fi
