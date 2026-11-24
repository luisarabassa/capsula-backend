-- AlterTable
ALTER TABLE "capsulas" ADD COLUMN     "genero" TEXT;

-- AlterTable
ALTER TABLE "pecas" ADD COLUMN     "genero" TEXT NOT NULL DEFAULT 'feminino';

-- CreateIndex
CREATE INDEX "pecas_genero_idx" ON "pecas"("genero");
