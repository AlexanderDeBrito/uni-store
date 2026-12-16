#!/usr/bin/env bash
# UNI STORE: instalação completa na VPS num comando só (rode como root, no Terminal da Hostinger):
#
#   curl -fsSL https://raw.githubusercontent.com/alexanderdebrito/uni-store/rk/charming-ptolemy-ztxvkn/deploy/tudo.sh | USUARIO_SENHA='...' bash
#
# Faz, em ordem: instala/atualiza a stack -> copia banco e artes do Supabase (só na primeira vez) ->
# cria/atualiza o usuário -> backup -> valida tudo pelo endereço público e mostra um resumo.
# Pede a connection string do Supabase (Session pooler) no terminal, sem eco: ela não fica em arquivo nem histórico.
#
# Variáveis: DOMINIO (padrão unistore.britechsolucoes.com), USUARIO (brito), USUARIO_NOME (Brito),
#   USUARIO_SENHA (obrigatória), SUPABASE_REF, BRANCH, REMIGRAR=1 (copia o Supabase de novo, APAGANDO o banco local),
#   ACESSO_LOCAL=1 (valida falando direto com o Traefik desta máquina, sem depender do DNS).
set -euo pipefail
set +x

# Tudo dentro de main(), chamada na última linha: com "curl | bash" o bash lê o script pela entrada padrão, e um
# comando que leia a entrada (docker exec -i, apt) engoliria o resto do script. Assim ele é lido inteiro antes.
main() {

BRANCH="${BRANCH:-rk/charming-ptolemy-ztxvkn}"
DIR=/opt/uni-store
DOMINIO="${DOMINIO:-unistore.britechsolucoes.com}"
USUARIO="${USUARIO:-brito}"
USUARIO_NOME="${USUARIO_NOME:-Brito}"
SUPABASE_REF="${SUPABASE_REF:-ecvxdnsrxrhjwbppokyn}"
SUPABASE_URL="${SUPABASE_URL:-https://$SUPABASE_REF.supabase.co}"
MARCA="$DIR/.migrado-do-supabase"
RAW="https://raw.githubusercontent.com/alexanderdebrito/uni-store/$BRANCH"
CONTAR='select (select count(*) from "Usuario"), (select count(*) from "Produto"), (select count(*) from "Venda")'

titulo() { printf '\n\033[1;36m===== %s =====\033[0m\n' "$*"; }
die() { printf '\033[31mERRO: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "rode como root"
[ -n "${USUARIO_SENHA:-}" ] || die "defina USUARIO_SENHA (senha do usuário $USUARIO)"
U="$DIR/deploy/unistore.sh"

# Se o domínio já está no .env de uma instalação anterior, ele manda.
if [ -f "$DIR/.env" ]; then
  d="$(sed -n 's/^DOMINIO="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' "$DIR/.env")"; [ -n "$d" ] && DOMINIO="$d"
fi

titulo "1/6 Instalação (stack unistore atrás do Traefik, em https://$DOMINIO)"
curl -fsSL "$RAW/deploy/instalar-vps.sh" | DOMINIO="$DOMINIO" BRANCH="$BRANCH" bash

SUPA_U=""; SUPA_P=""; SUPA_V=""
if [ ! -f "$MARCA" ] || [ "${REMIGRAR:-}" = 1 ]; then
  titulo "2/6 Dados do Supabase"
  echo "Cole a connection string do Supabase (Connect -> Session pooler), com a senha no lugar de [YOUR-PASSWORD]."
  read -r -s -p "Connection string (não aparece na tela): " SUPABASE_DB_URL < /dev/tty; echo
  [ -n "$SUPABASE_DB_URL" ] || die "connection string vazia"
  SUPABASE_DB_URL="${SUPABASE_DB_URL%%\?*}"
  docker pull -q postgres:17-alpine >/dev/null
  erro_supa="$(mktemp)"
  origem="$(docker run --rm -e PGURL="$SUPABASE_DB_URL" -e Q="$CONTAR" postgres:17-alpine \
    sh -c 'psql "$PGURL" -X -tA -F " " -c "$Q"' 2>"$erro_supa")" \
    || die "não conectou no Supabase. O projeto está despausado? A senha está certa? Detalhe: $(tail -n 2 "$erro_supa")"
  rm -f "$erro_supa"
  read -r SUPA_U SUPA_P SUPA_V <<<"$origem"
  echo "Supabase: $SUPA_U usuários, $SUPA_P produtos, $SUPA_V vendas"

  FORCAR=1 SUPABASE_DB_URL="$SUPABASE_DB_URL" bash "$U" migrar-banco
  unset SUPABASE_DB_URL

  titulo "3/6 Artes (bucket do Supabase -> disco da VPS)"
  bash "$U" migrar-arquivos "$SUPABASE_URL" || echo "ATENÇÃO: algumas artes falharam (acima); pode rodar de novo: bash $U migrar-arquivos $SUPABASE_URL"
  date -u +%FT%TZ > "$MARCA"
else
  titulo "2-3/6 Banco e artes já migrados em $(cat "$MARCA") (REMIGRAR=1 refaz, apagando o banco local)"
fi

titulo "4/6 Usuário $USUARIO"
bash "$U" usuario "$USUARIO" "$USUARIO_SENHA" "$USUARIO_NOME"

titulo "5/6 Backup"
bash "$U" backup

titulo "6/6 Validação pelo endereço público"
B="https://$DOMINIO"; J="$(mktemp)"; trap 'rm -f "$J"' EXIT
if [ "${ACESSO_LOCAL:-}" = 1 ]; then
  curl() { command curl --noproxy '*' --resolve "$DOMINIO:443:127.0.0.1" "$@"; }
fi
falhas=()
checar() { if eval "$2"; then echo "  OK    $1"; else echo "  FALHA $1"; falhas+=("$1"); fi; }

saude=""; fim=$((SECONDS + 120))
while [ $SECONDS -lt $fim ]; do
  saude="$(curl -sk --max-time 20 "$B/api/health" || true)"
  [ "$saude" = '{"db":"ok"}' ] && break
  sleep 5
done
checar "$B/api/health -> $(head -c 120 <<<"$saude")" '[ "$saude" = "{\"db\":\"ok\"}" ]'

csrf="$(curl -sk -c "$J" -b "$J" --max-time 20 "$B/api/auth/csrf" | sed -n 's/.*"csrfToken":"\([^"]*\)".*/\1/p')"
curl -sk -c "$J" -b "$J" -o /dev/null --max-time 20 -X POST "$B/api/auth/callback/credentials" \
  --data-urlencode "csrfToken=$csrf" --data-urlencode "email=$USUARIO" --data-urlencode "senha=$USUARIO_SENHA" \
  --data-urlencode "callbackUrl=$B/" || true
# shellcheck disable=SC2034  # usada no eval do checar
sessao="$(curl -sk -b "$J" --max-time 20 "$B/api/auth/session" || true)"
checar "login como $USUARIO" 'echo "$sessao" | grep -q "\"user\""'

DB="$(docker ps -q -f label=com.docker.swarm.service.name=unistore_db -f status=running | head -n 1 || true)"
q() { docker exec -i "$DB" psql -X -U unistore -d unistore -tA -F " " -c "$1"; }
arte="$(q "select u from (select \"arquivoUrl\" u from \"Modelo\" union all select \"imagemUrl\" from \"Produto\" union all select \"arteUrl\" from \"PedidoProducao\") t where u like '/api/arquivos/%' limit 1")"
restantes="$(q "select count(*) from (select \"arquivoUrl\" u from \"Modelo\" union all select \"imagemUrl\" from \"Produto\" union all select \"arteUrl\" from \"PedidoProducao\") t where u like '%supabase.co%'")"
if [ -n "$arte" ]; then
  codigo="$(curl -sk --globoff -o /dev/null -w '%{http_code}' --max-time 20 "$B${arte// /%20}" || true)"
  checar "arte carrega ($arte -> HTTP $codigo)" '[ "$codigo" = 200 ]'
else
  echo "  --    nenhuma arte no banco para testar"
fi
checar "nenhuma arte ainda apontando para o Supabase ($restantes)" '[ "$restantes" = 0 ]'

ultimo="$(ls -1t "$DIR"/backups/unistore-*.dump 2>/dev/null | head -n 1 || true)"
checar "backup em $DIR/backups (${ultimo##*/})" '[ -n "$ultimo" ] && [ -s "$ultimo" ]'

read -r L_U L_P L_V <<<"$(q "$CONTAR")"
echo
echo "Contagens   VPS: $L_U usuários, $L_P produtos, $L_V vendas"
if [ -n "$SUPA_U" ]; then
  echo "       Supabase: $SUPA_U usuários, $SUPA_P produtos, $SUPA_V vendas"
  checar "produtos e vendas iguais ao Supabase" '[ "$L_P" = "$SUPA_P" ] && [ "$L_V" = "$SUPA_V" ]'
  echo "  (usuários na VPS pode ser 1 a mais: o $USUARIO, se ele não existia no Supabase)"
fi

echo
bash "$U" status 2>/dev/null | head -n 12 || true
echo
if [ ${#falhas[@]} -eq 0 ]; then
  printf '\033[1;32mTUDO OK: https://%s  (login: %s)\033[0m\n' "$DOMINIO" "$USUARIO"
else
  printf '\033[1;31m%d verificação(ões) falharam: %s\033[0m\n' "${#falhas[@]}" "${falhas[*]}"
  echo "Logs do app: bash $U logs"
  exit 1
fi
}

main "$@" </dev/null
