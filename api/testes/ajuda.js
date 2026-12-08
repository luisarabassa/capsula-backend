// Funções de apoio dos testes de rota (com banco)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { vi, expect } from "vitest";
import request from "supertest";
import { prisma } from "../db/prisma.js";
import { carregarCatalogo } from "../db/pecas.js";
import { prepararCatalogo } from "../ia.js";
import { criarApp } from "../aplicacao.js";
import { enviados } from "../email.js";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// catálogo do JSON, no mesmo formato que a API usa (para os testes sem banco)
export function catalogoDoJson() {
  return JSON.parse(fs.readFileSync(path.join(raiz, "data", "catalogo.json"), "utf-8"));
}

let pronto;
// o app de verdade (aplicacao.js) com o catálogo lido do banco de teste
export async function obterApp() {
  pronto ??= (async () => {
    const catalogo = await carregarCatalogo();
    prepararCatalogo(catalogo);
    const app = criarApp(catalogo);
    globalThis.__appTestes = app;
    return { app, catalogo };
  })();
  return pronto;
}

// espera terminar o que a API deixou rodando depois de responder (ver testes/setup.js)
export async function esperarSegundoPlano() {
  const pendentes = globalThis.__segundoPlano;
  while (pendentes.length) await Promise.allSettled(pendentes.splice(0));
}

// apaga tudo o que os testes criam (o catálogo fica). Antes, espera o segundo plano do teste
// anterior, que senão gravaria no banco já limpo do teste seguinte.
export async function limparBanco() {
  await esperarSegundoPlano();
  await prisma.$executeRawUnsafe(
    'TRUNCATE usuarios, capsulas, capsula_pecas, ajustes_capsula, tokens_redefinicao, tokens_confirmacao, limites_tentativas, sessoes_encerradas CASCADE'
  );
  enviados.length = 0;
}

export { enviados };

// último e-mail de um tipo (ver testes/setup.js) e o token do link dele
export function ultimoEmail(tipo) {
  const lista = enviados.filter((e) => e.tipo === tipo);
  return lista[lista.length - 1];
}

// espera um e-mail novo daquele tipo (rotas que respondem antes de terminar o trabalho, como o
// "esqueci a senha"). Devolve o e-mail, ou undefined se nenhum chegar em 2 s.
export async function esperarEmail(tipo, antes = enviados.filter((e) => e.tipo === tipo).length, ms = 2000) {
  const limite = Date.now() + ms;
  while (Date.now() < limite) {
    const lista = enviados.filter((e) => e.tipo === tipo);
    if (lista.length > antes) return lista[lista.length - 1];
    await new Promise((r) => setTimeout(r, 10));
  }
  return undefined;
}

// pede o link de "esqueci a senha" e espera o e-mail (undefined se a conta não existe)
export async function pedirRedefinicao(email, rede = REDE_A, ms = 2000) {
  const antes = enviados.filter((e) => e.tipo === "redefinicao").length;
  const res = await chamar(request(globalThis.__appTestes), "post", "/api/auth/esqueci-senha", { email }, rede);
  return { res, email: await esperarEmail("redefinicao", antes, ms) };
}

export function tokenDoLink(link) {
  return new URL(link).searchParams.get("token");
}

// resposta no formato do OpenRouter
export function respostaIA(conteudo, modelo = "modelo-teste-a") {
  return {
    ok: true,
    status: 200,
    text: async () => "",
    json: async () => ({
      model: modelo,
      usage: { total_tokens: 42 },
      choices: [{ message: { content: typeof conteudo === "string" ? conteudo : JSON.stringify(conteudo) }, finish_reason: "stop" }]
    })
  };
}

// a IA responde estas respostas, uma por chamada (a última se repete)
export function simularIA(...respostas) {
  let i = 0;
  const fetchFalso = vi.fn(async () => {
    const r = respostas[Math.min(i++, respostas.length - 1)];
    if (r instanceof Error) throw r;
    return r;
  });
  vi.stubGlobal("fetch", fetchFalso);
  return fetchFalso;
}

export const PERFIL = {
  genero: "mulher",
  faixaEtaria: "25a34",
  estilos: ["basico", "elegante"],
  contextos: ["trabalho", "restaurantes"],
  paleta: "neutra",
  consumo: ["versatCusto"]
};

// cada "rede" é um IP diferente (o app confia em 1 proxy nos testes)
export const REDE_A = "203.0.113.10";
export const REDE_B = "198.51.100.20";

// requisição JSON com cookie (agente do Supertest) a partir de uma rede
export function chamar(agente, metodo, url, corpo, rede = REDE_A) {
  const req = agente[metodo](url).set("X-Forwarded-For", rede);
  // como o front: toda escrita vai em JSON (a API recusa escrita sem JSON, ver erros.js)
  if (corpo === undefined) return metodo === "get" ? req : req.send({});
  return req.send(corpo);
}

export async function gerarCapsula(agente, perfil = PERFIL, rede = REDE_A) {
  const res = await chamar(agente, "post", "/api/capsula/gerar", perfil, rede);
  expect(res.status).toBe(200);
  return res.body;
}

// cadastro: a rota responde na hora e o cadastro e o e-mail acontecem em segundo plano.
// Devolve a resposta e o e-mail que chegou (confirmação ou aviso de conta existente; undefined se nenhum).
export async function cadastrar(dados, rede = REDE_A, agente = request(globalThis.__appTestes), ms = 10000) {
  const para = String(dados.email).trim().toLowerCase();
  const doEndereco = () => enviados.filter((e) => e.para === para);
  const antes = doEndereco().length;
  const res = await chamar(agente, "post", "/api/auth/cadastro", dados, rede);
  const limite = Date.now() + (res.status === 202 ? ms : 0);
  while (doEndereco().length === antes && Date.now() < limite) await new Promise((r) => setTimeout(r, 10));
  const email = doEndereco()[antes];
  return { res, email, token: email?.link ? tokenDoLink(email.link) : undefined };
}

// cria a conta pelo caminho de verdade (cadastro + link do e-mail + senha) e deixa o agente logado
export async function criarConta(app, { nome = "Ana Teste", email = "ana@teste.com", senha = "senha-boa-123" } = {}, rede = REDE_A) {
  const agente = request.agent(app);
  const { res: cadastro, token } = await cadastrar({ nome, email, senha }, rede, agente);
  expect(cadastro.status).toBe(202);
  const confirmado = await chamar(agente, "post", "/api/auth/confirmar-email", { token, senha }, rede);
  expect(confirmado.status).toBe(200);
  return { agente, usuario: confirmado.body.usuario, email, senha };
}
