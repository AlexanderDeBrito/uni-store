-- Solicitação nominal da congregação.
--
-- Em evento grande (conferência) o líder pede as peças pela congregação inteira,
-- pessoa a pessoa, ANTES de existir estoque — o objetivo é justamente dimensionar
-- a produção. Por isso é uma tabela própria e não uma Reserva: reserva prende
-- `estoqueReservado`, e aqui não há o que prender.

CREATE TYPE "StatusSolicitacao" AS ENUM ('ABERTA', 'EM_PRODUCAO', 'ATENDIDA', 'CANCELADA');

CREATE TABLE "Solicitacao" (
    "id" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "eventoId" TEXT NOT NULL,
    "congregacaoId" TEXT NOT NULL,
    "liderNome" TEXT NOT NULL,
    "liderTelefone" TEXT NOT NULL,
    "observacoes" TEXT,
    "status" "StatusSolicitacao" NOT NULL DEFAULT 'ABERTA',
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Solicitacao_pkey" PRIMARY KEY ("id")
);

-- Uma linha por pessoa: é o "nome nominal" que o líder informa.
CREATE TABLE "SolicitacaoItem" (
    "id" TEXT NOT NULL,
    "solicitacaoId" TEXT NOT NULL,
    "pessoaNome" TEXT NOT NULL,
    "variacaoId" TEXT NOT NULL,
    "quantidade" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "SolicitacaoItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Solicitacao_codigo_key" ON "Solicitacao"("codigo");
CREATE INDEX "Solicitacao_eventoId_status_idx" ON "Solicitacao"("eventoId", "status");
CREATE INDEX "SolicitacaoItem_solicitacaoId_idx" ON "SolicitacaoItem"("solicitacaoId");

ALTER TABLE "Solicitacao" ADD CONSTRAINT "Solicitacao_eventoId_fkey"
    FOREIGN KEY ("eventoId") REFERENCES "Evento"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Solicitacao" ADD CONSTRAINT "Solicitacao_congregacaoId_fkey"
    FOREIGN KEY ("congregacaoId") REFERENCES "Congregacao"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SolicitacaoItem" ADD CONSTRAINT "SolicitacaoItem_solicitacaoId_fkey"
    FOREIGN KEY ("solicitacaoId") REFERENCES "Solicitacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SolicitacaoItem" ADD CONSTRAINT "SolicitacaoItem_variacaoId_fkey"
    FOREIGN KEY ("variacaoId") REFERENCES "Variacao"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
