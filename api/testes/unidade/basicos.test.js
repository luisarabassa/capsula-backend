// Módulos pequenos: faixas etárias, gêneros, tons e opções do questionário
import { describe, it, expect } from "vitest";
import { FAIXAS_ETARIAS, faixa35Mais } from "../../faixas.js";
import { GENEROS, pecasDoGenero } from "../../generos.js";
import { TONS, tomValido, sugerirTons } from "../../tons.js";
import { ESTILOS, CONTEXTOS, PALETAS, PRIORIDADES, MAX_ESTILOS, MAX_PRIORIDADES } from "../../opcoes.js";

describe("faixas etárias", () => {
  it("só aceita as faixas do questionário (18+)", () => {
    expect(Object.keys(FAIXAS_ETARIAS)).toEqual(["18a24", "25a34", "35a44", "45a54", "55a64", "65mais"]);
  });

  it("marca quem tem 35 anos ou mais", () => {
    expect(faixa35Mais("35a44")).toBe(true);
    expect(faixa35Mais("65mais")).toBe(true);
    expect(faixa35Mais("25a34")).toBe(false);
  });
});

describe("gêneros", () => {
  const catalogo = [
    { id: "a", genero: "feminino" },
    { id: "b", genero: "masculino" },
    { id: "c", genero: "unissex" },
    { id: "d" } // peça antiga sem gênero conta como feminina
  ];

  it("tem as três respostas de identidade", () => {
    expect(Object.keys(GENEROS)).toEqual(["mulher", "homem", "nao-binario"]);
  });

  it("filtra as peças de cada identidade", () => {
    expect(pecasDoGenero(catalogo, "mulher").map((p) => p.id)).toEqual(["a", "c", "d"]);
    expect(pecasDoGenero(catalogo, "homem").map((p) => p.id)).toEqual(["b", "c"]);
    expect(pecasDoGenero(catalogo, "nao-binario").map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
    expect(pecasDoGenero(catalogo, "desconhecido")).toHaveLength(4);
  });
});

describe("tons", () => {
  it("valida os tons conhecidos", () => {
    expect(TONS).toContain("pastel");
    expect(tomValido("terroso")).toBe(true);
    expect(tomValido("neon")).toBe(false);
  });

  it("sugere tons pela cor", () => {
    expect(sugerirTons({ cor: "preto", corDetalhe: "preto" })).toContain("escuro");
    expect(sugerirTons({ cor: "marrom", corDetalhe: "caramelo" })).toContain("terroso");
    expect(sugerirTons({ cor: "rosa", corDetalhe: "rosa bebê" })).toContain("pastel");
    expect(sugerirTons({ cor: "vermelho", corDetalhe: "vermelho cereja" })).toContain("vibrante");
    expect(sugerirTons({ cor: "branco", corDetalhe: "branco" })).toContain("neutro");
  });
});

describe("opções do questionário", () => {
  it("tem as mesmas opções do front", () => {
    expect(ESTILOS).toHaveLength(6);
    expect(CONTEXTOS).toHaveLength(6);
    expect(PALETAS).toEqual(["neutra", "contraste", "colorida"]);
    expect(PRIORIDADES).toEqual(["qualiDurab", "versatCusto", "identif"]);
    expect(MAX_ESTILOS).toBe(2);
    expect(MAX_PRIORIDADES).toBe(2);
  });
});
