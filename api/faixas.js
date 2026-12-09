// Faixas etárias do questionário. Não pedimos a idade exata: a faixa basta para a IA
// e guardamos menos dado pessoal (LGPD). Começa em 18 porque a plataforma é para maiores de idade.
export const FAIXAS_ETARIAS = {
  "18a24": "18 a 24 anos",
  "25a34": "25 a 34 anos",
  "35a44": "35 a 44 anos",
  "45a54": "45 a 54 anos",
  "55a64": "55 a 64 anos",
  "65mais": "65 anos ou mais"
};

// a partir dos 35 o motor evita saias e vestidos curtos e peças muito conceituais (ver capsula.js)
const FAIXAS_35_MAIS = ["35a44", "45a54", "55a64", "65mais"];

export function faixa35Mais(valor) {
  return FAIXAS_35_MAIS.includes(valor);
}
