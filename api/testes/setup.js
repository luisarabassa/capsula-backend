// Roda antes de cada arquivo de teste.
// - E-mail: nenhum e-mail sai de verdade. As funções de email.js só guardam o que seria
//   enviado em "enviados" (os testes leem os links de confirmação dali).
// - IA: o fetch é trocado por um que falha (sem rede); cada teste que precisa da IA
//   simula a resposta com simularIA() (testes/ajuda.js).
import { vi, beforeEach, afterAll } from "vitest";
import { prisma } from "../db/prisma.js";

vi.mock("../email.js", () => {
  const enviados = [];
  const registrar = (tipo) => vi.fn(async (dados) => {
    enviados.push({ tipo, ...dados });
  });
  return {
    enviados,
    // igual ao de verdade, sem o waitUntil da Vercel
    enviarEmSegundoPlano: (promessa, descricao) => {
      promessa.catch((erro) => console.error(`[e-mail] falha ao enviar ${descricao}:`, erro.message));
    },
    enviarLinkRedefinicao: registrar("redefinicao"),
    enviarLinkConfirmacao: registrar("confirmacao"),
    enviarAvisoContaExistente: registrar("conta-existente"),
    enviarLinkTrocaEmail: registrar("troca-email"),
    enviarLinkTrocaSenha: registrar("troca-senha"),
    enviarAvisoEmailTrocado: registrar("email-trocado")
  };
});

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => {
    throw new Error("sem rede nos testes");
  }));
  // menos barulho no terminal: os logs da API continuam acontecendo, só não aparecem
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterAll(async () => {
  await prisma.$disconnect();
});
