// Tons das peças (campo "tons" do catálogo): servem para o chatbot entender pedidos como
// "um vestido em tons pastéis" ou "algo mais terroso". Uma peça pode ter mais de um tom.
// A família de cor ("cor") continua sendo o que o motor usa para harmonia e destaques.

export const TONS = ["pastel", "terroso", "neutro", "vibrante", "escuro"];

// palavras que as pessoas usam no chat -> tom
export const SINONIMOS_TONS = {
  pastel: ["pastel", "pasteis", "pastéis", "candy", "suave", "suaves", "clarinho", "clarinha", "delicado", "delicada"],
  terroso: ["terroso", "terrosa", "terrosos", "terrosas", "terra", "outonal", "caramelo", "camelo"],
  neutro: ["neutro", "neutra", "neutros", "neutras", "basico", "básico", "sobrio", "sóbrio"],
  vibrante: ["vibrante", "vibrantes", "colorido", "colorida", "coloridos", "coloridas", "chamativo", "chamativa", "forte", "fortes", "vivo", "viva", "vivas", "vivos"],
  escuro: ["escuro", "escura", "escuros", "escuras", "fechado", "fechada", "fechados", "fechadas"]
};

export function tomValido(tom) {
  return TONS.includes(tom);
}

const tem = (texto, ...palavras) => palavras.some((p) => texto.includes(p));

// sugestão automática a partir da cor, do tom exato e da estampa (usada pelo script
// classificar:tons; o resultado é revisado à mão no catalogo.json)
export function sugerirTons(item) {
  const detalhe = (item.corDetalhe || item.cor || "").toLowerCase();
  // a cor principal é o que vem antes de "com ..." (ex.: "branco com logo preto")
  const principal = detalhe.split(" com ")[0];
  const tons = new Set();

  const escuro = tem(principal, "preto", "marinho", "chumbo", "grafite", "escuro", "índigo", "indigo", "vinho", "musgo", "chocolate", "café");
  const terroso = tem(principal, "marrom", "caramelo", "camelo", "areia", "terracota", "ferrugem", "mostarda", "oliva", "cáqui", "caqui", "musgo", "vinho", "conhaque", "chocolate", "café");
  const pastel =
    item.cor !== "jeans" && item.cor !== "cinza" &&
    (tem(principal, "manteiga", "bebê", "bebe", "lavanda", "lilás", "lilas", "menta", "rosa", "pêssego", "pessego", "acinzentado claro") ||
      (item.cor === "azul" && principal.includes("claro")));
  const vibrante =
    !escuro && !pastel && (tem(principal, "cereja", "royal", "laranja", "pink", "amarelo") ||
      (["vermelho", "verde", "colorido"].includes(item.cor) && !terroso) ||
      (item.cor === "azul" && !principal.includes("claro") && !principal.includes("marinho")) ||
      (item.estampa && item.cor === "colorido"));
  const neutro = ["preto", "branco", "bege", "cinza", "marrom", "jeans"].includes(item.cor) && !pastel;

  if (pastel) tons.add("pastel");
  if (terroso) tons.add("terroso");
  if (neutro) tons.add("neutro");
  if (vibrante) tons.add("vibrante");
  if (escuro) tons.add("escuro");
  return TONS.filter((tom) => tons.has(tom));
}
