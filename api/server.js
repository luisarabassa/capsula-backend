// dotenv primeiro: os outros módulos leem o .env assim que são carregados
import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { prisma } from "./db/prisma.js";
import { carregarCatalogo } from "./db/pecas.js";
import { limparAnonimas } from "./db/capsulas.js";
import { limparTokensVencidos } from "./db/usuarios.js";
import { limparLimitesVencidos } from "./middlewares/limites.js";
import { prepararCatalogo, verificarModelos, descreverModelos } from "./ia.js";
import { lerSessao } from "./middlewares/sessao.js";
import { exigirJson, rotaNaoEncontrada, tratarErros } from "./middlewares/erros.js";
import { rotasAuth } from "./routes/auth.js";
import { rotasConta } from "./routes/conta.js";
import { rotasCapsulas } from "./routes/capsulas.js";
import { rotasChat } from "./routes/chat.js";

const app = express();

// quantos proxies existem na frente do servidor (0 no seu computador, 1 no staging atrás
// do proxy da hospedagem). Com o valor certo, req.ip é o IP real do usuário; com um valor
// alto demais, qualquer um forjaria o IP pelo cabeçalho X-Forwarded-For e fugiria do limite.
app.set("trust proxy", Number(process.env.TRUST_PROXY) || 0);
const PORT = process.env.PORT || 3000;

// endereço do front: único site que pode chamar a API com o cookie de sessão
const FRONT_URL = process.env.FRONT_URL || "http://localhost:5173";

// carrega o catálogo do banco uma única vez, quando o servidor sobe, e guarda em memória:
// cada geração usa essa cópia e não consulta o banco (RNF010).
// O data/catalogo.json só é usado pelo seed (npm run db:seed) para preencher a tabela.
let catalogo;
try {
  catalogo = await carregarCatalogo();
} catch (erro) {
  console.error("Erro: não foi possível ler o catálogo do banco. O Postgres está rodando (docker compose up -d) e a migração foi aplicada (npm run db:migrate)?");
  console.error(erro.message);
  process.exit(1);
}
if (catalogo.length === 0) {
  console.error("Erro: a tabela de peças está vazia. Rode npm run db:seed.");
  process.exit(1);
}
prepararCatalogo(catalogo);

// quantas peças de cada gênero foram carregadas: sem masculinas, a cápsula de homem sai vazia
const porGenero = {};
for (const item of catalogo) porGenero[item.genero ?? "sem gênero"] = (porGenero[item.genero ?? "sem gênero"] ?? 0) + 1;
console.log(`Catálogo: ${catalogo.length} peças (${Object.entries(porGenero).map(([g, n]) => `${n} ${g}`).join(", ")})`);
if (!porGenero.masculino) {
  console.warn("AVISO: nenhuma peça masculina no catálogo. Pare a API, rode npm run db:generate e npm run db:seed e suba de novo.");
}

app.use(helmet());
app.use(cors({ origin: FRONT_URL, credentials: true }));
app.use(express.json({ limit: "50kb" }));
app.use(cookieParser());
app.use("/api", exigirJson, lerSessao);

app.use("/api/auth", rotasAuth);
app.use("/api/conta", rotasConta);
app.use("/api", rotasCapsulas(catalogo));
app.use("/api", rotasChat(catalogo));

app.use("/api", rotaNaoEncontrada);
app.use(tratarErros);

// no Express 5, se a porta não abrir (ex.: já tem outro servidor nela), o erro chega
// aqui no callback em vez de derrubar o processo; sem esta checagem ele "sobe" e fecha calado
app.listen(PORT, (erro) => {
  if (erro) {
    if (erro.code === "EADDRINUSE") {
      console.error(`Erro: a porta ${PORT} já está em uso. Feche o outro servidor (outro terminal com npm run dev) ou mude PORT no .env.`);
    } else {
      console.error("Erro ao iniciar o servidor:", erro.message);
    }
    process.exit(1);
  }
  console.log(`Servidor da API rodando em http://localhost:${PORT}`);
  console.log(descreverModelos());
  verificarModelos();
  setInterval(verificarModelos, 24 * 60 * 60 * 1000).unref();
  agendarLimpeza();
});

// apaga as cápsulas anônimas antigas, os links vencidos, os cadastros nunca confirmados
// e as contagens de tentativas antigas
// ao subir e depois a cada 24 h (LGPD)
function agendarLimpeza() {
  const dias = Number(process.env.DIAS_RETENCAO_ANONIMAS) || 7;
  const limpar = async () => {
    try {
      const apagadas = await limparAnonimas(dias);
      if (apagadas > 0) console.log(`[limpeza] ${apagadas} cápsula(s) anônima(s) com mais de ${dias} dias apagada(s).`);
      await limparTokensVencidos();
      await limparLimitesVencidos();
    } catch (erro) {
      console.error("[limpeza] falhou:", erro.message);
    }
  };
  limpar();
  setInterval(limpar, 24 * 60 * 60 * 1000).unref();
}

// fecha a conexão com o banco ao parar o servidor (Ctrl+C ou desligamento no staging)
for (const sinal of ["SIGINT", "SIGTERM"]) {
  process.on(sinal, async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}
