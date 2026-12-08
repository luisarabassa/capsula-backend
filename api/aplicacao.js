// Monta o app Express (middlewares e rotas) sem abrir a porta. O server.js usa este app
// para subir a API; os testes automatizados (testes/) usam o mesmo app com o Supertest.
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

// recebe o catálogo já carregado do banco (ver server.js). O server.js passa o próprio
// express(): a Vercel só aceita como ponto de entrada um arquivo que importe o express.
export function criarApp(catalogo, app = express()) {

  // cada chamada à IA passa pelo teto do dia (LIMITE_IA_DIA), somando todas as pessoas
  definirGuardaIA(reservarChamadaIA);

  // quantos proxies existem na frente do servidor (0 no seu computador, 1 na Vercel, atrás
  // do proxy da hospedagem). Com o valor certo, req.ip é o IP real do usuário; com um valor
  // alto demais, qualquer um forjaria o IP pelo cabeçalho X-Forwarded-For e fugiria do limite.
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
