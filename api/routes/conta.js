// /api/conta: editar perfil, trocar senha e excluir a conta (todas exigem login)
import { Router } from "express";
import { validar } from "../middlewares/validar.js";
import { exigirLogin, iniciarSessao, encerrarSessao } from "../middlewares/sessao.js";
import { limiteLogin } from "../middlewares/limites.js";
import * as esquemas from "./esquemas.js";
import {
  atualizarPerfil, trocarSenha, excluirUsuario, senhaConfere, paraPublico, emailDuplicado
} from "../db/usuarios.js";

export const rotasConta = Router();
rotasConta.use(exigirLogin);

rotasConta.patch("/", validar(esquemas.editarPerfil), async (req, res) => {
  let usuario;
  try {
    usuario = await atualizarPerfil(req.usuario.id, req.dados);
  } catch (erro) {
    if (emailDuplicado(erro)) {
      return res.status(409).json({
        erro: "Já existe uma conta com este e-mail.",
        campos: { email: "Já existe uma conta com este e-mail." }
      });
    }
    throw erro;
  }
  res.json({ usuario: paraPublico(usuario) });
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
