#!/usr/bin/env bash
# Start CollabBoard. Preflight first; if a port is taken, nothing starts.
#
#   ./scripts/up.sh              web, room, board, signaling, gateway, plus the model if it can run
#   ./scripts/up.sh --with-ai    include the model even if the preflight only warned about it
#   ./scripts/up.sh --no-ai      never start the model
#   ./scripts/up.sh --no-gpu     start the model without the GPU
#   ./scripts/up.sh --tunnel     also start cloudflared
#   ./scripts/up.sh --move-ports move the whole stack to the next free block, then start
set -euo pipefail
cd "$(dirname "$0")/.."

WITH_AI="auto"
WITH_GPU="auto"
WITH_TUNNEL="no"
MOVE=""

for arg in "$@"; do
  case "$arg" in
    --with-ai) WITH_AI="yes" ;;
    --no-ai) WITH_AI="no" ;;
    --no-gpu) WITH_GPU="no" ;;
    --tunnel) WITH_TUNNEL="yes" ;;
    --move-ports) MOVE="--apply" ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

if [ ! -f .env ]; then
  echo "No .env found. Copy .env.example to .env and fill in WEB_PUBLIC_URL and the two secrets." >&2
  exit 1
fi

echo "== preflight =="
if ! node scripts/preflight.mjs $MOVE; then
  echo "Preflight stopped the start. Nothing was changed." >&2
  exit 1
fi

# shellcheck disable=SC1091
set -a; . ./.env; set +a
BASE="${COLLABBOARD_BASE_PORT:-7400}"
export WEB_PORT="$BASE"
export ROOM_PORT="$((BASE + 1))"
export BOARD_PORT="$((BASE + 2))"
export SIGNALING_PORT="$((BASE + 3))"
export GATEWAY_PORT="$((BASE + 4))"
export INFERENCE_PORT="$((BASE + 5))"
export AUTH_PORT="$((BASE + 6))"
export SPEECH_PORT="$((BASE + 7))"

PROFILES=()
if [ -n "${SHARED_MODEL:-}" ]; then
  echo "Local uses ${LOCAL_MODEL:-the model} on ${SHARED_MODEL}."
  WITH_AI="no"
  PROFILES+=(--profile shared-model)
fi

# Docker would create a missing model file as a directory, and the container would restart forever.
if [ "$WITH_AI" = "auto" ] && [ ! -f "${MODEL_FILE:-./models/qwen3-4b-instruct-q4_k_m.gguf}" ]; then
  echo "No model file, so starting without Local. The keyed providers still work."
  WITH_AI="no"
fi

FILES=(-f docker-compose.yml)

if [ "$WITH_AI" != "no" ]; then
  if [ "$WITH_GPU" = "auto" ] && docker info --format '{{json .Runtimes}}' 2>/dev/null | grep -q nvidia; then
    FILES+=(-f docker-compose.gpu.yml)
    echo "GPU runtime found; the model gets the card, capped by INFERENCE_CPUS and INFERENCE_MEMORY."
  elif [ "$WITH_GPU" = "yes" ]; then
    FILES+=(-f docker-compose.gpu.yml)
  else
    echo "No NVIDIA runtime, so the model runs on CPU if it runs at all. The rest of the stack is unaffected."
  fi
  PROFILES+=(--profile ai)
fi

if [ "$WITH_TUNNEL" = "yes" ]; then
  if grep -q '^CLOUDFLARE_TUNNEL_TOKEN=.\+' .env; then
    PROFILES+=(--profile tunnel)
  else
    echo "Asked for the tunnel but CLOUDFLARE_TUNNEL_TOKEN is empty in .env. Starting without it." >&2
  fi
fi

echo "== starting =="
docker compose "${FILES[@]}" "${PROFILES[@]}" up -d --build --remove-orphans --wait

echo
echo "== containers =="
docker compose "${FILES[@]}" ps
echo
echo "Local addresses (127.0.0.1 only):"
echo "  web        http://127.0.0.1:${WEB_PORT}"
echo "  room       http://127.0.0.1:${ROOM_PORT}/health"
echo "  board      http://127.0.0.1:${BOARD_PORT}/health"
echo "  gateway    http://127.0.0.1:${GATEWAY_PORT}/health"
if [ "$WITH_TUNNEL" = "yes" ]; then
  echo
  echo "Public: ${WEB_PUBLIC_URL:-set WEB_PUBLIC_URL in .env}"
fi
echo
echo "If something looks wrong: ./scripts/doctor.sh"
