# UNI STORE — imagem de produção para a VPS
FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS construcao
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build
# Fora da imagem final: Postgres de teste, vitest, eslint e o resto que só serve
# para desenvolver. O tsx fica: o `user:create` roda dentro do contêiner.
RUN npm prune --omit=dev --no-audit --no-fund \
  && npx prisma generate \
  && rm -rf .next/cache tests

FROM base
COPY --from=construcao /app ./
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
EXPOSE 3000
# Aplica migrações pendentes antes de subir o servidor.
CMD ["sh", "-c", "npx prisma migrate deploy && npm start"]
