// Acesso às tabelas "capsulas" e "capsula_pecas"
import { prisma } from "./prisma.js";

const HORA_MS = 60 * 60 * 1000;
const DIA_MS = 24 * HORA_MS;

// grava uma geração (anônima: usuarioId fica nulo até a pessoa salvar) com as peças na ordem
export async function salvarGeracao({ ipHash, faixaEtaria, perfil, consumo, explicacao, fallback, modeloIA, duracaoMs, tokensUsados, itens }) {
  const capsula = await prisma.capsula.create({
    data: {
      ipHash,
      faixaEtaria,
      estilos: perfil.estilos,
      contextos: perfil.contextos,
      paleta: perfil.paleta,
      consumo,
      explicacao,
      fallback,
      modeloIA,
      duracaoMs,
      tokensUsados,
      itens: {
        create: itens.map((item, posicao) => ({ posicao, pecaId: item.id }))
      }
    },
    select: { id: true }
  });
  return capsula.id;
}

// quantas gerações este IP fez na última hora e no último dia, e quando a mais antiga
// de cada janela "vence" (para dizer ao usuário quanto tempo esperar)
export async function contarGeracoesDoIp(ipHash) {
  const agora = Date.now();
  const desdeDia = new Date(agora - DIA_MS);
  const desdeHora = new Date(agora - HORA_MS);

  const [noDia, naHora, maisAntigaDia, maisAntigaHora] = await prisma.$transaction([
    prisma.capsula.count({ where: { ipHash, criadoEm: { gte: desdeDia } } }),
    prisma.capsula.count({ where: { ipHash, criadoEm: { gte: desdeHora } } }),
    prisma.capsula.findFirst({ where: { ipHash, criadoEm: { gte: desdeDia } }, orderBy: { criadoEm: "asc" }, select: { criadoEm: true } }),
    prisma.capsula.findFirst({ where: { ipHash, criadoEm: { gte: desdeHora } }, orderBy: { criadoEm: "asc" }, select: { criadoEm: true } })
  ]);

  return {
    naHora,
    noDia,
    liberaHoraEm: maisAntigaHora ? maisAntigaHora.criadoEm.getTime() + HORA_MS : agora,
    liberaDiaEm: maisAntigaDia ? maisAntigaDia.criadoEm.getTime() + DIA_MS : agora
  };
}

// apaga cápsulas anônimas (nunca salvas) mais velhas que N dias; as peças vão junto (cascade)
export async function limparAnonimas(dias) {
  const limite = new Date(Date.now() - dias * DIA_MS);
  const { count } = await prisma.capsula.deleteMany({
    where: { usuarioId: null, criadoEm: { lt: limite } }
  });
  return count;
}

// liga uma cápsula anônima à conta da pessoa. Só vale para cápsula ainda não salva e
// gerada há menos de 24 h. Devolve "salva", "ja-salva" (já era desta pessoa) ou "nao-encontrada".
export async function salvarNaConta(capsulaId, usuarioId, nome) {
  const { count } = await prisma.capsula.updateMany({
    where: { id: capsulaId, usuarioId: null, criadoEm: { gte: new Date(Date.now() - DIA_MS) } },
    data: { usuarioId, salvaEm: new Date(), nome: nome ?? null }
  });
  if (count === 1) {
    // a faixa respondida nesta cápsula vira a do perfil (vem preenchida no próximo questionário)
    const { faixaEtaria } = await prisma.capsula.findUnique({ where: { id: capsulaId }, select: { faixaEtaria: true } });
    if (faixaEtaria) await prisma.usuario.update({ where: { id: usuarioId }, data: { faixaEtaria } });
    return "salva";
  }

  // clicar em Salvar duas vezes (ou voltar do login) não deve dar erro
  const existente = await prisma.capsula.findUnique({ where: { id: capsulaId }, select: { usuarioId: true } });
  return existente?.usuarioId === usuarioId ? "ja-salva" : "nao-encontrada";
}
