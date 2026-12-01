// Chatbot: cada caminho da escolha de peças (resolverPedido), com um catálogo pequeno e
// controlado, para o resultado não depender do catálogo real
import { describe, it, expect } from "vitest";
import { resolverPedido, interpretarSemIA, pedidoVazio } from "../../chat.js";

// peça mínima no formato do catálogo
function p(id, categoria, { genero = "feminino", cor = "preto", tons = ["escuro"], estilo = ["basico"], ...extra } = {}) {
  return { id, nome: extra.nome ?? id.replace(/-/g, " "), categoria, genero, cor, tons, subtipo: extra.subtipo ?? id, tags: { estilo, contexto: ["trabalho"], paleta: ["neutra"] }, ...extra };
}

const NEUTRO = { cor: "bege", tons: ["neutro"] };
// cápsula de mulher (12 peças)
const MULHER = [
  p("vestido-preto", "vestido"),
  p("calca-jeans-reta", "calca", { cor: "jeans", tons: ["neutro"] }), p("calca-alfaiataria-bege", "calca", NEUTRO), p("calca-linho-bege", "calca", NEUTRO),
  p("camiseta-branca", "camiseta", { cor: "branco", tons: ["neutro"] }), p("camiseta-preta", "camiseta"), p("camiseta-cinza", "camiseta", { cor: "cinza", tons: ["neutro"] }),
  p("blazer-preto", "casaco"), p("cardiga-bege", "casaco", NEUTRO),
  p("tenis-branco", "tenis", { cor: "branco", tons: ["neutro"] }), p("tenis-preto", "tenis"),
  p("bolsa-marrom", "bolsa", { cor: "marrom", tons: ["terroso"] })
];
// cápsula de homem (12 peças, cinto na vaga de complemento)
const HOMEM = [
  ...["a", "b", "c"].map((x) => p(`calca-masc-${x}`, "calca", { genero: "masculino", ...NEUTRO })),
  ...["a", "b", "c", "d"].map((x) => p(`camiseta-masc-${x}`, "camiseta", { genero: "masculino", cor: "branco", tons: ["neutro"] })),
  ...["a", "b"].map((x) => p(`casaco-masc-${x}`, "casaco", { genero: "masculino" })),
  ...["a", "b"].map((x) => p(`tenis-masc-${x}`, "tenis", { genero: "masculino", cor: "branco", tons: ["neutro"] })),
  p("cinto-masc-preto", "acessorio", { genero: "masculino" })
];
const EXTRAS = [
  p("vestido-rosa-claro", "vestido", { cor: "rosa", corDetalhe: "rosa claro", tons: ["pastel"], estilo: ["romantico"] }),
  p("vestido-vermelho", "vestido", { cor: "vermelho", tons: ["vibrante"] }),
  p("calca-moletom-cinza", "calca", { cor: "cinza", tons: ["neutro"], material: "moletom", estilo: ["esportivo"] }),
  p("saia-midi-caramelo", "calca", { cor: "marrom", corDetalhe: "caramelo", tons: ["terroso"], comprimento: "midi" }),
  p("casaco-caramelo", "casaco", { cor: "marrom", corDetalhe: "caramelo", tons: ["terroso"] }),
  p("cinto-marrom", "acessorio", { cor: "marrom", tons: ["terroso"] }),
  p("tenis-caramelo", "tenis", { cor: "marrom", corDetalhe: "caramelo", tons: ["terroso"] }),
  p("bolsa-masc-preta", "bolsa", { genero: "masculino" }),
  p("camisa-polo-masc", "camiseta", { genero: "masculino", tipo: "polo", cor: "azul", tons: ["vibrante"] })
];
const CATALOGO = [...MULHER, ...HOMEM, ...EXTRAS];
const porId = (id) => CATALOGO.find((x) => x.id === id);

function capsula(genero = "mulher", { complementos = [], vistas = [], saidas = [] } = {}) {
  const base = genero === "homem" ? HOMEM : MULHER;
  const itens = [
    ...base.map((peca, posicao) => ({ posicao, complemento: false, peca })),
    ...complementos.map((id, i) => ({ posicao: 12 + i, complemento: true, peca: porId(id) }))
  ];
  return {
    id: "c1",
    perfil: { genero, faixaEtaria: "25a34", estilos: ["basico"], contextos: ["trabalho"], paleta: "neutra" },
    itens,
    pecasVistas: [...itens.map((i) => i.peca.id), ...vistas],
    saidas
  };
}

function pedido(extra = {}) {
  const base = pedidoVazio("pedido");
  return { ...base, ...extra, criterios: { ...base.criterios, ...(extra.criterios ?? {}) } };
}

const resolver = (c, extra) => resolverPedido({ capsula: c, catalogo: CATALOGO, pedido: pedido(extra) }).resposta;

describe("adicionar aos complementos", () => {
  it("sem dizer o que adicionar: pergunta", () => {
    expect(resolver(capsula(), { intencao: "adicionar" }).texto).toContain("Que tipo de peça");
  });

  it("complementos cheios: avisa", () => {
    const cheia = capsula("mulher", { complementos: ["vestido-rosa-claro", "vestido-vermelho", "casaco-caramelo", "cinto-marrom"] });
    expect(resolver(cheia, { intencao: "adicionar", categoria: "calca" }).texto).toContain("já estão completos");
  });

  it("um cinto: propõe o cinto feminino", () => {
    const r = resolver(capsula(), { intencao: "adicionar", categoria: "acessorio" });
    expect(r).toMatchObject({ tipo: "proposta", acao: "adicionar" });
    expect(r.trocas[0].entra.id).toBe("cinto-marrom");
  });

  it("o único cinto já foi mostrado: pergunta se quer rever; com 'rever', mostra de novo", () => {
    const c = capsula("mulher", { vistas: ["cinto-marrom"] });
    const r = resolver(c, { intencao: "adicionar", categoria: "acessorio" });
    expect(r).toMatchObject({ tipo: "confirmar", botao: "Rever opções" });
    expect(resolver(c, { ...r.pedido }).trocas[0].entra.id).toBe("cinto-marrom");
  });

  it("nada exato: oferece a mais próxima", () => {
    const r = resolver(capsula(), { intencao: "adicionar", categoria: "casaco", criterios: { termos: ["couro"] } });
    expect(r.texto).toContain("mais próxima para os seus complementos");
  });

  it("categoria que não existe no catálogo da pessoa nem no todo", () => {
    const sem = resolverPedido({ capsula: capsula(), catalogo: MULHER, pedido: pedido({ intencao: "adicionar", categoria: "acessorio" }) }).resposta;
    expect(sem.texto).toContain("Não tenho cintos");
  });

  it("peça que só existe na parte masculina: pergunta antes; liberado, propõe", () => {
    const r = resolver(capsula(), { intencao: "adicionar", categoria: "camiseta", criterios: { termos: ["polo"] } });
    expect(r).toMatchObject({ tipo: "confirmar", botao: "Sim, quero ver" });
    expect(resolver(capsula(), r.pedido).trocas[0].entra.id).toBe("camisa-polo-masc");
  });
});

describe("trocar", () => {
  it("vestido em tom pastel: a peça exata", () => {
    const r = resolver(capsula(), { intencao: "trocar", categoria: "vestido", criterios: { tons: ["pastel"] } });
    expect(r.trocas[0].entra.id).toBe("vestido-rosa-claro");
    expect(r.pedido.alvo).toBe("vestido-preto");
  });

  it("tom que nenhum vestido tem: a opção mais próxima", () => {
    const r = resolver(capsula(), { intencao: "trocar", categoria: "vestido", criterios: { tons: ["terroso"] } });
    expect(r.texto).toMatch(/^Não encontrei exatamente um vestido em tons terrosos/);
  });

  it("todas as calças já atendem: avisa em vez de trocar", () => {
    const r = resolver(capsula(), { intencao: "trocar", categoria: "calca", quantidade: "todas", criterios: { tons: ["neutro"] } });
    expect(r.texto).toContain("Todas as suas calças já são");
  });

  it("'só quero calças terrosas': o catálogo tem só uma", () => {
    const r = resolver(capsula(), { intencao: "trocar", categoria: "calca", quantidade: "todas", criterios: { tons: ["terroso"] } });
    expect(r.trocas).toHaveLength(1);
    expect(r.texto).toContain("O catálogo tem só uma calça");
  });

  it("'todas' com várias opções: uma troca para cada peça", () => {
    const r = resolver(capsula(), { intencao: "trocar", categoria: "calca", quantidade: "todas" });
    expect(r.tipo).toBe("proposta");
    expect(new Set(r.trocas.map((t) => t.entra.id)).size).toBe(r.trocas.length);
  });

  it("sem dizer qual peça: pede para tocar numa das 12", () => {
    const r = resolver(capsula(), { intencao: "trocar" });
    expect(r).toMatchObject({ tipo: "escolher" });
    expect(r.opcoes).toHaveLength(12);
  });

  it("homem pedindo para trocar o vestido: oferece adicionar", () => {
    expect(resolver(capsula("homem"), { intencao: "trocar", categoria: "vestido" }).texto).toContain("não tem vestido");
  });

  it("mulher: 'troca a bolsa por um cinto' usa a vaga da bolsa", () => {
    const r = resolver(capsula(), { intencao: "trocar", categoria: "acessorio" });
    expect(r.trocas[0]).toMatchObject({ sai: { id: "bolsa-marrom" }, entra: { id: "cinto-marrom" } });
  });

  it("sem peça da categoria nem para trocar: oferece adicionar", () => {
    const semVestido = { ...capsula(), itens: capsula().itens.filter((i) => i.peca.categoria !== "vestido") };
    expect(resolver(semVestido, { intencao: "trocar", categoria: "vestido" }).texto).toContain("não tem um vestido");
  });

  it("todos os vestidos já foram mostrados: pergunta se quer rever", () => {
    const c = capsula("mulher", { vistas: ["vestido-rosa-claro", "vestido-vermelho"] });
    expect(resolver(c, { intencao: "trocar", categoria: "vestido" })).toMatchObject({ tipo: "confirmar", botao: "Rever opções" });
  });

  it("sem nenhuma outra peça da categoria no catálogo", () => {
    const r = resolverPedido({ capsula: capsula(), catalogo: MULHER, pedido: pedido({ intencao: "trocar", categoria: "vestido" }) }).resposta;
    expect(r.texto).toContain("Não tenho outra opção de vestido");
  });

  it("homem: 'troca o cinto por uma bolsa' usa a vaga de complemento", () => {
    const r = resolver(capsula("homem"), { intencao: "trocar", categoria: "bolsa" });
    expect(r.trocas[0]).toMatchObject({ sai: { id: "cinto-masc-preto" }, entra: { id: "bolsa-masc-preta" } });
  });

  it("'um tênis para usar com esse vestido' usa o vestido como referência", () => {
    const r = resolver(capsula(), { intencao: "trocar", alvo: "tenis-preto", categoria: "tenis", criterios: { combinarCom: "vestido-preto" } });
    expect(r.trocas[0]).toMatchObject({ sai: { id: "tenis-preto" }, entra: { id: "tenis-caramelo" } });
  });

  it("tirar uma das 12 vira troca; tirar com 2 complementos pede para escolher", () => {
    expect(resolver(capsula(), { intencao: "remover", alvo: "vestido-preto" }).texto).toContain("precisam continuar completas");
    const c = capsula("mulher", { complementos: ["cinto-marrom", "casaco-caramelo"] });
    expect(resolver(c, { intencao: "remover" })).toMatchObject({ tipo: "escolher" });
    expect(resolver(c, { intencao: "remover", alvo: "cinto-marrom" })).toMatchObject({ tipo: "proposta", acao: "remover" });
    // a bolsa é uma das 12 e só há outra bolsa na parte masculina: pergunta antes
    expect(resolver(c, { intencao: "remover", categoria: "bolsa", alvo: null }).tipo).toBe("confirmar");
  });
});

describe("voltar com uma peça", () => {
  it("peça anterior indicada: proposta de trazer de volta", () => {
    const c = capsula("mulher", { saidas: ["vestido-rosa-claro"] });
    const r = resolver(c, { intencao: "voltar", pecaAnterior: "vestido-rosa-claro" });
    expect(r).toMatchObject({ tipo: "proposta", acao: "voltar" });
    expect(r.trocas[0]).toMatchObject({ sai: { id: "vestido-preto" }, entra: { id: "vestido-rosa-claro" } });
  });

  it("a mais recente da categoria; com 3 calças, pede para escolher o lugar", () => {
    const c = capsula("mulher", { saidas: ["calca-moletom-cinza"] });
    expect(resolver(c, { intencao: "voltar", categoria: "calca" })).toMatchObject({ tipo: "escolher" });
    expect(resolver(c, { intencao: "voltar", categoria: "calca", alvo: "calca-jeans-reta" }).tipo).toBe("proposta");
  });

  it("nada para voltar, ou peça que não cabe na cápsula", () => {
    expect(resolver(capsula(), { intencao: "voltar", categoria: "casaco" }).texto).toContain("Não achei essa peça");
    const homem = capsula("homem", { saidas: ["vestido-rosa-claro"] });
    expect(resolver(homem, { intencao: "voltar", pecaAnterior: "vestido-rosa-claro" }).texto).toContain("não cabe em nenhuma vaga");
  });

  it("voltar procurando por características", () => {
    const c = capsula("mulher", { saidas: ["vestido-vermelho", "vestido-rosa-claro"] });
    const r = resolver(c, { intencao: "voltar", categoria: "vestido", criterios: { cores: ["vermelho"] } });
    expect(r.trocas[0].entra.id).toBe("vestido-vermelho");
  });
});

describe("palavras-chave (sem IA)", () => {
  const c = capsula();

  it("'troca a calça jeans por uma de moletom': sai a jeans, entra moletom", () => {
    const r = interpretarSemIA("troca a calça jeans por uma de moletom", c);
    expect(r).toMatchObject({ intencao: "trocar", categoria: "calca", alvo: "calca-jeans-reta" });
    expect(r.criterios.termos).toContain("moletom");
  });

  it.each([
    ["quero algo mais romântico no vestido", "estilos", "romantico"],
    ["troca o vestido por um clarinho", "tons", "pastel"],
    ["só quero calças de moletom", "termos", "moletom"]
  ])("%s", (texto, campo, valor) => {
    expect(interpretarSemIA(texto, c).criterios[campo]).toContain(valor);
  });

  it("moletom sem categoria vira casaco; pedido só com características vira troca", () => {
    expect(interpretarSemIA("um moletom", c).categoria).toBe("casaco");
    expect(interpretarSemIA("calça vermelha", c).intencao).toBe("trocar");
  });
});
