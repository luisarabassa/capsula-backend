// Sessão com JWT num cookie httpOnly (7 dias), que o JavaScript da página não consegue ler.
// O token guarda o id da pessoa, a versaoSessao e um id próprio (jti):
// - trocou a senha, a versão sobe no banco e todos os tokens antigos param de valer;
// - clicou em "Sair", o jti vai para sessoes_encerradas e só aquele token para de valer.
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { prisma } from "../db/prisma.js";
import { PRODUCAO } from "../config.js";
import { segredoObrigatorio } from "../db/cripto.js";
import { buscarPorId } from "../db/usuarios.js";

const JWT_SECRET = segredoObrigatorio("JWT_SECRET");
const NOME_COOKIE = "sessao";
const VALIDADE_S = 7 * 24 * 60 * 60;

const opcoesCookie = {
  httpOnly: true,
  sameSite: "lax",
  secure: PRODUCAO, // em produção o cookie só vai por HTTPS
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

// "Sair": apaga o cookie e também invalida o token no servidor até ele vencer
export async function sairDaSessao(req, res) {
  const token = req.cookies?.[NOME_COOKIE];
  encerrarSessao(res);
  if (!token) return;
  let dados;
  try {
    dados = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return; // vencido ou adulterado, já não vale
  }
  if (!dados.jti) return;
  await prisma.sessaoEncerrada.upsert({
    where: { jti: dados.jti },
    create: { jti: dados.jti, expiraEm: new Date(dados.exp * 1000) },
    update: {}
  });
}

// tira da lista os tokens que já venceram (limpeza diária)
export async function limparSessoesEncerradas() {
  const { count } = await prisma.sessaoEncerrada.deleteMany({ where: { expiraEm: { lt: new Date() } } });
  return count;
}

// lê o cookie e coloca a pessoa em req.usuario. Quem não está logado passa direto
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

  // token sem jti é de antes do "Sair" no servidor: pede para entrar de novo
  if (!dados.jti) {
    encerrarSessao(res);
    return next();
  }

  const [usuario, encerrada] = await Promise.all([
    buscarPorId(dados.sub),
    prisma.sessaoEncerrada.findUnique({ where: { jti: dados.jti }, select: { jti: true } })
  ]);
  if (!usuario || usuario.versaoSessao !== dados.v || encerrada) {
    encerrarSessao(res); // conta apagada, senha trocada ou já saiu
    return next();
  }

  req.usuario = usuario;
  next();
}

// para as rotas que precisam de login (vem depois do lerSessao)
export function exigirLogin(req, res, next) {
  if (!req.usuario) {
    return res.status(401).json({ erro: "Faça login para continuar." });
  }
  next();
}
