// /api/auth: cadastro (com confirmação por e-mail), login, logout, quem está logado,
// esqueci/redefinir senha
import { Router } from "express";
import { validar } from "../middlewares/validar.js";
import { iniciarSessao, encerrarSessao, sairDaSessao } from "../middlewares/sessao.js";
import { limiteLogin, limiteCadastro, limiteEsqueciSenha } from "../middlewares/limites.js";
import * as esquemas from "./esquemas.js";
import {
  registrarCadastro, confirmarEmailComToken, confirmarTrocaDeSenha, conferirCredenciais, paraPublico, buscarPorId,
  criarTokenRedefinicao, redefinirSenhaComToken
} from "../db/usuarios.js";
import { enviarLinkRedefinicao, enviarLinkConfirmacao, enviarAvisoContaExistente, enviarAvisoEmailTrocado } from "../email.js";
import { waitUntil } from "@vercel/functions";
import { hashIp } from "../db/cripto.js";
import { salvarPendenteNaConta } from "../db/capsulas.js";

const FRONT_URL = process.env.FRONT_URL || "http://localhost:5173";

export const rotasAuth = Router();

// e-mails saem sem await: a resposta não pode demorar mais num caso do que no outro.
// Na Vercel, o waitUntil mantém a função viva até o e-mail sair.
function enviarDepois(promessa, descricao) {
  waitUntil(promessa.catch((erro) => console.error(`[e-mail] falha ao enviar ${descricao}:`, erro.message)));
}

const MENSAGEM_CADASTRO = "Enviamos um link de confirmação para o seu e-mail. Abra o link para ativar sua conta (se não chegar em alguns minutos, confira a caixa de spam).";

// A resposta é sempre a mesma, exista ou não conta com o e-mail: ninguém descobre pelo
// cadastro quem tem conta na Cápsula. A conta só passa a entrar depois do clique no link;
// se o e-mail já tinha conta, a dona recebe um aviso no lugar do link.
rotasAuth.post("/cadastro", limiteCadastro, validar(esquemas.cadastro), async (req, res) => {
  const { tipo, usuario, token } = await registrarCadastro(req.dados, hashIp(req.ip));
  if (tipo === "existente") {
    enviarDepois(
      enviarAvisoContaExistente({
        para: req.dados.email,
        nome: usuario.nome,
        linkEntrar: `${FRONT_URL}/login`,
        linkSenha: `${FRONT_URL}/esqueci-senha`
      }),
      "o aviso de conta existente"
    );
  } else {
    enviarDepois(
      enviarLinkConfirmacao({ para: req.dados.email, nome: usuario.nome, link: `${FRONT_URL}/confirmar-email?token=${token}` }),
      "o link de confirmação"
    );
  }
  res.status(202).json({ ok: true, mensagem: MENSAGEM_CADASTRO });
});

// clique no link do e-mail (cadastro ou troca de e-mail): confirma e já deixa a pessoa logada.
// Se a pessoa tinha clicado em "Salvar" antes do cadastro, a cápsula é salva agora, mesmo que o
// link seja aberto em outro aparelho. capsulaSalva: o id dela, ou null se não deu (a cápsula já tinha mais de 24 h ou passou do limite de salvas).
rotasAuth.post("/confirmar-email", validar(esquemas.confirmarEmail), async (req, res) => {
  const confirmado = await confirmarEmailComToken(req.dados.token);
  if (!confirmado) {
    return res.status(400).json({ erro: "Este link é inválido ou expirou. Faça o cadastro de novo para receber outro." });
  }
  let { usuario } = confirmado;
  if (confirmado.emailAntigo) {
    enviarDepois(enviarAvisoEmailTrocado({ para: confirmado.emailAntigo, nome: usuario.nome }), "o aviso de e-mail trocado");
  }
  let capsulaSalva = null;
  if (confirmado.capsulaId) {
    try {
      const resultado = await salvarPendenteNaConta(confirmado.capsulaId, usuario.id);
      if (resultado === "salva" || resultado === "ja-salva") {
        capsulaSalva = confirmado.capsulaId;
        usuario = (await buscarPorId(usuario.id)) ?? usuario; // a faixa etária da cápsula vai para o perfil
      }
    } catch (erro) {
      console.error("[banco] não foi possível salvar a cápsula do cadastro:", erro.message);
    }
  }
  iniciarSessao(res, usuario);
  res.json({ usuario: paraPublico(usuario), capsulaSalva });
});

rotasAuth.post("/login", limiteLogin, validar(esquemas.login), async (req, res) => {
  const usuario = await conferirCredenciais(req.dados.email, req.dados.senha);
  if (!usuario) {
    // mesma mensagem para e-mail inexistente, conta ainda não confirmada e senha errada
    return res.status(401).json({ erro: "E-mail ou senha incorretos. Se você acabou de se cadastrar, confirme seu e-mail pelo link que enviamos." });
  }
  iniciarSessao(res, usuario);
  res.json({ usuario: paraPublico(usuario) });
});

// apaga o cookie e invalida este login no servidor (os outros aparelhos continuam logados)
rotasAuth.post("/logout", async (req, res) => {
  await sairDaSessao(req, res);
  res.json({ ok: true });
});

// o front chama ao abrir o site para saber se a pessoa está logada
rotasAuth.get("/eu", (req, res) => {
  res.json({ usuario: req.usuario ? paraPublico(req.usuario) : null });
});

// a resposta é sempre a mesma, exista ou não conta com o e-mail
// Responde antes de mexer no banco: criar o link (apagar o antigo e gravar o novo) só acontece
// quando a conta existe, e essas gravações deixavam a resposta uns 3 ms mais lenta nesse caso
// (medido em 01/12) — dava para descobrir quem tem conta pelo tempo. Agora o tempo é o mesmo.
// Na Vercel, o waitUntil mantém a função viva até o link ser criado e o e-mail sair.
rotasAuth.post("/esqueci-senha", limiteEsqueciSenha, validar(esquemas.esqueciSenha), (req, res) => {
  const { email } = req.dados;
  enviarDepois(
    criarTokenRedefinicao(email).then((criado) => {
      if (!criado) return;
      const link = `${FRONT_URL}/redefinir-senha?token=${criado.token}`;
      return enviarLinkRedefinicao({ para: email, nome: criado.usuario.nome, link });
    }),
    "o link de redefinição"
  );
  res.json({ ok: true, mensagem: "Se houver uma conta com este e-mail, enviamos um link para criar uma senha nova." });
});

// clique no link da troca de senha pedida na conta: a senha nova passa a valer e todas as
// sessões caem (inclusive a deste navegador); a pessoa entra de novo com a senha nova
rotasAuth.post("/confirmar-troca-senha", validar(esquemas.confirmarTrocaSenha), async (req, res) => {
  const ok = await confirmarTrocaDeSenha(req.dados.token);
  if (!ok) {
    return res.status(400).json({ erro: "Este link é inválido ou expirou. Peça a troca de senha de novo na sua conta." });
  }
  encerrarSessao(res);
  res.json({ ok: true, mensagem: "Senha alterada. Entre com a senha nova." });
});

rotasAuth.post("/redefinir-senha", validar(esquemas.redefinirSenha), async (req, res) => {
  const ok = await redefinirSenhaComToken(req.dados.token, req.dados.novaSenha);
  if (!ok) {
    return res.status(400).json({ erro: "Este link é inválido ou expirou. Peça um novo." });
  }
  encerrarSessao(res);
  res.json({ ok: true, mensagem: "Senha alterada. Entre com a senha nova." });
});
