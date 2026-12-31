-- CreateEnum
CREATE TYPE "AutorHistorico" AS ENUM ('LIDER', 'EQUIPE', 'SISTEMA');

-- CreateEnum
CREATE TYPE "TipoEmail" AS ENUM ('RECEBIDO', 'ATUALIZADO', 'APROVADO', 'PRONTO', 'ENTREGUE', 'CANCELADO');

-- CreateEnum
CREATE TYPE "StatusEmail" AS ENUM ('PENDENTE', 'ENVIADO', 'FALHOU');

-- AlterEnum
ALTER TYPE "StatusSolicitacao" ADD VALUE 'APROVADA';
ALTER TYPE "StatusSolicitacao" ADD VALUE 'PRONTA';

-- AlterTable
ALTER TABLE "Evento" ADD COLUMN     "pedidoAbreEm" TIMESTAMP(3),
ADD COLUMN     "pedidoFechaEm" TIMESTAMP(3),
ADD COLUMN     "pedidoMaxPecas" INTEGER,
ADD COLUMN     "pedidoPublicado" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Solicitacao" ADD COLUMN     "alteracoesLider" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "aprovadoEm" TIMESTAMP(3),
ADD COLUMN     "aprovadoPorId" TEXT,
ADD COLUMN     "canceladoEm" TIMESTAMP(3),
ADD COLUMN     "entregueEm" TIMESTAMP(3),
ADD COLUMN     "entreguePorId" TEXT,
ADD COLUMN     "formaPagamento" "FormaPagamento",
ADD COLUMN     "googleSub" TEXT,
ADD COLUMN     "motivoCancelamento" TEXT,
ADD COLUMN     "pedidoProducaoId" TEXT,
ADD COLUMN     "prontoEm" TIMESTAMP(3),
ADD COLUMN     "solicitanteEmail" TEXT,
ADD COLUMN     "solicitanteNome" TEXT,
ADD COLUMN     "tokenAcompanhamento" TEXT,
ADD COLUMN     "vendaId" TEXT,
ALTER COLUMN "liderTelefone" DROP NOT NULL;

-- AlterTable
ALTER TABLE "SolicitacaoItem" ADD COLUMN     "precoUnitario" INTEGER,
ADD COLUMN     "quantidadeEntregue" INTEGER;

-- CreateTable
CREATE TABLE "SolicitacaoHistorico" (
    "id" TEXT NOT NULL,
    "solicitacaoId" TEXT NOT NULL,
    "autor" "AutorHistorico" NOT NULL,
    "usuarioId" TEXT,
    "descricao" TEXT NOT NULL,
    "statusDe" "StatusSolicitacao",
    "statusPara" "StatusSolicitacao",
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SolicitacaoHistorico_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailEnvio" (
    "id" TEXT NOT NULL,
    "solicitacaoId" TEXT NOT NULL,
    "tipo" "TipoEmail" NOT NULL,
    "destinatario" TEXT NOT NULL,
    "assunto" TEXT NOT NULL,
    "status" "StatusEmail" NOT NULL DEFAULT 'PENDENTE',
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "ultimaTentativaEm" TIMESTAMP(3),
    "ultimoErro" TEXT,
    "ocorridoEm" TIMESTAMP(3) NOT NULL,
    "enviadoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailEnvio_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SolicitacaoHistorico_solicitacaoId_criadoEm_idx" ON "SolicitacaoHistorico"("solicitacaoId", "criadoEm");

-- CreateIndex
CREATE INDEX "EmailEnvio_solicitacaoId_criadoEm_idx" ON "EmailEnvio"("solicitacaoId", "criadoEm");

-- CreateIndex
CREATE UNIQUE INDEX "Solicitacao_tokenAcompanhamento_key" ON "Solicitacao"("tokenAcompanhamento");

-- CreateIndex
CREATE UNIQUE INDEX "Solicitacao_vendaId_key" ON "Solicitacao"("vendaId");

-- CreateIndex
CREATE INDEX "Solicitacao_pedidoProducaoId_idx" ON "Solicitacao"("pedidoProducaoId");

-- CreateIndex
CREATE UNIQUE INDEX "Solicitacao_eventoId_googleSub_key" ON "Solicitacao"("eventoId", "googleSub");

-- AddForeignKey
ALTER TABLE "Solicitacao" ADD CONSTRAINT "Solicitacao_aprovadoPorId_fkey" FOREIGN KEY ("aprovadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Solicitacao" ADD CONSTRAINT "Solicitacao_entreguePorId_fkey" FOREIGN KEY ("entreguePorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Solicitacao" ADD CONSTRAINT "Solicitacao_pedidoProducaoId_fkey" FOREIGN KEY ("pedidoProducaoId") REFERENCES "PedidoProducao"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Solicitacao" ADD CONSTRAINT "Solicitacao_vendaId_fkey" FOREIGN KEY ("vendaId") REFERENCES "Venda"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolicitacaoHistorico" ADD CONSTRAINT "SolicitacaoHistorico_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "Solicitacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolicitacaoHistorico" ADD CONSTRAINT "SolicitacaoHistorico_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailEnvio" ADD CONSTRAINT "EmailEnvio_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "Solicitacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Link do líder: o que está aberto hoje continua aberto. Antes só o evento
-- encerrado fechava o link (o planejado já recebia pedido). O prazo do pedido era
-- o mesmo da reserva; sem copiar, um link já vencido voltaria a abrir.
UPDATE "Evento" SET "pedidoPublicado" = true WHERE "status" <> 'ENCERRADO';
UPDATE "Evento" SET "pedidoFechaEm" = "prazoReserva" WHERE "prazoReserva" IS NOT NULL;

-- Protocolo por sequência, a partir do maior número já usado. Ligada à coluna só
-- para recomeçar junto quando a tabela é esvaziada (seed --reset, testes).
CREATE SEQUENCE "Solicitacao_codigo_seq" OWNED BY "Solicitacao"."codigo";
SELECT setval(
  '"Solicitacao_codigo_seq"',
  COALESCE(MAX(substring("codigo" FROM '^S-([0-9]+)$')::bigint), 0) + 1,
  false
) FROM "Solicitacao";

-- Solicitação de líder deixou de prender estoque: o reservado volta a ser só a
-- soma das reservas de evento em aberto. É recontagem do cache; nada é apagado.
UPDATE "Variacao" AS v
SET "estoqueReservado" = r."presas"
FROM (
  SELECT x."id", COALESCE(SUM(i."quantidade") FILTER (WHERE re."status" = 'RESERVADA'), 0)::int AS "presas"
  FROM "Variacao" x
  LEFT JOIN "ReservaItem" i ON i."variacaoId" = x."id"
  LEFT JOIN "Reserva" re ON re."id" = i."reservaId"
  GROUP BY x."id"
) AS r
WHERE r."id" = v."id" AND v."estoqueReservado" <> r."presas";
