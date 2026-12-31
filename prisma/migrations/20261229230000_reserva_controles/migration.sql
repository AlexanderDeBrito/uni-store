-- AlterEnum
ALTER TYPE "StatusReserva" ADD VALUE 'EXPIRADA';

-- AlterTable
ALTER TABLE "Evento" ADD COLUMN     "reservaExpiraHoras" INTEGER,
ADD COLUMN     "reservaMaxPecas" INTEGER,
ADD COLUMN     "reservaPublicada" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Reserva" ADD COLUMN     "encerradaEm" TIMESTAMP(3),
ADD COLUMN     "expiraEm" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Reserva_status_expiraEm_idx" ON "Reserva"("status", "expiraEm");

-- O que não está encerrado continua publicado: até aqui todo evento tinha o link
-- de reserva no ar. Reservas antigas ficam sem prazo próprio e seguem valendo até
-- o fim do evento.
UPDATE "Evento" SET "reservaPublicada" = true WHERE "status" <> 'ENCERRADO';

-- Código por sequência, a partir do maior número já usado: contar as linhas dava o
-- mesmo código a duas reservas simultâneas. Ligada à coluna só para recomeçar
-- junto quando a tabela é esvaziada (seed --reset, testes).
CREATE SEQUENCE "Reserva_codigo_seq" OWNED BY "Reserva"."codigo";
SELECT setval(
  '"Reserva_codigo_seq"',
  COALESCE(MAX(substring("codigo" FROM '^R-([0-9]+)$')::bigint), 0) + 1,
  false
) FROM "Reserva";
