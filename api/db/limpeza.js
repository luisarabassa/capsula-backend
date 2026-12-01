// Limpeza dos dados que não precisam mais ficar guardados (LGPD): cápsulas anônimas antigas,
// links vencidos ou usados, cadastros nunca confirmados, contagens de limites antigas e a lista
// de sessões encerradas que já venceriam sozinhas. Roda ao subir o servidor e a cada 24 h
// (server.js) e também pelo comando npm run db:limpar.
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
