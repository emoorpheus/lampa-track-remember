#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_FILE="${ROOT_DIR}/track_remember.js"

HOST="${HOMELAB_HOST:-192.168.10.8}"
PORT="${HOMELAB_PORT:-1488}"
USER="${HOMELAB_USER:-root}"
KEY="${SSH_KEY:-$HOME/Documents/homelab keys/id_ed25519}"
REMOTE_DIR="${REMOTE_PLUGIN_DIR:-/opt/lampac/wwwroot/plugins}"

VERSION="$(sed -n "s/.*var VERSION = '\([^']*\)'.*/\1/p" "${PLUGIN_FILE}" | head -n 1)"
if [[ -z "${VERSION}" ]]; then
    echo "Failed to detect VERSION in ${PLUGIN_FILE}" >&2
    exit 1
fi

echo "==> Checking syntax and running unit tests (v${VERSION})..."
node -c "${PLUGIN_FILE}"
node --test "${ROOT_DIR}/tests/track_remember.test.js"

echo "==> Deploying track_remember.js v${VERSION} to ${USER}@${HOST}:${REMOTE_DIR}..."
scp -P "${PORT}" -i "${KEY}" "${PLUGIN_FILE}" "${USER}@${HOST}:${REMOTE_DIR}/track_remember.js"

echo "==> Updating version query in /opt/lampac/init.conf and current.conf..."
ssh -p "${PORT}" -i "${KEY}" "${USER}@${HOST}" \
    "sed -i -E 's/track_remember\.js(\?v=[0-9.]+)?/track_remember.js?v=${VERSION}/g' /opt/lampac/init.conf /opt/lampac/current.conf && grep -n 'track_remember' /opt/lampac/init.conf /opt/lampac/current.conf"

echo "==> Done! Deployed v${VERSION}."
