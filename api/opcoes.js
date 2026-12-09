// Respostas aceitas no questionário (mesmos ids do src/services/opcoes.ts no front).
// Qualquer outro valor é recusado, então nenhum texto livre chega no prompt da IA.
export const ESTILOS = ["basico", "tradicional", "elegante", "criativo", "romantico", "esportivo"];
export const CONTEXTOS = ["trabalho", "faculdade", "restaurantes", "shopping", "bares", "passeios"];
export const PALETAS = ["neutra", "contraste", "colorida"];
export const PRIORIDADES = ["qualiDurab", "versatCusto", "identif"];

// quantas opções dá para marcar em cada pergunta
export const MAX_ESTILOS = 2;
export const MAX_PRIORIDADES = 2;
