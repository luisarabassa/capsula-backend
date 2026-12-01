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
  vi.doUnmock("../../db/capsulas.js");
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

describe("limite de gerações (middleware)", () => {
  function resposta() {
    const ouvintes = {};
    const res = {
      cabecalhos: {},
      set: vi.fn((k, v) => { res.cabecalhos[k] = v; }),
      status: vi.fn(() => res),
      json: vi.fn(() => res),
      on: vi.fn((evento, cb) => { ouvintes[evento] = cb; }),
      fechar: () => ouvintes.close?.()
    };
    return res;
  }

  async function middlewareCom(contagem) {
    vi.doMock("../../db/capsulas.js", () => ({ contarGeracoesDoIp: vi.fn(contagem) }));
    vi.resetModules();
    return (await import("../../middlewares/limiteGeracao.js")).limiteGeracao;
  }

  it("banco fora do ar: 503 (não deixa gerar sem conseguir contar)", async () => {
    const limite = await middlewareCom(async () => { throw new Error("sem conexão"); });
    const res = resposta();
    const next = vi.fn();
    await limite({ ip: "1.1.1.1" }, res, next);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });

  it("limite do dia: 429 com o tempo de espera", async () => {
    const agora = Date.now();
    const limite = await middlewareCom(async () => ({ noDia: 20, naHora: 0, liberaDiaEm: agora + 3 * 60 * 60 * 1000, liberaHoraEm: agora }));
    const res = resposta();
    await limite({ ip: "1.1.1.1" }, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(429);
    expect(Number(res.cabecalhos["Retry-After"])).toBeGreaterThan(3 * 60 * 60 - 5);
  });

  it("pedidos ao mesmo tempo contam antes de serem gravados", async () => {
    const limite = await middlewareCom(async () => ({ noDia: 4, naHora: 4, liberaDiaEm: Date.now(), liberaHoraEm: Date.now() }));
    const primeiro = resposta();
    const next = vi.fn();
    await limite({ ip: "1.1.1.1" }, primeiro, next);
    expect(next).toHaveBeenCalledTimes(1);

    const segundo = resposta();
    await limite({ ip: "1.1.1.1" }, segundo, next);
    expect(segundo.status).toHaveBeenCalledWith(429);

    primeiro.fechar(); // o primeiro terminou: a vaga em andamento é liberada
    const terceiro = resposta();
    await limite({ ip: "1.1.1.1" }, terceiro, next);
    expect(next).toHaveBeenCalledTimes(2);
    terceiro.fechar();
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
