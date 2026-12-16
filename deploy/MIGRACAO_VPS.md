# Migração da UNI STORE para a VPS (Hostinger)

## Por que migrar

Hoje o app roda na **Vercel** e o banco no **Supabase (plano Free)**.

- O Supabase Free **pausa o projeto após ~7 dias sem uso**. É isso que faz o
  banco "cair" e exigir restart manual no painel.
- O job `.github/workflows/keep-alive.yml` que deveria evitar a pausa **nunca
  rodou**: todas as execuções falham com *"account is locked due to a billing
  issue"* (pendência de cobrança na conta do GitHub).

Na VPS o PostgreSQL roda junto do app, sem pausa, com backup diário.

## Como fica na VPS (srv2266189, Docker Swarm + Traefik)

A VPS já roda outros sistemas (razao, vanto, lume, resta, lavrato) como stacks
do Docker Swarm atrás de um **Traefik** (stack `base`, portas 80/443, HTTPS
automático). A Unistore entra do mesmo jeito, como a stack **`unistore`**, sem
abrir porta e sem mexer em nada das outras:

| Serviço           | O que faz |
|-------------------|-----------|
| `unistore_web`    | O app (Next.js). Aplica as migrações ao iniciar. Artes no volume `unistore_arquivos`. Exposto só pelo Traefik. |
| `unistore_db`     | PostgreSQL 17, só na rede interna da stack. Dados no volume `unistore_pgdata`. |
| `unistore_backup` | `pg_dump` diário em `/opt/uni-store/backups/`, guardando os últimos 14. |

- **Endereço:** `https://unistore.britechsolucoes.com`. O
  `srv2266189.hstgr.cloud` já é do Razão. O subdomínio já chega à VPS pelo
  Cloudflare (o registro `*` do britechsolucoes.com), e a rota da Unistore tem
  prioridade sobre o "pega-tudo" do lume. Para trocar de domínio, mude
  `DOMINIO` no `.env` e rode `unistore.sh implantar`.
- **Senhas:** `/opt/uni-store/.env` (root, 600), geradas na instalação. Entram
  nos serviços como Docker secrets (`unistore_postgres_senha`,
  `unistore_auth_secret`); `docker inspect` não as mostra.
- Arquivos: `deploy/stack-unistore.yml` (a stack), `deploy/unistore.sh`
  (operação), `deploy/tudo.sh` (instalação completa),
  `deploy/instalar-vps.sh` (instalador; detecta Swarm + Traefik).

## Instalação completa (um comando)

1. No Supabase, se o projeto estiver pausado, clique em **Restore** e espere
   ficar ativo.
2. No painel da Hostinger: **VPS → Terminal**, cole:

```bash
curl -fsSL https://raw.githubusercontent.com/alexanderdebrito/uni-store/rk/charming-ptolemy-ztxvkn/deploy/tudo.sh | USUARIO_SENHA='SUA_SENHA' bash
```

3. Quando pedir, cole a connection string do Supabase (**Connect → Session
   pooler**, com a senha do banco no lugar de `[YOUR-PASSWORD]`). Ela não
   aparece na tela e não fica salva.

Ele instala a stack, copia o banco e as artes do Supabase, cria o usuário
`brito`, faz um backup e valida tudo pelo endereço público: saúde, login,
arte carregando, backup gerado e contagens iguais às do Supabase. No fim
mostra **TUDO OK** ou o que falhou.

Rodar de novo é seguro: atualiza o código e **não** copia o Supabase outra vez
(só com `REMIGRAR=1`, que apaga o banco da VPS antes, depois de um backup).

## Operação do dia a dia

Tudo pelo `unistore.sh`, como root:

```bash
U=/opt/uni-store/deploy/unistore.sh
bash $U status                      # serviços, últimos backups e saúde
bash $U atualizar                   # baixa a versão nova do branch e reimplanta
bash $U logs                        # logs do app (Ctrl+C sai)
bash $U usuario <login> '<senha>' [Nome]   # cria usuário ou troca a senha
bash $U backup                      # backup agora
bash $U restaurar /opt/uni-store/backups/unistore-AAAA-MM-DD.dump
```

- **Atualizar** constrói a imagem do commit novo e troca o app sem derrubar
  (sobe o novo, depois para o velho; se o novo não ficar saudável, volta).
- **Restaurar** pede confirmação (digite `restaurar`), faz um backup de
  segurança do estado atual, para o app, restaura e religa.
- Backup no mesmo disco não protege contra perda da VPS: copie
  `/opt/uni-store/backups/` para fora de vez em quando, ou ligue o backup
  automático da Hostinger.

## Para desligar Vercel e Supabase (depois de alguns dias estável)

1. Usar só `https://unistore.britechsolucoes.com`. Se houver um domínio
   próprio na Vercel, apontá-lo para a VPS e trocar o `DOMINIO`.
2. Desativar o projeto na Vercel.
3. Apagar `.github/workflows/keep-alive.yml` (nunca rodou e não serve mais).
4. Baixar um último dump do Supabase (o `tudo.sh` já deixou um em
   `/opt/uni-store/backups/supabase-*.sql`) e então pausar/apagar o projeto.
5. Depois de tudo isso, tirar do código o caminho do Supabase Storage
   (`SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` em `src/lib/storage.ts`).

## VPS sem Swarm (alternativa)

Numa VPS limpa, o `docker-compose.yml` sobe app + Postgres + Caddy (HTTPS
próprio nas portas 80/443) + backup. O `instalar-vps.sh` usa esse caminho
quando não encontra Swarm + Traefik. Se as portas 80/443 estiverem ocupadas
por outro proxy, ele para sem mudar nada; com `PROXY_EXISTENTE=1`, sobe sem o
Caddy e deixa o app em `127.0.0.1:APP_PORTA`.
