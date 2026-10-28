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
