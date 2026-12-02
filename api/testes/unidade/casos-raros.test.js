// Caminhos que quase nunca acontecem no uso normal (peças com campos faltando, respostas da IA
// incompletas, combinações raras de perfil). Ficam testados para nenhum deles quebrar a cápsula.
import { describe, it, expect, afterAll } from "vitest";
import { prepararCatalogo, montarPrompt, perguntarJSON, obterEscolhaDaIA, verificarModelos, descreverModelos } from "../../ia.js";
import { sugerirTons } from "../../tons.js";
import { pontuarCandidata, ehCurta, ehConceitual } from "../../capsula.js";
import { catalogoDoJson, simularIA } from "../ajuda.js";

const PERFIL = { genero: "mulher", faixaEtaria: "45a54", estilos: ["basico"], contextos: ["trabalho"], paleta: "neutra", consumo: [] };

// peça mínima no formato do catálogo
const peca = (id, categoria, extra = {}) => ({
  id, nome: id, categoria, genero: "feminino", cor: "preto", tons: [], subtipo: id,
  tags: { estilo: ["basico"], contexto: ["trabalho"], paleta: ["neutra"] }, ...extra
});

// resposta do OpenRouter montada à mão (sem usage, sem model...)
const resposta = (data) => ({ ok: true, status: 200, text: async () => "", json: async () => data });

afterAll(() => prepararCatalogo(catalogoDoJson()));

describe("prompt da geração com dados incompletos", () => {
  it("peça só com o básico entra no catálogo do prompt sem linhas vazias", () => {
    prepararCatalogo([
      peca("vestido-simples", "vestido", { cor: null, subtipo: null }),
      peca("vestido-completo", "vestido", {
        tipo: "vestido", subtipo: "midi", cor: "azul", corDetalhe: "azul-marinho", tons: ["escuro"],
        material: "linho", modelagem: "reta", comprimento: "midi", estampa: true, marcante: true, descricao: "vestido de linho"
      }),
      peca("vestido-cor-igual", "vestido", { cor: "bege", corDetalhe: "bege" })
    ]);
    const prompt = montarPrompt(PERFIL);
    expect(prompt).toContain("- vestido-simples | estilo: basico");
    expect(prompt).toContain("cor: azul (azul-marinho) | tons: escuro | linho | reta, midi | estampada | marcante");
    expect(prompt).toContain("- vestido-cor-igual | modelo: vestido-cor-igual | cor: bege |");
  });

  it("gênero e faixa desconhecidos viram 'não informado' e usam o catálogo completo", () => {
    prepararCatalogo(catalogoDoJson());
    const prompt = montarPrompt({ ...PERFIL, genero: "outro", faixaEtaria: "x" });
    expect(prompt).toContain("Como se identifica: não informado");
    expect(prompt).toContain("Faixa etária: não informada");
    expect(prompt).toContain("no máximo 1 calça(s) jeans");
  });

  it("35+: as regras mudam com o gênero e os estilos escolhidos", () => {
    const esportiva = montarPrompt({ ...PERFIL, estilos: ["esportivo"] });
    expect(esportiva).toContain("Use camisa de time só em último caso");
    expect(esportiva).toContain("a menos que sejam do estilo que a pessoa escolheu");
    const criativo = montarPrompt({ ...PERFIL, genero: "homem", estilos: ["criativo"] });
    expect(criativo).not.toContain("camisa de time só");
    expect(criativo).not.toContain("Evite peças conceituais");
    expect(montarPrompt({ ...PERFIL, estilos: ["tradicional"] })).toContain("priorize peças atemporais");
  });
});

describe("respostas da IA incompletas", () => {
  it("sem 'usage' e sem 'model': usa o modelo pedido e uso nulo", async () => {
    simularIA(resposta({ choices: [{ message: { content: '{"ok":1}' } }] }));
    const r = await perguntarJSON("prompt");
    expect(r.uso).toBeNull();
    expect(r.modelo).toBe("modelo-teste-a");
  });

  it("sem a lista 'itens': conta como falha e tenta de novo", async () => {
    simularIA(resposta({ choices: [{ message: { content: '{"explicacao":"x"}' } }] }));
    await expect(obterEscolhaDaIA("prompt")).rejects.toThrow("nenhuma peça válida");
  });

  it("lista de modelos igual à atual: nada muda", async () => {
    const lista = resposta({ data: [{ id: "modelo-teste-a" }, { id: "modelo-teste-b" }] });
    simularIA(lista);
    await verificarModelos();
    const antes = descreverModelos();
    simularIA(lista);
    await verificarModelos();
    expect(descreverModelos()).toBe(antes);
  });
});

describe("sugestão de tons (script de classificação)", () => {
  it("peça sem cor nenhuma não tem tom", () => {
    expect(sugerirTons({})).toEqual([]);
    expect(sugerirTons({ cor: "preto" })).toEqual(["neutro", "escuro"]);
  });

  it("azul claro é pastel; azul royal é vibrante; azul-marinho é escuro", () => {
    expect(sugerirTons({ cor: "azul", corDetalhe: "azul claro" })).toEqual(["pastel"]);
    expect(sugerirTons({ cor: "azul", corDetalhe: "azul" })).toEqual(["vibrante"]);
    expect(sugerirTons({ cor: "azul", corDetalhe: "azul-marinho" })).toEqual(["escuro"]);
  });

  it("verde oliva é terroso (não vibrante); colorida e estampada com tom terroso também é vibrante", () => {
    expect(sugerirTons({ cor: "verde", corDetalhe: "verde oliva" })).toEqual(["terroso"]);
    expect(sugerirTons({ cor: "colorido", corDetalhe: "colorido areia", estampa: true })).toEqual(["terroso", "vibrante"]);
  });
});

describe("motor da cápsula com peças incompletas", () => {
  it("peça sem comprimento, sem modelagem ou sem cor não quebra as regras", () => {
    expect(ehCurta(peca("vestido-x", "vestido"))).toBe(false);
    expect(ehConceitual(peca("camiseta-x", "camiseta"))).toBe(false);
    const camiseta = peca("camiseta-sem-modelagem", "camiseta", { cor: null });
    expect(Number.isFinite(pontuarCandidata(camiseta, [], PERFIL))).toBe(true);
  });

  it("só uma peça de destaque entre calçados e bolsa", () => {
    const tenisVermelho = peca("tenis-vermelho", "tenis", { cor: "vermelho" });
    const bolsaVermelha = peca("bolsa-vermelha", "bolsa", { cor: "vermelho" });
    const comDestaque = pontuarCandidata(bolsaVermelha, [tenisVermelho], { ...PERFIL, paleta: "colorida" });
    const semDestaque = pontuarCandidata(bolsaVermelha, [peca("tenis-preto", "tenis")], { ...PERFIL, paleta: "colorida" });
    expect(semDestaque - comDestaque).toBeGreaterThan(90); // -100 da regra (+0,5 de harmonia pela mesma cor)
  });
});
