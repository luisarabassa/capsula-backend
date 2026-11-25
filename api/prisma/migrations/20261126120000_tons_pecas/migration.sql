-- tons das peças (pastel, terroso, neutro, vibrante, escuro), usados pelo chatbot
ALTER TABLE "pecas" ADD COLUMN "tons" TEXT[] DEFAULT ARRAY[]::TEXT[];
