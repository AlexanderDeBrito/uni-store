#!/usr/bin/env bash
# Instala a UNI STORE numa VPS que JÁ TEM outras coisas, sem apagar nada.
#
#   curl -fsSL https://raw.githubusercontent.com/alexanderdebrito/uni-store/rk/charming-ptolemy-ztxvkn/deploy/instalar-vps.sh | sudo bash
#
# Variáveis opcionais: DOMINIO (padrão: hostname da VPS), BRANCH, DIR.
#
# VPS com Docker Swarm + Traefik (rede traefik_public): a Unistore entra como a stack `unistore`
# atrás do Traefik (deploy/unistore.sh). DOMINIO é obrigatório e não pode estar em uso por outra stack.
# Sem isso: compose com Caddy próprio; ele para antes de mexer em qualquer coisa se 80/443 estiverem em uso.
set -euo pipefail

# Tudo dentro de main(), chamada na última linha: com "curl | bash" o bash lê o script pela entrada padrão, e um
# comando que leia a entrada (docker exec -i, apt) engoliria o resto do script. Assim ele é lido inteiro antes.
main() {

REPO="https://github.com/alexanderdebrito/uni-store.git"
BRANCH="${BRANCH:-rk/charming-ptolemy-ztxvkn}"
DIR="${DIR:-/opt/uni-store}"
DOMINIO_DADO="${DOMINIO:-}"
if [ -z "$DOMINIO_DADO" ] && [ -f "$DIR/.env" ]; then
  DOMINIO="$(sed -n 's/^DOMINIO="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' "$DIR/.env")"
fi
DOMINIO="${DOMINIO:-$(hostname -f)}"

ok()   { echo -e "\033[32m✔ $*\033[0m"; }
info() { echo -e "\033[36m→ $*\033[0m"; }
erro() { echo -e "\033[31m✖ $*\033[0m"; exit 1; }

[ "$(id -u)" = 0 ] || erro "Rode como root (sudo)."

info "Domínio: $DOMINIO   Pasta: $DIR"

# 0. Swarm + Traefik já no servidor?
SWARM=""
if command -v docker >/dev/null && [ "$(docker info --format '{{.Swarm.LocalNodeState}}' 2>/dev/null)" = active ] \
  && docker network inspect traefik_public >/dev/null 2>&1; then
  SWARM=1
  [ -n "$DOMINIO_DADO" ] || [ -f "$DIR/.env" ] || erro "VPS com Swarm + Traefik: informe o domínio (DOMINIO=unistore.seudominio.com). Nada foi alterado."
  for s in $(docker service ls -q); do
    nome="$(docker service inspect -f '{{.Spec.Name}}' "$s")"
    case "$nome" in unistore_*) continue ;; esac
    if grep -qF "Host(\`$DOMINIO\`)" <<<"$(docker service inspect -f '{{json .Spec.Labels}}' "$s")"; then
      erro "O domínio $DOMINIO já é usado por $nome. Escolha outro. Nada foi alterado."
    fi
  done
  ok "Swarm + Traefik encontrados; a Unistore entra como a stack 'unistore' atrás do Traefik"
fi

# 1. Portas 80/443: o Caddy da Unistore precisa delas para o HTTPS.
#    Com PROXY_EXISTENTE=1 o Caddy não sobe: o app fica só em 127.0.0.1:APP_PORTA
#    e o proxy que já existe na VPS (nginx, Traefik...) encaminha o domínio para lá.
PERFIL="caddy"
if [ -n "$SWARM" ]; then
  PERFIL=""
elif [ "${PROXY_EXISTENTE:-}" = "1" ]; then
  PERFIL=""
  info "PROXY_EXISTENTE=1: sem Caddy; o proxy atual da VPS atende o domínio"
elif [ ! -f "$DIR/.env" ]; then
  OCUPADAS=$(ss -ltnpH '( sport = :80 or sport = :443 )' 2>/dev/null || true)
  if [ -n "$OCUPADAS" ]; then
    echo "$OCUPADAS"
    erro "As portas 80/443 já estão em uso por outro serviço (acima). Nada foi alterado. Mande essa saída para ajustarmos (ou rode com PROXY_EXISTENTE=1)."
  fi
  ok "Portas 80/443 livres"
fi

# Porta interna do app: a primeira livre a partir de 3010.
APP_PORTA="${APP_PORTA:-3010}"
while [ -n "$(ss -ltnH "( sport = :$APP_PORTA )" 2>/dev/null)" ]; do
  APP_PORTA=$((APP_PORTA + 1))
done

# 2. Docker e git (só instala o que faltar).
if ! command -v git >/dev/null; then
  info "Instalando git"; apt-get update -qq && apt-get install -y -qq git
fi
if ! command -v docker >/dev/null; then
  info "Instalando Docker"
  curl -fsSL https://get.docker.com | sh || {
    apt-get update -qq && apt-get install -y -qq docker.io docker-compose-v2
  }
fi
docker compose version >/dev/null 2>&1 || apt-get install -y -qq docker-compose-v2
systemctl enable --now docker >/dev/null 2>&1 || true
ok "Docker: $(docker --version)"

# 3. Código.
if [ -d "$DIR/.git" ]; then
  info "Atualizando código em $DIR"
  git -C "$DIR" fetch -q origin "$BRANCH" && git -C "$DIR" checkout -q -B "$BRANCH" FETCH_HEAD
else
  info "Baixando código para $DIR"
  git clone -q --branch "$BRANCH" "$REPO" "$DIR"
fi
cd "$DIR"

# 4. .env com senhas geradas (só na primeira vez).
if [ ! -f .env ]; then
  cat > .env <<EOF
DOMINIO="$DOMINIO"
POSTGRES_PASSWORD="$(openssl rand -hex 24)"
AUTH_SECRET="$(openssl rand -base64 32)"
ADMIN_EMAIL=""
ADMIN_PASSWORD=""
COMPOSE_PROFILES="$PERFIL"
APP_PORTA="$APP_PORTA"
EOF
  chmod 600 .env
  ok ".env criado com senhas aleatórias"
fi

# .env de versões anteriores (sem as variáveis novas).
grep -q '^COMPOSE_PROFILES=' .env || echo "COMPOSE_PROFILES=\"$PERFIL\"" >> .env
grep -q '^APP_PORTA=' .env || echo "APP_PORTA=\"$APP_PORTA\"" >> .env

# 5. Firewall do Ubuntu, se estiver ligado.
if [ -n "$PERFIL" ] && command -v ufw >/dev/null && grep -q "Status: active" <<<"$(ufw status)"; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ok "ufw: 80/443 liberadas"
fi

# 6. Sobe tudo.
if [ -n "$SWARM" ]; then
  exec bash "$DIR/deploy/unistore.sh" implantar
fi
info "Construindo e subindo (leva uns 3–5 minutos na primeira vez)"
docker compose up -d --build

info "Aguardando o app responder"
for _ in $(seq 1 60); do
  if docker compose exec -T app node -e \
    "fetch('http://localhost:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    ok "App no ar e conectado ao banco"
    break
  fi
  sleep 5
done

docker compose ps
echo
if grep -q '^COMPOSE_PROFILES="caddy"' .env; then
  ok "Pronto: https://$DOMINIO"
else
  ok "App no ar em http://127.0.0.1:$(grep '^APP_PORTA=' .env | cut -d'"' -f2) (falta apontar o proxy existente para essa porta)"
fi
echo "Crie seu usuário com:"
echo "  cd $DIR && docker compose exec app npm run user:create -- brito 'SUA_SENHA' Brito"
}

main "$@" </dev/null
