// Ajustes do chatbot no banco (RF012): trocar, adicionar, remover, desfazer e guardar as peças
// que já apareceram (para não repetir)
import { prisma } from "./prisma.js";
import { paraCatalogo } from "./pecas.js";
import { separarItens } from "./capsulas.js";

const DIA_MS = 24 * 60 * 60 * 1000;

export class ConflitoAjuste extends Error {}

// quem pode ajustar (RNF006): na cápsula salva, só a dona; na anônima, quem gerou (mesma rede e
// menos de 24 h). Em qualquer outro caso devolve null, como se a cápsula não existisse
export async function buscarParaAjuste(capsulaId, { usuarioId, ipHash }) {
  const capsula = await prisma.capsula.findUnique({
    where: { id: capsulaId },
    select: {
      id: true,
      usuarioId: true,
      ipHash: true,
      criadoEm: true,
      genero: true,
      faixaEtaria: true,
      estilos: true,
      contextos: true,
      paleta: true,
      pecasVistas: true,
      itens: { orderBy: { posicao: "asc" }, select: { posicao: true, complemento: true, peca: true } },
      ajustes: { orderBy: { criadoEm: "desc" }, take: 30, select: { trocas: true, desfeito: true } }
    }
  });
  if (!capsula) return null;

  const podeMexer = capsula.usuarioId
    ? capsula.usuarioId === usuarioId
    : capsula.ipHash === ipHash && capsula.criadoEm.getTime() > Date.now() - DIA_MS;
  if (!podeMexer) return null;

  const itens = capsula.itens.map(({ posicao, complemento, peca }) => ({
    posicao,
    complemento,
    peca: paraCatalogo(peca)
  }));
  // peças que já estiveram na cápsula e saíram, da mais recente para a mais antiga
  // (as que saíram numa troca e as que saíram ao desfazer): base do "volta aquele vestido"
  const atuais = new Set(itens.map((item) => item.peca.id));
  // (Set: guarda a ordem de entrada e não repete; no máximo 30 ajustes × 12 trocas)
  const saidas = new Set();
  for (const { trocas, desfeito } of capsula.ajustes) {
    for (const troca of trocas) {
      const saiu = desfeito ? troca.entrou : troca.saiu;
      if (saiu && !atuais.has(saiu)) saidas.add(saiu);
    }
  }

  return {
    id: capsula.id,
    perfil: {
      // cápsulas anteriores à pergunta de identidade são todas femininas
      genero: capsula.genero ?? "mulher",
      faixaEtaria: capsula.faixaEtaria,
      estilos: capsula.estilos,
      contextos: capsula.contextos,
      paleta: capsula.paleta
    },
    itens,
    // as peças atuais sempre contam como vistas (cápsulas antigas podem ter a lista vazia)
    pecasVistas: [...new Set([...capsula.pecasVistas, ...atuais])],
    saidas: [...saidas]
  };
}

// o que o front precisa depois de um ajuste: as peças, os complementos e se dá para desfazer
export async function estadoDaCapsula(capsulaId) {
  const [linhas, desfaziveis] = await prisma.$transaction([
    prisma.capsulaPeca.findMany({
      where: { capsulaId },
      orderBy: { posicao: "asc" },
      select: { peca: true, complemento: true }
    }),
    prisma.ajusteCapsula.count({ where: { capsulaId, desfeito: false } })
  ]);
  return { ...separarItens(linhas), podeDesfazer: desfaziveis > 0 };
}

// marca como vistas as peças que o chatbot ofereceu (não voltam a ser oferecidas sozinhas).
// Só entram as que ainda não estavam na lista (jaVistas), senão ela crescia sem parar
export async function marcarVistas(capsulaId, ids, jaVistas = []) {
  const vistas = new Set(jaVistas);
  const novas = [...new Set(ids)].filter((id) => !vistas.has(id));
  if (novas.length === 0) return;
  await prisma.capsula.update({
    where: { id: capsulaId },
    data: { pecasVistas: { push: novas } }
  });
}

// aplica as trocas numa transação: saiu e entrou = troca; só entrou = adiciona; só saiu = remove.
// Confere se cada posição ainda tem a peça esperada (duas abas ao mesmo tempo, por exemplo);
// se não tiver, desfaz tudo com ConflitoAjuste
async function executarTrocas(tx, capsulaId, trocas) {
  for (const { posicao, saiu, entrou, complemento } of trocas) {
    if (saiu && entrou) {
      const { count } = await tx.capsulaPeca.updateMany({
        where: { capsulaId, posicao, pecaId: saiu },
        data: { pecaId: entrou }
      });
      if (count !== 1) throw new ConflitoAjuste();
    } else if (entrou) {
      const ocupada = await tx.capsulaPeca.findUnique({ where: { capsulaId_posicao: { capsulaId, posicao } } });
      if (ocupada) throw new ConflitoAjuste();
      await tx.capsulaPeca.create({ data: { capsulaId, posicao, pecaId: entrou, complemento: Boolean(complemento) } });
    } else {
      // só saiu (validarAjuste nunca manda troca sem peça nenhuma)
      const { count } = await tx.capsulaPeca.deleteMany({ where: { capsulaId, posicao, pecaId: saiu } });
      if (count !== 1) throw new ConflitoAjuste();
    }
  }
}

// grava um ajuste: troca as peças, guarda no histórico e marca as que entraram como vistas
export async function aplicarAjuste(capsulaId, { acao, trocas, pedido, jaVistas = [] }) {
  try {
    await prisma.$transaction(async (tx) => {
      await executarTrocas(tx, capsulaId, trocas);
      await tx.ajusteCapsula.create({
        data: { capsulaId, acao, trocas, pedido: pedido ? pedido.slice(0, 500) : null }
      });
      const vistas = new Set(jaVistas);
      const entraram = trocas.map((troca) => troca.entrou).filter((id) => id && !vistas.has(id));
      if (entraram.length > 0) {
        await tx.capsula.update({ where: { id: capsulaId }, data: { pecasVistas: { push: entraram } } });
      }
    });
  } catch (erro) {
    // unique (capsulaId, pecaId): a peça que ia entrar já está na cápsula
    if (erro instanceof ConflitoAjuste || erro?.code === "P2002") throw new ConflitoAjuste();
    throw erro;
  }
}

// desfaz o último ajuste (chamando de novo, volta mais um). Devolve o ajuste desfeito ou null.
// A peça que sai continua nas vistas, então não volta a ser oferecida sozinha
export async function desfazerUltimo(capsulaId) {
  try {
    return await prisma.$transaction(async (tx) => {
      const ultimo = await tx.ajusteCapsula.findFirst({
        where: { capsulaId, desfeito: false },
        orderBy: { criadoEm: "desc" }
      });
      if (!ultimo) return null;
      const inversas = [...ultimo.trocas].reverse().map((troca) => ({ ...troca, saiu: troca.entrou, entrou: troca.saiu }));
      await executarTrocas(tx, capsulaId, inversas);
      await tx.ajusteCapsula.update({ where: { id: ultimo.id }, data: { desfeito: true } });
      return { acao: ultimo.acao, trocas: ultimo.trocas };
    });
  } catch (erro) {
    if (erro instanceof ConflitoAjuste || erro?.code === "P2002") throw new ConflitoAjuste();
    throw erro;
  }
}
