# UNI STORE

Sistema de gestão de estoque, vendas e eventos para loja de vestuário jovem (UNI Movimento).

## Módulos

- **Vendas** — multi-itens, baixa automática de estoque, lucro por custo médio, cliente recorrente por CPF, vínculo opcional a evento. Só nome, produto e forma de pagamento são obrigatórios.
- **Modelos** — cadastro reutilizável com arte (PNG/JPEG/PDF); produtos referenciam o modelo, evitando erro de digitação.
- **Produtos e Estoque** — SKU = modelo + cor + tamanho; livro-razão de movimentações; venda bloqueada sem saldo.
- **Pedidos de produção** — encomenda à fábrica com itens por tamanho, arte, fornecedor, preço/peça e total calculado; alerta de atraso; o recebimento é contado em quantas vezes for preciso: só as peças boas entram no estoque, avaria e sobra ficam registradas, e a SKU é criada se não existir. Sem recebimento o pedido pode ser cancelado; depois disso, é encerrado com falta.
- **Eventos** — cadastro, duplicação e **gerador de link de reserva**: escolhe quais peças ficam disponíveis (ex.: edição limitada). O evento nasce Planejado e com os dois links (reserva e pedido do líder) fechados; cada um é publicado em **Configurar links**.
- **Reservas** — página pública sem login com o mesmo formato da venda (multi-item), código de reserva (R-0001) e busca por nome/telefone/código.
  - O link só aceita reserva publicado, com o evento **Ativo** e dentro do prazo. Dá para limitar as peças por telefone e as horas para retirar.
  - A reserva **segura as peças**: `disponível = estoqueAtual − estoqueReservado`, então o admin sabe quanto sobrou para vender no dia.
  - Na retirada dá para **ajustar as quantidades** (reservou 10, levou 8) e **dividir o pagamento** entre dinheiro, cartão e Pix.
  - Confirmada a retirada, o estoque baixa e uma **venda é gerada** (entra na receita e no lucro).
  - Passou do prazo de retirada, a reserva fica **Expirada**; sem prazo próprio, vale até o fim do evento e fica **Não retirada**. Nos dois casos as peças voltam ao disponível. Não há agendador: isso é aplicado ao abrir as telas e antes de cada ação que depende do estoque.
- **Pedido do líder** — link por campanha em que o líder se identifica com a conta Google e pede pela congregação inteira, uma linha por pessoa.
  - Cada conta tem **um pedido por campanha** e pode alterá-lo até ele ser aprovado ou o prazo fechar. Entrar com o Google não cria usuário nem dá acesso ao sistema.
  - O pedido **não segura peça** nem depende do saldo: o estoque só baixa na entrega, com a venda.
  - Andamento: recebido → aprovado → em produção → pronto para retirada → entregue, ou cancelado com motivo. O líder recebe e-mail e acompanha por um link só dele.
  - O link nasce fechado; o administrador publica e define a janela em **Eventos → Configurar links**.
  - Em **Solicitações**, a tabela por modelo, cor e tamanho mostra quanto falta produzir em cada campanha e pode ser copiada para uma planilha.

## Stack

- **Next.js 16** (App Router, Server Actions) + TypeScript
- **PostgreSQL** (Supabase) + **Prisma 6**
- **Auth.js (NextAuth v5)** — login por credenciais
- **Tailwind CSS 4 + shadcn/ui + Lucide Icons** — fonte Barlow
- Valores monetários armazenados em **centavos** (inteiros)
- Estoque em **livro-razão**: `MovimentacaoEstoque` é a fonte de verdade; o saldo fica cacheado em `Produto.estoqueAtual`

## Como rodar

1. **Banco (Supabase, grátis):** crie um projeto em [supabase.com](https://supabase.com/dashboard) e, na tela **Connect**, copie as duas connection strings: *Transaction pooler* (porta 6543) e *Direct connection* (porta 5432).

2. **Variáveis de ambiente:**

   ```bash
   cp .env.example .env
   # preencha DATABASE_URL (pooler + ?pgbouncer=true), DIRECT_URL (direta),
   # AUTH_SECRET (npx auth secret), ADMIN_EMAIL e ADMIN_PASSWORD
   ```

   Para o **upload de artes** (modelos e pedidos), acrescente também:

   ```
   SUPABASE_URL="https://<project-ref>.supabase.co"
   SUPABASE_SERVICE_ROLE_KEY="eyJhbGciOi..."   # cole a chave real, nao este texto
   ```

   A chave fica só no servidor (nunca vai ao browser). Sem ela o sistema
   funciona normalmente, apenas com os campos de upload desabilitados.

   Para o **pedido do líder**, acrescente:

   | Variável | Para quê |
   |---|---|
   | `GOOGLE_CLIENT_ID` | ID do cliente OAuth (tipo *Aplicativo da Web*) no Google Cloud, com o endereço do sistema em *Origens JavaScript autorizadas*. Sem ela o link mostra "pedidos indisponíveis" |
   | `SMTP_HOST`, `SMTP_PORT` | servidor de e-mail; porta 465 (TLS) ou 587 (STARTTLS, padrão). Sem TLS não envia |
   | `SMTP_USER`, `SMTP_PASS` | acesso ao servidor de e-mail |
   | `SMTP_FROM` | remetente, no formato `Nome <endereço>` |
   | `AUTH_URL` ou `DOMINIO` | endereço público do sistema, usado no link de acompanhamento dos e-mails |

   Valor com `$` precisa ser escrito com `\$`. Sem os `SMTP_*` o pedido é gravado
   do mesmo jeito: o e-mail aparece como "Falhou" em **Solicitações**, onde dá
   para reenviar depois.

   Só em desenvolvimento, e recusadas em produção: `PEDIDO_LOGIN_SIMULADO=1` troca o
   Google por dois líderes de teste, e `EMAIL_MODO=arquivo` grava os e-mails em
   `.dev-local/emails/` em vez de enviar.

3. **Migração + seed** (cria o admin e dados de demonstração se o banco estiver vazio):

   ```bash
   npx prisma migrate deploy
   npm run db:seed
   ```

   > A migração inicial também está em `supabase/migrations/` — a integração GitHub do Supabase pode aplicá-la automaticamente; nesse caso o `migrate deploy` apenas confirma que está tudo em dia.

   O seed exige `ADMIN_EMAIL` e `ADMIN_PASSWORD` preenchidos; não há credencial padrão.

4. **Rodar:**

   ```bash
   npm run dev
   ```

   Acesse http://localhost:3000 e entre com `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

### Ambiente local descartável

`npm run dev:local` sobe um PostgreSQL embutido, aplica as migrações, cria dados fictícios (prefixo `TESTE`) e abre o sistema em http://localhost:3210. Os logins e as senhas, sorteadas a cada execução, ficam em `.dev-local/credenciais.txt`. O endereço do pedido do líder está no mesmo arquivo; ali o login é o de teste e os e-mails ficam em `.dev-local/emails/`. Ctrl+C encerra tudo, e a próxima execução começa do zero.

## Deploy (VPS — recomendado)

Veja [`deploy/MIGRACAO_VPS.md`](deploy/MIGRACAO_VPS.md): app + PostgreSQL + HTTPS + backup diário via Docker Compose, sem a pausa do Supabase Free.

Para criar um administrador, ou recuperar o acesso de um usuário: `npm run user:create -- <login> [Nome]` no servidor (o login pode ser e-mail ou um nome simples). A senha é pedida em seguida, sem aparecer; nunca vai na linha de comando.

### Recuperar o acesso do administrador

Quem esquece a senha pede a um administrador, que a redefine em **Configurações → Usuários e acessos**. Se nenhum administrador consegue entrar, não há recuperação pela tela, de propósito: rode o `user:create` acima no servidor com o login do administrador. A senha digitada ali é provisória: o sistema pede outra no primeiro acesso. O comando também reativa o acesso, derruba as sessões abertas, tira o bloqueio por excesso de tentativas e deixa registro no histórico do usuário, como "Script no servidor". Ele não muda o papel de quem já existe — se o login for de um operador, use um login novo para criar outro administrador.

```bash
# Na VPS em stack (o que está no ar hoje). O -it é necessário: a senha é pedida no terminal.
docker exec -it $(docker ps -q -f name=unistore_loja.) npm run user:create -- <login do administrador>

# Em instalação por Docker Compose.
docker compose exec app npm run user:create -- <login do administrador>
```

## Deploy (Vercel — legado)

1. Suba o repositório para o GitHub e importe na [Vercel](https://vercel.com/new).
2. Configure as variáveis `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`.
3. Após o primeiro deploy, rode as migrações apontando para o banco de produção:

   ```bash
   npx prisma migrate deploy
   npm run db:seed
   ```

## Scripts

| Comando | Descrição |
|---|---|
| `npm run dev` | servidor de desenvolvimento |
| `npm run dev:local` | sistema com banco embutido e dados fictícios, na porta 3210 |
| `npm run build` | build de produção |
| `npm run db:migrate` | cria/aplica migrações (dev) |
| `npm run db:seed` | admin + dados de demonstração |
| `npm run db:reset` | **apaga tudo** e semeia do zero; recusa banco que não seja local |
| `npm run db:studio` | Prisma Studio (inspecionar o banco) |

## Roadmap

- **Fase 1 (este MVP):** ✅
- **Fase 2:** eventos, reservas com código, pedidos em grande escala (link público + login Google), lotes de produção, página de resultados
- **Fase 3:** alertas de estoque, consolidação de pedidos → lote, exportações
- **Fase 4:** PWA offline, notificações, múltiplos usuários
