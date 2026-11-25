import { pecasDoGenero } from "./generos.js";
import { faixa35Mais } from "./faixas.js";

// composição fixa da cápsula: quantas peças de cada categoria (total = 12)
export const COTAS = { bolsa: 1, calca: 3, camiseta: 3, casaco: 2, tenis: 2, vestido: 1 };
export const TOTAL_PECAS = Object.values(COTAS).reduce((soma, n) => soma + n, 0);

// peças que o chatbot pode adicionar além das 12 (uma linha da grade de 4 colunas)
export const LIMITE_COMPLEMENTOS = 4;

// "complemento" é uma vaga que aceita uma bolsa OU um acessório (cinto): o motor escolhe
// a peça que combina mais com o perfil. As outras vagas têm o nome da própria categoria.
const VAGAS = { complemento: ["bolsa", "acessorio"] };

export function categoriasDaVaga(vaga) {
  return VAGAS[vaga] ?? [vaga];
}

// homem: sem vestido; a vaga da bolsa vira o complemento (bolsa ou cinto) e a do vestido,
// mais uma camiseta. Pessoa não binária: composição de COTAS com o complemento no lugar da
// bolsa. Mulher: COTAS. Sempre 12 peças.
const COTAS_HOMEM = { calca: 3, camiseta: 4, casaco: 2, tenis: 2, complemento: 1 };
const COTAS_NAO_BINARIO = { calca: 3, camiseta: 3, casaco: 2, tenis: 2, vestido: 1, complemento: 1 };

export function cotasDo(genero) {
  if (genero === "homem") return COTAS_HOMEM;
  if (genero === "nao-binario") return COTAS_NAO_BINARIO;
  return COTAS;
}

// na cápsula de pessoa não binária, quantas peças masculinas cada categoria precisa ter.
// Sem esse mínimo, perfis com estilos que só existem nas peças femininas (romântico, por
// exemplo) recebiam uma cápsula só feminina. Vestido e bolsa não têm versão masculina.
const MINIMO_MASCULINAS_NAO_BINARIO = { calca: 1, camiseta: 1, casaco: 1, tenis: 1 };

export function minimoMasculinas(genero) {
  return genero === "nao-binario" ? MINIMO_MASCULINAS_NAO_BINARIO : {};
}

// ordem em que as categorias são escolhidas: primeiro as peças que definem a base
// do guarda-roupa, depois o vestido, e por último tênis e bolsa, que precisam
// combinar com tudo o que já foi escolhido
const ORDEM_ESCOLHA = ["casaco", "calca", "camiseta", "vestido", "tenis", "bolsa", "complemento"];

// peças de "acabamento": aparecem em todo look, então precisam ser versáteis
const ACABAMENTO = ["tenis", "bolsa", "acessorio"];

// no máximo 2 peças jeans na cápsula inteira, e só 1 delas pode ser calça (vale para todos)
const LIMITE_JEANS = { total: 2, calcas: 1 };

export function limitesJeans() {
  return LIMITE_JEANS;
}

// cores que combinam com quase tudo; o que não está aqui conta como peça de destaque
export const CORES_NEUTRAS = ["preto", "branco", "bege", "marrom", "cinza", "jeans"];

// quantas peças de destaque (cor forte ou estampa) cabem nas 12, conforme a paleta escolhida
const LIMITE_DESTAQUES = { neutra: 1, contraste: 2, colorida: 4 };
const LIMITE_PADRAO = 2;

// pesos da pontuação (ajuste aqui se quiser mudar o "gosto" do algoritmo)
const PESO = {
  estilo: 2,                  // por tag de estilo em comum com o usuário
  contexto: 1,                // por tag de contexto em comum
  paleta: 1.5,                // se a paleta da peça é a escolhida
  bonusIA: 3,                 // peça que a IA escolheu
  mesmoModeloNaCategoria: 3,  // penalidade: já tem um modelo igual na categoria
  mesmaCorNaCategoria: 3,   // penalidade: já tem a mesma cor na categoria
  destaqueAcimaDoLimite: 10,  // penalidade: estourou o limite de peças de destaque
  harmoniaPorPeca: 0.5,       // bônus por peça de outra categoria com a mesma cor
  harmoniaMaxima: 3,          // máximo de peças contadas no bônus de harmonia
  estiloNovoNaCategoria: 3,   // bônus: traz para a categoria um estilo escolhido que ainda não está nela
  estiloEmComum: 0.25,        // bônus por tag de estilo compartilhada com peças já escolhidas
  estiloEmComumMaximo: 8,     // máximo de tags contadas nesse bônus
  curta35Mais: 20,            // penalidade (35+): saia ou vestido curto
  conceitual35Mais: 6,        // penalidade (35+): peça conceitual fora do estilo escolhido
  conceitual35MaisClassico: 10, // a mesma, quando a pessoa escolheu básico ou tradicional
  camisetaOversizeMulher35Mais: 8, // penalidade (mulher 35+): camiseta oversize
  camisaDeTimeMulher35Mais: 100,   // penalidade (mulher 35+): camisa de time sai (ver CHANCE_CAMISA_DE_TIME)
  violacaoDeRegra: 100        // regras de combinação: na prática só quebra se não houver saída
};

// mulher 35+ que escolheu o estilo esportivo: em quantas gerações a camisa de time fica
// liberada (0.2 = mais ou menos 1 a cada 5). Sem o estilo esportivo, ela nunca é liberada.
const CHANCE_CAMISA_DE_TIME = 0.2;

// modelos com cara de tendência jovem (camisa de time, cargo, barrel)
const SUBTIPOS_CONCEITUAIS = ["camisa-de-time", "cargo", "barrel"];

// saia ou vestido curto (comprimento "curto", "curta (mini)"...)
export function ehCurta(item) {
  return ["calca", "vestido"].includes(item.categoria) && (item.comprimento ?? "").startsWith("curt");
}

// peça conceitual: marcante, estampada, cropped ou de um modelo de tendência jovem
export function ehConceitual(item) {
  return (
    item.marcante === true ||
    item.estampa === true ||
    (item.comprimento ?? "").startsWith("cropped") ||
    SUBTIPOS_CONCEITUAIS.includes(item.subtipo)
  );
}

// a partir de 35 anos: evita saias e vestidos curtos e, se a pessoa não escolheu o estilo
// criativo, evita peças conceituais que não tenham um estilo dela além de básico,
// tradicional ou elegante (quem escolheu romântico continua recebendo peças românticas
// marcantes, por exemplo). É penalidade, não proibição: sem alternativa, a peça entra.
function penalidadeIdade(item, perfil) {
  if (!faixa35Mais(perfil.faixaEtaria)) return 0;
  let pontos = 0;
  if (ehCurta(item)) pontos += PESO.curta35Mais;

  const estilos = perfil.estilos ?? [];
  if (ehConceitual(item) && !estilos.includes("criativo")) {
    const estiloProprio = item.tags.estilo.some(
      (tag) => estilos.includes(tag) && !["basico", "tradicional", "elegante"].includes(tag)
    );
    if (!estiloProprio) {
      const classico = estilos.includes("basico") || estilos.includes("tradicional");
      pontos += classico ? PESO.conceitual35MaisClassico : PESO.conceitual35Mais;
    }
  }

  // mulher 35+: camisa de time só entra para quem escolheu o estilo esportivo, e mesmo
  // assim raramente; camisetas oversize aparecem bem menos, qualquer que seja o estilo
  // (vale só para camisetas; casacos amplos continuam iguais).
  // Oversize com estilo tradicional (ex.: a listrada navy) é clássica e fica de fora da regra.
  if (perfil.genero === "mulher" && item.categoria === "camiseta") {
    if (item.subtipo === "camisa-de-time") {
      if (!perfil.camisaDeTimeLiberada) pontos += PESO.camisaDeTimeMulher35Mais;
    } else if ((item.modelagem ?? "").includes("oversize") && !item.tags.estilo.includes("tradicional")) {
      pontos += PESO.camisetaOversizeMulher35Mais;
    }
  }
  return pontos;
}

export function limiteDestaques(paleta) {
  return LIMITE_DESTAQUES[paleta] ?? LIMITE_PADRAO;
}

// peça de destaque = cor forte (fora das neutras), estampada ou marcada como "marcante"
// no catálogo (franjas, rasgos, peças statement...)
export function ehDestaque(item) {
  const corForte = Boolean(item.cor) && !CORES_NEUTRAS.includes(item.cor);
  return corForte || item.estampa === true || item.marcante === true;
}

export function ehJeans(item) {
  return item.cor === "jeans" || item.id.includes("jeans");
}

function pontuarAfinidade(item, { estilos, contextos, paleta }) {
  const estilo = item.tags.estilo.filter((tag) => estilos.includes(tag)).length;
  const contexto = item.tags.contexto.filter((tag) => contextos.includes(tag)).length;
  const corDaPaleta = item.tags.paleta.includes(paleta) ? 1 : 0;
  return estilo * PESO.estilo + contexto * PESO.contexto + corDaPaleta * PESO.paleta;
}

// pontuação de uma candidata considerando o que já foi escolhido para a cápsula.
// Também é usada pelo chatbot (chat.js) para escolher a peça de uma troca: aí "selecionadas"
// são as outras peças da cápsula. ignorarLimites (pedido explícito da pessoa no chat) tira
// as regras de idade, de destaques e de jeans: o que a pessoa pediu vence.
export function pontuarCandidata(item, selecionadas, perfil, idsDaIA = new Set(), { ignorarLimites = false } = {}) {
  let pontos = pontuarAfinidade(item, perfil);

  if (idsDaIA.has(item.id)) pontos += PESO.bonusIA;

  if (!ignorarLimites) pontos -= penalidadeIdade(item, perfil);

  // variedade dentro da categoria (evita "a mesma peça em outra cor")
  const daCategoria = selecionadas.filter((p) => p.categoria === item.categoria);

  // equilíbrio de estilos: quem escolheu dois estilos (ex.: criativo e esportivo) deve ver os
  // dois nas calças, nos tênis etc., e não só o que tem mais afinidade com as ocasiões
  const estiloNovo = (perfil.estilos ?? []).some(
    (estilo) => item.tags.estilo.includes(estilo) && !daCategoria.some((p) => p.tags.estilo.includes(estilo))
  );
  if (daCategoria.length > 0 && estiloNovo) pontos += PESO.estiloNovoNaCategoria;
  if (item.subtipo && daCategoria.some((p) => p.subtipo === item.subtipo)) {
    pontos -= PESO.mesmoModeloNaCategoria;
  }
  if (item.cor && daCategoria.some((p) => p.cor === item.cor)) {
    pontos -= PESO.mesmaCorNaCategoria;
  }

  // peças de destaque: limite geral, pra cápsula ter uma base combinável
  if (ehDestaque(item) && !ignorarLimites) {
    const destaques = selecionadas.filter(ehDestaque).length;
    if (destaques >= limiteDestaques(perfil.paleta)) {
      pontos -= PESO.destaqueAcimaDoLimite;
    }

    if (ACABAMENTO.includes(item.categoria)) {
      // no máximo 1 peça de destaque entre tênis e bolsa (ou acessório)
      const destaquesNoAcabamento = selecionadas.filter(
        (p) => ACABAMENTO.includes(p.categoria) && ehDestaque(p)
      ).length;
      if (destaquesNoAcabamento >= 1) pontos -= PESO.violacaoDeRegra;

      // o primeiro tênis é sempre uma peça neutra, que combina com tudo
      const jaTemTenis = selecionadas.some((p) => p.categoria === "tenis");
      if (item.categoria === "tenis" && !jaTemTenis) pontos -= PESO.violacaoDeRegra;

      // bolsa e acessório só viram destaque se a pessoa escolheu a paleta colorida
      if (item.categoria !== "tenis" && perfil.paleta !== "colorida") {
        pontos -= PESO.violacaoDeRegra;
      }
    }
  }

  // jeans demais deixa a cápsula repetitiva
  if (ehJeans(item) && !ignorarLimites) {
    const limite = limitesJeans();
    if (selecionadas.filter(ehJeans).length >= limite.total) pontos -= PESO.violacaoDeRegra;
    const calcasJeans = selecionadas.filter((p) => p.categoria === "calca" && ehJeans(p)).length;
    if (item.categoria === "calca" && calcasJeans >= limite.calcas) {
      pontos -= PESO.violacaoDeRegra;
    }
  }

  // harmonia: repetir cores entre categorias faz as peças conversarem entre si
  if (item.cor) {
    const mesmaCor = selecionadas.filter(
      (p) => p.categoria !== item.categoria && p.cor === item.cor
    ).length;
    pontos += Math.min(mesmaCor, PESO.harmoniaMaxima) * PESO.harmoniaPorPeca;
  }

  // coerência de estilo: peças com estilo parecido com as já escolhidas combinam mais
  const estiloEmComum = selecionadas
    .filter((p) => p.categoria !== item.categoria)
    .reduce((total, p) => total + item.tags.estilo.filter((tag) => p.tags.estilo.includes(tag)).length, 0);
  pontos += Math.min(estiloEmComum, PESO.estiloEmComumMaximo) * PESO.estiloEmComum;

  return pontos;
}

function embaralhar(lista) {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

// Monta a cápsula com a composição do gênero (cotasDo), só com as peças que servem
// para ele (pecasDoGenero). Escolhe peça por peça, e cada escolha
// leva em conta o que já foi escolhido (variedade, cores e limite de destaques).
// idsEscolhidosPelaIA ganha um bônus, mas não é aceito às cegas. Com lista vazia,
// vira a seleção por regras usada como fallback.
// "sorteio" só existe pra permitir testes determinísticos (empates são sorteados).
export function montarCapsula(catalogo, idsEscolhidosPelaIA, perfil, sorteio = embaralhar) {
  const idsDaIA = new Set(idsEscolhidosPelaIA);
  const selecionadas = [];
  // sorteio feito uma vez por cápsula (ver CHANCE_CAMISA_DE_TIME)
  perfil = {
    ...perfil,
    camisaDeTimeLiberada: (perfil.estilos ?? []).includes("esportivo") && Math.random() < CHANCE_CAMISA_DE_TIME
  };
  const cotas = cotasDo(perfil.genero);
  const pecas = pecasDoGenero(catalogo, perfil.genero);

  for (const vaga of ORDEM_ESCOLHA) {
    const cota = cotas[vaga] ?? 0;
    if (cota === 0) continue;
    const categorias = categoriasDaVaga(vaga);
    let candidatas = sorteio(pecas.filter((item) => categorias.includes(item.categoria)));

    const minimo = minimoMasculinas(perfil.genero)[vaga] ?? 0;

    for (let n = 0; n < cota && candidatas.length > 0; n++) {
      // se as vagas que sobram na categoria são só as que faltam para o mínimo de
      // peças masculinas, a escolha fica entre as masculinas
      const masculinasEscolhidas = selecionadas.filter(
        (p) => categorias.includes(p.categoria) && p.genero === "masculino"
      ).length;
      const faltam = minimo - masculinasEscolhidas;
      const masculinas = candidatas.filter((item) => item.genero === "masculino");
      const opcoes = faltam > 0 && cota - n <= faltam && masculinas.length > 0 ? masculinas : candidatas;

      let melhor = opcoes[0];
      let melhorPontos = -Infinity;

      for (const candidata of opcoes) {
        const pontos = pontuarCandidata(candidata, selecionadas, perfil, idsDaIA);
        if (pontos > melhorPontos) {
          melhorPontos = pontos;
          melhor = candidata;
        }
      }

      selecionadas.push({ ...melhor, origem: idsDaIA.has(melhor.id) ? "ia" : "preenchimento" });
      candidatas = candidatas.filter((item) => item.id !== melhor.id);
    }
  }

  return selecionadas;
}
