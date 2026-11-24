// Como a pessoa se identifica (pergunta do questionário) e quais peças do catálogo
// entram na cápsula de cada uma. A peça tem "genero" no catálogo: feminino, masculino
// ou unissex. Unissex entra para todo mundo.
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

export function generoValido(valor) {
  return typeof valor === "string" && Object.hasOwn(GENEROS, valor);
}

// só as peças que podem entrar na cápsula de quem se identifica assim
export function pecasDoGenero(catalogo, genero) {
  const aceitos = GENEROS_DAS_PECAS[genero] ?? GENEROS_PECA;
  return catalogo.filter((item) => aceitos.includes(item.genero ?? "feminino"));
}
