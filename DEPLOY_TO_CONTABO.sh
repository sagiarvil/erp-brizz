#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${SCRIPT_DIR}/erp-brizz"
SSH_TARGET="${CONTABO_SSH_TARGET:-contabo-vps}"
REMOTE_DIR="${CONTABO_APP_DIR:-/home/erpbrizz/app}"
SERVICE_NAME="${CONTABO_SERVICE:-erp-brizz}"

echo "[1/3] Running syntax & unit checks..."
npm --prefix "${APP_DIR}" run check
npm --prefix "${APP_DIR}" run test:local

echo "[2/3] Syncing erp-brizz/ to ${SSH_TARGET}:${REMOTE_DIR%/}/ ..."
rsync -rltDz --no-perms --no-owner --no-group --omit-dir-times --delete \
  --exclude=.git/ \
  --exclude=.github/ \
  --exclude=node_modules/ \
  --exclude=data/ \
  --exclude=backups/ \
  --exclude='*.sqlite*' \
  --exclude='*.hhbak' \
  --exclude='GIRIS_BILGILERI*.txt' \
  --exclude='*.local.txt' \
  --exclude='.env*' \
  --exclude=DEPLOY_TO_CONTABO.sh \
  --exclude=.DS_Store \
  "${APP_DIR}/" "${SSH_TARGET}:${REMOTE_DIR%/}/"

echo "[3/3] Restarting ${SERVICE_NAME} and checking health..."
ssh "${SSH_TARGET}" "
  set -e
  if [ \"\$(id -u)\" -eq 0 ]; then
    /bin/systemctl restart '${SERVICE_NAME}'
    sleep 2
    /bin/systemctl is-active --quiet '${SERVICE_NAME}'
  else
    sudo /bin/systemctl restart '${SERVICE_NAME}'
    sleep 2
    sudo /bin/systemctl is-active --quiet '${SERVICE_NAME}'
  fi
  curl -fsS http://127.0.0.1:8787/api/health
  echo ''
"

if [ -n "${APP_HEALTH_URL:-}" ]; then
  curl -fsS "${APP_HEALTH_URL}"
  echo ""
fi
