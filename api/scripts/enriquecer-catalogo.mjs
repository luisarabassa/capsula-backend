// Adiciona "cor", "subtipo" (modelo da peça), "estampa" e "marcante" a cada item do catálogo,
// deduzindo pelo id. É um PONTO DE PARTIDA: confira o relatório no final e
// corrija à mão o que ficou em branco ou errado.
//
// Uso: node scripts/enriquecer-catalogo.mjs ou node enriquecer:catalogo
// Faz backup em catalogo.json.bak antes de gravar. Campos já preenchidos são mantidos.

import fs from "fs";

const caminho = process.argv[2] ?? "data/catalogo.json";
const catalogo = JSON.parse(fs.readFileSync(caminho, "utf-8"));

const MAPA_COR = {
  preto: "preto", preta: "preto",
  branco: "branco", branca: "branco", brancas: "branco",
  bege: "bege", marrom: "marrom", cinza: "cinza",
  azul: "azul", marinho: "azul",
  vermelho: "vermelho", vermelha: "vermelho",
  verde: "verde",
  colorido: "colorido", colorida: "colorido",
  jeans: "jeans", lavagem: "jeans"
};

function detectarCor(id) {
  const cores = id.split("-").map((palavra) => MAPA_COR[palavra]).filter(Boolean);
  if (cores.length === 0) return null;
  if (cores.includes("jeans")) {
    // jeans azul é neutro; jeans de outra cor (ex.: branco) vale a cor
    return cores.find((cor) => cor !== "jeans" && cor !== "azul") ?? "jeans";
  }
  return cores[0];
}

// por categoria: [subtipo, palavras que precisam aparecer no id]. A primeira regra que bater vale.
const REGRAS_SUBTIPO = {
  bolsa: [
    ["tote", "tote"], ["clutch", "clutches"], ["transversal", "transversal"],
    ["franjas", "franjas"], ["statement", "statement"], ["estruturada", "estruturada"],
    ["pequena", "pequena"], ["grande", "grande"]
  ],
  calca: [
    ["alfaiataria", "alfaiataria"], ["couro", "couro"], ["moletom", "moletom"],
    ["fluida", "fluida"], ["listrada", "listras"], ["mom", "mom"],
    ["pantalona", "pantalona"], ["wide-leg", "wide"], ["reta", "reta"], ["jeans", "jeans"]
  ],
  camiseta: [
    ["body", "body"], ["top", "top-"], ["oversize", "oversize"], ["estampada", "estampad"],
    ["listrada", "listrad"], ["basica", "basica"], ["basica", "t-shirt"]
  ],
  casaco: [
    ["blazer", "blazer"], ["sobretudo", "sobretudo"], ["camisa", "camisa"], ["couro", "couro"],
    ["sueter", "sueter"], ["cardigan-longo", "cardigan", "longo"],
    ["cardigan-curto", "cardigan", "curto"], ["cardigan", "cardigan"],
    ["jeans", "jeans"], ["corta-vento", "corta-vento"], ["jaqueta", "azul-bege"]
  ],
  tenis: [
    ["mocassim", "mocassim"], ["esportivo", "performance"],
    ["colorido", "colorido"], ["colorido", "azul-branco"], ["casual", "casual"]
  ],
  vestido: [
    ["esportivo", "esportivo"], ["midi", "midi"], ["longo", "longo"], ["romantico", "romantico"]
  ]
};

function detectarSubtipo(categoria, id) {
  const regra = (REGRAS_SUBTIPO[categoria] ?? []).find(([, ...palavras]) =>
    palavras.every((palavra) => id.includes(palavra))
  );
  return regra ? regra[0] : null;
}

// peças com personalidade forte (franjas, rasgos, estampas, cores vibrantes...). Revise à mão:
// "marcante": true limita quantas dessas entram na cápsula e afasta elas de tênis e bolsa.
const PALAVRAS_MARCANTES = ["franjas", "boho", "statement", "estampad", "colorid", "rasgada", "listras"];

// o backup só é criado na primeira vez, pra não sobrescrever o arquivo original
if (!fs.existsSync(`${caminho}.bak`)) {
  fs.copyFileSync(caminho, `${caminho}.bak`);
}

const revisar = [];
const enriquecido = catalogo.map((item) => {
  const novo = { ...item };
  novo.cor = item.cor ?? detectarCor(item.id);
  novo.subtipo = item.subtipo ?? detectarSubtipo(item.categoria, item.id);
  novo.estampa = item.estampa ?? item.id.includes("estampad");
  novo.marcante = item.marcante ?? PALAVRAS_MARCANTES.some((palavra) => item.id.includes(palavra));
  if (!novo.cor || !novo.subtipo) revisar.push(novo);
  return novo;
});

fs.writeFileSync(caminho, JSON.stringify(enriquecido, null, 2), "utf-8");

console.log(`${enriquecido.length} itens gravados em ${caminho} (backup do original em ${caminho}.bak)`);
if (revisar.length === 0) {
  console.log("Todos os itens ficaram com cor e subtipo.");
} else {
  console.log("\nPreencha à mão (cor e/ou subtipo em branco):");
  for (const item of revisar) {
    console.log(`- ${item.id} | cor: ${item.cor ?? "???"} | subtipo: ${item.subtipo ?? "???"}`);
  }
}
