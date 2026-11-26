// IA generativa (ia.js): prompt, rodízio de modelos, validação da resposta e textos seguros
import { describe, it, expect, vi } from "vitest";
import {
  prepararCatalogo, montarPrompt, perguntarJSON, obterEscolhaDaIA, textoSeguro, explicacaoFallback,
  descreverModelos, verificarModelos
} from "../../ia.js";
import { catalogoDoJson, respostaIA, simularIA } from "../ajuda.js";

const catalogo = catalogoDoJson();
prepararCatalogo(catalogo);

const PERFIL = { genero: "mulher", faixaEtaria: "45a54", estilos: ["basico"], contextos: ["trabalho"], paleta: "neutra", consumo: ["qualiDurab"] };

describe("prompt da geração", () => {
  it("leva o perfil, o catálogo do gênero e as regras", () => {
    const prompt = montarPrompt(PERFIL);
    expect(prompt).toContain("45 a 54 anos");
    expect(prompt).toContain("Qualidade e durabilidade");
    expect(prompt).toContain("não escolha saias nem vestidos curtos");
    expect(prompt).toContain("nunca escreva links");
    expect(prompt).toContain("Não cite a idade");
    // mulher: só peças femininas e unissex no catálogo do prompt
    const masculinas = catalogo.filter((p) => p.genero === "masculino");
    expect(masculinas.length).toBeGreaterThan(0);
    expect(masculinas.some((p) => prompt.includes(`- ${p.id} |`))).toBe(false);
  });

  it("pessoa não binária recebe a regra de misturar peças masculinas", () => {
    const prompt = montarPrompt({ ...PERFIL, genero: "nao-binario", faixaEtaria: "25a34", consumo: [] });
    expect(prompt).toContain("Misture as duas");
    expect(prompt).toContain("Prioridades de consumo: não informadas");
  });

  it("homem: complemento no lugar da bolsa e sem vestido", () => {
    const prompt = montarPrompt({ ...PERFIL, genero: "homem", estilos: ["criativo"] });
    expect(prompt).toContain("1 complemento");
    expect(prompt).toContain("Os calçados e o complemento");
  });
});

describe("perguntarJSON (rodízio de modelos)", () => {
  it("devolve o JSON validado e o modelo usado", async () => {
    simularIA(respostaIA('Claro! ```json\n{"ok": true}\n```'));
    const r = await perguntarJSON("prompt");
    expect(r).toEqual({ resultado: { ok: true }, uso: { total_tokens: 42 }, modelo: "modelo-teste-a" });
  });

  it("tenta o próximo modelo quando um falha", async () => {
    const fetchFalso = simularIA(
      new Error("timeout"),
      { ok: false, status: 429, text: async () => "limite", json: async () => ({}) },
      respostaIA({ ok: 1 })
    );
    const r = await perguntarJSON("prompt");
    expect(r.resultado).toEqual({ ok: 1 });
    expect(fetchFalso).toHaveBeenCalledTimes(3);
    const modelos = fetchFalso.mock.calls.map(([, opcoes]) => JSON.parse(opcoes.body).model);
    expect(modelos).toEqual(["modelo-teste-a", "modelo-teste-b", "modelo-teste-a"]);
  });

  it("falha depois de todas as tentativas (resposta vazia, sem JSON, campo error)", async () => {
    simularIA(
      respostaIA(""),
      respostaIA("sem chaves aqui"),
      { ok: true, status: 200, text: async () => "", json: async () => ({ error: { message: "quota" } }) },
      respostaIA("{ quebrado")
    );
    await expect(perguntarJSON("prompt")).rejects.toThrow();
  });

  it("para quando acaba o orçamento de tempo", async () => {
    const fetchFalso = simularIA(respostaIA({ ok: 1 }));
    await expect(perguntarJSON("prompt", { orcamentoMs: 1000 })).rejects.toThrow("Sem tempo restante");
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("uma resposta reprovada pelo validar conta como falha", async () => {
    simularIA(respostaIA({ n: 1 }), respostaIA({ n: 2 }));
    const r = await perguntarJSON("prompt", {
      validar: (json) => {
        if (json.n < 2) throw new Error("ainda não");
        return json.n;
      }
    });
    expect(r.resultado).toBe(2);
  });
});

describe("obterEscolhaDaIA", () => {
  it("fica só com ids que existem no catálogo e limpa a explicação", async () => {
    const real = catalogo[0].id;
    simularIA(respostaIA({ itens: [real, "id-inventado"], explicacao: "Peças versáteis para o trabalho." }));
    const r = await obterEscolhaDaIA("prompt");
    expect(r.ids).toEqual([real]);
    expect(r.explicacao).toBe("Peças versáteis para o trabalho.");
  });

  it("descarta a explicação com link (injeção de prompt)", async () => {
    simularIA(respostaIA({ itens: [catalogo[0].id], explicacao: "Compre em www.site-falso.com" }));
    expect((await obterEscolhaDaIA("prompt")).explicacao).toBeNull();
  });

  it("recusa resposta sem nenhuma peça válida", async () => {
    simularIA(respostaIA({ itens: ["nada"] }));
    await expect(obterEscolhaDaIA("prompt")).rejects.toThrow();
  });
});

describe("textoSeguro", () => {
  it.each([
    "Visite site-falso.com agora",
    "Acesse https://golpe.net",
    "fale com golpe@email.com",
    "ligue 11 99999-8888",
    "<img src=x onerror=alert(1)>",
    "veja www.exemplo.org"
  ])("descarta: %s", (texto) => {
    expect(textoSeguro(texto, 400)).toBeNull();
  });

  it("mantém texto normal e corta no tamanho máximo", () => {
    expect(textoSeguro("  Escolhi 12 peças neutras para 2026.  ", 400)).toBe("Escolhi 12 peças neutras para 2026.");
    expect(textoSeguro("a".repeat(10), 5)).toBe("aaaaa");
    expect(textoSeguro(42, 10)).toBeNull();
    expect(textoSeguro("   ", 10)).toBeNull();
  });
});

describe("textos e modelos", () => {
  it("explicação padrão quando a IA falha", () => {
    expect(explicacaoFallback({ estilos: ["basico", "elegante"], contextos: ["trabalho"], paleta: "neutra" }))
      .toContain("estilo basico e elegante");
  });

  it("descreve os modelos configurados", () => {
    expect(descreverModelos()).toContain("modelo-teste-a");
  });

  it("tira do rodízio os modelos que saíram do OpenRouter", async () => {
    simularIA({ ok: true, status: 200, json: async () => ({ data: [{ id: "modelo-teste-b" }] }) });
    await verificarModelos();
    expect(descreverModelos()).toBe("Modelos configurados: modelo-teste-b");

    simularIA({ ok: true, status: 200, json: async () => ({ data: [] }) });
    await verificarModelos();
    expect(descreverModelos()).toContain("openrouter/free");

    simularIA({ ok: false, status: 500, json: async () => ({}) });
    await verificarModelos(); // sem lista: mantém como está
    expect(descreverModelos()).toContain("openrouter/free");

    simularIA({ ok: true, status: 200, json: async () => ({ data: [{ id: "modelo-teste-a" }, { id: "modelo-teste-b" }] }) });
    await verificarModelos();
    expect(descreverModelos()).toContain("modelo-teste-a, modelo-teste-b");
    vi.unstubAllGlobals();
  });
});
