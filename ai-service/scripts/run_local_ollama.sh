#!/bin/bash
# ── Run the local Ollama preprocessing service ───────────────────────────────
# Prerequisites:
#   pip install fastapi uvicorn pydicom Pillow numpy requests
#   Ollama running: ollama serve
#   Model pulled:   ollama pull medgemma:4b
#
# Backend/.env must have:
#   MEDGEMMA_SERVICE_URL=http://localhost:5002
#   OLLAMA_URL=   (leave empty — this service calls Ollama directly)

set -e

cd "$(dirname "$0")/.."

# Load .env if present
if [ -f .env ]; then
  set -a; source .env; set +a
fi

export OLLAMA_URL="${OLLAMA_URL:-http://localhost:11434}"
export OLLAMA_MODEL="${OLLAMA_MODEL:-medgemma:4b}"

echo "Starting CureSense Ollama local service..."
echo "  Preprocessing: this machine (CPU)"
echo "  Model inference: Ollama -> $OLLAMA_MODEL"
echo "  Listening on: http://localhost:5002"
echo ""

uvicorn api.ollama_local_app:app --host 0.0.0.0 --port 5002 --reload
