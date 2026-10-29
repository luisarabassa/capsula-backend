// /api/auth: cadastro, login, logout, quem está logado, esqueci/redefinir senha
import { Router } from "express";
import { validar } from "../middlewares/validar.js";
import { iniciarSessao, encerrarSessao } from "../middlewares/sessao.js";
import { limiteLogin, limiteCadastro, limiteEsqueciSenha } from "../middlewares/limites.js";
import * as esquemas from "./esquemas.js";
import {
  criarUsuario, conferirCredenciais, paraPublico, emailDuplicado,
  criarTokenRedefinicao, redefinirSenhaComToken
} from "../db/usuarios.js";
import { enviarLinkRedefinicao } from "../email.js";
import { waitUntil } from "@vercel/functions";

const FRONT_URL = process.env.FRONT_URL || "http://localhost:5173";

export const rotasAuth = Router();

// cria a conta e já deixa a pessoa logada
rotasAuth.post("/cadastro", limiteCadastro, validar(esquemas.cadastro), async (req, res) => {
  let usuario;
  try {
    usuario = await criarUsuario(req.dados);
  } catch (erro) {
    if (emailDuplicado(erro)) {
      return res.status(409).json({
        erro: "Já existe uma conta com este e-mail.",
        campos: { email: "Já existe uma conta com este e-mail. Tente entrar ou recuperar a senha." }
      });
    }
    throw erro;
  }
  iniciarSessao(res, usuario);
  res.status(201).json({ usuario: paraPublico(usuario) });
});

rotasAuth.post("/login", limiteLogin, validar(esquemas.login), async (req, res) => {
  const usuario = await conferirCredenciais(req.dados.email, req.dados.senha);
  if (!usuario) {
    // mesma mensagem para e-mail inexistente e senha errada
    return res.status(401).json({ erro: "E-mail ou senha incorretos." });
  }
  iniciarSessao(res, usuario);
  res.json({ usuario: paraPublico(usuario) });
});

rotasAuth.post("/logout", (req, res) => {
  encerrarSessao(res);
  res.json({ ok: true });
});

// o front chama ao abrir o site para saber se a pessoa está logada
rotasAuth.get("/eu", (req, res) => {
  res.json({ usuario: req.usuario ? paraPublico(req.usuario) : null });
});

// a resposta é sempre a mesma, exista ou não conta com o e-mail
rotasAuth.post("/esqueci-senha", limiteEsqueciSenha, validar(esquemas.esqueciSenha), async (req, res) => {
  const criado = await criarTokenRedefinicao(req.dados.email);
  if (criado) {
    const link = `${FRONT_URL}/redefinir-senha?token=${criado.token}`;
    // sem await: a resposta não demora mais quando a conta existe (o que entregaria quem tem conta).
    // Na Vercel, a função pode ser congelada assim que responde; o waitUntil a mantém viva até
    // o e-mail sair. No computador ele não muda nada (o servidor continua rodando).
    waitUntil(
      enviarLinkRedefinicao({ para: req.dados.email, nome: criado.usuario.nome, link })
        .catch((erro) => console.error("[e-mail] falha ao enviar o link de redefinição:", erro.message))
    );
  }
  res.json({ ok: true, mensagem: "Se houver uma conta com este e-mail, enviamos um link para criar uma senha nova." });
});

rotasAuth.post("/redefinir-senha", validar(esquemas.redefinirSenha), async (req, res) => {
  const ok = await redefinirSenhaComToken(req.dados.token, req.dados.novaSenha);
  if (!ok) {
    return res.status(400).json({ erro: "Este link é inválido ou expirou. Peça um novo." });
  }
  encerrarSessao(res);
  res.json({ ok: true, mensagem: "Senha alterada. Entre com a senha nova." });
});
