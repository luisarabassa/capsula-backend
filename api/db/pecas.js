// Acesso à tabela "pecas" (catálogo)
import { prisma } from "./prisma.js";

// linha do banco -> mesmo formato do catalogo.json, que é o que o capsula.js e o prompt usam
export function paraCatalogo(peca) {
  return {
    id: peca.id,
    nome: peca.nome,
    categoria: peca.categoria,
    genero: peca.genero,
    imageUrl: peca.imageUrl,
    tags: {
      estilo: peca.estilos,
      contexto: peca.contextos,
      paleta: peca.paletas
    },
    // link da loja onde a peça pode ser comprada: base do plano de monetização (links de
    // afiliados/parceiros). Ainda não aparece na tela, mas faz parte do produto: não remover.
    linkCompra: peca.linkCompra,
    tipo: peca.tipo,
    cor: peca.cor,
    corDetalhe: peca.corDetalhe,
    tons: peca.tons,
    subtipo: peca.subtipo,
    material: peca.material,
    modelagem: peca.modelagem,
    comprimento: peca.comprimento,
    descricao: peca.descricao,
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
