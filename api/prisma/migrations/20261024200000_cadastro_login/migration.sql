-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "versaoSessao" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "tokens_redefinicao" (
    "id" UUID NOT NULL,
    "usuarioId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiraEm" TIMESTAMP(3) NOT NULL,
    "usadoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tokens_redefinicao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tokens_redefinicao_tokenHash_key" ON "tokens_redefinicao"("tokenHash");

-- CreateIndex
CREATE INDEX "tokens_redefinicao_usuarioId_idx" ON "tokens_redefinicao"("usuarioId");

-- AddForeignKey
ALTER TABLE "tokens_redefinicao" ADD CONSTRAINT "tokens_redefinicao_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
