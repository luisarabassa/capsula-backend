// IA generativa (OpenRouter): monta o prompt, consulta os modelos em rodízio e valida a resposta
import { TOTAL_PECAS, CORES_NEUTRAS, limiteDestaques, cotasDo, limitesJeans, minimoMasculinas, categoriasDaVaga } from "./capsula.js";
import { FAIXAS_ETARIAS, faixa35Mais } from "./faixas.js";
import { GENEROS, pecasDoGenero } from "./generos.js";
import { FRONT_URL } from "./config.js";

const API_KEY = process.env.OPENROUTER_API_KEY;

if (!API_KEY) {
  console.error("Erro: configure OPENROUTER_API_KEY no arquivo .env.");
  process.exit(1);
}

// Modelos em ordem de prioridade, separados por vírgula no .env
// (ex.: OPENROUTER_MODELS=modelo-a:free,modelo-b:free). Cada tentativa usa um modelo
// da lista; se um deles sair do ar, a tentativa seguinte já usa o próximo. Se não houver nada no .env,
// usa o roteador "openrouter/free", que sorteia um modelo gratuito a cada chamada
// (e às vezes sorteia um modelo que não serve, como um classificador de segurança).
const MODELOS_CONFIGURADOS = (process.env.OPENROUTER_MODELS || "")
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);

// modelos em uso de fato: os do .env menos os que saíram do OpenRouter (ver verificarModelos)
let MODELOS = [...MODELOS_CONFIGURADOS];

// limites pensados pro RNF001 (cápsula em menos de 40 segundos no total)
const ORCAMENTO_MS = 36000;    // tempo total que a IA pode usar; passou disso, entra o fallback
const MAX_TENTATIVAS = 4;      // cada tentativa usa o próximo modelo da lista
const TIMEOUT_MS = 18000;      // por tentativa (limitado pelo que sobrou do orçamento)
const MAX_TOKENS = 1500;       // folga pra modelos que "pensam" antes de responder

function composicaoTexto(genero) {
  return Object.entries(cotasDo(genero))
    .map(([vaga, n]) =>
      vaga === "complemento" ? `${n} complemento (uma peça de "bolsa" OU de "acessorio", não as duas)` : `${n} ${vaga}`
    )
    .join(", ");
}

const CONSUMO = {
  qualiDurab: "Qualidade e durabilidade: prefere peças de boa qualidade, atemporais, que durem muito",
  versatCusto: "Versatilidade e custo-benefício: prefere peças básicas, muito combináveis e de valor acessível",
  identif: "Identificação imediata: prefere peças com que se sinta bem na hora, mesmo sem foco em durabilidade"
};


// preenchidos por prepararCatalogo quando o servidor sobe
let idsValidos = new Set();
// um texto de catálogo para cada resposta de gênero (só com as peças que servem para ela)
let CATALOGO_PARA_PROMPT = {};

// catálogo em formato compacto (agrupado por categoria, sem imageUrl/linkCompra),
// montado uma vez só. Gasta menos tokens que JSON, o que ajuda no tempo de resposta.
// Vai tudo o que descreve a peça (tipo, cor e tom, material, modelagem, comprimento e a
// descrição), para a IA entender o que é cada uma e personalizar melhor a escolha.
export function prepararCatalogo(catalogo) {
  idsValidos = new Set(catalogo.map((item) => item.id));
  CATALOGO_PARA_PROMPT = Object.fromEntries(
    Object.keys(GENEROS).map((genero) => [genero, formatarCatalogo(pecasDoGenero(catalogo, genero), cotasDo(genero))])
  );
}

function formatarCatalogo(catalogo, cotas) {
  return Object.keys(cotas)
    .flatMap(categoriasDaVaga)
    .map((categoria) => {
      const linhas = catalogo
        .filter((item) => item.categoria === categoria)
        .map((item) => {
          const partes = [item.id];
          if (item.tipo) partes.push(item.tipo);
          if (item.subtipo) partes.push(`modelo: ${item.subtipo}`);
          if (item.cor) partes.push(`cor: ${item.cor}${item.corDetalhe && item.corDetalhe !== item.cor ? ` (${item.corDetalhe})` : ""}`);
          if (item.tons?.length) partes.push(`tons: ${item.tons.join(",")}`);
          if (item.material) partes.push(item.material);
          const forma = [item.modelagem, item.comprimento].filter(Boolean).join(", ");
          if (forma) partes.push(forma);
          if (item.estampa) partes.push("estampada");
          if (item.marcante) partes.push("marcante");
          partes.push(`estilo: ${item.tags.estilo.join(",")}`);
          partes.push(`contexto: ${item.tags.contexto.join(",")}`);
          partes.push(`paleta: ${item.tags.paleta.join(",")}`);
          if (item.descricao) partes.push(item.descricao);
          return `- ${partes.join(" | ")}`;
        });
      return `[${categoria}]\n${linhas.join("\n")}`;
    })
    .join("\n\n");
}

// texto para o log ao subir o servidor
export function descreverModelos() {
  return MODELOS.length > 0
    ? `Modelos configurados: ${MODELOS.join(", ")}`
    : "Nenhum OPENROUTER_MODELS no .env: usando o roteador openrouter/free";
}

// monta o texto que vai pra LLM, com o perfil do usuário e o catálogo
export function montarPrompt({ genero, faixaEtaria, estilos, contextos, paleta, consumo }) {
  const prioridades = consumo.map((id) => CONSUMO[id]).filter(Boolean);
  const jeans = limitesJeans();
  const temVestido = (cotasDo(genero).vestido ?? 0) > 0;
  const acabamento =
    "Os calçados e a bolsa (ou o acessório) aparecem em todos os looks, então escolha peças neutras para eles (no máximo 1 peça de destaque entre eles, e o primeiro calçado sempre neutro).";
  const minimo = Object.entries(minimoMasculinas(genero));
  const mistura = minimo.length
    ? `\n- O catálogo tem peças femininas e masculinas (ids com "-masc-" são masculinos). Misture as duas: inclua pelo menos ${minimo.map(([categoria, n]) => `${n} ${categoria}`).join(", ")} masculino(s).`
    : "";
  const combinacao = temVestido
    ? "O vestido, os calçados e a bolsa (ou o acessório) precisam combinar entre si e com o restante."
    : "Os calçados e o complemento precisam combinar com todas as calças e partes de cima.";

  return `Você é a IA curadora de guarda-roupa cápsula da Cápsula.

PERFIL DO USUÁRIO:
Como se identifica: ${GENEROS[genero] ?? "não informado"}
Faixa etária: ${FAIXAS_ETARIAS[faixaEtaria] ?? "não informada"}
Estilos: ${estilos.join(", ")}
Contextos frequentados: ${contextos.join(", ")}
Paleta de cor preferida: ${paleta}
Prioridades de consumo: ${prioridades.length ? prioridades.join("; ") : "não informadas"}

CATÁLOGO DISPONÍVEL, agrupado por categoria, no formato "- id | tipo | modelo | cor (tom) | material | modelagem, comprimento | estilo | contexto | paleta | descrição" (escolha SOMENTE ids que aparecem aqui, nunca invente um id novo).
Cada categoria é um grupo da composição: "calca" inclui calças e saias; "camiseta" inclui camisetas, blusas, regatas, body, top e algumas camisas; "casaco" inclui jaquetas, moletons, blazer, cardigãs, suéter, camisas e sobretudos; "tenis" inclui tênis, botas, mocassim e saltos; "acessorio" inclui cintos. Use o tipo, a modelagem e a descrição para montar looks coerentes entre si:
${CATALOGO_PARA_PROMPT[genero] ?? CATALOGO_PARA_PROMPT["nao-binario"]}

REGRAS OBRIGATÓRIAS:
- Escolha exatamente ${TOTAL_PECAS} ids, com esta composição: ${composicaoTexto(genero)}.
- Um guarda-roupa cápsula é feito de peças que se combinam entre si. Monte uma base com cores neutras (${CORES_NEUTRAS.join(", ")}) e use no máximo ${limiteDestaques(paleta)} peças de destaque (cor forte ou estampada).
- Dentro da mesma categoria, escolha modelos DIFERENTES (campo "modelo"). Nunca escolha duas peças do mesmo modelo, nem a mesma peça em outra cor.
- Peças "marcantes" ou estampadas contam como peças de destaque. ${acabamento}
- Evite excesso de jeans: no máximo ${jeans.total} peças jeans na cápsula inteira e no máximo ${jeans.calcas} ${jeans.calcas === 1 ? "calça jeans" : "calças jeans"}.
- ${combinacao}${mistura}
- O catálogo não tem preço nem qualidade, então use o estilo como indicador das prioridades: peças "basico" e de paleta neutra tendem a ser mais versáteis; "tradicional" e "elegante" tendem a ser mais duráveis; "criativo" e "romantico" tendem a gerar identificação imediata.
- Considere a faixa etária para escolher modelagens e propostas coerentes com a fase de vida e a rotina típica dessa idade, sem estereótipos: a idade ajusta a escolha, mas o estilo declarado tem prioridade.${faixa35Mais(faixaEtaria) ? `
- Para esta faixa etária (35 anos ou mais): não escolha saias nem vestidos curtos (comprimento "curto" ou "mini"); prefira midi e longos. ${genero === "mulher" ? (estilos.includes("esportivo") ? "Use camisa de time só em último caso e evite camisetas oversize (a não ser as clássicas, de estilo tradicional). " : "Não escolha camisas de time e evite camisetas oversize (a não ser as clássicas, de estilo tradicional). ") : ""}${estilos.includes("criativo") ? "" : "Evite peças conceituais ou de tendência jovem (marcantes, estampadas, cropped, camisa de time, cargo, barrel)" + (estilos.includes("basico") || estilos.includes("tradicional") ? ", principalmente porque a pessoa escolheu um estilo básico ou tradicional: priorize peças atemporais e bem cortadas." : ", a menos que sejam do estilo que a pessoa escolheu.")}` : ""}
- Cite as prioridades de consumo na explicação, em linguagem natural, sem citar nomes de tags entre aspas.
- Na explicação, fale só da cápsula: nunca escreva links, endereços de sites, e-mails, telefones nem código. Não cite a idade, a faixa etária nem como a pessoa se identifica (a explicação aparece no link compartilhado).
- Não pense alto. Não explique seu raciocínio antes da resposta.
- Responda EXCLUSIVAMENTE um objeto JSON estrito, começando com { e terminando com }.

FORMATO DE RESPOSTA (JSON puro):
{"itens": ["id1", "id2", "id3"], "explicacao": "breve explicação de 2 a 3 frases sobre a lógica da escolha"}`;
}

// roda antes de cada chamada ao OpenRouter e lança erro se a chamada não puder acontecer
// (o app liga aqui o teto diário de chamadas, ver reservarChamadaIA em middlewares/limites.js).
// O erro conta como falha da IA: a geração usa as regras e o chat, as palavras-chave.
let guardaIA = async () => {};
export function definirGuardaIA(funcao) {
  guardaIA = funcao;
}

// uma chamada ao OpenRouter. Lança erro se algo vier fora do esperado.
async function consultarLLM(prompt, modelo, timeoutMs, { temperatura = 0.6, maxTokens = MAX_TOKENS } = {}) {
  await guardaIA();
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      "HTTP-Referer": FRONT_URL,
      "X-OpenRouter-Title": "Projeto FIA ADS - Capsula"
    },
    body: JSON.stringify({
      model: modelo,
      messages: [{ role: "user", content: prompt }],
      temperature: temperatura,
      max_completion_tokens: maxTokens
    }),
    signal: AbortSignal.timeout(timeoutMs)
  });

  if (!response.ok) {
    const detalhe = await response.text();
    throw new Error(`OpenRouter respondeu ${response.status}: ${detalhe.slice(0, 300)}`);
  }

  const data = await response.json();

  // o OpenRouter às vezes devolve status 200 com um campo "error" dentro
  if (data.error) {
    throw new Error(`OpenRouter devolveu erro: ${JSON.stringify(data.error).slice(0, 300)}`);
  }

  const choice = data.choices?.[0];
  const texto = choice?.message?.content;

  if (!texto || !texto.trim()) {
    console.warn(
      "[IA] resposta vazia | modelo:", data.model,
      "| finish_reason:", choice?.finish_reason,
      "| veio reasoning:", Boolean(choice?.message?.reasoning)
    );
    throw new Error("Resposta vazia da IA.");
  }

  return { texto, data };
}

// pega o trecho entre a primeira "{" e a última "}", pra tolerar texto extra ou ```json
function extrairJSON(texto) {
  const inicio = texto.indexOf("{");
  const fim = texto.lastIndexOf("}");
  if (inicio === -1 || fim <= inicio) {
    throw new Error("A IA não devolveu um JSON.");
  }
  return JSON.parse(texto.slice(inicio, fim + 1));
}

// modelo usado em cada tentativa: percorre a lista do .env (ou usa o roteador gratuito)
function modeloDaTentativa(tentativa) {
  if (MODELOS.length === 0) return "openrouter/free";
  return MODELOS[(tentativa - 1) % MODELOS.length];
}

// pergunta à IA e espera um JSON. Tenta até maxTentativas vezes (ou até acabar o orçamento
// de tempo), trocando de modelo a cada falha. "validar" recebe o JSON e devolve o resultado
// limpo, ou lança erro se a resposta não servir (aí vai a próxima tentativa).
// Usado pela geração da cápsula e pelo chatbot.
export async function perguntarJSON(prompt, {
  orcamentoMs = ORCAMENTO_MS,
  maxTentativas = MAX_TENTATIVAS,
  timeoutMs = TIMEOUT_MS,
  temperatura,
  maxTokens,
  rotulo = "IA",
  validar = (resultado) => resultado
} = {}) {
  const limite = Date.now() + orcamentoMs;
  let ultimoErro;

  for (let tentativa = 1; tentativa <= maxTentativas; tentativa++) {
    const restante = limite - Date.now();
    if (restante < 3000) break; // sem tempo útil para mais uma tentativa

    const modelo = modeloDaTentativa(tentativa);
    const inicio = Date.now();

    try {
      const { texto, data } = await consultarLLM(prompt, modelo, Math.min(timeoutMs, restante), { temperatura, maxTokens });

      let json;
      try {
        json = extrairJSON(texto);
      } catch (erroJSON) {
        console.warn(`[${rotulo}] modelo:`, data.model, "| texto recebido:", texto.slice(0, 400));
        throw erroJSON;
      }

      const resultado = validar(json);
      console.log(`[${rotulo}] ok | modelo: ${data.model} | ${Date.now() - inicio} ms`);
      return { resultado, uso: data.usage ?? null, modelo: data.model ?? modelo };
    } catch (erro) {
      ultimoErro = erro;
      console.warn(`[${rotulo}] tentativa ${tentativa}/${maxTentativas} (${modelo}) falhou em ${Date.now() - inicio} ms: ${erro.message}`);
    }
  }

  throw ultimoErro ?? new Error("Sem tempo restante para consultar a IA.");
}

// escolha das peças da cápsula. Só devolve se vierem ids válidos do catálogo.
export async function obterEscolhaDaIA(prompt) {
  const { resultado, uso, modelo } = await perguntarJSON(prompt, {
    validar: (json) => {
      // nunca confia cegamente nos ids que a IA devolveu, filtra só os que existem no catálogo
      const ids = (json.itens || []).filter((id) => idsValidos.has(id));
      if (ids.length === 0) {
        throw new Error("A IA não escolheu nenhuma peça válida do catálogo.");
      }
      return { ids, explicacao: textoSeguro(json.explicacao, 800) };
    }
  });
  return { ...resultado, uso, modelo };
}

// texto da IA que vai para a tela (e para o link compartilhado): se trouxer link, e-mail,
// telefone ou HTML, é descartado e o sistema usa o texto padrão. Segunda barreira contra
// injeção de prompt, além das regras do prompt.
const SUSPEITO = /(https?:\/\/|www\.|[\w.-]+@[\w-]+\.|<[a-z\/!]|\b[\w-]+\.(com|net|org|br|io|xyz|app|site|link|ly)\b|\d{4,}[\s-]?\d{4})/i;

export function textoSeguro(texto, maximo) {
  if (typeof texto !== "string") return null;
  const limpo = texto.trim().slice(0, maximo);
  return limpo && !SUSPEITO.test(limpo) ? limpo : null;
}

export function explicacaoFallback({ estilos, contextos, paleta }) {
  return `Selecionamos as peças do catálogo com mais afinidade com o seu perfil: estilo ${estilos.join(" e ")}, ambientes como ${contextos.join(", ")} e paleta ${paleta}.`;
}

// confere no OpenRouter quais modelos do .env ainda existem (os slugs gratuitos mudam com
// frequência) e tira da lista os que sumiram. Se nenhum sobrar, usa o roteador openrouter/free.
// Roda ao subir e a cada 24 h; um modelo que voltar a existir volta para a lista.
// Sem rede ou com a lista indisponível, mantém os modelos como estão.
export async function verificarModelos() {
  if (MODELOS_CONFIGURADOS.length === 0) return;
  try {
    const resposta = await fetch("https://openrouter.ai/api/v1/models", {
      signal: AbortSignal.timeout(8000)
    });
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    const { data } = await resposta.json();
    const existentes = new Set(data.map((modelo) => modelo.id));

    const ativos = MODELOS_CONFIGURADOS.filter((modelo) => existentes.has(modelo));
    const removidos = MODELOS_CONFIGURADOS.filter((modelo) => !existentes.has(modelo));

    for (const modelo of removidos) {
      console.warn(`[IA] AVISO: o modelo "${modelo}" não existe (mais) no OpenRouter e foi tirado da lista. Atualize o .env quando puder.`);
    }
    if (ativos.length === 0) {
      console.warn("[IA] AVISO: nenhum modelo do .env existe mais; usando o roteador openrouter/free até o .env ser atualizado.");
    }
    if (ativos.join() !== MODELOS.join()) {
      MODELOS = ativos;
      console.log(`[IA] modelos em uso: ${MODELOS.length > 0 ? MODELOS.join(", ") : "openrouter/free"}`);
    }
  } catch (erro) {
    console.warn("[IA] não foi possível conferir a lista de modelos do OpenRouter:", erro.message);
  }
}
