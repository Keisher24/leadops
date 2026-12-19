#!/usr/bin/env bash
# Runs a repo-local PostgreSQL without Docker (data in .local/pgdata, never committed).
# Usage: pnpm db:local [start|stop|status]   (default: start)
# Requires PostgreSQL 16+ binaries on PATH or PG_BIN (e.g. Homebrew postgresql@18).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/.local/pgdata"
LOG="$ROOT/.local/postgres.log"
PORT="${PGPORT:-5432}"
DB_USER="leadops"
DB_PASS="leadops"

if [[ -z "${PG_BIN:-}" ]]; then
  for candidate in /opt/homebrew/opt/postgresql@18/bin /usr/local/opt/postgresql@18/bin /usr/lib/postgresql/18/bin; do
    [[ -x "$candidate/pg_ctl" ]] && PG_BIN="$candidate" && break
  done
fi
if [[ -n "${PG_BIN:-}" ]]; then PATH="$PG_BIN:$PATH"; fi
command -v pg_ctl >/dev/null || { echo "pg_ctl not found. Install PostgreSQL 18 or use: docker compose up -d db" >&2; exit 1; }

cmd="${1:-start}"
case "$cmd" in
  start)
    mkdir -p "$ROOT/.local"
    if [[ ! -f "$DATA/PG_VERSION" ]]; then
      echo "initializing $DATA"
      pwfile="$(mktemp)"; echo "$DB_PASS" > "$pwfile"
      initdb -D "$DATA" -U "$DB_USER" --pwfile="$pwfile" --auth=scram-sha-256 --encoding=UTF8 --locale=C >/dev/null
      rm -f "$pwfile"
    fi
    if pg_ctl -D "$DATA" status >/dev/null 2>&1; then
      echo "postgres already running on port $PORT"
    else
      pg_ctl -D "$DATA" -l "$LOG" -o "-p $PORT -k /tmp -c listen_addresses=localhost" -w start >/dev/null
      echo "postgres started on localhost:$PORT (log: .local/postgres.log)"
    fi
    for db in leadops leadops_test; do
      PGPASSWORD="$DB_PASS" psql -h localhost -p "$PORT" -U "$DB_USER" -d postgres -tAc \
        "select 1 from pg_database where datname = '$db'" | grep -q 1 \
        || PGPASSWORD="$DB_PASS" createdb -h localhost -p "$PORT" -U "$DB_USER" "$db"
    done
    echo "DATABASE_URL=postgres://$DB_USER:$DB_PASS@localhost:$PORT/leadops"
    ;;
  stop) pg_ctl -D "$DATA" -m fast stop ;;
  status) pg_ctl -D "$DATA" status ;;
  *) echo "usage: $0 [start|stop|status]" >&2; exit 2 ;;
esac
