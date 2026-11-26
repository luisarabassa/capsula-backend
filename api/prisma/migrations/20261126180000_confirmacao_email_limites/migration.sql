-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "emailConfirmadoEm" TIMESTAMP(3);

-- contas que já existiam continuam entrando normalmente
UPDATE "usuarios" SET "emailConfirmadoEm" = "criadoEm";

-- CreateTable
CREATE TABLE "tokens_confirmacao" (
    "id" UUID NOT NULL,
    "usuarioId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "novoEmailHash" TEXT,
    "novoEmailCifrado" TEXT,
    "expiraEm" TIMESTAMP(3) NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tokens_confirmacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "limites_tentativas" (
    "chave" TEXT NOT NULL,
    "inicio" TIMESTAMP(3) NOT NULL,
    "contagem" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "limites_tentativas_pkey" PRIMARY KEY ("chave")
);

-- CreateIndex
CREATE UNIQUE INDEX "tokens_confirmacao_tokenHash_key" ON "tokens_confirmacao"("tokenHash");

-- CreateIndex
CREATE INDEX "tokens_confirmacao_usuarioId_idx" ON "tokens_confirmacao"("usuarioId");

-- AddForeignKey
ALTER TABLE "tokens_confirmacao" ADD CONSTRAINT "tokens_confirmacao_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
