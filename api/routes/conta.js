// /api/conta: editar perfil, trocar senha e excluir a conta (todas exigem login)
import { Router } from "express";
import { validar } from "../middlewares/validar.js";
import { exigirLogin, iniciarSessao, encerrarSessao } from "../middlewares/sessao.js";
import { limiteLogin } from "../middlewares/limites.js";
import * as esquemas from "./esquemas.js";
import {
  atualizarPerfil, pedirTrocaDeEmail, trocarSenha, excluirUsuario, senhaConfere, paraPublico
} from "../db/usuarios.js";
import { enviarLinkTrocaEmail } from "../email.js";
import { waitUntil } from "@vercel/functions";

const FRONT_URL = process.env.FRONT_URL || "http://localhost:5173";

export const rotasConta = Router();
rotasConta.use(exigirLogin);

// O e-mail não muda na hora: vai um link para o endereço novo e a troca só acontece no clique.
// Se o e-mail novo já for de outra conta, nada é enviado, mas a resposta é a mesma (não dá
// para descobrir pela tela da conta quem tem conta na Cápsula).
rotasConta.patch("/", validar(esquemas.editarPerfil), async (req, res) => {
  const { email, ...resto } = req.dados;
  const usuario = Object.values(resto).some((v) => v !== undefined)
    ? await atualizarPerfil(req.usuario.id, resto)
    : req.usuario;

  let emailPendente = null;
  if (email !== undefined && paraPublico(req.usuario).email !== email) {
    emailPendente = email;
    const token = await pedirTrocaDeEmail(req.usuario, email);
    if (token) {
      waitUntil(
        enviarLinkTrocaEmail({ para: email, nome: usuario.nome, link: `${FRONT_URL}/confirmar-email?token=${token}` })
          .catch((erro) => console.error("[e-mail] falha ao enviar o link de troca de e-mail:", erro.message))
      );
    }
  }
  res.json({
    usuario: paraPublico(usuario),
    ...(emailPendente && {
      emailPendente,
      mensagem: `Enviamos um link para ${emailPendente}. Seu e-mail só muda depois que você abrir esse link.`
    })
  });
});

// troca a senha, derruba as outras sessões e mantém esta logada com um token novo
rotasConta.patch("/senha", limiteLogin, validar(esquemas.trocarSenha), async (req, res) => {
  if (!(await senhaConfere(req.usuario, req.dados.senhaAtual))) {
    return res.status(400).json({ erro: "Senha atual incorreta.", campos: { senhaAtual: "Senha atual incorreta." } });
  }
  const usuario = await trocarSenha(req.usuario.id, req.dados.novaSenha);
  iniciarSessao(res, usuario);
  res.json({ ok: true });
});

// as duas rotas que conferem a senha usam o mesmo limite do login (só as falhas contam)

// apaga a conta e todas as cápsulas salvas (pede a senha para confirmar)
rotasConta.delete("/", limiteLogin, validar(esquemas.excluirConta), async (req, res) => {
  if (!(await senhaConfere(req.usuario, req.dados.senha))) {
    return res.status(400).json({ erro: "Senha incorreta.", campos: { senha: "Senha incorreta." } });
  }
  await excluirUsuario(req.usuario.id);
  encerrarSessao(res);
  res.json({ ok: true });
});
