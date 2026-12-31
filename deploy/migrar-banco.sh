#!/usr/bin/env bash
# Copia os dados do Supabase para o PostgreSQL da VPS.
#
#   SUPABASE_DB_URL='postgresql://postgres:SENHA@db.<ref>.supabase.co:5432/postgres' \
#     ./deploy/migrar-banco.sh
#
# Use a connection string "Direct connection" (porta 5432) ou "Session pooler"
# do Supabase. O projeto precisa estar ATIVO (despausado) na hora.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${SUPABASE_DB_URL:?Defina SUPABASE_DB_URL (connection string do Supabase)}"
PGURL="${SUPABASE_DB_URL%%\?*}"   # tira ?pgbouncer=true etc.
DUMP="backups/supabase-$(date +%F-%H%M).sql"
mkdir -p backups

echo "1/4 Exportando o schema public do Supabase -> $DUMP"
docker run --rm -v "$PWD/backups:/backups" postgres:17-alpine \
  pg_dump "$PGURL" --schema=public --no-owner --no-privileges -f "/backups/$(basename "$DUMP")"

echo "2/4 Parando o app e subindo só o banco local"
docker compose stop app >/dev/null 2>&1 || true
docker compose up -d db
until docker compose exec -T db pg_isready -U unistore -d unistore >/dev/null 2>&1; do sleep 1; done

TABELAS=$(docker compose exec -T db psql -U unistore -d unistore -tAc \
  "select count(*) from information_schema.tables where table_schema='public'")
if [ "$TABELAS" != "0" ]; then
  if [ "${FORCAR:-}" != "1" ]; then
    echo "O banco local já tem $TABELAS tabelas. Rode com FORCAR=1 para APAGAR e reimportar."
    exit 1
  fi
  echo "   FORCAR=1: apagando o schema public local"
  docker compose exec -T db psql -U unistore -d unistore -v ON_ERROR_STOP=1 \
    -c "drop schema public cascade; create schema public;"
fi

echo "3/4 Importando no PostgreSQL local"
# O dump já cria o schema public; o "create schema" duplicado é ignorado.
sed -e '/^CREATE SCHEMA public;/d' -e '/^COMMENT ON SCHEMA public/d' "$DUMP" \
  | docker compose exec -T db psql -U unistore -d unistore -v ON_ERROR_STOP=1 -q

echo "4/4 Subindo o app (aplica migrações pendentes, se houver)"
docker compose up -d --build app caddy backup

echo
echo "Pronto. Confira as contagens:"
docker compose exec -T db psql -U unistore -d unistore -c \
  'select (select count(*) from "Usuario") usuarios, (select count(*) from "Produto") produtos, (select count(*) from "Venda") vendas;'
