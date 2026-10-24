// Apaga na hora as cápsulas anônimas antigas (o servidor já faz isso sozinho a cada 24 h).
// Uso: npm run db:limpar
import "dotenv/config";
import { prisma } from "../db/prisma.js";
import { limparAnonimas } from "../db/capsulas.js";

const dias = Number(process.env.DIAS_RETENCAO_ANONIMAS) || 7;
try {
  const apagadas = await limparAnonimas(dias);
  console.log(`Limpeza ok: ${apagadas} cápsula(s) anônima(s) com mais de ${dias} dias apagada(s).`);
} catch (erro) {
  console.error("Erro na limpeza:", erro.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
