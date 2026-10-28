// Faixas etárias do questionário (primeira pergunta). A idade exata não é pedida:
// para a IA a faixa basta, e guardamos menos dado pessoal (LGPD).
// Começa em 18: a plataforma é voltada a maiores de idade.
export const FAIXAS_ETARIAS = {
  "18a24": "18 a 24 anos",
  "25a34": "25 a 34 anos",
  "35a44": "35 a 44 anos",
  "45a54": "45 a 54 anos",
  "55a64": "55 a 64 anos",
  "65mais": "65 anos ou mais"
};

export function faixaValida(valor) {
  return typeof valor === "string" && Object.hasOwn(FAIXAS_ETARIAS, valor);
}
