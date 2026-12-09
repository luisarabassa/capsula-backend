// Monta o app Express (middlewares e rotas) sem abrir a porta.
// O server.js usa ele para subir a API e os testes usam o mesmo app com o Supertest.
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { FRONT_URL } from "./config.js";
import { definirGuardaIA } from "./ia.js";
import { reservarChamadaIA } from "./middlewares/limites.js";
import { lerSessao } from "./middlewares/sessao.js";
import { exigirJson, rotaNaoEncontrada, tratarErros } from "./middlewares/erros.js";
import { rotasAuth } from "./routes/auth.js";
import { rotasConta } from "./routes/conta.js";
import { rotasCapsulas } from "./routes/capsulas.js";
import { rotasChat } from "./routes/chat.js";

// recebe o catálogo já carregado do banco. O express() vem do server.js porque a Vercel
// só aceita como entrada um arquivo que importe o express
export function criarApp(catalogo, app = express()) {

  // toda chamada à IA passa pelo teto do dia (LIMITE_IA_DIA)
  definirGuardaIA(reservarChamadaIA);

  // quantos proxies tem na frente da API (0 no computador, 1 na Vercel). Com o valor certo o
  // req.ip é o IP real; com um valor alto demais dava para forjar o IP pelo X-Forwarded-For
  app.set("trust proxy", Number(process.env.TRUST_PROXY) || 0);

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
  return app;
}
