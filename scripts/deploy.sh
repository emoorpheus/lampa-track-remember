#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_FILE="${ROOT_DIR}/track_remember.js"

if [[ -f "${ROOT_DIR}/.env.deploy" ]]; then
    # shellcheck disable=SC1091
    source "${ROOT_DIR}/.env.deploy"
fi

HOST="${HOMELAB_HOST:-}"
PORT="${HOMELAB_PORT:-22}"
USER="${HOMELAB_USER:-deploy}"
KEY="${SSH_KEY:-$HOME/.ssh/id_ed25519}"
KEY="${KEY/#\~/$HOME}"
LAMPAC_DIR="${LAMPAC_DIR:-/opt/lampac}"
REMOTE_DIR="${REMOTE_PLUGIN_DIR:-${LAMPAC_DIR}/wwwroot/plugins}"
HEALTHCHECK_URL="${LAMPAC_HEALTHCHECK_URL:-}"

VERSION="$(sed -n "s/.*var VERSION = '\([^']*\)'.*/\1/p" "${PLUGIN_FILE}" | head -n 1)"
if [[ -z "${VERSION}" ]]; then
    echo "Failed to detect VERSION in ${PLUGIN_FILE}" >&2
    exit 1
fi

if [[ ! "${VERSION}" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]]; then
    echo "Invalid semantic VERSION detected: ${VERSION}" >&2
    exit 1
fi

echo "==> Checking syntax (v${VERSION})..."
node -c "${PLUGIN_FILE}"
if [[ "${SKIP_DEPLOY_TESTS:-0}" != "1" ]]; then
    echo "==> Running unit tests..."
    node --test "${ROOT_DIR}/tests/track_remember.test.js"
fi

update_local_conf() {
    local cfg="$1"
    if [[ -f "${cfg}" ]]; then
        cp -p "${cfg}" "${cfg}.bak"
        sed -E "s/track_remember\.js(\?v=[0-9A-Za-z.-]+)?/track_remember.js?v=${VERSION}/g" "${cfg}.bak" > "${cfg}.tmp"
        cat "${cfg}.tmp" > "${cfg}"
        rm -f "${cfg}.tmp"
        grep -n 'track_remember' "${cfg}" || true
    fi
}

if [[ -z "${HOST}" && -d "${REMOTE_DIR}" ]]; then
    echo "==> Deploying track_remember.js v${VERSION} locally to ${REMOTE_DIR}..."
    if [[ -f "${REMOTE_DIR}/track_remember.js" ]]; then
        cp -p "${REMOTE_DIR}/track_remember.js" "${REMOTE_DIR}/track_remember.js.bak"
    fi
    install -m 0644 "${PLUGIN_FILE}" "${REMOTE_DIR}/track_remember.js.tmp"
    mv -f "${REMOTE_DIR}/track_remember.js.tmp" "${REMOTE_DIR}/track_remember.js"

    echo "==> Updating version query in ${LAMPAC_DIR} configs..."
    update_local_conf "${LAMPAC_DIR}/init.conf"
    update_local_conf "${LAMPAC_DIR}/current.conf"
elif [[ -n "${HOST}" ]]; then
    echo "==> Deploying track_remember.js v${VERSION} to ${USER}@${HOST}:${REMOTE_DIR}..."
    scp -P "${PORT}" -i "${KEY}" "${PLUGIN_FILE}" "${USER}@${HOST}:${REMOTE_DIR}/track_remember.js.tmp"

    Q_REMOTE_DIR="$(printf '%q' "${REMOTE_DIR}")"
    Q_LAMPAC_DIR="$(printf '%q' "${LAMPAC_DIR}")"
    Q_VERSION="$(printf '%q' "${VERSION}")"

    ssh -p "${PORT}" -i "${KEY}" "${USER}@${HOST}" "set -euo pipefail
        if [[ -f ${Q_REMOTE_DIR}/track_remember.js ]]; then
            cp -p ${Q_REMOTE_DIR}/track_remember.js ${Q_REMOTE_DIR}/track_remember.js.bak
        fi
        chmod 0644 ${Q_REMOTE_DIR}/track_remember.js.tmp
        mv -f ${Q_REMOTE_DIR}/track_remember.js.tmp ${Q_REMOTE_DIR}/track_remember.js
        for cfg in ${Q_LAMPAC_DIR}/init.conf ${Q_LAMPAC_DIR}/current.conf; do
            if [[ -f \"\$cfg\" ]]; then
                cp -p \"\$cfg\" \"\${cfg}.bak\"
                sed -E 's/track_remember\\.js(\\?v=[0-9A-Za-z.-]+)?/track_remember.js?v='${Q_VERSION}'/g' \"\${cfg}.bak\" > \"\${cfg}.tmp\"
                cat \"\${cfg}.tmp\" > \"\$cfg\"
                rm -f \"\${cfg}.tmp\"
                grep -n 'track_remember' \"\$cfg\" || true
            fi
        done"
else
    echo "HOMELAB_HOST is not set and local directory ${REMOTE_DIR} was not found." >&2
    echo "Copy .env.example to .env.deploy or export HOMELAB_HOST before running deploy.sh." >&2
    exit 1
fi

if [[ -n "${HEALTHCHECK_URL}" ]]; then
    echo "==> Running HTTP healthcheck: ${HEALTHCHECK_URL}"
    curl -fsSI "${HEALTHCHECK_URL}" >/dev/null
fi

echo "==> Done! Deployed v${VERSION}."
