#!/usr/bin/env bash
# Operação da UNI STORE na VPS (Docker Swarm + Traefik da stack `base`). Rode como root:
#
#   bash /opt/uni-store/deploy/unistore.sh implantar            # constrói a imagem do commit atual e sobe a stack
#   bash /opt/uni-store/deploy/unistore.sh atualizar            # git pull + implantar
#   bash /opt/uni-store/deploy/unistore.sh status               # serviços, saúde e últimos backups
#   bash /opt/uni-store/deploy/unistore.sh usuario <login> '<senha>' [Nome]   # cria usuário ou troca a senha
#   FORCAR=1 SUPABASE_DB_URL='...' bash .../unistore.sh migrar-banco          # copia o banco do Supabase
#   bash /opt/uni-store/deploy/unistore.sh migrar-arquivos https://<ref>.supabase.co
#   bash /opt/uni-store/deploy/unistore.sh contagens            # usuários, produtos e vendas
#   bash /opt/uni-store/deploy/unistore.sh backup               # um backup agora
#   bash /opt/uni-store/deploy/unistore.sh restaurar /opt/uni-store/backups/unistore-AAAA-MM-DD.dump
#   bash /opt/uni-store/deploy/unistore.sh logs                 # logs do app
#
# Só mexe no que é da stack `unistore` (serviços unistore_*, volumes unistore_*, secrets unistore_*).
set -euo pipefail
set +x

DIR="${UNISTORE_DIR:-/opt/uni-store}"
STACK=unistore
ENVF="$DIR/.env"

log() { printf '\033[36m[unistore %s]\033[0m %s\n' "$(date +%H:%M:%S)" "$*"; }
die() { printf '\033[31m[unistore] ERRO: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "rode como root"
cd "$DIR"
[ -f "$ENVF" ] || die "falta $ENVF (rode o instalar-vps.sh)"
DOMINIO=""; POSTGRES_PASSWORD=""; AUTH_SECRET=""
# shellcheck disable=SC1090
set -a; . "$ENVF"; set +a
[[ "$DOMINIO" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || die "DOMINIO inválido no .env: '$DOMINIO'"

container_de() { docker ps -q -f "label=com.docker.swarm.service.name=${STACK}_$1" -f status=running ${2:+-f "ancestor=$2"} | head -n 1 || true; }
psql_db() { docker exec -i "$(container_de db)" psql -X -U unistore -d unistore "$@"; }

esperar() { # esperar <serviço> [imagem]: rodando e saudável (se tiver healthcheck), até 5 min
  local fim=$((SECONDS + 300)) c saude
  while [ $SECONDS -lt $fim ]; do
    c="$(container_de "$1" "${2:-}")"
    if [ -n "$c" ]; then
      saude="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}sem{{end}}' "$c" 2>/dev/null || true)"
      [ "$saude" = healthy ] || [ "$saude" = sem ] && return 0
    fi
    sleep 3
  done
  docker service ps --no-trunc "${STACK}_$1" | head -n 5
  docker service logs --tail 40 "${STACK}_$1" 2>&1 | tail -n 40
  die "${STACK}_$1 não ficou de pé em 5 min"
}

esperar_db() {
  local fim=$((SECONDS + 180)) c
  while [ $SECONDS -lt $fim ]; do
    c="$(container_de db)"
    [ -n "$c" ] && docker exec "$c" pg_isready -q -U unistore -d unistore && sleep 3 \
      && docker exec "$c" pg_isready -q -U unistore -d unistore && return 0
    sleep 3
  done
  die "o banco não ficou pronto em 3 min"
}

imagem_atual() { echo "unistore:$(git -C "$DIR" rev-parse --short=12 HEAD)"; }

deploy_stack() { # deploy_stack <réplicas do web>
  IMAGEM="$(imagem_atual)" UNISTORE_HOST="$DOMINIO" UNISTORE_DIR="$DIR" APP_REPLICAS="$1" \
    docker stack deploy --detach=true --resolve-image never -c "$DIR/deploy/stack-unistore.yml" "$STACK" >/dev/null
}

implantar() {
  [ "$(docker info --format '{{.Swarm.LocalNodeState}}' 2>/dev/null)" = active ] || die "swarm inativo"
  docker network inspect traefik_public >/dev/null 2>&1 || die "sem a rede traefik_public (stack base)"
  [ -n "$POSTGRES_PASSWORD" ] && [ -n "$AUTH_SECRET" ] || die "POSTGRES_PASSWORD e AUTH_SECRET são obrigatórios no .env"

  # Secrets do Swarm, criados pela entrada padrão (nunca por argumento), só se ainda não existem.
  docker secret inspect unistore_postgres_senha >/dev/null 2>&1 \
    || { printf '%s' "$POSTGRES_PASSWORD" | docker secret create unistore_postgres_senha - >/dev/null; log "secret unistore_postgres_senha criado"; }
  docker secret inspect unistore_auth_secret >/dev/null 2>&1 \
    || { printf '%s' "$AUTH_SECRET" | docker secret create unistore_auth_secret - >/dev/null; log "secret unistore_auth_secret criado"; }

  install -d -m 0700 "$DIR/backups"
  local img; img="$(imagem_atual)"
  if docker image inspect "$img" >/dev/null 2>&1; then
    log "imagem $img já existe"
  else
    log "construindo $img (uns 3–5 minutos)"
    docker build -q -t "$img" "$DIR" >/dev/null || die "docker build falhou"
  fi

  log "subindo a stack $STACK em https://$DOMINIO"
  deploy_stack 1
  esperar db
  esperar web "$img"
  esperar backup
  # Mantém as 3 imagens mais recentes para voltar versão, apaga as mais antigas.
  docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E '^unistore:' | grep -vxF "$img" | tail -n +3 \
    | xargs -r docker image rm >/dev/null 2>&1 || true
  log "no ar: $img"
  fumaca
}

fumaca() { # pelo Traefik, como o navegador
  local codigo="" fim=$((SECONDS + 90))
  while [ $SECONDS -lt $fim ]; do
    codigo="$(curl -s --noproxy '*' -o /dev/null -w '%{http_code}' --resolve "$DOMINIO:443:127.0.0.1" -k --max-time 10 "https://$DOMINIO/api/health" || true)"
    [ "$codigo" = 200 ] && break
    sleep 5
  done
  if [ "$codigo" = 200 ]; then
    log "https://$DOMINIO/api/health -> $(curl -s --noproxy '*' --resolve "$DOMINIO:443:127.0.0.1" -k --max-time 10 "https://$DOMINIO/api/health")"
  else
    log "ATENÇÃO: https://$DOMINIO/api/health pelo Traefik respondeu '$codigo' (o DNS aponta para esta VPS?)"
  fi
}

migrar_banco() {
  : "${SUPABASE_DB_URL:?defina SUPABASE_DB_URL (connection string do Session pooler)}"
  local url="${SUPABASE_DB_URL%%\?*}" dump
  dump="$DIR/backups/supabase-$(date +%F-%H%M).sql"
  install -d -m 0700 "$DIR/backups"

  log "1/5 exportando o schema public do Supabase -> $dump"
  docker run --rm -e PGURL="$url" -v "$DIR/backups:/backups" postgres:17-alpine \
    sh -c 'pg_dump "$PGURL" --schema=public --no-owner --no-privileges -f /backups/'"$(basename "$dump")"
  chmod 600 "$dump"

  log "2/5 parando o app (o banco continua)"
  deploy_stack 0
  esperar_db
  while [ -n "$(container_de web)" ]; do sleep 2; done

  local tabelas
  tabelas="$(psql_db -tAc "select count(*) from information_schema.tables where table_schema='public'")"
  if [ "$tabelas" != 0 ]; then
    if [ "${FORCAR:-}" != 1 ]; then
      deploy_stack 1
      die "o banco local já tem $tabelas tabelas; rode com FORCAR=1 para APAGAR e reimportar (app religado)"
    fi
    log "   FORCAR=1: backup do banco local antes de apagar"
    backup_agora
    psql_db -v ON_ERROR_STOP=1 -qc "set client_min_messages = warning; drop schema public cascade; create schema public;"
  fi

  log "3/5 importando no PostgreSQL local"
  sed -e '/^CREATE SCHEMA public;/d' -e '/^COMMENT ON SCHEMA public/d' "$dump" \
    | psql_db -v ON_ERROR_STOP=1 -q >/dev/null

  log "4/5 histórico de migrações do Prisma"
  if [ "$(psql_db -tAc "select to_regclass('public._prisma_migrations') is not null")" = t ]; then
    psql_db -tAc 'select migration_name from "_prisma_migrations" where finished_at is not null order by 1'
  else
    log "   ATENÇÃO: o Supabase não tem _prisma_migrations; o app vai tentar recriar as tabelas e falhar."
    log "   Mande esta saída para ajustarmos (prisma migrate resolve)."
  fi

  log "5/5 religando o app (aplica migrações pendentes, se houver)"
  deploy_stack 1
  esperar web "$(imagem_atual)"
  contagens
}

migrar_arquivos() {
  local base="${1:?uso: unistore.sh migrar-arquivos https://<ref>.supabase.co}"
  local c; c="$(container_de web)"; [ -n "$c" ] || die "o app não está rodando"
  docker exec -i "$c" sh /app/deploy/com-segredos.sh npx tsx prisma/migrar-arquivos.ts "$base"
}

usuario() {
  [ $# -ge 2 ] || die "uso: unistore.sh usuario <login> '<senha>' [Nome]"
  local c; c="$(container_de web)"; [ -n "$c" ] || die "o app não está rodando"
  docker exec -i "$c" sh /app/deploy/com-segredos.sh npm run -s user:create -- "$@"
}

contagens() {
  psql_db -c 'select (select count(*) from "Usuario") usuarios, (select count(*) from "Produto") produtos, (select count(*) from "Venda") vendas;'
}

backup_agora() {
  local f; f="$DIR/backups/unistore-$(date +%F-%H%M%S).dump"
  install -d -m 0700 "$DIR/backups"
  docker exec "$(container_de db)" pg_dump -U unistore -d unistore -Fc > "$f.tmp" && mv "$f.tmp" "$f"
  [ -s "$f" ] || die "o backup saiu vazio: $f"
  chmod 600 "$f"
  log "backup: $f ($(du -h "$f" | cut -f1))"
}

restaurar() {
  local arq="${1:?uso: unistore.sh restaurar <arquivo .dump>}"
  [ -s "$arq" ] || die "arquivo não encontrado: $arq"
  read -r -p "Isto SUBSTITUI o banco da Unistore pelo conteúdo de $(basename "$arq"). Digite restaurar para seguir: " ok
  [ "$ok" = restaurar ] || die "cancelado"
  log "backup de segurança do estado atual"; backup_agora
  log "parando o app"; deploy_stack 0
  while [ -n "$(container_de web)" ]; do sleep 2; done
  log "restaurando"
  docker exec -i "$(container_de db)" pg_restore -U unistore -d unistore --no-owner --clean --if-exists --single-transaction < "$arq"
  log "religando o app"; deploy_stack 1
  esperar web "$(imagem_atual)"
  contagens
}

status() {
  docker stack services "$STACK"
  echo; docker stack ps "$STACK" --filter desired-state=running --format 'table {{.Name}}\t{{.CurrentState}}\t{{.Error}}'
  echo; echo "Últimos backups:"; ls -lht "$DIR/backups" 2>/dev/null | head -n 6
  echo; fumaca
}

cmd="${1:-}"; shift || true
case "$cmd" in
  implantar) implantar ;;
  atualizar)
    git -C "$DIR" fetch -q origin "$(git -C "$DIR" rev-parse --abbrev-ref HEAD)"
    git -C "$DIR" merge -q --ff-only FETCH_HEAD
    implantar ;;
  status) status ;;
  usuario) usuario "$@" ;;
  migrar-banco) migrar_banco ;;
  migrar-arquivos) migrar_arquivos "$@" ;;
  contagens) contagens ;;
  backup) backup_agora ;;
  restaurar) restaurar "$@" ;;
  logs) docker service logs --tail "${N:-100}" -f "${STACK}_web" ;;
  *) sed -n '2,16p' "$0"; exit 1 ;;
esac
