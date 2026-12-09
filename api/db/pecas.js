// Acesso à tabela "pecas" (catálogo)
import { prisma } from "./prisma.js";

// deixa a linha do banco no mesmo formato do catalogo.json (é o que o motor e o prompt usam)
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
    // link da loja da peça: base da monetização (lojas parceiras). Ainda não aparece na tela, mas não remover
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

// lê todas as peças ativas de uma vez (só quando o servidor sobe)
export async function carregarCatalogo() {
  const pecas = await prisma.peca.findMany({
    where: { ativa: true },
    orderBy: { id: "asc" }
  });
  return pecas.map(paraCatalogo);
}
