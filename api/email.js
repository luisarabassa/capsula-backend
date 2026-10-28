// Envio de e-mails (por enquanto só o link de "esqueci minha senha").
// Com SMTP_USER e SMTP_PASS no .env, envia de verdade (ex.: Gmail com senha de app).
// Sem eles, só mostra o e-mail no terminal, para testar no computador.
import nodemailer from "nodemailer";

const configurado = Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);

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
    console.log(`\n[e-mail] (SMTP não configurado, só no terminal)\nPara: ${para}\nAssunto: ${assunto}\n${texto}\n`);
    return;
  }
  await transporte.sendMail({ from: REMETENTE, to: para, subject: assunto, text: texto, html });
  console.log(`[e-mail] "${assunto}" enviado.`);
}

function escaparHtml(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function enviarLinkRedefinicao({ para, nome, link }) {
  const primeiroNome = nome.split(" ")[0];
  return enviar({
    para,
    assunto: "Redefinir sua senha da Cápsula",
    texto:
      `Oi, ${primeiroNome}!\n\n` +
      `Recebemos um pedido para redefinir a senha da sua conta na Cápsula. ` +
      `Para criar uma senha nova, abra o link abaixo (ele vale por 30 minutos e só pode ser usado uma vez):\n\n` +
      `${link}\n\n` +
      `Se não foi você, é só ignorar este e-mail: sua senha continua a mesma.`,
    html:
      `<p>Oi, ${escaparHtml(primeiroNome)}!</p>` +
      `<p>Recebemos um pedido para redefinir a senha da sua conta na Cápsula. ` +
      `O link abaixo vale por 30 minutos e só pode ser usado uma vez.</p>` +
      `<p><a href="${escaparHtml(link)}">Criar uma senha nova</a></p>` +
      `<p>Se não foi você, é só ignorar este e-mail: sua senha continua a mesma.</p>`
  });
}
