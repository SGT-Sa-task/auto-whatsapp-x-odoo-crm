#!/usr/bin/env bash
set -euo pipefail

# Backup PostgreSQL database and Evolution API instances volume.
# Usage: bash scripts/backup.sh [--env-file .env]

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${PROJECT_ROOT}/.env"
BACKUP_DIR="${PROJECT_ROOT}/backups"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      ENV_FILE="$2"
      shift 2
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "[ERROR] Env file not found: ${ENV_FILE}" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

mkdir -p "${BACKUP_DIR}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
PG_USER="${POSTGRES_USER:-evolution}"
PG_DB="${POSTGRES_DB:-evolution}"

PG_BACKUP_FILE="${BACKUP_DIR}/pg_${PG_DB}_${TIMESTAMP}.sql.gz"
INSTANCES_BACKUP_FILE="${BACKUP_DIR}/instances_${TIMESTAMP}.tar.gz"

echo "[INFO] Backing up PostgreSQL (${PG_DB}) to ${PG_BACKUP_FILE}..."
docker compose --project-directory "${PROJECT_ROOT}" -f "${PROJECT_ROOT}/docker-compose.yml" --env-file "${ENV_FILE}" \
  exec -T postgres pg_dump -U "${PG_USER}" -d "${PG_DB}" --clean --if-exists | gzip -c > "${PG_BACKUP_FILE}"

if [[ ! -s "${PG_BACKUP_FILE}" ]]; then
  echo "[ERROR] PostgreSQL backup file is empty: ${PG_BACKUP_FILE}" >&2
  exit 1
fi

EVO_CONTAINER_ID="$(docker compose --project-directory "${PROJECT_ROOT}" -f "${PROJECT_ROOT}/docker-compose.yml" --env-file "${ENV_FILE}" ps -q evolution-api)"
if [[ -n "${EVO_CONTAINER_ID}" ]]; then
  INSTANCES_VOL="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/evolution/instances"}}{{.Name}}{{end}}{{end}}' "${EVO_CONTAINER_ID}")"
  if [[ -n "${INSTANCES_VOL}" ]]; then
    echo "[INFO] Backing up volume '${INSTANCES_VOL}' to ${INSTANCES_BACKUP_FILE}..."
    docker run --rm \
      -v "${INSTANCES_VOL}:/source:ro" \
      -v "${BACKUP_DIR}:/backup" \
      alpine:3.20 tar -czf "/backup/$(basename "${INSTANCES_BACKUP_FILE}")" -C /source .
  fi
fi

if [[ "${RETENTION_DAYS}" =~ ^[0-9]+$ ]] && [[ "${RETENTION_DAYS}" -gt 0 ]]; then
  find "${BACKUP_DIR}" -type f \( -name "pg_*.sql.gz" -o -name "instances_*.tar.gz" \) -mtime "+${RETENTION_DAYS}" -delete || true
fi

echo "[PASS] Backup complete:"
ls -lh "${PG_BACKUP_FILE}"
[[ -f "${INSTANCES_BACKUP_FILE}" ]] && ls -lh "${INSTANCES_BACKUP_FILE}" || true
