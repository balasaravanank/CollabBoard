#!/usr/bin/env bash
# Inspect the box and report what is wrong, in sentences.
#   ./scripts/doctor.sh          human output
#   ./scripts/doctor.sh --json   machine output
set -euo pipefail
cd "$(dirname "$0")/.."
exec node scripts/doctor.mjs "$@"
