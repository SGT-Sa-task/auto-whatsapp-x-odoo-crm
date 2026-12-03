#!/usr/bin/env bash
set -euo pipefail

# Restore PostgreSQL database (and optional Evolution instances volume) from backup.
# Usage: bash scripts/restore.sh <pg_backup.sql.gz> [instances_backup.tar.gz] [--env-file .env]

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${PROJECT_ROOT}/.env"
PG_BACKUP_FILE=""
INSTANCES_BACKUP_FILE=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      ENV_FILE="$2"
      shift 2
      ;;
    *)
      if [[ -z "${PG_BACKUP_FILE}" ]]; then
        PG_BACKUP_FILE="$1"
      elif [[ -z "${INSTANCES_BACKUP_FILE}" ]]; then
        INSTANCES_BACKUP_FILE="$1"
      else
        echo "Unexpected argument: $1" >&2
        exit 1
      fi
      shift
      ;;
  esac
done

if [[ -z "${PG_BACKUP_FILE}" || ! -f "${PG_BACKUP_FILE}" ]]; then
  echo "Usage: bash scripts/restore.sh <pg_backup.sql.gz> [instances_backup.tar.gz] [--env-file .env]" >&2
  exit 1
fi

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "[ERROR] Env file not found: ${ENV_FILE}" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

PG_USER="${POSTGRES_USER:-evolution}"
PG_DB="${POSTGRES_DB:-evolution}"

COMPOSE_CMD=(docker compose --project-directory "${PROJECT_ROOT}" -f "${PROJECT_ROOT}/docker-compose.yml" --env-file "${ENV_FILE}")

echo "[INFO] Stopping evolution-api before restore..."
"${COMPOSE_CMD[@]}" stop evolution-api || true

echo "[INFO] Ensuring postgres is running and healthy..."
"${COMPOSE_CMD[@]}" up -d postgres
for _ in $(seq 1 30); do
  if "${COMPOSE_CMD[@]}" exec -T postgres pg_isready -U "${PG_USER}" -d "${PG_DB}" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

echo "[INFO] Restoring PostgreSQL database '${PG_DB}' from ${PG_BACKUP_FILE}..."
gunzip -c "${PG_BACKUP_FILE}" | "${COMPOSE_CMD[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U "${PG_USER}" -d "${PG_DB}"

if [[ -n "${INSTANCES_BACKUP_FILE}" ]]; then
  if [[ ! -f "${INSTANCES_BACKUP_FILE}" ]]; then
    echo "[ERROR] Instances backup file not found: ${INSTANCES_BACKUP_FILE}" >&2
    exit 1
  fi
  EVO_CONTAINER_ID="$("${COMPOSE_CMD[@]}" ps -q evolution-api)"
  if [[ -z "${EVO_CONTAINER_ID}" ]]; then
    "${COMPOSE_CMD[@]}" create evolution-api >/dev/null
    EVO_CONTAINER_ID="$("${COMPOSE_CMD[@]}" ps -q evolution-api)"
  fi
  INSTANCES_VOL="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/evolution/instances"}}{{.Name}}{{end}}{{end}}' "${EVO_CONTAINER_ID}")"
  if [[ -z "${INSTANCES_VOL}" ]]; then
    echo "[ERROR] Could not resolve evolution_instances volume name." >&2
    exit 1
  fi
  echo "[INFO] Restoring instances volume '${INSTANCES_VOL}' from ${INSTANCES_BACKUP_FILE}..."
  BACKUP_ABS_DIR="$(cd "$(dirname "${INSTANCES_BACKUP_FILE}")" && pwd)"
  BACKUP_BASENAME="$(basename "${INSTANCES_BACKUP_FILE}")"
  docker run --rm \
    -v "${INSTANCES_VOL}:/target" \
    -v "${BACKUP_ABS_DIR}:/backup:ro" \
    alpine:3.20 sh -c "rm -rf /target/* && tar -xzf /backup/${BACKUP_BASENAME} -C /target"
fi

echo "[INFO] Starting evolution-api..."
"${COMPOSE_CMD[@]}" up -d evolution-api
echo "[PASS] Restore complete."
