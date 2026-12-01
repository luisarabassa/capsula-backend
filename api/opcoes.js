// Respostas aceitas no questionário (os mesmos ids de src/services/opcoes.ts no front).
// A API recusa qualquer outro valor: assim nenhum texto livre chega ao prompt da IA.
export const ESTILOS = ["basico", "tradicional", "elegante", "criativo", "romantico", "esportivo"];
export const CONTEXTOS = ["trabalho", "faculdade", "restaurantes", "shopping", "bares", "passeios"];
export const PALETAS = ["neutra", "contraste", "colorida"];
export const PRIORIDADES = ["qualiDurab", "versatCusto", "identif"];

// quantas opções a pessoa pode marcar em cada pergunta (iguais às do front)
export const MAX_ESTILOS = 2;
export const MAX_PRIORIDADES = 2;
