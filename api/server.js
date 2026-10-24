import express from "express";
import cors from "cors";
import "dotenv/config";
import { prisma } from "./db/prisma.js";
import { carregarCatalogo } from "./db/pecas.js";
import { salvarGeracao, limparAnonimas } from "./db/capsulas.js";
import { limiteGeracao } from "./middlewares/limiteGeracao.js";
import { COTAS, TOTAL_PECAS, CORES_NEUTRAS, limiteDestaques, montarCapsula } from "./capsula.js";

const app = express();

// quantos proxies existem na frente do servidor (0 no seu computador, 1 no staging atrás
// do proxy da hospedagem). Com o valor certo, req.ip é o IP real do usuário; com um valor
// alto demais, qualquer um forjaria o IP pelo cabeçalho X-Forwarded-For e fugiria do limite.
app.set("trust proxy", Number(process.env.TRUST_PROXY) || 0);
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.OPENROUTER_API_KEY;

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

// carrega o catálogo do banco uma única vez, quando o servidor sobe, e guarda em memória:
// cada geração usa essa cópia e não consulta o banco (RNF010).
// O data/catalogo.json só é usado pelo seed (npm run db:seed) para preencher a tabela.
let catalogo;
try {
  catalogo = await carregarCatalogo();
} catch (erro) {
  console.error("Erro: não foi possível ler o catálogo do banco. O Postgres está rodando (docker compose up -d) e a migração foi aplicada (npm run db:migrate)?");
  console.error(erro.message);
  process.exit(1);
}
if (catalogo.length === 0) {
  console.error("Erro: a tabela de peças está vazia. Rode npm run db:seed.");
  process.exit(1);
}
const idsValidos = new Set(catalogo.map((item) => item.id));

if (!API_KEY) {
  console.error("Erro: configure OPENROUTER_API_KEY no arquivo .env.");
  process.exit(1);
}

app.use(cors());
app.use(express.json());

const COMPOSICAO_TEXTO = Object.entries(COTAS)
  .map(([categoria, n]) => `${n} ${categoria}`)
  .join(", ");

const CONSUMO = {
  qualiDurab: "Qualidade e durabilidade: prefere peças de boa qualidade, atemporais, que durem muito",
  versatCusto: "Versatilidade e custo-benefício: prefere peças básicas, muito combináveis e de valor acessível",
  identif: "Identificação imediata: prefere peças que a façam sentir bem na hora, mesmo sem foco em durabilidade"
};

// catálogo em formato compacto (agrupado por categoria, sem imageUrl/linkCompra),
// montado uma vez só. Gasta menos tokens que JSON, o que ajuda no tempo de resposta.
// Se o catálogo tiver "cor", "subtipo" e "estampa", eles também vão pra IA.
const CATALOGO_PARA_PROMPT = Object.keys(COTAS)
  .map((categoria) => {
    const linhas = catalogo
      .filter((item) => item.categoria === categoria)
      .map((item) => {
        const partes = [item.id];
        if (item.cor) partes.push(`cor: ${item.cor}`);
        if (item.subtipo) partes.push(`modelo: ${item.subtipo}`);
        if (item.estampa) partes.push("estampada");
        if (item.marcante) partes.push("marcante");
        partes.push(`estilo: ${item.tags.estilo.join(",")}`);
        partes.push(`contexto: ${item.tags.contexto.join(",")}`);
        partes.push(`paleta: ${item.tags.paleta.join(",")}`);
        return `- ${partes.join(" | ")}`;
      });
    return `[${categoria}]\n${linhas.join("\n")}`;
  })
  .join("\n\n");

// monta o texto que vai pra LLM, com o perfil do usuário e o catálogo
function montarPrompt({ estilos, contextos, paleta, consumo }) {
  const prioridades = consumo.map((id) => CONSUMO[id]).filter(Boolean);

  return `Você é a IA curadora de guarda-roupa cápsula da Cápsula.

PERFIL DO USUÁRIO:
Estilos: ${estilos.join(", ")}
Contextos frequentados: ${contextos.join(", ")}
Paleta de cor preferida: ${paleta}
Prioridades de consumo: ${prioridades.length ? prioridades.join("; ") : "não informadas"}

CATÁLOGO DISPONÍVEL, agrupado por categoria, no formato "- id | detalhes" (escolha SOMENTE ids que aparecem aqui, nunca invente um id novo):
${CATALOGO_PARA_PROMPT}

REGRAS OBRIGATÓRIAS:
- Escolha exatamente ${TOTAL_PECAS} ids, com esta composição: ${COMPOSICAO_TEXTO}.
- Um guarda-roupa cápsula é feito de peças que se combinam entre si. Monte uma base com cores neutras (${CORES_NEUTRAS.join(", ")}) e use no máximo ${limiteDestaques(paleta)} peças de destaque (cor forte ou estampada).
- Dentro da mesma categoria, escolha modelos DIFERENTES (campo "modelo"). Nunca escolha duas peças do mesmo modelo, nem a mesma peça em outra cor.
- Peças "marcantes" ou estampadas contam como peças de destaque. Tênis e bolsa aparecem em todos os looks, então escolha peças neutras para eles (no máximo 1 peça de destaque entre tênis e bolsa, e o primeiro tênis sempre neutro).
- Evite excesso de jeans: no máximo 2 peças jeans na cápsula inteira e só 1 calça jeans.
- O vestido, os tênis e a bolsa precisam combinar entre si e com o restante.
- O catálogo não tem preço nem qualidade, então use o estilo como indicador das prioridades: peças "basico" e de paleta neutra tendem a ser mais versáteis; "tradicional" e "elegante" tendem a ser mais duráveis; "criativo" e "romantico" tendem a gerar identificação imediata.
- Cite as prioridades de consumo na explicação, em linguagem natural, sem citar nomes de tags entre aspas.
- Não pense alto. Não explique seu raciocínio antes da resposta.
- Responda EXCLUSIVAMENTE um objeto JSON estrito, começando com { e terminando com }.

FORMATO DE RESPOSTA (JSON puro):
{"itens": ["id1", "id2", "id3"], "explicacao": "breve explicação de 2 a 3 frases sobre a lógica da escolha"}`;
}

// uma chamada ao OpenRouter. Lança erro se algo vier fora do esperado.
async function consultarLLM(prompt, modelo, timeoutMs) {
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "http://localhost:3000",
      "X-OpenRouter-Title": "Projeto FIA ADS - Capsula"
    },
    body: JSON.stringify({
      model: modelo,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.6,
      max_completion_tokens: MAX_TOKENS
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

// tenta até MAX_TENTATIVAS vezes (ou até acabar o orçamento de tempo), trocando de modelo
// a cada falha. Só devolve se vierem ids válidos do catálogo.
async function obterEscolhaDaIA(prompt) {
  const limite = Date.now() + ORCAMENTO_MS;
  let ultimoErro;

  for (let tentativa = 1; tentativa <= MAX_TENTATIVAS; tentativa++) {
    const restante = limite - Date.now();
    if (restante < 3000) break; // sem tempo útil para mais uma tentativa

    const modelo = modeloDaTentativa(tentativa);
    const inicio = Date.now();

    try {
      const { texto, data } = await consultarLLM(prompt, modelo, Math.min(TIMEOUT_MS, restante));

      let resultado;
      try {
        resultado = extrairJSON(texto);
      } catch (erroJSON) {
        console.warn("[IA] modelo:", data.model, "| texto recebido:", texto.slice(0, 400));
        throw erroJSON;
      }

      // nunca confia cegamente nos ids que a IA devolveu, filtra só os que existem no catálogo
      const ids = (resultado.itens || []).filter((id) => idsValidos.has(id));
      if (ids.length === 0) {
        throw new Error("A IA não escolheu nenhuma peça válida do catálogo.");
      }

      console.log(`[IA] ok | modelo: ${data.model} | ${Date.now() - inicio} ms | ${ids.length} ids válidos`);
      return { ids, explicacao: resultado.explicacao || null, uso: data.usage ?? null, modelo: data.model ?? modelo };
    } catch (erro) {
      ultimoErro = erro;
      console.warn(`[IA] tentativa ${tentativa}/${MAX_TENTATIVAS} (${modelo}) falhou em ${Date.now() - inicio} ms: ${erro.message}`);
    }
  }

  throw ultimoErro ?? new Error("Sem tempo restante para consultar a IA.");
}

function explicacaoFallback({ estilos, contextos, paleta }) {
  return `Selecionamos as peças do catálogo com mais afinidade com o seu perfil: estilo ${estilos.join(" e ")}, ambientes como ${contextos.join(", ")} e paleta ${paleta}.`;
}

app.post("/api/capsula/gerar", limiteGeracao, async (req, res) => {
  const inicio = Date.now();
  try {
    const { estilos, contextos, paleta, consumo = [] } = req.body;

    if (!Array.isArray(estilos) || estilos.length === 0) {
      return res.status(400).json({ erro: "Campo 'estilos' é obrigatório e deve ser uma lista." });
    }
    if (!Array.isArray(contextos) || contextos.length === 0) {
      return res.status(400).json({ erro: "Campo 'contextos' é obrigatório e deve ser uma lista." });
    }
    if (!paleta || typeof paleta !== "string") {
      return res.status(400).json({ erro: "Campo 'paleta' é obrigatório." });
    }
    if (!Array.isArray(consumo)) {
      return res.status(400).json({ erro: "Campo 'consumo' deve ser uma lista." });
    }
    if (![...estilos, ...contextos, ...consumo].every((valor) => typeof valor === "string")) {
      return res.status(400).json({ erro: "As listas devem conter apenas textos." });
    }

    const perfil = { estilos, contextos, paleta };
    const prompt = montarPrompt({ ...perfil, consumo });

    let idsDaIA = [];
    let explicacao;
    let uso = null;
    let modeloIA = null;
    let fallback = false;

    try {
      const escolha = await obterEscolhaDaIA(prompt);
      idsDaIA = escolha.ids;
      explicacao = escolha.explicacao;
      uso = escolha.uso;
      modeloIA = escolha.modelo;
    } catch (erroIA) {
      // a IA falhou nas tentativas: monta a cápsula só pelas regras (afinidade, variedade
      // e cores), assim o usuário nunca fica sem resultado (RNF011)
      console.error("[IA] indisponível, usando seleção por regras:", erroIA.message);
      fallback = true;
      explicacao = explicacaoFallback(perfil);
    }

    // a escolha da IA ganha um bônus, mas a cápsula final sempre passa pelas regras
    // de composição, variedade e harmonia de cores (capsula.js)
    const itens = montarCapsula(catalogo, idsDaIA, perfil);
    explicacao = explicacao || explicacaoFallback(perfil);

    // grava a geração (anônima). Se o banco falhar, a pessoa recebe a cápsula mesmo assim,
    // só não vai conseguir salvá-la depois (id nulo)
    let id = null;
    try {
      id = await salvarGeracao({
        ipHash: req.ipHash,
        perfil,
        consumo,
        explicacao,
        fallback,
        modeloIA,
        duracaoMs: Date.now() - inicio,
        tokensUsados: uso?.total_tokens ?? null,
        itens
      });
    } catch (erroBanco) {
      console.error("[banco] não foi possível gravar a geração:", erroBanco.message);
    }

    res.json({ id, itens, explicacao, fallback, uso });

  } catch (erro) {
    res.status(500).json({ erro: "Erro interno no servidor.", detalhe: erro.message });
  }
});

// confere no OpenRouter quais modelos do .env ainda existem (os slugs gratuitos mudam com
// frequência) e tira da lista os que sumiram. Se nenhum sobrar, usa o roteador openrouter/free.
// Roda ao subir e a cada 24 h; um modelo que voltar a existir volta para a lista.
// Sem rede ou com a lista indisponível, mantém os modelos como estão.
async function verificarModelos() {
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

// no Express 5, se a porta não abrir (ex.: já tem outro servidor nela), o erro chega
// aqui no callback em vez de derrubar o processo; sem esta checagem ele "sobe" e fecha calado
app.listen(PORT, (erro) => {
  if (erro) {
    if (erro.code === "EADDRINUSE") {
      console.error(`Erro: a porta ${PORT} já está em uso. Feche o outro servidor (outro terminal com npm run dev) ou mude PORT no .env.`);
    } else {
      console.error("Erro ao iniciar o servidor:", erro.message);
    }
    process.exit(1);
  }
  console.log(`Servidor da API rodando em http://localhost:${PORT}`);
  console.log(
    MODELOS.length > 0
      ? `Modelos configurados: ${MODELOS.join(", ")}`
      : "Nenhum OPENROUTER_MODELS no .env: usando o roteador openrouter/free"
  );
  verificarModelos();
  setInterval(verificarModelos, 24 * 60 * 60 * 1000).unref();
  agendarLimpeza();
});

// apaga as cápsulas anônimas antigas ao subir e depois a cada 24 h (LGPD)
function agendarLimpeza() {
  const dias = Number(process.env.DIAS_RETENCAO_ANONIMAS) || 7;
  const limpar = async () => {
    try {
      const apagadas = await limparAnonimas(dias);
      if (apagadas > 0) console.log(`[limpeza] ${apagadas} cápsula(s) anônima(s) com mais de ${dias} dias apagada(s).`);
    } catch (erro) {
      console.error("[limpeza] falhou:", erro.message);
    }
  };
  limpar();
  setInterval(limpar, 24 * 60 * 60 * 1000).unref();
}

// fecha a conexão com o banco ao parar o servidor (Ctrl+C ou desligamento no staging)
for (const sinal of ["SIGINT", "SIGTERM"]) {
  process.on(sinal, async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}
