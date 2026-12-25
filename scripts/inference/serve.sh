#!/usr/bin/env bash
# Run llama.cpp for this box, with the settings the probe measured.
#
#   ./scripts/inference/serve.sh              container, GPU if it fits
#   ./scripts/inference/serve.sh --cpu        container, CPU only
#   ./scripts/inference/serve.sh --native     run a local llama-server binary instead
#
# In the normal deployment this is not needed: the model is a compose service behind the ai profile.
# This script is for running it on its own while tuning, and it prints where it listens.
set -euo pipefail
cd "$(dirname "$0")/../.."

MODE="auto"
for arg in "$@"; do
  case "$arg" in
    --cpu) MODE="cpu" ;;
    --native) MODE="native" ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

[ -f .env ] && { set -a; . ./.env; set +a; }

MODEL="${MODEL_FILE:-./models/qwen3-4b-instruct-q4_k_m.gguf}"
THREADS="${INFERENCE_THREADS:-6}"
LAYERS="${INFERENCE_GPU_LAYERS:-0}"
CTX="${INFERENCE_CTX:-4096}"
PORT="${INFERENCE_LOCAL_PORT:-8080}"

if [ ! -f "$MODEL" ]; then
  echo "No model at $MODEL." >&2
  echo "Put the GGUF there, or set MODEL_FILE in .env. Qwen3 4B instruct, Q4_K_M, is about 2.6 GB." >&2
  exit 1
fi

if [ "$MODE" = "native" ]; then
  if ! command -v llama-server >/dev/null 2>&1; then
    echo "llama-server is not on PATH. Build llama.cpp, or use the container mode." >&2
    exit 1
  fi
  echo "llama-server on 127.0.0.1:${PORT}, ${THREADS} threads, ${LAYERS} GPU layers, ctx ${CTX}"
  exec llama-server -m "$MODEL" --host 127.0.0.1 --port "$PORT" --ctx-size "$CTX" --threads "$THREADS" --n-gpu-layers "$LAYERS" --parallel 2
fi

GPU_ARGS=()
if [ "$MODE" != "cpu" ] && docker info --format '{{json .Runtimes}}' 2>/dev/null | grep -q nvidia; then
  GPU_ARGS=(--gpus all)
  echo "Using the GPU (${LAYERS} layers offloaded)."
else
  echo "CPU only."
  LAYERS=0
fi

echo "llama.cpp on 127.0.0.1:${PORT}, ${THREADS} threads, ctx ${CTX}"
exec docker run --rm --name collabboard-inference-local \
  --memory "${INFERENCE_MEMORY:-6g}" --cpus "${INFERENCE_CPUS:-6}" \
  "${GPU_ARGS[@]}" \
  -p "127.0.0.1:${PORT}:8080" \
  -v "$(cd "$(dirname "$MODEL")" && pwd)":/models:ro \
  ghcr.io/ggml-org/llama.cpp:server \
  -m "/models/$(basename "$MODEL")" --host 0.0.0.0 --port 8080 \
  --ctx-size "$CTX" --threads "$THREADS" --n-gpu-layers "$LAYERS" --parallel 2
