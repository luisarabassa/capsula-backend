// /api/auth: cadastro, login, logout, "esqueci a senha" e os links que vão por e-mail
import { Router } from "express";
import { FRONT_URL } from "../config.js";
import { validar } from "../middlewares/validar.js";
import { iniciarSessao, encerrarSessao, sairDaSessao } from "../middlewares/sessao.js";
import { limiteLogin, limiteLoginPorEmail, limiteLinks, limiteCadastro, limiteEsqueciSenha, podeEnviarEmail } from "../middlewares/limites.js";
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

// cadastro: a resposta é sempre a mesma e sai na hora, então nem pela mensagem nem pelo tempo dá
// para saber quem tem conta. O cadastro e o e-mail ficam em segundo plano. A conta só vale depois
// do clique no link; se o e-mail já tinha conta, a dona recebe um aviso no lugar do link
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
// No cadastro pede também a senha escolhida; sem ela responde { precisaSenha: true }.
// Se a pessoa clicou em "Salvar" antes de se cadastrar, a cápsula é salva agora
// (capsulaSalva é o id dela, ou null se passou de 24 h ou do limite de salvas)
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
        usuario = (await buscarPorId(usuario.id)) ?? usuario; // pega a faixa etária que veio da cápsula
      }
    } catch (erro) {
      console.error("[banco] não foi possível salvar a cápsula do cadastro:", erro.message);
    }
  }
  iniciarSessao(res, usuario);
  res.json({ usuario: paraPublico(usuario), capsulaSalva });
});

rotasAuth.post("/login", limiteLogin, limiteLoginPorEmail, validar(esquemas.login), async (req, res) => {
  const usuario = await conferirCredenciais(req.dados.email, req.dados.senha);
  if (!usuario) {
    // mesma mensagem para e-mail sem conta, conta não confirmada e senha errada
    return res.status(401).json({ erro: "E-mail ou senha incorretos. Se você acabou de se cadastrar, confirme seu e-mail pelo link que enviamos." });
  }
  iniciarSessao(res, usuario);
  res.json({ usuario: paraPublico(usuario) });
});

// sai só deste aparelho (os outros continuam logados)
rotasAuth.post("/logout", async (req, res) => {
  await sairDaSessao(req, res);
  res.json({ ok: true });
});

// o front chama ao abrir o site para saber se tem alguém logado
rotasAuth.get("/eu", (req, res) => {
  res.json({ usuario: req.usuario ? paraPublico(req.usuario) : null });
});

// "esqueci a senha": responde antes de mexer no banco. Criar o link só acontece quando a conta
// existe e deixava a resposta um pouco mais lenta, então dava para descobrir quem tem conta pelo tempo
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

// clique no link da troca de senha: a senha nova passa a valer e todas as sessões caem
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
