import { pecasDoGenero } from "./generos.js";

// composição fixa da cápsula: quantas peças de cada categoria (total = 12)
export const COTAS = { bolsa: 1, calca: 3, camiseta: 3, casaco: 2, tenis: 2, vestido: 1 };
export const TOTAL_PECAS = Object.values(COTAS).reduce((soma, n) => soma + n, 0);

// quem se identifica como homem recebe uma cápsula sem vestido e sem bolsa: as duas
// vagas viram mais uma calça e mais uma camiseta (continua com 12 peças).
// Mulher e pessoa não binária usam a composição de COTAS.
const COTAS_HOMEM = { calca: 4, camiseta: 4, casaco: 2, tenis: 2 };

export function cotasDo(genero) {
  return genero === "homem" ? COTAS_HOMEM : COTAS;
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
const ORDEM_ESCOLHA = ["casaco", "calca", "camiseta", "vestido", "tenis", "bolsa"];

// peças de "acabamento": aparecem em todo look, então precisam ser versáteis
const ACABAMENTO = ["tenis", "bolsa"];

// no máximo 2 peças jeans na cápsula inteira, e só 1 delas pode ser calça.
// Na cápsula de homem são 4 calças e quase todas as calças masculinas do catálogo são
// jeans, então o limite é maior (revise quando entrarem calças de outros tecidos)
const LIMITES_JEANS = {
  padrao: { total: 2, calcas: 1 },
  homem: { total: 4, calcas: 3 }
};

export function limitesJeans(genero) {
  return LIMITES_JEANS[genero] ?? LIMITES_JEANS.padrao;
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
  estiloEmComum: 0.25,        // bônus por tag de estilo compartilhada com peças já escolhidas
  estiloEmComumMaximo: 8,     // máximo de tags contadas nesse bônus
  violacaoDeRegra: 100        // regras de combinação: na prática só quebra se não houver saída
};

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

// pontuação de uma candidata considerando o que já foi escolhido para a cápsula
function pontuarCandidata(item, selecionadas, perfil, idsDaIA) {
  let pontos = pontuarAfinidade(item, perfil);

  if (idsDaIA.has(item.id)) pontos += PESO.bonusIA;

  // variedade dentro da categoria (evita "a mesma peça em outra cor")
  const daCategoria = selecionadas.filter((p) => p.categoria === item.categoria);
  if (item.subtipo && daCategoria.some((p) => p.subtipo === item.subtipo)) {
    pontos -= PESO.mesmoModeloNaCategoria;
  }
  if (item.cor && daCategoria.some((p) => p.cor === item.cor)) {
    pontos -= PESO.mesmaCorNaCategoria;
  }

  // peças de destaque: limite geral, pra cápsula ter uma base combinável
  if (ehDestaque(item)) {
    const destaques = selecionadas.filter(ehDestaque).length;
    if (destaques >= limiteDestaques(perfil.paleta)) {
      pontos -= PESO.destaqueAcimaDoLimite;
    }

    if (ACABAMENTO.includes(item.categoria)) {
      // no máximo 1 peça de destaque entre tênis e bolsa
      const destaquesNoAcabamento = selecionadas.filter(
        (p) => ACABAMENTO.includes(p.categoria) && ehDestaque(p)
      ).length;
      if (destaquesNoAcabamento >= 1) pontos -= PESO.violacaoDeRegra;

      // o primeiro tênis é sempre uma peça neutra, que combina com tudo
      const jaTemTenis = selecionadas.some((p) => p.categoria === "tenis");
      if (item.categoria === "tenis" && !jaTemTenis) pontos -= PESO.violacaoDeRegra;

      // a bolsa só vira destaque se a pessoa escolheu a paleta colorida
      if (item.categoria === "bolsa" && perfil.paleta !== "colorida") {
        pontos -= PESO.violacaoDeRegra;
      }
    }
  }

  // jeans demais deixa a cápsula repetitiva
  if (ehJeans(item)) {
    const limite = limitesJeans(perfil.genero);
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
  const cotas = cotasDo(perfil.genero);
  const pecas = pecasDoGenero(catalogo, perfil.genero);

  for (const categoria of ORDEM_ESCOLHA) {
    const cota = cotas[categoria] ?? 0;
    if (cota === 0) continue;
    let candidatas = sorteio(pecas.filter((item) => item.categoria === categoria));

    const minimo = minimoMasculinas(perfil.genero)[categoria] ?? 0;

    for (let n = 0; n < cota && candidatas.length > 0; n++) {
      // se as vagas que sobram na categoria são só as que faltam para o mínimo de
      // peças masculinas, a escolha fica entre as masculinas
      const masculinasEscolhidas = selecionadas.filter(
        (p) => p.categoria === categoria && p.genero === "masculino"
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
