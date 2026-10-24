// Acesso à tabela "pecas" (catálogo)
import { prisma } from "./prisma.js";

// linha do banco -> mesmo formato do catalogo.json, que é o que o capsula.js e o prompt usam
export function paraCatalogo(peca) {
  return {
    id: peca.id,
    nome: peca.nome,
    categoria: peca.categoria,
    imageUrl: peca.imageUrl,
    tags: {
      estilo: peca.estilos,
      contexto: peca.contextos,
      paleta: peca.paletas
    },
    linkCompra: peca.linkCompra,
    cor: peca.cor,
    subtipo: peca.subtipo,
    estampa: peca.estampa,
    marcante: peca.marcante
  };
}

// lê todas as peças ativas numa única consulta (chamado só quando o servidor sobe)
export async function carregarCatalogo() {
  const pecas = await prisma.peca.findMany({
    where: { ativa: true },
    orderBy: { id: "asc" }
  });
  return pecas.map(paraCatalogo);
}
