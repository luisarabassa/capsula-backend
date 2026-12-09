// /api/conta: editar o perfil, trocar a senha e excluir a conta (tudo com login)
import { Router } from "express";
import { FRONT_URL } from "../config.js";
import { validar } from "../middlewares/validar.js";
import { exigirLogin, encerrarSessao } from "../middlewares/sessao.js";
import { limiteLogin, podeEnviarEmail } from "../middlewares/limites.js";
import * as esquemas from "./esquemas.js";
import {
  atualizarPerfil, pedirTrocaDeEmail, pedirTrocaDeSenha, excluirUsuario, senhaConfere, paraPublico
} from "../db/usuarios.js";
import { enviarEmSegundoPlano, enviarLinkTrocaEmail, enviarLinkTrocaSenha } from "../email.js";

export const rotasConta = Router();
rotasConta.use(exigirLogin);

// editar o perfil. O e-mail não muda na hora: pede a senha atual, manda um link para o endereço
// novo e só troca no clique. Se o e-mail novo já tiver conta, nada é enviado, mas a resposta é a mesma.
// As rotas que conferem a senha usam o mesmo limite do login
rotasConta.patch("/", limiteLogin, validar(esquemas.editarPerfil), async (req, res) => {
  const { email, senhaAtual, ...resto } = req.dados;
  const mudaEmail = email !== undefined && paraPublico(req.usuario).email !== email;
  if (mudaEmail) {
    if (!senhaAtual) {
      return res.status(400).json({ erro: "Informe sua senha para trocar o e-mail.", campos: { senhaAtual: "Informe sua senha para trocar o e-mail." } });
    }
    if (!(await senhaConfere(req.usuario, senhaAtual))) {
      return res.status(400).json({ erro: "Senha incorreta.", campos: { senhaAtual: "Senha incorreta." } });
    }
  }

  const usuario = Object.values(resto).some((v) => v !== undefined)
    ? await atualizarPerfil(req.usuario.id, resto)
    : req.usuario;

  let emailPendente = null;
  if (mudaEmail) {
    emailPendente = email;
    // no máximo 3 por hora para o mesmo endereço
    const token = (await podeEnviarEmail("troca-email", email)) ? await pedirTrocaDeEmail(req.usuario, email) : null;
    if (token) {
      enviarEmSegundoPlano(
        enviarLinkTrocaEmail({ para: email, nome: usuario.nome, link: `${FRONT_URL}/confirmar-email?token=${token}` }),
        "o link de troca de e-mail"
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

// troca de senha: confere a senha atual e manda um link para o e-mail da conta.
// A senha nova só vale depois do clique (POST /api/auth/confirmar-troca-senha)
rotasConta.patch("/senha", limiteLogin, validar(esquemas.trocarSenha), async (req, res) => {
  if (!(await senhaConfere(req.usuario, req.dados.senhaAtual))) {
    return res.status(400).json({ erro: "Senha atual incorreta.", campos: { senhaAtual: "Senha atual incorreta." } });
  }
  const token = await pedirTrocaDeSenha(req.usuario, req.dados.novaSenha);
  const email = paraPublico(req.usuario).email;
  enviarEmSegundoPlano(
    enviarLinkTrocaSenha({ para: email, nome: req.usuario.nome, link: `${FRONT_URL}/confirmar-senha?token=${token}` }),
    "o link de troca de senha"
  );
  res.json({ ok: true, mensagem: `Enviamos um link para ${email}. Sua senha só muda depois que você abrir esse link.` });
});

// apaga a conta e as cápsulas salvas (pede a senha para confirmar)
rotasConta.delete("/", limiteLogin, validar(esquemas.excluirConta), async (req, res) => {
  if (!(await senhaConfere(req.usuario, req.dados.senha))) {
    return res.status(400).json({ erro: "Senha incorreta.", campos: { senha: "Senha incorreta." } });
  }
  await excluirUsuario(req.usuario.id);
  encerrarSessao(res);
  res.json({ ok: true });
});
