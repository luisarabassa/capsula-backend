// Envio de e-mails: redefinição de senha, confirmação de e-mail (cadastro e troca de e-mail)
// e o aviso para quem tenta criar uma conta com um e-mail que já tem conta.
// Com SMTP_USER e SMTP_PASS no .env, envia de verdade (ex.: Gmail com senha de app).
// Sem eles, só mostra o e-mail no terminal, para testar no computador. Em produção, sem SMTP
// o e-mail não é mostrado: o texto tem links de uso único (confirmação, senha) e o endereço da
// pessoa, que não podem parar nos logs da hospedagem.
import nodemailer from "nodemailer";
import { waitUntil } from "@vercel/functions";
import { PRODUCAO } from "./config.js";

const configurado = Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);

if (PRODUCAO && !configurado) {
  console.error("[e-mail] AVISO: SMTP_USER e SMTP_PASS não configurados. Nenhum e-mail será enviado (cadastro, troca de e-mail e de senha não vão funcionar).");
}

const transporte = configurado
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT) || 465,
      secure: (Number(process.env.SMTP_PORT) || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    })
  : null;

const REMETENTE = process.env.EMAIL_REMETENTE || `Cápsula <${process.env.SMTP_USER || "nao-responda@capsula.local"}>`;

async function enviar({ para, assunto, texto, html }) {
  if (!transporte) {
    if (PRODUCAO) throw new Error(`SMTP não configurado: "${assunto}" não foi enviado.`);
    console.log(`\n[e-mail] (SMTP não configurado, só no terminal)\nPara: ${para}\nAssunto: ${assunto}\n${texto}\n`);
    return;
  }
  await transporte.sendMail({ from: REMETENTE, to: para, subject: assunto, text: texto, html });
  console.log(`[e-mail] "${assunto}" enviado.`);
}

// e-mails saem sem await nas rotas: a resposta não pode demorar mais num caso do que no outro
// (ex.: e-mail com ou sem conta). Na Vercel, o waitUntil mantém a função viva até o envio.
export function enviarEmSegundoPlano(promessa, descricao) {
  waitUntil(promessa.catch((erro) => console.error(`[e-mail] falha ao enviar ${descricao}:`, erro.message)));
}

function escaparHtml(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

const primeiroNomeDe = (nome) => nome.split(" ")[0];

// pedaço comum dos e-mails com botão: texto em HTML escapado + link
function htmlComLink({ primeiroNome, paragrafo, link, botao, rodape }) {
  return (
    `<p>Oi, ${escaparHtml(primeiroNome)}!</p>` +
    `<p>${escaparHtml(paragrafo)}</p>` +
    (link ? `<p><a href="${escaparHtml(link)}">${escaparHtml(botao)}</a></p>` : "") +
    `<p>${escaparHtml(rodape)}</p>`
  );
}

export function enviarLinkRedefinicao({ para, nome, link }) {
  const primeiroNome = primeiroNomeDe(nome);
  const paragrafo = "Recebemos um pedido para redefinir a senha da sua conta na Cápsula. Para criar uma senha nova, abra o link abaixo (ele vale por 30 minutos e só pode ser usado uma vez).";
  const rodape = "Se não foi você, é só ignorar este e-mail: sua senha continua a mesma.";
  return enviar({
    para,
    assunto: "Redefinir sua senha da Cápsula",
    texto: `Oi, ${primeiroNome}!\n\n${paragrafo}\n\n${link}\n\n${rodape}`,
    html: htmlComLink({ primeiroNome, paragrafo, link, botao: "Criar uma senha nova", rodape })
  });
}

export function enviarLinkConfirmacao({ para, nome, link }) {
  const primeiroNome = primeiroNomeDe(nome);
  const paragrafo = "Falta só um passo para criar sua conta na Cápsula: abra o link abaixo e digite a senha que você escolheu no cadastro (o link vale por 2 horas e só pode ser usado uma vez).";
  const rodape = "Se não foi você que se cadastrou, é só ignorar este e-mail: nenhuma conta será criada.";
  return enviar({
    para,
    assunto: "Confirme seu e-mail na Cápsula",
    texto: `Oi, ${primeiroNome}!\n\n${paragrafo}\n\n${link}\n\n${rodape}`,
    html: htmlComLink({ primeiroNome, paragrafo, link, botao: "Confirmar meu e-mail", rodape })
  });
}

// alguém tentou se cadastrar com um e-mail que já tem conta: a dona do e-mail é avisada
// (e a tela de cadastro mostrou a mesma mensagem de sempre, sem revelar nada)
export function enviarAvisoContaExistente({ para, nome, linkEntrar, linkSenha }) {
  const primeiroNome = primeiroNomeDe(nome);
  const paragrafo = "Alguém tentou criar uma conta na Cápsula com este e-mail, mas você já tem uma conta aqui. Se foi você, é só entrar. Se esqueceu a senha, crie uma nova pelo segundo link.";
  const rodape = "Se não foi você, ignore este e-mail: sua conta e sua senha continuam as mesmas.";
  return enviar({
    para,
    assunto: "Você já tem uma conta na Cápsula",
    texto: `Oi, ${primeiroNome}!\n\n${paragrafo}\n\nEntrar: ${linkEntrar}\nEsqueci minha senha: ${linkSenha}\n\n${rodape}`,
    html:
      `<p>Oi, ${escaparHtml(primeiroNome)}!</p>` +
      `<p>${escaparHtml(paragrafo)}</p>` +
      `<p><a href="${escaparHtml(linkEntrar)}">Entrar na minha conta</a> · <a href="${escaparHtml(linkSenha)}">Criar uma senha nova</a></p>` +
      `<p>${escaparHtml(rodape)}</p>`
  });
}

export function enviarLinkTrocaSenha({ para, nome, link }) {
  const primeiroNome = primeiroNomeDe(nome);
  const paragrafo = "Recebemos um pedido para trocar a senha da sua conta na Cápsula. A senha nova só passa a valer depois que você abrir o link abaixo (ele vale por 30 minutos e só pode ser usado uma vez). Depois disso, sua conta é desconectada de todos os aparelhos.";
  const rodape = "Se não foi você, não abra o link: sua senha continua a mesma. Recomendamos trocar sua senha, porque alguém pode ter entrado na sua conta.";
  return enviar({
    para,
    assunto: "Confirme a troca de senha na Cápsula",
    texto: `Oi, ${primeiroNome}!\n\n${paragrafo}\n\n${link}\n\n${rodape}`,
    html: htmlComLink({ primeiroNome, paragrafo, link, botao: "Confirmar a senha nova", rodape })
  });
}

// depois da troca de e-mail: o endereço antigo fica sabendo (se não foi a dona, ela age rápido)
export function enviarAvisoEmailTrocado({ para, nome }) {
  const primeiroNome = primeiroNomeDe(nome);
  const paragrafo = "O e-mail da sua conta na Cápsula foi trocado e este endereço não está mais ligado a ela.";
  const rodape = "Se não foi você, responda este e-mail ou fale com a equipe da Cápsula.";
  return enviar({
    para,
    assunto: "O e-mail da sua conta na Cápsula foi trocado",
    texto: `Oi, ${primeiroNome}!\n\n${paragrafo}\n\n${rodape}`,
    html: htmlComLink({ primeiroNome, paragrafo, link: null, botao: "", rodape })
  });
}

export function enviarLinkTrocaEmail({ para, nome, link }) {
  const primeiroNome = primeiroNomeDe(nome);
  const paragrafo = "Recebemos um pedido para usar este e-mail na sua conta da Cápsula. Para confirmar a troca, abra o link abaixo (ele vale por 2 horas e só pode ser usado uma vez).";
  const rodape = "Se não foi você, ignore este e-mail: nada muda.";
  return enviar({
    para,
    assunto: "Confirme seu novo e-mail na Cápsula",
    texto: `Oi, ${primeiroNome}!\n\n${paragrafo}\n\n${link}\n\n${rodape}`,
    html: htmlComLink({ primeiroNome, paragrafo, link, botao: "Confirmar o novo e-mail", rodape })
  });
}
