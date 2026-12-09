// Como a pessoa se identifica e quais peças entram na cápsula de cada uma.
// No catálogo a peça é feminina, masculina ou unissex (unissex entra para todo mundo).
export const GENEROS = {
  mulher: "mulher",
  homem: "homem",
  "nao-binario": "pessoa não binária"
};

const GENEROS_DAS_PECAS = {
  mulher: ["feminino", "unissex"],
  homem: ["masculino", "unissex"],
  "nao-binario": ["feminino", "masculino", "unissex"]
};

export const GENEROS_PECA = ["feminino", "masculino", "unissex"];

// só as peças que podem entrar na cápsula de quem se identifica assim
export function pecasDoGenero(catalogo, genero) {
  const aceitos = GENEROS_DAS_PECAS[genero] ?? GENEROS_PECA;
  return catalogo.filter((item) => aceitos.includes(item.genero ?? "feminino"));
}
