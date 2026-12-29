-- AlterEnum
ALTER TYPE "OrigemMovimentacao" ADD VALUE 'ESTOQUE_INICIAL';

-- AlterEnum
ALTER TYPE "StatusPedidoProducao" ADD VALUE 'EM_PRODUCAO';
ALTER TYPE "StatusPedidoProducao" ADD VALUE 'ENCERRADO';

-- AlterTable
ALTER TABLE "MovimentacaoEstoque" ADD COLUMN     "recebimentoId" TEXT;

-- AlterTable
ALTER TABLE "PedidoProducao" ADD COLUMN     "criadoPorId" TEXT,
ADD COLUMN     "encerradoEm" TIMESTAMP(3),
ADD COLUMN     "encerradoPorId" TEXT,
ADD COLUMN     "motivoEncerramento" TEXT;

-- AlterTable
ALTER TABLE "PedidoProducaoItem" ADD COLUMN     "precoUnitario" INTEGER;

-- Pedidos que já existem: o preço de cada item é o preço único do pedido.
UPDATE "PedidoProducaoItem" AS i
SET "precoUnitario" = p."precoPorPeca"
FROM "PedidoProducao" AS p
WHERE p."id" = i."pedidoId";

-- CreateTable
CREATE TABLE "Cor" (
    "chave" TEXT NOT NULL,
    "nome" TEXT NOT NULL,

    CONSTRAINT "Cor_pkey" PRIMARY KEY ("chave")
);

-- CreateTable
CREATE TABLE "Recebimento" (
    "id" TEXT NOT NULL,
    "chaveIdempotencia" TEXT NOT NULL,
    "pedidoId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "observacao" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Recebimento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecebimentoItem" (
    "id" TEXT NOT NULL,
    "recebimentoId" TEXT NOT NULL,
    "pedidoItemId" TEXT NOT NULL,
    "quantidadeBoa" INTEGER NOT NULL,
    "quantidadeAvariada" INTEGER NOT NULL DEFAULT 0,
    "motivoAvaria" TEXT,
    "quantidadeSobra" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RecebimentoItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Recebimento_chaveIdempotencia_key" ON "Recebimento"("chaveIdempotencia");

-- CreateIndex
CREATE INDEX "Recebimento_pedidoId_criadoEm_idx" ON "Recebimento"("pedidoId", "criadoEm");

-- CreateIndex
CREATE INDEX "RecebimentoItem_pedidoItemId_idx" ON "RecebimentoItem"("pedidoItemId");

-- CreateIndex
CREATE UNIQUE INDEX "RecebimentoItem_recebimentoId_pedidoItemId_key" ON "RecebimentoItem"("recebimentoId", "pedidoItemId");

-- CreateIndex
CREATE INDEX "MovimentacaoEstoque_data_idx" ON "MovimentacaoEstoque"("data");

-- AddForeignKey
ALTER TABLE "MovimentacaoEstoque" ADD CONSTRAINT "MovimentacaoEstoque_recebimentoId_fkey" FOREIGN KEY ("recebimentoId") REFERENCES "Recebimento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PedidoProducao" ADD CONSTRAINT "PedidoProducao_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PedidoProducao" ADD CONSTRAINT "PedidoProducao_encerradoPorId_fkey" FOREIGN KEY ("encerradoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recebimento" ADD CONSTRAINT "Recebimento_pedidoId_fkey" FOREIGN KEY ("pedidoId") REFERENCES "PedidoProducao"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recebimento" ADD CONSTRAINT "Recebimento_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecebimentoItem" ADD CONSTRAINT "RecebimentoItem_recebimentoId_fkey" FOREIGN KEY ("recebimentoId") REFERENCES "Recebimento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecebimentoItem" ADD CONSTRAINT "RecebimentoItem_pedidoItemId_fkey" FOREIGN KEY ("pedidoItemId") REFERENCES "PedidoProducaoItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
