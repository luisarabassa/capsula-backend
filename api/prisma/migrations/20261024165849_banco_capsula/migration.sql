-- CreateEnum
CREATE TYPE "Categoria" AS ENUM ('bolsa', 'calca', 'camiseta', 'casaco', 'tenis', 'vestido');

-- CreateTable
CREATE TABLE "usuarios" (
    "id" UUID NOT NULL,
    "nome" TEXT NOT NULL,
    "emailHash" TEXT NOT NULL,
    "emailCifrado" TEXT NOT NULL,
    "telefoneCifrado" TEXT,
    "senhaHash" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "usuarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pecas" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "categoria" "Categoria" NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "linkCompra" TEXT,
    "cor" TEXT NOT NULL,
    "subtipo" TEXT NOT NULL,
    "estampa" BOOLEAN NOT NULL DEFAULT false,
    "marcante" BOOLEAN NOT NULL DEFAULT false,
    "estilos" TEXT[],
    "contextos" TEXT[],
    "paletas" TEXT[],
    "ativa" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "pecas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capsulas" (
    "id" UUID NOT NULL,
    "usuarioId" UUID,
    "ipHash" TEXT NOT NULL,
    "estilos" TEXT[],
    "contextos" TEXT[],
    "paleta" TEXT NOT NULL,
    "consumo" TEXT[],
    "explicacao" TEXT NOT NULL,
    "fallback" BOOLEAN NOT NULL DEFAULT false,
    "modeloIA" TEXT,
    "duracaoMs" INTEGER,
    "tokensUsados" INTEGER,
    "nome" TEXT,
    "salvaEm" TIMESTAMP(3),
    "shareToken" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "capsulas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capsula_pecas" (
    "capsulaId" UUID NOT NULL,
    "posicao" INTEGER NOT NULL,
    "pecaId" TEXT NOT NULL,

    CONSTRAINT "capsula_pecas_pkey" PRIMARY KEY ("capsulaId","posicao")
);

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_emailHash_key" ON "usuarios"("emailHash");

-- CreateIndex
CREATE INDEX "pecas_categoria_idx" ON "pecas"("categoria");

-- CreateIndex
CREATE UNIQUE INDEX "capsulas_shareToken_key" ON "capsulas"("shareToken");

-- CreateIndex
CREATE INDEX "capsulas_ipHash_criadoEm_idx" ON "capsulas"("ipHash", "criadoEm");

-- CreateIndex
CREATE INDEX "capsulas_usuarioId_criadoEm_idx" ON "capsulas"("usuarioId", "criadoEm");

-- CreateIndex
CREATE INDEX "capsula_pecas_pecaId_idx" ON "capsula_pecas"("pecaId");

-- CreateIndex
CREATE UNIQUE INDEX "capsula_pecas_capsulaId_pecaId_key" ON "capsula_pecas"("capsulaId", "pecaId");

-- AddForeignKey
ALTER TABLE "capsulas" ADD CONSTRAINT "capsulas_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capsula_pecas" ADD CONSTRAINT "capsula_pecas_capsulaId_fkey" FOREIGN KEY ("capsulaId") REFERENCES "capsulas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capsula_pecas" ADD CONSTRAINT "capsula_pecas_pecaId_fkey" FOREIGN KEY ("pecaId") REFERENCES "pecas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
