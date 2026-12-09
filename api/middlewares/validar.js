// Validação do que chega antes de entrar nas rotas
import { idCapsula } from "../routes/esquemas.js";

// valida o corpo com um esquema do Zod e deixa os dados limpos em req.dados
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

// mesma resposta para cápsula que não existe, de outra pessoa ou com id inválido,
// para não dar pista de que a cápsula de alguém existe (RNF006)
export const CAPSULA_NAO_ENCONTRADA = { erro: "Cápsula não encontrada." };

// id que nem é UUID já responde 404, sem ir ao banco
export function validarIdCapsula(req, res, next) {
  if (!idCapsula.safeParse(req.params.id).success) return res.status(404).json(CAPSULA_NAO_ENCONTRADA);
  next();
}
