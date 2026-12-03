#!/usr/bin/env bash
set -euo pipefail

# Bootstrap an Ubuntu/Debian VPS for Auto-WhatsApp (Docker + Caddy HTTPS stack).
# Usage: sudo bash scripts/vps-bootstrap.sh

if [[ "${EUID}" -ne 0 ]]; then
  echo "[ERROR] Please run as root (e.g. sudo bash scripts/vps-bootstrap.sh)." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo "[INFO] Installing Docker Engine & Docker Compose plugin..."
apt-get update -y
apt-get install -y ca-certificates curl gnupg openssl ufw

install -m 0755 -d /etc/apt/keyrings
if [[ ! -f /etc/apt/keyrings/docker.asc ]]; then
  . /etc/os-release
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
fi

. /etc/os-release
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} \
  ${VERSION_CODENAME} stable" > /etc/apt/sources.list.d/docker.list

apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker

echo "[INFO] Configuring UFW firewall (SSH 22, HTTP 80, HTTPS 443 TCP/UDP)..."
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable
ufw status verbose

mkdir -p "${PROJECT_ROOT}/backups"

ENV_FILE="${PROJECT_ROOT}/.env"
ENV_TEMPLATE="${PROJECT_ROOT}/.env.prod.example"

if [[ ! -f "${ENV_FILE}" && -f "${ENV_TEMPLATE}" ]]; then
  echo "[INFO] Creating ${ENV_FILE} from .env.prod.example with CSPRNG secrets..."
  API_KEY="$(openssl rand -hex 32)"
  PG_PASS="$(openssl rand -hex 32)"
  REDIS_PASS="$(openssl rand -hex 32)"

  sed \
    -e "s|^AUTHENTICATION_API_KEY=.*|AUTHENTICATION_API_KEY=${API_KEY}|" \
    -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=${PG_PASS}|" \
    -e "s|^REDIS_PASSWORD=.*|REDIS_PASSWORD=${REDIS_PASS}|" \
    "${ENV_TEMPLATE}" > "${ENV_FILE}"
  chmod 600 "${ENV_FILE}"
  echo "[PASS] Created ${ENV_FILE}. IMPORTANT: Set API_DOMAIN, SERVER_URL, and CORS_ORIGIN to your domain before starting."
else
  echo "[INFO] ${ENV_FILE} already exists (or .env.prod.example not found); leaving untouched."
fi

echo ""
echo "[DONE] VPS bootstrap complete. Next steps:"
echo "  1. Point your DNS A/AAAA record for API_DOMAIN to this VPS IP."
echo "  2. Edit ${ENV_FILE} and set API_DOMAIN, SERVER_URL=https://<domain>, CORS_ORIGIN=https://<domain>."
echo "  3. Start production stack:"
echo "     cd ${PROJECT_ROOT}"
echo "     docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env up -d"
