-- CreateTable
CREATE TABLE "sessoes_encerradas" (
    "jti" TEXT NOT NULL,
    "expiraEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sessoes_encerradas_pkey" PRIMARY KEY ("jti")
);

-- CreateIndex
CREATE INDEX "sessoes_encerradas_expiraEm_idx" ON "sessoes_encerradas"("expiraEm");
