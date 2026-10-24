// Limite de gerações por IP (valores no .env). Conta as gerações gravadas no banco
// e também as que ainda estão em andamento, para que várias requisições disparadas
// ao mesmo tempo não passem todas antes de a primeira ser gravada.
import { hashIp } from "../db/cripto.js";
import { contarGeracoesDoIp } from "../db/capsulas.js";

const LIMITE_HORA = Number(process.env.LIMITE_GERACAO_HORA) || 5;
const LIMITE_DIA = Number(process.env.LIMITE_GERACAO_DIA) || 20;

const emAndamento = new Map(); // ipHash -> quantas gerações estão rodando agora

function minutos(ms) {
  return Math.max(1, Math.ceil(ms / 60000));
}

export async function limiteGeracao(req, res, next) {
  const ipHash = hashIp(req.ip);
  req.ipHash = ipHash;

  let contagem;
  try {
    contagem = await contarGeracoesDoIp(ipHash);
  } catch (erro) {
    console.error("[limite] não foi possível consultar o banco:", erro.message);
    return res.status(503).json({ erro: "Serviço temporariamente indisponível. Tente novamente em instantes." });
  }

  const rodando = emAndamento.get(ipHash) ?? 0;
  const agora = Date.now();
  let espera = 0;

  if (contagem.noDia + rodando >= LIMITE_DIA) {
    espera = Math.max(contagem.liberaDiaEm - agora, 60000);
  } else if (contagem.naHora + rodando >= LIMITE_HORA) {
    espera = Math.max(contagem.liberaHoraEm - agora, 60000);
  }

  if (espera > 0) {
    const segundos = Math.ceil(espera / 1000);
    res.set("Retry-After", String(segundos));
    return res.status(429).json({
      erro: `Você atingiu o limite de gerações. Tente novamente em ${minutos(espera)} min.`,
      tenteNovamenteEmSegundos: segundos
    });
  }

  // reserva a vaga até a resposta terminar (com sucesso ou erro)
  emAndamento.set(ipHash, rodando + 1);
  res.on("close", () => {
    const atual = (emAndamento.get(ipHash) ?? 1) - 1;
    if (atual <= 0) emAndamento.delete(ipHash);
    else emAndamento.set(ipHash, atual);
  });

  next();
}
