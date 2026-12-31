#!/usr/bin/env bash
# Instala ou atualiza a UNI STORE numa VPS com Traefik em Docker Swarm.
#   DOMINIO=loja.exemplo.com bash deploy/vps/implantar.sh   (DOMINIO só na primeira vez)
# Depois, para trocar de domínio: mude DOMINIO no .env e rode de novo.
set -euo pipefail
cd "$(dirname "$0")/../.."
export DIR="$PWD"

docker network inspect traefik_public >/dev/null 2>&1 || { echo "Não achei a rede traefik_public; nada foi alterado."; exit 1; }

if [ ! -f .env ]; then
  : "${DOMINIO:?Defina DOMINIO na primeira instalação}"
  ( umask 077
    senha="$(openssl rand -hex 24)"
    cat > .env <<FIM
DOMINIO="$DOMINIO"
POSTGRES_PASSWORD="$senha"
AUTH_SECRET="$(openssl rand -hex 32)"
DATABASE_URL="postgresql://unistore:$senha@unistore_banco:5432/unistore"
DIRECT_URL="postgresql://unistore:$senha@unistore_banco:5432/unistore"
ADMIN_EMAIL=""
ADMIN_PASSWORD=""
FIM
  )
  echo ".env criado com senhas aleatórias"
fi
chmod 600 .env
mkdir -p backups && chmod 700 backups

DOMINIO="$(. ./.env; printf %s "$DOMINIO")"
IMAGEM="unistore:$(git rev-parse --short=12 HEAD)"
export DOMINIO IMAGEM

docker build -q -t "$IMAGEM" .
docker stack deploy --resolve-image never --detach=true -c deploy/vps/stack.yml unistore

echo "Aguardando o app responder"
for _ in $(seq 1 60); do
  c="$(docker ps -q -f name=unistore_loja. -f health=healthy -f ancestor="$IMAGEM" | head -1)"
  if [ -n "$c" ]; then echo "Pronto: https://$DOMINIO"; exit 0; fi
  sleep 5
done
echo "O app não respondeu a tempo. Veja: docker service logs unistore_loja"
exit 1
