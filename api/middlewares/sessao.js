// Sessão em cookie httpOnly com JWT (7 dias). O JavaScript da página não consegue ler o token.
// O token leva o id da pessoa e a versaoSessao: se a senha mudar, a versão no banco sobe
// e os tokens antigos passam a ser recusados.
import jwt from "jsonwebtoken";
import { segredoObrigatorio } from "../db/cripto.js";
import { buscarPorId } from "../db/usuarios.js";

const JWT_SECRET = segredoObrigatorio("JWT_SECRET");
const NOME_COOKIE = "sessao";
const VALIDADE_S = 7 * 24 * 60 * 60;
const PRODUCAO = process.env.NODE_ENV === "production";

const opcoesCookie = {
  httpOnly: true,
  sameSite: "lax",
  secure: PRODUCAO, // no staging (HTTPS) o cookie só trafega criptografado
  path: "/"
};

export function iniciarSessao(res, usuario) {
  const token = jwt.sign({ sub: usuario.id, v: usuario.versaoSessao }, JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: VALIDADE_S
  });
  res.cookie(NOME_COOKIE, token, { ...opcoesCookie, maxAge: VALIDADE_S * 1000 });
}

export function encerrarSessao(res) {
  res.clearCookie(NOME_COOKIE, opcoesCookie);
}

// lê o cookie, se houver, e coloca a pessoa em req.usuario. Não bloqueia quem não está logado.
export async function lerSessao(req, res, next) {
  const token = req.cookies?.[NOME_COOKIE];
  if (!token) return next();

  let dados;
  try {
    dados = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    encerrarSessao(res); // token vencido ou adulterado
    return next();
  }

  const usuario = await buscarPorId(dados.sub);
  if (!usuario || usuario.versaoSessao !== dados.v) {
    encerrarSessao(res); // conta apagada ou senha trocada depois deste login
    return next();
  }

  req.usuario = usuario;
  next();
}

// para rotas que exigem login (usar depois de lerSessao)
export function exigirLogin(req, res, next) {
  if (!req.usuario) {
    return res.status(401).json({ erro: "Faça login para continuar." });
  }
  next();
}
