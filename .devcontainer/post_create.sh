#!/usr/bin/env bash
# Runs once after the devcontainer is created (see postCreateCommand).
# Expects PI_VERSION, PI_LOCAL_MODELS_VERSION and LOCAL_LLM_URL from containerEnv.

set -euo pipefail

echo "=== Installing Linux packages ==="
sudo apt-get update
# bash, git and ca-certificates already ship in the devcontainers/javascript-node image;
# only ripgrep and fd-find are missing.
sudo apt-get install -y --no-install-recommends fd-find ripgrep
sudo apt-get clean

echo "=== Starting Pi Setup ==="
# The pi-agent volume is mounted root-owned; give it to the current user so Pi can write to it.
sudo mkdir -p "${HOME}/.pi/agent"
sudo chown -R "$(id -u):$(id -g)" "${HOME}/.pi"
# --ignore-scripts skips package install scripts, as the Pi containerization docs do.
npm install -g --ignore-scripts @earendil-works/pi-coding-agent@"${PI_VERSION}"
pi install npm:pi-local-models@"${PI_LOCAL_MODELS_VERSION}"

echo "=== Setting up local model config ==="
PI_DIR="${HOME}/.pi"
# $LOCAL_LLM_URL is written literally and expanded by the extension at runtime.
cat <<'EOF_CONFIG' > "${PI_DIR}/agent/local-models.json"
{
    "url": "$LOCAL_LLM_URL"
}
EOF_CONFIG

echo "=== Pi Setup Done ==="
