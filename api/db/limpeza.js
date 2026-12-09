// Apaga o que não precisa mais ficar guardado (LGPD): cápsulas anônimas antigas, links vencidos,
// cadastros nunca confirmados, contagens de limite antigas e sessões encerradas que já venceram.
// Roda quando o servidor sobe, a cada 24 h e pelo npm run db:limpar.
import { limparAnonimas } from "./capsulas.js";
import { limparTokensVencidos } from "./usuarios.js";
import { limparLimitesVencidos } from "../middlewares/limites.js";
import { limparSessoesEncerradas } from "../middlewares/sessao.js";

export const DIAS_RETENCAO_ANONIMAS = Number(process.env.DIAS_RETENCAO_ANONIMAS) || 7;

// devolve quantas cápsulas anônimas foram apagadas
export async function limparDadosVencidos(dias = DIAS_RETENCAO_ANONIMAS) {
  const apagadas = await limparAnonimas(dias);
  await limparTokensVencidos();
  await limparLimitesVencidos();
  await limparSessoesEncerradas();
  return apagadas;
}
