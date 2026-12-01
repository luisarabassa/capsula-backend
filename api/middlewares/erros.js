// Proteções gerais e tratamento central de erros
const PRODUCAO = process.env.NODE_ENV === "production";

// toda requisição que altera algo precisa vir como JSON. Um site de terceiros não
// consegue enviar JSON para cá sem passar pelo CORS, então isso (junto com o cookie
// SameSite=Lax) impede que outro site faça ações em nome de quem está logado (CSRF).
export function exigirJson(req, res, next) {
  const ehJson = /^application\/json\b/i.test(req.get("content-type") || "");
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && !ehJson) {
    return res.status(415).json({ erro: "Envie os dados em JSON (Content-Type: application/json)." });
  }
  next();
}

// endereço para o log sem segredos: o token do link compartilhado (no caminho) e qualquer
// token na query viram "***" (quem lê o log não precisa deles e poderia abrir a cápsula)
export function caminhoParaLog(url) {
  return String(url)
    .replace(/(\/compartilhadas\/)[^/?#]+/, "$1***")
    .replace(/([?&]token=)[^&#]*/gi, "$1***");
}

export function rotaNaoEncontrada(req, res) {
  res.status(404).json({ erro: "Rota não encontrada." });
}

// no Express 5, erros lançados dentro das rotas (inclusive async) chegam aqui
// eslint-disable-next-line no-unused-vars
export function tratarErros(erro, req, res, next) {
  if (erro.type === "entity.parse.failed") {
    return res.status(400).json({ erro: "O corpo da requisição não é um JSON válido." });
  }
  if (erro.type === "entity.too.large") {
    return res.status(413).json({ erro: "Requisição grande demais." });
  }

  console.error(`[erro] ${req.method} ${caminhoParaLog(req.originalUrl)}:`, erro);
  const resposta = { erro: "Erro interno no servidor." };
  if (!PRODUCAO) resposta.detalhe = erro.message; // detalhe técnico só no computador
  res.status(500).json(resposta);
}
