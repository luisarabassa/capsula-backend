// Sessão em cookie httpOnly com JWT (7 dias). O JavaScript da página não consegue ler o token.
// O token leva o id da pessoa, a versaoSessao e um id próprio (jti):
// - se a senha mudar, a versão no banco sobe e todos os tokens antigos passam a ser recusados;
// - ao clicar em "Sair", o jti vai para sessoes_encerradas e aquele token (só ele) deixa de valer
//   na hora, mesmo que alguém o tenha copiado. Os outros aparelhos continuam logados.
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { prisma } from "../db/prisma.js";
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
    expiresIn: VALIDADE_S,
    jwtid: randomUUID()
  });
  res.cookie(NOME_COOKIE, token, { ...opcoesCookie, maxAge: VALIDADE_S * 1000 });
}

export function encerrarSessao(res) {
  res.clearCookie(NOME_COOKIE, opcoesCookie);
}

// "Sair": além de apagar o cookie, invalida o token no servidor até a data em que ele venceria
export async function sairDaSessao(req, res) {
  const token = req.cookies?.[NOME_COOKIE];
  encerrarSessao(res);
  if (!token) return;
  let dados;
  try {
    dados = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return; // vencido ou adulterado: já não vale
  }
  if (!dados.jti) return;
  await prisma.sessaoEncerrada.upsert({
    where: { jti: dados.jti },
    create: { jti: dados.jti, expiraEm: new Date(dados.exp * 1000) },
    update: {}
  });
}

// apaga da lista as sessões cujo token já venceu sozinho (chamado na limpeza diária)
export async function limparSessoesEncerradas() {
  const { count } = await prisma.sessaoEncerrada.deleteMany({ where: { expiraEm: { lt: new Date() } } });
  return count;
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

  // token sem jti: emitido antes de existir o "Sair" no servidor (pede para entrar de novo)
  if (!dados.jti) {
    encerrarSessao(res);
    return next();
  }

  const [usuario, encerrada] = await Promise.all([
    buscarPorId(dados.sub),
    prisma.sessaoEncerrada.findUnique({ where: { jti: dados.jti }, select: { jti: true } })
  ]);
  if (!usuario || usuario.versaoSessao !== dados.v || encerrada) {
    encerrarSessao(res); // conta apagada, senha trocada ou "Sair" depois deste login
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
