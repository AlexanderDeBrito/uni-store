-- CreateEnum
CREATE TYPE "PapelUsuario" AS ENUM ('ADMIN', 'OPERADOR');

-- CreateEnum
CREATE TYPE "AcaoAuditoria" AS ENUM ('USUARIO_CRIADO', 'USUARIO_EDITADO', 'PAPEL_ALTERADO', 'ACESSO_REVOGADO', 'ACESSO_REATIVADO', 'SENHA_REDEFINIDA', 'SENHA_ALTERADA');

-- AlterTable
ALTER TABLE "Usuario" ADD COLUMN     "ativo" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "deveTrocarSenha" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "papel" "PapelUsuario" NOT NULL DEFAULT 'OPERADOR',
ADD COLUMN     "ultimoAcesso" TIMESTAMP(3),
ADD COLUMN     "versaoSessao" INTEGER NOT NULL DEFAULT 0;

-- Quem já existe hoje é administrador; os próximos nascem OPERADOR.
UPDATE "Usuario" SET "papel" = 'ADMIN';

-- CreateTable
CREATE TABLE "AuditoriaAcesso" (
    "id" TEXT NOT NULL,
    "acao" "AcaoAuditoria" NOT NULL,
    "autorId" TEXT,
    "alvoId" TEXT NOT NULL,
    "detalhe" JSONB,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditoriaAcesso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LimiteTentativa" (
    "chave" TEXT NOT NULL,
    "contagem" INTEGER NOT NULL,
    "janelaInicio" TIMESTAMP(3) NOT NULL,
    "bloqueadoAte" TIMESTAMP(3),

    CONSTRAINT "LimiteTentativa_pkey" PRIMARY KEY ("chave")
);

-- CreateIndex
CREATE INDEX "AuditoriaAcesso_alvoId_criadoEm_idx" ON "AuditoriaAcesso"("alvoId", "criadoEm");

-- AddForeignKey
ALTER TABLE "AuditoriaAcesso" ADD CONSTRAINT "AuditoriaAcesso_autorId_fkey" FOREIGN KEY ("autorId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditoriaAcesso" ADD CONSTRAINT "AuditoriaAcesso_alvoId_fkey" FOREIGN KEY ("alvoId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
