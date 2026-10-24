// Acesso às tabelas "capsulas" e "capsula_pecas"
import { prisma } from "./prisma.js";

const HORA_MS = 60 * 60 * 1000;
const DIA_MS = 24 * HORA_MS;

// grava uma geração (anônima: usuarioId fica nulo até a pessoa salvar) com as peças na ordem
export async function salvarGeracao({ ipHash, perfil, consumo, explicacao, fallback, modeloIA, duracaoMs, tokensUsados, itens }) {
  const capsula = await prisma.capsula.create({
    data: {
      ipHash,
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
