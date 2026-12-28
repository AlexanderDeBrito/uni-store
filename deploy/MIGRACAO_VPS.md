# Migração da UNI STORE para a VPS (Hostinger)

## Por que migrar

Hoje o app roda na **Vercel** e o banco no **Supabase (plano Free)**.

- O Supabase Free **pausa o projeto após ~7 dias sem uso**. É isso que faz o
  banco "cair" e exigir restart manual no painel.
- Existia um job no GitHub Actions (`.github/workflows/keep-alive.yml`) para
  evitar a pausa, mas **ele nunca funcionou**: todas as execuções falham com
  *"The job was not started because your account is locked due to a billing
  issue"* (conta do GitHub com pendência de cobrança). Além disso, o GitHub
  desligou o agendamento em 25/10/2026 por 60 dias sem commits.

Na VPS o PostgreSQL roda junto do app, sem pausa, com backup diário.

## O que roda na VPS

`docker-compose.yml` sobe 4 serviços:

| Serviço  | O que faz |
|----------|-----------|
| `db`     | PostgreSQL 17. **Não** fica exposto na internet. Dados no volume `pgdata`. |
| `app`    | A UNI STORE (Next.js). Aplica as migrações ao iniciar. Artes no volume `arquivos`. |
| `caddy`  | HTTPS automático (Let's Encrypt) na porta 80/443. |
| `backup` | `pg_dump` diário em `./backups/`, guardando os últimos 14. |

As artes (modelos, produtos, pedidos) passam a ficar no disco da VPS
(`STORAGE_DIR`), servidas em `/api/arquivos/...`. O Supabase deixa de ser
necessário.

## Como está instalado hoje (VPS da Hostinger, desde 16/12/2026)

No ar em **https://unistore.britechsolucoes.com**, em `/opt/uni-store`.

A VPS já roda outros sistemas, e as portas 80/443 são de um **Traefik em Docker
Swarm** que todos dividem. Por isso a instalação real **não usa** o
`docker-compose.yml` nem o Caddy: usa a stack `unistore` de `deploy/vps/`.

| Arquivo | O que faz |
|---------|-----------|
| `deploy/vps/stack.yml` | Serviços `loja` (app), `banco` (Postgres 17, só na rede interna) e `backup` (dump diário, guarda 14). |
| `deploy/vps/implantar.sh` | Cria o `.env` (600) com senhas aleatórias na 1ª vez, constrói a imagem e sobe a stack. Rodar de novo atualiza. |
| `deploy/vps/backup.sh` | O laço do backup, em `/opt/uni-store/backups`. |

> **Atenção:** nesta VPS, **não** rode `docker compose ...` nem `deploy/migrar-banco.sh`.
> Eles sobem um segundo banco, separado do que está no ar. Os comandos abaixo
> (caminho rápido e manual) valem só para uma VPS vazia.

```bash
cd /opt/uni-store
git pull && bash deploy/vps/implantar.sh          # atualizar para a versão nova
docker service ls --filter name=unistore          # status
docker service logs -f unistore_loja              # logs do app
docker exec -it $(docker ps -q -f name=unistore_loja.) npm run user:create -- <login> <Nome>   # pede a senha
```

Trocar de domínio: aponte o registro A para o IP da VPS, mude `DOMINIO` no
`.env` e rode `bash deploy/vps/implantar.sh`.

## Caminho rápido (VPS vazia)

No painel da Hostinger: **VPS → Terminal do navegador**, e rode:

```bash
curl -fsSL https://raw.githubusercontent.com/alexanderdebrito/uni-store/rk/affectionate-faraday-c2xpd4/deploy/instalar-vps.sh | bash
```

O script não apaga nada: se as portas 80/443 estiverem ocupadas por outro
serviço, ele para sem alterar nada. Depois, para trazer os dados do Supabase
(com o projeto despausado):

```bash
cd /opt/uni-store
FORCAR=1 SUPABASE_DB_URL='<connection string do Session pooler>' ./deploy/migrar-banco.sh
docker compose exec app npx tsx prisma/migrar-arquivos.ts https://<ref>.supabase.co
docker compose exec app npm run user:create -- <login> <Nome>   # pede a senha
```

(`FORCAR=1` porque o app já criou as tabelas vazias na instalação; o usuário
é criado por último porque a importação substitui a tabela de usuários.)

## Passo a passo (manual)

### 0. Pré-requisitos
- Um domínio/subdomínio com registro **A** apontando para o IP da VPS.
- No painel da Hostinger: VPS com Ubuntu, firewall liberando **22, 80 e 443**.

### 1. Preparar a VPS (uma vez)
```bash
ssh root@IP_DA_VPS
curl -fsSL https://get.docker.com | sh
git clone https://github.com/alexanderdebrito/uni-store.git /opt/uni-store
cd /opt/uni-store
cp deploy/env.example .env
nano .env   # preencha DOMINIO, POSTGRES_PASSWORD, AUTH_SECRET, ADMIN_*
```
Dica: reaproveite o `AUTH_SECRET` da Vercel. Gere a senha do banco com
`openssl rand -hex 24`.

### 2. Despausar o Supabase
No painel do Supabase, se o projeto estiver pausado, clique em **Restore**.
Pegue a connection string em **Connect → Session pooler** (funciona em IPv4).

### 3. Migrar o banco
```bash
SUPABASE_DB_URL='postgresql://postgres.<ref>:<SENHA>@aws-0-<regiao>.pooler.supabase.com:5432/postgres' \
  ./deploy/migrar-banco.sh
```
O script exporta o Supabase (cópia fica em `backups/`), importa no Postgres
local, sobe o app e mostra a contagem de usuários/produtos/vendas para conferir.

### 4. Migrar as artes
```bash
docker compose exec app npx tsx prisma/migrar-arquivos.ts https://<ref>.supabase.co
```
Pode rodar de novo se algo falhar; o que já foi migrado é ignorado.

### 5. Criar usuários
```bash
docker compose exec app npm run user:create -- <login> <Nome>
```
O login pode ser um e-mail ou um nome simples (ex.: `brito`); a tela de login
aceita os dois, sem diferenciar maiúsculas. A senha é pedida em seguida, sem
aparecer. Usuário novo nasce administrador; rodar de novo com o mesmo login
**troca a senha**, reativa o acesso e derruba as sessões abertas dele.

### 6. Conferir e virar a chave
- `https://SEU_DOMINIO/api/health` deve responder `{"db":"ok"}`.
- Entre no painel, abra um modelo com arte e veja se a imagem carrega.
- Se usavam o domínio da Vercel, aponte o domínio para a VPS e desative o
  projeto na Vercel. Depois de alguns dias estável, o Supabase pode ser
  desligado e o workflow `keep-alive.yml` removido.

## Operação do dia a dia

```bash
cd /opt/uni-store
docker compose ps                  # status
docker compose logs -f app         # logs do app
git pull && docker compose up -d --build app   # atualizar para a versão nova
```

**Restaurar um backup:**
```bash
docker compose stop app
docker compose exec -T db pg_restore -U unistore -d unistore --clean --if-exists < backups/unistore-AAAA-MM-DD.dump
docker compose start app
```

Recomendado: copiar a pasta `backups/` para fora da VPS de vez em quando (ou
ativar o backup automático da Hostinger), porque backup no mesmo disco não
protege contra perda da máquina.
