// Limites de tentativas por rede (IP) nas rotas de conta e do chatbot (contra robôs que
// testam senhas, criam contas em massa ou gastam a IA). A contagem fica no banco
// (tabela limites_tentativas): na Vercel cada instância tem a própria memória e ela zera
// a cada "cold start", então um limite só na memória quase não valeria na produção.
// Janela fixa: a contagem começa na primeira tentativa e zera quando a janela acaba.
import { waitUntil } from "@vercel/functions";
import { prisma } from "../db/prisma.js";
import { hashIp } from "../db/cripto.js";

const MINUTO = 60 * 1000;

// soma 1 na janela atual ou, se ela já acabou (ou não existe), começa uma nova
async function contar(chave, janelaMs) {
  const agora = new Date();
  const { count } = await prisma.limiteTentativa.updateMany({
    where: { chave, inicio: { gt: new Date(agora.getTime() - janelaMs) } },
    data: { contagem: { increment: 1 } }
  });
  if (count === 0) {
    await prisma.limiteTentativa.upsert({
      where: { chave },
      create: { chave, inicio: agora, contagem: 1 },
      update: { inicio: agora, contagem: 1 }
    });
  }
}

function descontar(chave) {
  return prisma.limiteTentativa.updateMany({ where: { chave, contagem: { gt: 0 } }, data: { contagem: { decrement: 1 } } });
}

// soFalhas (login e senha): toda tentativa conta antes de rodar (assim várias tentativas ao
// mesmo tempo não passam juntas) e a que dá certo é descontada depois
export function limite({ nome, janelaMs, maximo, mensagem, soFalhas = false }) {
  return async (req, res, next) => {
    const chave = `${nome}:${hashIp(req.ip)}`;
    try {
      const registro = await prisma.limiteTentativa.findUnique({ where: { chave } });
      const resetEm = registro ? registro.inicio.getTime() + janelaMs : 0;
      if (registro && resetEm > Date.now() && registro.contagem >= maximo) {
        const segundos = Math.max(1, Math.ceil((resetEm - Date.now()) / 1000));
        res.set("Retry-After", String(segundos));
        return res.status(429).json({
          erro: `${mensagem} Tente novamente em ${Math.max(1, Math.ceil(segundos / 60))} min.`,
          tenteNovamenteEmSegundos: segundos
        });
      }
      await contar(chave, janelaMs);
      if (soFalhas) {
        res.on("finish", () => {
          if (res.statusCode < 400) {
            waitUntil(descontar(chave).catch((erro) => console.error("[limite] não foi possível descontar:", erro.message)));
          }
        });
      }
    } catch (erro) {
      // banco fora do ar: não trava o site por causa do limite (as rotas avisam do erro do banco)
      console.error(`[limite] ${nome}: não foi possível consultar o banco:`, erro.message);
    }
    next();
  };
}

// apaga as contagens de janelas que já acabaram (chamado na limpeza diária)
export async function limparLimitesVencidos() {
  const { count } = await prisma.limiteTentativa.deleteMany({
    where: { inicio: { lt: new Date(Date.now() - 24 * 60 * MINUTO) } }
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

export const limiteCadastro = limite({
  nome: "cadastro",
  janelaMs: 60 * MINUTO,
  maximo: 5,
  mensagem: "Muitos cadastros feitos a partir desta rede."
});

export const limiteEsqueciSenha = limite({
  nome: "esqueci-senha",
  janelaMs: 60 * MINUTO,
  maximo: 3,
  mensagem: "Muitos pedidos de redefinição de senha."
});

// chatbot: cada mensagem pode chamar a IA, então tem um teto por rede
export const limiteChat = limite({
  nome: "chat",
  janelaMs: 60 * MINUTO,
  maximo: Number(process.env.LIMITE_CHAT_HORA) || 40,
  mensagem: "Muitas mensagens para a estilista a partir desta rede."
});

export const limiteAjustes = limite({
  nome: "ajustes",
  janelaMs: 60 * MINUTO,
  maximo: 150,
  mensagem: "Muitas mudanças na cápsula a partir desta rede."
});

// página pública da cápsula compartilhada: folgado para quem abre o link várias vezes,
// mas segura um robô tentando adivinhar links
export const limiteCompartilhada = limite({
  nome: "compartilhada",
  janelaMs: 15 * MINUTO,
  maximo: 120,
  mensagem: "Muitas cápsulas compartilhadas abertas a partir desta rede."
});
