// Limites de uso contra robôs (testar senhas, criar contas em massa, mandar e-mail sem parar,
// gastar a IA). A contagem fica no banco (limites_tentativas) porque na Vercel cada instância
// tem a própria memória e ela zera a cada cold start.
// A janela é fixa: começa na primeira tentativa e zera quando acaba.
// Conta por rede: o IP no IPv4 ou o bloco /64 no IPv6 (ver redeDoIp em db/cripto.js).
import { waitUntil } from "@vercel/functions";
import { prisma } from "../db/prisma.js";
import { hashIp, hashEmail } from "../db/cripto.js";

const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

// soma 1 na janela atual (ou começa outra, se ela acabou) e devolve a contagem.
// É uma instrução só no banco, então dois pedidos ao mesmo tempo nunca leem o mesmo número.
// As datas vão em UTC, igual o Prisma grava
export async function registrarTentativa(chave, janelaMs) {
  const agora = new Date();
  const desde = new Date(agora.getTime() - janelaMs).toISOString();
  const [linha] = await prisma.$queryRaw`
    INSERT INTO limites_tentativas (chave, inicio, contagem)
    VALUES (${chave}, ${agora.toISOString()}::timestamp(3), 1)
    ON CONFLICT (chave) DO UPDATE SET
      contagem = CASE WHEN limites_tentativas.inicio > ${desde}::timestamp(3) THEN limites_tentativas.contagem + 1 ELSE 1 END,
      inicio = CASE WHEN limites_tentativas.inicio > ${desde}::timestamp(3) THEN limites_tentativas.inicio ELSE EXCLUDED.inicio END
    RETURNING contagem, (EXTRACT(EPOCH FROM inicio) * 1000)::float8 AS "inicioMs"`;
  return { contagem: Number(linha.contagem), liberaEm: linha.inicioMs + janelaMs };
}

function descontar(chave) {
  return prisma.limiteTentativa.updateMany({ where: { chave, contagem: { gt: 0 } }, data: { contagem: { decrement: 1 } } });
}

// soFalhas: toda tentativa conta e a que dá certo é descontada depois (login, senha e links).
// falhaFechada: se o banco cair, recusa em vez de liberar (geração, que chama a IA).
// porEmail: conta pelo e-mail digitado e não pela rede (login vindo de muitas redes)
export function limite({ nome, janelaMs, maximo, mensagem, soFalhas = false, falhaFechada = false, porEmail = false }) {
  return async (req, res, next) => {
    const quem = porEmail ? hashEmail(req.body?.email ?? "") : hashIp(req.ip);
    const chave = `${nome}:${quem}`;
    let tentativa;
    try {
      tentativa = await registrarTentativa(chave, janelaMs);
    } catch (erro) {
      console.error(`[limite] ${nome}: não foi possível consultar o banco:`, erro.message);
      if (falhaFechada) {
        return res.status(503).json({ erro: "Serviço temporariamente indisponível. Tente novamente em instantes." });
      }
      return next(); // banco fora do ar: a própria rota vai dar o erro
    }

    if (tentativa.contagem > maximo) {
      const segundos = Math.max(1, Math.ceil((tentativa.liberaEm - Date.now()) / 1000));
      res.set("Retry-After", String(segundos));
      return res.status(429).json({
        erro: `${mensagem} Tente novamente em ${Math.ceil(segundos / 60)} min.`,
        tenteNovamenteEmSegundos: segundos
      });
    }
    if (soFalhas) {
      res.on("finish", () => {
        if (res.statusCode < 400) {
          waitUntil(descontar(chave).catch((erro) => console.error("[limite] não foi possível descontar:", erro.message)));
        }
      });
    }
    next();
  };
}

// no máximo 3 e-mails por hora de cada tipo para o mesmo endereço, de qualquer rede.
// Passou disso o e-mail não sai, mas a resposta da rota é a mesma.
// Se o banco cair também não envia (sem o banco o link nem seria salvo)
const EMAILS_POR_HORA = 3;

export async function podeEnviarEmail(tipo, email) {
  try {
    const { contagem } = await registrarTentativa(`email-${tipo}:${hashEmail(email)}`, HORA);
    if (contagem > EMAILS_POR_HORA) console.warn(`[limite] e-mail de ${tipo} não enviado: muitos pedidos para o mesmo endereço.`);
    return contagem <= EMAILS_POR_HORA;
  } catch (erro) {
    console.error("[limite] e-mails: não foi possível consultar o banco:", erro.message);
    return false;
  }
}

// teto do dia de chamadas à IA, somando todo mundo (protege a conta do OpenRouter).
// Passou do teto, a cápsula sai pelas regras e o chat usa as palavras-chave
const LIMITE_IA_DIA = Number(process.env.LIMITE_IA_DIA) || 1000;

export async function reservarChamadaIA() {
  const { contagem } = await registrarTentativa("ia:dia", DIA);
  if (contagem > LIMITE_IA_DIA) {
    throw new Error(`teto diário de ${LIMITE_IA_DIA} chamadas à IA atingido (LIMITE_IA_DIA)`);
  }
}

// apaga as contagens antigas (limpeza diária)
export async function limparLimitesVencidos() {
  const { count } = await prisma.limiteTentativa.deleteMany({
    where: { inicio: { lt: new Date(Date.now() - DIA) } }
  });
  return count;
}

export const limiteLogin = limite({
  nome: "login",
  janelaMs: 15 * MINUTO,
  maximo: 10,
  soFalhas: true,
  mensagem: "Muitas tentativas de login."
});

export const limiteLoginPorEmail = limite({
  nome: "login-email",
  janelaMs: 15 * MINUTO,
  maximo: 20,
  soFalhas: true,
  porEmail: true,
  mensagem: "Muitas tentativas de login com este e-mail."
});

// links dos e-mails: só contam as falhas (link inválido ou senha errada na confirmação)
export const limiteLinks = limite({
  nome: "links",
  janelaMs: 15 * MINUTO,
  maximo: 20,
  soFalhas: true,
  mensagem: "Muitas tentativas com links inválidos."
});

export const limiteCadastro = limite({
  nome: "cadastro",
  janelaMs: HORA,
  maximo: 5,
  mensagem: "Muitos cadastros feitos a partir desta rede."
});

export const limiteEsqueciSenha = limite({
  nome: "esqueci-senha",
  janelaMs: HORA,
  maximo: 3,
  mensagem: "Muitos pedidos de redefinição de senha."
});

// gerações (cada uma chama a IA): por hora e por dia, valores no .env
const MENSAGEM_GERACAO = "Você atingiu o limite de gerações.";

export const limiteGeracaoHora = limite({
  nome: "geracao-hora",
  janelaMs: HORA,
  maximo: Number(process.env.LIMITE_GERACAO_HORA) || 5,
  falhaFechada: true,
  mensagem: MENSAGEM_GERACAO
});

export const limiteGeracaoDia = limite({
  nome: "geracao-dia",
  janelaMs: DIA,
  maximo: Number(process.env.LIMITE_GERACAO_DIA) || 20,
  falhaFechada: true,
  mensagem: MENSAGEM_GERACAO
});

// chat: cada mensagem pode chamar a IA
export const limiteChat = limite({
  nome: "chat",
  janelaMs: HORA,
  maximo: Number(process.env.LIMITE_CHAT_HORA) || 40,
  mensagem: "Muitas mensagens para a estilista a partir desta rede."
});

export const limiteAjustes = limite({
  nome: "ajustes",
  janelaMs: HORA,
  maximo: 150,
  mensagem: "Muitas mudanças na cápsula a partir desta rede."
});

// reabrir a última cápsula gerada: folgado para quem volta na tela, mas segura robô chutando ids
export const limiteRecente = limite({
  nome: "recente",
  janelaMs: 15 * MINUTO,
  maximo: 60,
  mensagem: "Muitas tentativas de abrir cápsulas a partir desta rede."
});

// cápsula compartilhada: folgado para quem abre o link várias vezes, mas segura robô chutando links
export const limiteCompartilhada = limite({
  nome: "compartilhada",
  janelaMs: 15 * MINUTO,
  maximo: 120,
  mensagem: "Muitas cápsulas compartilhadas abertas a partir desta rede."
});
