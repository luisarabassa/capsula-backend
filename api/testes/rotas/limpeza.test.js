// Limpeza automática (LGPD) e tratamento de erros
import { describe, it, expect, beforeEach, beforeAll, vi } from "vitest";
import request from "supertest";
import { prisma } from "../../db/prisma.js";
import { limparAnonimas } from "../../db/capsulas.js";
import { limparTokensVencidos } from "../../db/usuarios.js";
import { limparLimitesVencidos } from "../../middlewares/limites.js";
import { tratarErros, caminhoParaLog } from "../../middlewares/erros.js";
import { obterApp, limparBanco, chamar, criarConta, gerarCapsula, REDE_A } from "../ajuda.js";

let app;
beforeAll(async () => {
  ({ app } = await obterApp());
});
beforeEach(limparBanco);

const HORA = 60 * 60 * 1000;

describe("limpeza", () => {
  it("apaga cápsulas anônimas antigas e mantém as salvas", async () => {
    const { agente } = await criarConta(app);
    const anonima = await gerarCapsula(request(app));
    const salva = await gerarCapsula(agente);
    await chamar(agente, "post", `/api/capsulas/${salva.id}/salvar`, {});
    await prisma.capsula.updateMany({ data: { criadoEm: new Date(Date.now() - 8 * 24 * HORA) } });

    expect(await limparAnonimas(7)).toBe(1);
    expect(await prisma.capsula.findUnique({ where: { id: anonima.id } })).toBeNull();
    expect(await prisma.capsula.findUnique({ where: { id: salva.id } })).not.toBeNull();
  });

  it("apaga links vencidos e cadastros nunca confirmados depois de 24 h", async () => {
    await chamar(request(app), "post", "/api/auth/cadastro", { nome: "Pendente", email: "p@teste.com", senha: "senha-boa-123" });
    await criarConta(app, { email: "ok@teste.com" });
    await prisma.$executeRawUnsafe(`UPDATE usuarios SET "atualizadoEm" = now() - interval '25 hours' WHERE "emailConfirmadoEm" IS NULL`);
    await prisma.tokenConfirmacao.updateMany({ data: { expiraEm: new Date(Date.now() - HORA) } });

    await limparTokensVencidos();
    expect(await prisma.usuario.count()).toBe(1);
    expect(await prisma.tokenConfirmacao.count()).toBe(0);
  });

  it("apaga contagens de tentativas antigas", async () => {
    await prisma.limiteTentativa.createMany({
      data: [
        { chave: "login:velha", inicio: new Date(Date.now() - 25 * HORA), contagem: 3 },
        { chave: "login:nova", inicio: new Date(), contagem: 1 }
      ]
    });
    expect(await limparLimitesVencidos()).toBe(1);
    expect((await prisma.limiteTentativa.findMany()).map((l) => l.chave)).toEqual(["login:nova"]);
  });

  it("janela vencida recomeça a contagem", async () => {
    const { hashIp } = await import("../../db/cripto.js");
    await prisma.limiteTentativa.create({ data: { chave: `esqueci-senha:${hashIp(REDE_A)}`, inicio: new Date(Date.now() - 2 * HORA), contagem: 99 } });
    const res = await chamar(request(app), "post", "/api/auth/esqueci-senha", { email: "x@teste.com" });
    expect(res.status).toBe(200);
    const linha = await prisma.limiteTentativa.findUnique({ where: { chave: `esqueci-senha:${hashIp(REDE_A)}` } });
    expect(linha.contagem).toBe(1);
  });
});

describe("tratamento de erros", () => {
  const resposta = () => {
    const res = { status: vi.fn(() => res), json: vi.fn(() => res) };
    return res;
  };

  it("erro inesperado vira 500 sem detalhe técnico em produção", async () => {
    vi.resetModules();
    const anterior = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    const { tratarErros: emProducao } = await import("../../middlewares/erros.js");
    process.env.NODE_ENV = anterior;
    const res = resposta();
    emProducao(new Error("senha do banco: x"), { method: "GET", originalUrl: "/api/x" }, res, () => {});
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ erro: "Erro interno no servidor." });
  });

  it("o log de erro não guarda o token do link compartilhado nem tokens na query", () => {
    const token = "A".repeat(43);
    expect(caminhoParaLog(`/api/compartilhadas/${token}`)).toBe("/api/compartilhadas/***");
    expect(caminhoParaLog(`/api/compartilhadas/${token}?x=1`)).toBe("/api/compartilhadas/***?x=1");
    expect(caminhoParaLog("/api/x?token=segredo&y=2")).toBe("/api/x?token=***&y=2");
    expect(caminhoParaLog("/api/capsulas")).toBe("/api/capsulas");
    const res = resposta();
    tratarErros(new Error("falhou"), { method: "GET", originalUrl: `/api/compartilhadas/${token}` }, res, () => {});
    const log = vi.mocked(console.error).mock.calls.flat().join(" ");
    expect(log).not.toContain(token);
  });

  it("fora da produção, mostra o detalhe para quem desenvolve", () => {
    const res = resposta();
    tratarErros(new Error("detalhe"), { method: "GET", originalUrl: "/api/x" }, res, () => {});
    expect(res.json).toHaveBeenCalledWith({ erro: "Erro interno no servidor.", detalhe: "detalhe" });
  });
});
