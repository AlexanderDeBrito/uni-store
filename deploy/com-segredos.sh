#!/bin/sh
# Roda DENTRO do container do app (stack Swarm): monta as variáveis a partir dos Docker secrets e executa
# o comando recebido. Ex.: sh /app/deploy/com-segredos.sh npm run user:create -- brito 'senha' Brito
set -e
S=/run/secrets
if [ -f "$S/postgres_senha" ]; then
  DATABASE_URL="postgresql://unistore:$(cat "$S/postgres_senha")@${UNISTORE_DB_HOST:-unistore_db}:5432/unistore"
  export DATABASE_URL DIRECT_URL="$DATABASE_URL"
fi
if [ -f "$S/auth_secret" ]; then
  AUTH_SECRET="$(cat "$S/auth_secret")"
  export AUTH_SECRET
fi
exec "$@"
