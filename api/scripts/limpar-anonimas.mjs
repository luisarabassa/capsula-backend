// Faz na hora a limpeza que o servidor já faz sozinho a cada 24 h (ver db/limpeza.js):
// cápsulas anônimas antigas, links vencidos, cadastros não confirmados, limites e sessões antigas.
// Uso: npm run db:limpar
import "dotenv/config";
import { prisma } from "../db/prisma.js";
import { limparDadosVencidos, DIAS_RETENCAO_ANONIMAS } from "../db/limpeza.js";

try {
  const apagadas = await limparDadosVencidos();
  console.log(`Limpeza ok: ${apagadas} cápsula(s) anônima(s) com mais de ${DIAS_RETENCAO_ANONIMAS} dias apagada(s), além de links, cadastros, limites e sessões vencidos.`);
} catch (erro) {
  console.error("Erro na limpeza:", erro.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
