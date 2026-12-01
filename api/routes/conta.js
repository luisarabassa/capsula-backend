// /api/conta: editar perfil, trocar senha e excluir a conta (todas exigem login)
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

// O e-mail não muda na hora: pede a senha atual, vai um link para o endereço novo e a troca só
// acontece no clique. Se o e-mail novo já for de outra conta, nada é enviado, mas a resposta é a
// mesma (não dá para descobrir pela tela da conta quem tem conta na Cápsula).
// A senha é conferida antes de qualquer mudança: errou, nada muda (conta no limite do login).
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
    // no máximo 3 por hora para o mesmo endereço (a conta não vira um jeito de mandar e-mail para outra pessoa)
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

// troca de senha: confere a senha atual e manda um link para o e-mail da conta. A senha nova só
// vale depois do clique (POST /api/auth/confirmar-troca-senha), que derruba todas as sessões.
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
