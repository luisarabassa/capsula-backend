-- chatbot de ajuste da cápsula (RF010 a RF012)

-- AlterTable
ALTER TABLE "capsulas" ADD COLUMN "compartilharComplementos" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "pecasVistas" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "capsula_pecas" ADD COLUMN "complemento" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ajustes_capsula" (
    "id" UUID NOT NULL,
    "capsulaId" UUID NOT NULL,
    "acao" TEXT NOT NULL,
    "trocas" JSONB NOT NULL,
    "pedido" TEXT,
    "desfeito" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ajustes_capsula_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ajustes_capsula_capsulaId_criadoEm_idx" ON "ajustes_capsula"("capsulaId", "criadoEm");

-- AddForeignKey
ALTER TABLE "ajustes_capsula" ADD CONSTRAINT "ajustes_capsula_capsulaId_fkey" FOREIGN KEY ("capsulaId") REFERENCES "capsulas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- cápsulas que já existem: as peças atuais já contam como vistas
UPDATE "capsulas" AS c
SET "pecasVistas" = sub.ids
FROM (SELECT "capsulaId", array_agg("pecaId") AS ids FROM "capsula_pecas" GROUP BY "capsulaId") AS sub
WHERE sub."capsulaId" = c."id";
