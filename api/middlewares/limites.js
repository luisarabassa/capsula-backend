// Limites de tentativas por IP nas rotas de conta (contra robôs que testam senhas
// ou criam contas em massa). Ficam na memória do servidor: reiniciar zera a contagem.
import rateLimit from "express-rate-limit";

const MINUTO = 60 * 1000;

function limite({ janelaMs, maximo, mensagem, soFalhas = false }) {
  return rateLimit({
    windowMs: janelaMs,
    limit: maximo,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    // no login, só as tentativas que falham contam
    skipSuccessfulRequests: soFalhas,
    handler: (req, res) => {
      const resetEm = req.rateLimit.resetTime?.getTime() ?? Date.now() + janelaMs;
      const segundos = Math.max(1, Math.ceil((resetEm - Date.now()) / 1000));
      res.set("Retry-After", String(segundos));
      res.status(429).json({
        erro: `${mensagem} Tente novamente em ${Math.max(1, Math.ceil(segundos / 60))} min.`,
        tenteNovamenteEmSegundos: segundos
      });
    }
  });
}

export const limiteLogin = limite({
  janelaMs: 15 * MINUTO,
  maximo: 10,
  soFalhas: true,
  mensagem: "Muitas tentativas de login."
});

export const limiteCadastro = limite({
  janelaMs: 60 * MINUTO,
  maximo: 5,
  mensagem: "Muitos cadastros feitos a partir desta rede."
});

export const limiteEsqueciSenha = limite({
  janelaMs: 60 * MINUTO,
  maximo: 3,
  mensagem: "Muitos pedidos de redefinição de senha."
});

// chatbot: cada mensagem pode chamar a IA, então tem um teto por rede
export const limiteChat = limite({
  janelaMs: 60 * MINUTO,
  maximo: Number(process.env.LIMITE_CHAT_HORA) || 40,
  mensagem: "Muitas mensagens para a estilista a partir desta rede."
});

export const limiteAjustes = limite({
  janelaMs: 60 * MINUTO,
  maximo: 150,
  mensagem: "Muitas mudanças na cápsula a partir desta rede."
});

// página pública da cápsula compartilhada: folgado para quem abre o link várias vezes,
// mas segura um robô tentando adivinhar links
export const limiteCompartilhada = limite({
  janelaMs: 15 * MINUTO,
  maximo: 120,
  mensagem: "Muitas cápsulas compartilhadas abertas a partir desta rede."
});
