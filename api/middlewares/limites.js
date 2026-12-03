// Limites de uso por rede (contra robôs que testam senhas, criam contas em massa, mandam
// e-mails para alguém sem parar ou gastam a IA). A contagem fica no banco
// (tabela limites_tentativas): na Vercel cada instância tem a própria memória e ela zera
// a cada "cold start", então um limite só na memória quase não valeria na produção.
// Janela fixa: a contagem começa na primeira tentativa e zera quando a janela acaba.
//
// "Rede" = o IP (IPv4) ou o bloco /64 (IPv6), ver redeDoIp em db/cripto.js: quem tem IPv6
// recebe milhões de endereços e conseguiria trocar de endereço a cada pedido.
import { waitUntil } from "@vercel/functions";
import { prisma } from "../db/prisma.js";
import { hashIp, hashEmail } from "../db/cripto.js";

const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

// Soma 1 na janela atual (ou começa uma nova, se ela acabou) e devolve a contagem já somada.
// É uma instrução só no banco: dois pedidos ao mesmo tempo nunca leem a mesma contagem
// (antes, 100 tentativas de login disparadas juntas passavam todas pelo limite de 10).
// Datas em UTC, como o Prisma grava (timestamp sem fuso).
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

// soFalhas (login, senha e links): toda tentativa conta antes de rodar e a que dá certo é
// descontada depois. falhaFechada (geração): se o banco estiver fora do ar, recusa em vez de
// liberar, porque cada geração chama a IA.
export function limite({ nome, janelaMs, maximo, mensagem, soFalhas = false, falhaFechada = false }) {
  return async (req, res, next) => {
    const chave = `${nome}:${hashIp(req.ip)}`;
    let tentativa;
    try {
      tentativa = await registrarTentativa(chave, janelaMs);
    } catch (erro) {
      console.error(`[limite] ${nome}: não foi possível consultar o banco:`, erro.message);
      if (falhaFechada) {
        return res.status(503).json({ erro: "Serviço temporariamente indisponível. Tente novamente em instantes." });
      }
      return next(); // banco fora do ar: as rotas avisam do erro do banco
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

// e-mails para um mesmo endereço (cadastro, esqueci a senha, troca de e-mail): no máximo 3 por
// hora de cada tipo, venham de quantas redes vierem. Passou disso, o e-mail não sai, mas a
// resposta da rota é a mesma (nem quem pediu fica sabendo; a dona do e-mail não é bombardeada).
// Banco fora do ar: deixa enviar.
const EMAILS_POR_HORA = 3;

export async function podeEnviarEmail(tipo, email) {
  try {
    const { contagem } = await registrarTentativa(`email-${tipo}:${hashEmail(email)}`, HORA);
    if (contagem > EMAILS_POR_HORA) console.warn(`[limite] e-mail de ${tipo} não enviado: muitos pedidos para o mesmo endereço.`);
    return contagem <= EMAILS_POR_HORA;
  } catch (erro) {
    console.error("[limite] e-mails: não foi possível consultar o banco:", erro.message);
    return true;
  }
}

// teto do dia para chamadas à IA, somando todas as pessoas (geração e chat). Protege a conta
// do OpenRouter mesmo contra muitas redes diferentes: passou do teto, a cápsula sai pelas regras
// e o chat usa as palavras-chave (as duas coisas continuam funcionando, só sem a IA).
const LIMITE_IA_DIA = Number(process.env.LIMITE_IA_DIA) || 1000;

export async function reservarChamadaIA() {
  const { contagem } = await registrarTentativa("ia:dia", DIA);
  if (contagem > LIMITE_IA_DIA) {
    throw new Error(`teto diário de ${LIMITE_IA_DIA} chamadas à IA atingido (LIMITE_IA_DIA)`);
  }
}

// apaga as contagens de janelas que já acabaram (chamado na limpeza diária)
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

// links dos e-mails (confirmar e-mail, redefinir e confirmar senha): só as falhas contam
// (link inválido ou senha errada na confirmação do cadastro)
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

// gerações da cápsula (cada uma chama a IA): por hora e por dia, valores no .env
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

// chatbot: cada mensagem pode chamar a IA, então tem um teto por rede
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

// abrir de novo a última cápsula gerada (sem login): folgado para quem volta à tela, mas segura
// um robô tentando ids
export const limiteRecente = limite({
  nome: "recente",
  janelaMs: 15 * MINUTO,
  maximo: 60,
  mensagem: "Muitas tentativas de abrir cápsulas a partir desta rede."
});

// página pública da cápsula compartilhada: folgado para quem abre o link várias vezes,
// mas segura um robô tentando adivinhar links
export const limiteCompartilhada = limite({
  nome: "compartilhada",
  janelaMs: 15 * MINUTO,
  maximo: 120,
  mensagem: "Muitas cápsulas compartilhadas abertas a partir desta rede."
});
