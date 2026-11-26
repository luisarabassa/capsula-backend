// Motor de regras da cápsula (capsula.js) com o catálogo real (data/catalogo.json)
import { describe, it, expect, vi } from "vitest";
import {
  COTAS, TOTAL_PECAS, LIMITE_COMPLEMENTOS, cotasDo, categoriasDaVaga, minimoMasculinas, limitesJeans,
  limiteDestaques, ehCurta, ehConceitual, ehDestaque, ehJeans, pontuarCandidata, montarCapsula
} from "../../capsula.js";
import { catalogoDoJson } from "../ajuda.js";

const catalogo = catalogoDoJson();
const PERFIL = { genero: "mulher", faixaEtaria: "25a34", estilos: ["basico", "elegante"], contextos: ["trabalho"], paleta: "neutra" };
// sem sorteio: o resultado é sempre o mesmo para o mesmo perfil
const semSorteio = (lista) => lista;

const contar = (pecas, categorias) => pecas.filter((p) => categorias.includes(p.categoria)).length;

describe("composição", () => {
  it("12 peças para todo mundo", () => {
    expect(TOTAL_PECAS).toBe(12);
    for (const genero of ["mulher", "homem", "nao-binario"]) {
      const total = Object.values(cotasDo(genero)).reduce((a, b) => a + b, 0);
      expect(total).toBe(12);
    }
    expect(LIMITE_COMPLEMENTOS).toBe(4);
  });

  it("vaga de complemento aceita bolsa ou cinto", () => {
    expect(categoriasDaVaga("complemento")).toEqual(["bolsa", "acessorio"]);
    expect(categoriasDaVaga("calca")).toEqual(["calca"]);
  });

  it("só a cápsula não binária exige peças masculinas", () => {
    expect(minimoMasculinas("nao-binario")).toEqual({ calca: 1, camiseta: 1, casaco: 1, tenis: 1 });
    expect(minimoMasculinas("mulher")).toEqual({});
    expect(limitesJeans()).toEqual({ total: 2, calcas: 1 });
  });

  it.each(["mulher", "homem", "nao-binario"])("monta a cápsula de %s com a composição certa", (genero) => {
    const pecas = montarCapsula(catalogo, [], { ...PERFIL, genero }, semSorteio);
    expect(pecas).toHaveLength(12);
    expect(new Set(pecas.map((p) => p.id)).size).toBe(12);
    for (const [vaga, n] of Object.entries(cotasDo(genero))) {
      expect(contar(pecas, categoriasDaVaga(vaga))).toBe(n);
    }
  });

  it("cápsula de mulher só tem peças femininas ou unissex; de homem, masculinas ou unissex", () => {
    const mulher = montarCapsula(catalogo, [], PERFIL, semSorteio);
    expect(mulher.every((p) => ["feminino", "unissex"].includes(p.genero ?? "feminino"))).toBe(true);
    const homem = montarCapsula(catalogo, [], { ...PERFIL, genero: "homem" }, semSorteio);
    expect(homem.every((p) => ["masculino", "unissex"].includes(p.genero))).toBe(true);
    expect(contar(homem, ["vestido"])).toBe(0);
  });

  it("cápsula não binária tem pelo menos 1 peça masculina em calças, camisetas, casacos e tênis", () => {
    // romântico só existe nas peças femininas: sem a regra, sairia tudo feminino
    const pecas = montarCapsula(catalogo, [], { ...PERFIL, genero: "nao-binario", estilos: ["romantico"] }, semSorteio);
    for (const categoria of ["calca", "camiseta", "casaco", "tenis"]) {
      expect(pecas.filter((p) => p.categoria === categoria && p.genero === "masculino").length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("regras de combinação", () => {
  it.each([
    ["mulher", ["basico"]], ["mulher", ["criativo", "esportivo"]], ["homem", ["basico"]], ["nao-binario", ["romantico", "criativo"]]
  ])("respeita o limite de jeans (%s, %j)", (genero, estilos) => {
    for (let i = 0; i < 5; i++) {
      const pecas = montarCapsula(catalogo, [], { ...PERFIL, genero, estilos });
      expect(pecas.filter(ehJeans).length).toBeLessThanOrEqual(2);
      expect(pecas.filter((p) => p.categoria === "calca" && ehJeans(p)).length).toBeLessThanOrEqual(1);
    }
  });

  it("paleta neutra tem no máximo 1 peça de destaque", () => {
    const pecas = montarCapsula(catalogo, [], { ...PERFIL, paleta: "neutra" }, semSorteio);
    expect(pecas.filter(ehDestaque).length).toBeLessThanOrEqual(limiteDestaques("neutra"));
  });

  it("35+ não recebe saia nem vestido curto", () => {
    for (const estilos of [["basico"], ["romantico"], ["criativo"]]) {
      const pecas = montarCapsula(catalogo, [], { ...PERFIL, faixaEtaria: "45a54", estilos });
      expect(pecas.filter(ehCurta)).toEqual([]);
    }
  });

  it("mulher 35+ sem estilo esportivo nunca recebe camisa de time", () => {
    for (let i = 0; i < 5; i++) {
      const pecas = montarCapsula(catalogo, [], { ...PERFIL, faixaEtaria: "35a44", estilos: ["basico"] });
      expect(pecas.some((p) => p.subtipo === "camisa-de-time")).toBe(false);
    }
  });

  it("dá bônus para as peças escolhidas pela IA, mas não aceita ids inventados", () => {
    const calcas = catalogo.filter((p) => p.categoria === "calca" && (p.genero ?? "feminino") !== "masculino");
    const escolhida = calcas[calcas.length - 1];
    const pecas = montarCapsula(catalogo, [escolhida.id, "peca-que-nao-existe"], PERFIL, semSorteio);
    expect(pecas).toHaveLength(12);
    const daIA = pecas.filter((p) => p.origem === "ia").map((p) => p.id);
    expect(daIA.every((id) => catalogo.some((p) => p.id === id))).toBe(true);
    expect(pecas.every((p) => ["ia", "preenchimento"].includes(p.origem))).toBe(true);
  });

  it("libera a camisa de time para mulher 35+ esportiva só às vezes (sorteio)", () => {
    const sorteio = vi.spyOn(Math, "random").mockReturnValue(0);
    const pecas = montarCapsula(catalogo, [], { ...PERFIL, faixaEtaria: "35a44", estilos: ["esportivo"] }, semSorteio);
    expect(pecas).toHaveLength(12);
    sorteio.mockRestore();
  });
});

describe("classificação das peças", () => {
  const base = { id: "x", categoria: "calca", cor: "preto", tags: { estilo: [], contexto: [], paleta: [] } };

  it("reconhece peças curtas, conceituais, de destaque e jeans", () => {
    expect(ehCurta({ ...base, comprimento: "curta (mini)" })).toBe(true);
    expect(ehCurta({ ...base, categoria: "camiseta", comprimento: "curta" })).toBe(false);
    expect(ehConceitual({ ...base, subtipo: "cargo" })).toBe(true);
    expect(ehConceitual({ ...base, comprimento: "cropped" })).toBe(true);
    expect(ehConceitual(base)).toBe(false);
    expect(ehDestaque({ ...base, cor: "vermelho" })).toBe(true);
    expect(ehDestaque({ ...base, estampa: true })).toBe(true);
    expect(ehDestaque(base)).toBe(false);
    expect(ehJeans({ ...base, cor: "jeans" })).toBe(true);
    expect(ehJeans({ ...base, id: "calca-jeans-reta" })).toBe(true);
    expect(limiteDestaques("colorida")).toBe(4);
    expect(limiteDestaques("outra")).toBe(2);
    expect(COTAS.vestido).toBe(1);
  });

  it("pontua mais a peça com o estilo da pessoa e menos a repetida", () => {
    const perfil = { ...PERFIL, estilos: ["elegante"], faixaEtaria: "25a34" };
    const elegante = { ...base, id: "a", subtipo: "reta", tags: { estilo: ["elegante"], contexto: ["trabalho"], paleta: ["neutra"] } };
    const esportiva = { ...base, id: "b", subtipo: "jogger", tags: { estilo: ["esportivo"], contexto: [], paleta: [] } };
    expect(pontuarCandidata(elegante, [], perfil)).toBeGreaterThan(pontuarCandidata(esportiva, [], perfil));
    const repetida = pontuarCandidata(elegante, [{ ...elegante, id: "c" }], perfil);
    expect(repetida).toBeLessThan(pontuarCandidata(elegante, [], perfil));
  });

  it("pedido explícito do chat ignora as regras de idade", () => {
    const curta = { ...base, id: "s", categoria: "calca", subtipo: "saia", comprimento: "curta", tags: { estilo: ["basico"], contexto: [], paleta: [] } };
    const perfil = { ...PERFIL, faixaEtaria: "55a64" };
    expect(pontuarCandidata(curta, [], perfil, new Set(), { ignorarLimites: true }))
      .toBeGreaterThan(pontuarCandidata(curta, [], perfil));
  });
});
