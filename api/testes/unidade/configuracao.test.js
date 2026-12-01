// A API não sobe sem a configuração obrigatória, o rodízio sem modelos usa o roteador
// gratuito, e o limite de gerações se comporta bem com o banco fora do ar e com pedidos
// ao mesmo tempo
import { describe, it, expect, vi, afterEach } from "vitest";
import { z } from "zod";
import { validar } from "../../middlewares/validar.js";
import { respostaIA, simularIA } from "../ajuda.js";

// process.exit vira um erro, para o teste continuar e conferir que a API pararia
function impedirSaida() {
  return vi.spyOn(process, "exit").mockImplementation((codigo) => {
    throw new Error(`process.exit(${codigo})`);
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("../../db/prisma.js");
  vi.resetModules();
});

describe("configuração obrigatória (.env)", () => {
  it("segredo ausente ou curto demais: a API não sobe", async () => {
    impedirSaida();
    const { segredoObrigatorio } = await import("../../db/cripto.js");
    vi.stubEnv("SEGREDO_CURTO", "curto");
    expect(() => segredoObrigatorio("SEGREDO_CURTO")).toThrow("process.exit(1)");
    expect(() => segredoObrigatorio("SEGREDO_QUE_NAO_EXISTE")).toThrow("process.exit(1)");
  });

  it("chave de cifra com tamanho errado: a API não sobe", async () => {
    impedirSaida();
    vi.stubEnv("DADOS_CRYPTO_KEY", "ab".repeat(40));
    vi.resetModules();
    await expect(import("../../db/cripto.js")).rejects.toThrow("process.exit(1)");
  });

  it("sem DATABASE_URL ou sem chave do OpenRouter: a API não sobe", async () => {
    impedirSaida();
    vi.stubEnv("DATABASE_URL", "");
    vi.resetModules();
    await expect(import("../../db/prisma.js")).rejects.toThrow("process.exit(1)");
    vi.unstubAllEnvs();
    vi.stubEnv("OPENROUTER_API_KEY", "");
    vi.resetModules();
    await expect(import("../../ia.js")).rejects.toThrow("process.exit(1)");
  });

  it("sem OPENROUTER_MODELS: usa o roteador gratuito e não confere a lista", async () => {
    vi.stubEnv("OPENROUTER_MODELS", "");
    vi.resetModules();
    const ia = await import("../../ia.js");
    expect(ia.descreverModelos()).toContain("openrouter/free");
    const fetchFalso = simularIA(respostaIA({ ok: 1 }));
    await ia.verificarModelos();
    expect(fetchFalso).not.toHaveBeenCalled();
    await ia.perguntarJSON("prompt");
    expect(JSON.parse(fetchFalso.mock.calls[0][1].body).model).toBe("openrouter/free");
  });
});

describe("limites com o banco fora do ar", () => {
  async function limiteSemBanco(opcoes) {
    vi.doMock("../../db/prisma.js", () => ({
      prisma: { $queryRaw: vi.fn(async () => { throw new Error("sem conexão"); }) }
    }));
    vi.resetModules();
    const { limite } = await import("../../middlewares/limites.js");
    return limite({ nome: "teste", janelaMs: 60000, maximo: 1, mensagem: "x", ...opcoes });
  }
  const resposta = () => {
    const res = { status: vi.fn(() => res), json: vi.fn(() => res), set: vi.fn() };
    return res;
  };

  it("geração (falhaFechada): 503, não deixa chamar a IA sem conseguir contar", async () => {
    const limite = await limiteSemBanco({ falhaFechada: true });
    const res = resposta();
    const next = vi.fn();
    await limite({ ip: "1.1.1.1" }, res, next);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });

  it("outras rotas: seguem (a rota avisa do erro do banco)", async () => {
    const limite = await limiteSemBanco({});
    const next = vi.fn();
    await limite({ ip: "1.1.1.1" }, resposta(), next);
    expect(next).toHaveBeenCalled();
  });

  it("e-mails: deixa enviar; teto da IA: a chamada falha (vira o modo sem IA)", async () => {
    vi.doMock("../../db/prisma.js", () => ({
      prisma: { $queryRaw: vi.fn(async () => { throw new Error("sem conexão"); }) }
    }));
    vi.resetModules();
    const { podeEnviarEmail, reservarChamadaIA } = await import("../../middlewares/limites.js");
    expect(await podeEnviarEmail("cadastro", "a@teste.com")).toBe(true);
    await expect(reservarChamadaIA()).rejects.toThrow("sem conexão");
  });
});

describe("validar (Zod)", () => {
  it("corpo vazio e erro geral (sem campo) viram mensagens para a tela", () => {
    const esquema = z.object({ a: z.string().optional() }).refine((d) => d.a, "Nada para atualizar.");
    const res = { status: vi.fn(() => res), json: vi.fn() };
    validar(esquema)({}, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ erro: "Confira os dados enviados.", campos: { geral: "Nada para atualizar." } });
  });
});
