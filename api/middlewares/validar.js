// Validação das entradas antes de chegar nas rotas
import { idCapsula } from "../routes/esquemas.js";

// Valida o corpo da requisição com um esquema do Zod. Os dados já limpos
// (sem espaços sobrando, e-mail em minúsculas etc.) ficam em req.dados.
export function validar(esquema) {
  return (req, res, next) => {
    const resultado = esquema.safeParse(req.body ?? {});
    if (!resultado.success) {
      // uma mensagem por campo, para o front mostrar embaixo de cada input
      const campos = {};
      for (const problema of resultado.error.issues) {
        const campo = problema.path[0] ?? "geral";
        if (!campos[campo]) campos[campo] = problema.message;
      }
      return res.status(400).json({ erro: "Confira os dados enviados.", campos });
    }
    req.dados = resultado.data;
    next();
  };
}

// resposta para cápsula que não existe, não é de quem pediu ou tem id inválido: sempre a mesma,
// para não revelar que a cápsula de outra pessoa existe (RNF006)
export const CAPSULA_NAO_ENCONTRADA = { erro: "Cápsula não encontrada." };

// :id que nem é UUID não vai ao banco: responde 404 como uma cápsula que não existe
export function validarIdCapsula(req, res, next) {
  if (!idCapsula.safeParse(req.params.id).success) return res.status(404).json(CAPSULA_NAO_ENCONTRADA);
  next();
}
