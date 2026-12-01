// /api/auth: cadastro (com confirmação por e-mail), login, logout, quem está logado,
// esqueci/redefinir senha e os links enviados por e-mail
import { Router } from "express";
import { FRONT_URL } from "../config.js";
import { validar } from "../middlewares/validar.js";
import { iniciarSessao, encerrarSessao, sairDaSessao } from "../middlewares/sessao.js";
import { limiteLogin, limiteLinks, limiteCadastro, limiteEsqueciSenha, podeEnviarEmail } from "../middlewares/limites.js";
import * as esquemas from "./esquemas.js";
import {
  registrarCadastro, confirmarEmailComToken, confirmarTrocaDeSenha, conferirCredenciais, paraPublico, buscarPorId,
  criarTokenRedefinicao, redefinirSenhaComToken
} from "../db/usuarios.js";
import {
  enviarEmSegundoPlano, enviarLinkRedefinicao, enviarLinkConfirmacao, enviarAvisoContaExistente, enviarAvisoEmailTrocado
} from "../email.js";
import { hashIp } from "../db/cripto.js";
import { salvarPendenteNaConta } from "../db/capsulas.js";

export const rotasAuth = Router();

const MENSAGEM_CADASTRO = "Enviamos um link de confirmação para o seu e-mail. Abra o link para ativar sua conta (se não chegar em alguns minutos, confira a caixa de spam).";

// A resposta é sempre a mesma e sai na hora, exista ou não conta com o e-mail: ninguém descobre
// pelo cadastro (nem pelo tempo da resposta) quem tem conta na Cápsula. O cadastro em si e o
// e-mail acontecem em segundo plano. A conta só passa a entrar depois do clique no link;
// se o e-mail já tinha conta, a dona recebe um aviso no lugar do link.
// No máximo 3 e-mails por hora para o mesmo endereço: ninguém usa o cadastro para lotar a caixa
// de outra pessoa (passou disso, nada acontece).
rotasAuth.post("/cadastro", limiteCadastro, validar(esquemas.cadastro), (req, res) => {
  const dados = req.dados;
  const rede = hashIp(req.ip);
  enviarEmSegundoPlano(
    (async () => {
      if (!(await podeEnviarEmail("cadastro", dados.email))) return;
      const { tipo, usuario, token } = await registrarCadastro(dados, rede);
      if (tipo === "existente") {
        return enviarAvisoContaExistente({
          para: dados.email,
          nome: usuario.nome,
          linkEntrar: `${FRONT_URL}/login`,
          linkSenha: `${FRONT_URL}/esqueci-senha`
        });
      }
      return enviarLinkConfirmacao({ para: dados.email, nome: usuario.nome, link: `${FRONT_URL}/confirmar-email?token=${token}` });
    })(),
    "o e-mail do cadastro"
  );
  res.status(202).json({ ok: true, mensagem: MENSAGEM_CADASTRO });
});

// clique no link do e-mail (cadastro ou troca de e-mail): confirma e já deixa a pessoa logada.
// No cadastro, pede também a senha escolhida (ver confirmarEmailComToken): sem ela, responde
// { precisaSenha: true } e o front mostra o campo.
// Se a pessoa tinha clicado em "Salvar" antes do cadastro, a cápsula é salva agora, mesmo que o
// link seja aberto em outro aparelho. capsulaSalva: o id dela, ou null se não deu (a cápsula já
// tinha mais de 24 h ou passou do limite de salvas).
rotasAuth.post("/confirmar-email", limiteLinks, validar(esquemas.confirmarEmail), async (req, res) => {
  const confirmado = await confirmarEmailComToken(req.dados.token, req.dados.senha);
  if (!confirmado) {
    return res.status(400).json({ erro: "Este link é inválido ou expirou. Faça o cadastro de novo para receber outro." });
  }
  if (confirmado.precisaSenha) return res.json({ precisaSenha: true });
  if (confirmado.senhaErrada) {
    return res.status(400).json({ erro: "Senha incorreta.", campos: { senha: "Senha incorreta. Use a senha que você escolheu no cadastro." } });
  }

  let { usuario } = confirmado;
  if (confirmado.emailAntigo) {
    enviarEmSegundoPlano(enviarAvisoEmailTrocado({ para: confirmado.emailAntigo, nome: usuario.nome }), "o aviso de e-mail trocado");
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

// a resposta é sempre a mesma, exista ou não conta com o e-mail.
// Responde antes de mexer no banco: criar o link (apagar o antigo e gravar o novo) só acontece
// quando a conta existe, e essas gravações deixavam a resposta uns 3 ms mais lenta nesse caso
// (medido em 01/12) — dava para descobrir quem tem conta pelo tempo. Agora o tempo é o mesmo.
rotasAuth.post("/esqueci-senha", limiteEsqueciSenha, validar(esquemas.esqueciSenha), (req, res) => {
  const { email } = req.dados;
  enviarEmSegundoPlano(
    podeEnviarEmail("redefinicao", email)
      .then((pode) => pode && criarTokenRedefinicao(email))
      .then((criado) => {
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
rotasAuth.post("/confirmar-troca-senha", limiteLinks, validar(esquemas.confirmarTrocaSenha), async (req, res) => {
  const ok = await confirmarTrocaDeSenha(req.dados.token);
  if (!ok) {
    return res.status(400).json({ erro: "Este link é inválido ou expirou. Peça a troca de senha de novo na sua conta." });
  }
  encerrarSessao(res);
  res.json({ ok: true, mensagem: "Senha alterada. Entre com a senha nova." });
});

rotasAuth.post("/redefinir-senha", limiteLinks, validar(esquemas.redefinirSenha), async (req, res) => {
  const ok = await redefinirSenhaComToken(req.dados.token, req.dados.novaSenha);
  if (!ok) {
    return res.status(400).json({ erro: "Este link é inválido ou expirou. Peça um novo." });
  }
  encerrarSessao(res);
  res.json({ ok: true, mensagem: "Senha alterada. Entre com a senha nova." });
});
