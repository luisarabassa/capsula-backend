// Acesso às tabelas "capsulas" e "capsula_pecas"
import { prisma } from "./prisma.js";
import { gerarTokenAleatorio } from "./cripto.js";
import { paraCatalogo } from "./pecas.js";

const HORA_MS = 60 * 60 * 1000;
const DIA_MS = 24 * HORA_MS;

// grava uma geração (anônima: usuarioId fica nulo até a pessoa salvar) com as peças na ordem
export async function salvarGeracao({ ipHash, faixaEtaria, perfil, consumo, explicacao, fallback, modeloIA, duracaoMs, tokensUsados, itens }) {
  const capsula = await prisma.capsula.create({
    data: {
      ipHash,
      genero: perfil.genero,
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
      // as 12 peças já contam como vistas: o chatbot nunca as oferece de novo numa troca
      pecasVistas: itens.map((item) => item.id),
      itens: {
        create: itens.map((item, posicao) => ({ posicao, pecaId: item.id }))
      }
    },
    select: { id: true }
  });
  return capsula.id;
}

// apaga cápsulas anônimas (nunca salvas) mais velhas que N dias; as peças vão junto (cascade)
export async function limparAnonimas(dias) {
  const limite = new Date(Date.now() - dias * DIA_MS);
  const { count } = await prisma.capsula.deleteMany({
    where: { usuarioId: null, criadoEm: { lt: limite } }
  });
  return count;
}

// máximo de cápsulas salvas por conta (evita uma conta encher o banco); ajustável no .env
export const LIMITE_CAPSULAS_SALVAS = Number(process.env.LIMITE_CAPSULAS_SALVAS) || 10;

// liga uma cápsula anônima à conta da pessoa. Só vale para cápsula ainda não salva e
// gerada há menos de 24 h, a partir da mesma rede (ipHash) de quem está salvando. Devolve "salva", "ja-salva" (já era desta pessoa),
// "limite" (a conta já tem o máximo de cápsulas salvas) ou "nao-encontrada".
export async function salvarNaConta(capsulaId, usuarioId, nome, ipHash) {
  const existente = await prisma.capsula.findUnique({ where: { id: capsulaId }, select: { usuarioId: true } });
  // clicar em Salvar duas vezes (ou voltar do login) não deve dar erro
  if (existente?.usuarioId === usuarioId) return "ja-salva";
  if (!existente) return "nao-encontrada";

  if ((await prisma.capsula.count({ where: { usuarioId } })) >= LIMITE_CAPSULAS_SALVAS) return "limite";

  const { count } = await prisma.capsula.updateMany({
    where: { id: capsulaId, usuarioId: null, ipHash, criadoEm: { gte: new Date(Date.now() - DIA_MS) } },
    data: { usuarioId, salvaEm: new Date(), nome: nome ?? null }
  });
  if (count === 0) return "nao-encontrada";

  // confere de novo depois de salvar: vários "Salvar" disparados ao mesmo tempo passariam todos
  // pela conferência de cima. Se passou do limite, esta volta a ser anônima.
  if ((await prisma.capsula.count({ where: { usuarioId } })) > LIMITE_CAPSULAS_SALVAS) {
    await prisma.capsula.updateMany({ where: { id: capsulaId, usuarioId }, data: { usuarioId: null, salvaEm: null, nome: null } });
    return "limite";
  }

  // a faixa respondida nesta cápsula vira a do perfil (vem preenchida no próximo questionário)
  const { faixaEtaria } = await prisma.capsula.findUnique({ where: { id: capsulaId }, select: { faixaEtaria: true } });
  if (faixaEtaria) await prisma.usuario.update({ where: { id: usuarioId }, data: { faixaEtaria } });
  return "salva";
}

// a cápsula ainda pode ser salva por quem está nesta rede? (as mesmas condições de salvarNaConta)
export async function podeSalvar(capsulaId, ipHash) {
  const capsula = await prisma.capsula.findFirst({
    where: { id: capsulaId, usuarioId: null, ipHash, criadoEm: { gte: new Date(Date.now() - DIA_MS) } },
    select: { id: true }
  });
  return Boolean(capsula);
}

// salva a cápsula guardada no link de confirmação do cadastro. A rede já foi conferida no
// cadastro (podeSalvar), então aqui vale de qualquer aparelho; o resto das regras de
// salvarNaConta continua (ainda anônima, menos de 24 h, limite de cápsulas).
export async function salvarPendenteNaConta(capsulaId, usuarioId) {
  const capsula = await prisma.capsula.findUnique({ where: { id: capsulaId }, select: { ipHash: true } });
  if (!capsula) return "nao-encontrada";
  return salvarNaConta(capsulaId, usuarioId, null, capsula.ipHash);
}

// linhas de capsula_pecas -> { itens: as 12 peças, complementos: as adicionadas pelo chatbot }.
// As peças vêm do banco (e não do catálogo em memória, que só tem as ativas), assim a
// cápsula continua completa mesmo se uma peça sair do catálogo.
export function separarItens(linhas) {
  const formatar = ({ peca }) => ({ ...paraCatalogo(peca), ativa: peca.ativa });
  return {
    itens: linhas.filter((linha) => !linha.complemento).map(formatar),
    complementos: linhas.filter((linha) => linha.complemento).map(formatar)
  };
}

const SELECT_ITENS = { orderBy: { posicao: "asc" }, select: { peca: true, complemento: true } };

// ordem em que as categorias aparecem na tela
const ORDEM_CATEGORIAS = ["vestido", "camiseta", "casaco", "calca", "bolsa", "tenis", "acessorio"];

// capa da lista: até 4 imagens, uma de cada categoria na ordem da tela (vestido, camiseta,
// casaco, calça); se faltar categoria, completa com as outras peças
function montarCapa(pecas) {
  const ordenadas = [...pecas].sort(
    (a, b) => ORDEM_CATEGORIAS.indexOf(a.categoria) - ORDEM_CATEGORIAS.indexOf(b.categoria)
  );
  const primeiras = ORDEM_CATEGORIAS.map((cat) => ordenadas.find((p) => p.categoria === cat)).filter(Boolean);
  const resto = ordenadas.filter((p) => !primeiras.includes(p));
  return [...primeiras, ...resto].slice(0, 4).map((p) => p.imageUrl);
}

// "Minhas cápsulas": só as da pessoa, da salva mais recente para a mais antiga
export async function listarDoUsuario(usuarioId) {
  const capsulas = await prisma.capsula.findMany({
    where: { usuarioId },
    orderBy: { salvaEm: "desc" },
    select: {
      id: true,
      nome: true,
      salvaEm: true,
      // a capa e o total contam só as 12 peças (os complementos ficam de fora)
      itens: { where: { complemento: false }, select: { peca: { select: { imageUrl: true, categoria: true } } } }
    }
  });

  return capsulas.map(({ itens, ...capsula }) => ({
    ...capsula,
    totalPecas: itens.length,
    capa: montarCapa(itens.map((item) => item.peca))
  }));
}

// uma cápsula salva com as respostas, as peças e os complementos. Filtra pelo id E pela
// dona (RNF006): cápsula de outra pessoa volta null, igual a uma que não existe.
export async function buscarDoUsuario(capsulaId, usuarioId) {
  const capsula = await prisma.capsula.findFirst({
    where: { id: capsulaId, usuarioId },
    select: {
      id: true,
      nome: true,
      salvaEm: true,
      criadoEm: true,
      genero: true,
      faixaEtaria: true,
      estilos: true,
      contextos: true,
      paleta: true,
      consumo: true,
      explicacao: true,
      fallback: true,
      // null = não está compartilhada; o front monta o link /c/<shareToken>
      shareToken: true,
      compartilharComplementos: true,
      itens: SELECT_ITENS,
      // o chatbot mostra "Desfazer" quando há ajuste que ainda não foi desfeito
      _count: { select: { ajustes: { where: { desfeito: false } } } }
    }
  });
  if (!capsula) return null;

  const { genero, faixaEtaria, estilos, contextos, paleta, consumo, itens, _count, ...resto } = capsula;
  return {
    ...resto,
    respostas: { genero, faixaEtaria, estilos, contextos, paleta, consumo },
    ...separarItens(itens),
    podeDesfazer: _count.ajustes > 0
  };
}

// renomear e excluir também filtram pela dona; devolvem false se a cápsula não for dela
export async function renomearDoUsuario(capsulaId, usuarioId, nome) {
  const { count } = await prisma.capsula.updateMany({
    where: { id: capsulaId, usuarioId },
    data: { nome }
  });
  return count === 1;
}

// apaga de verdade (as peças da cápsula vão junto pelo cascade)
export async function excluirDoUsuario(capsulaId, usuarioId) {
  const { count } = await prisma.capsula.deleteMany({ where: { id: capsulaId, usuarioId } });
  return count === 1;
}

// cápsula recém-gerada que a pessoa quer abrir de novo (ex.: atingiu o limite de gerações e
// quer voltar para a última que gerou, que não salvou). As mesmas condições do "salvar" e do
// chatbot: ainda anônima, gerada há menos de 24 h e a partir da mesma rede. O id fica só no
// navegador de quem gerou, então a rede sozinha não basta (ninguém da mesma rede vê a cápsula
// de outra pessoa). Devolve só o que a tela mostra: nada das respostas do questionário.
export async function buscarRecente(capsulaId, ipHash) {
  const capsula = await prisma.capsula.findFirst({
    where: { id: capsulaId, usuarioId: null, ipHash, criadoEm: { gte: new Date(Date.now() - DIA_MS) } },
    select: {
      id: true,
      explicacao: true,
      itens: SELECT_ITENS,
      _count: { select: { ajustes: { where: { desfeito: false } } } }
    }
  });
  if (!capsula) return null;
  const { itens, _count, ...resto } = capsula;
  return { ...resto, ...separarItens(itens), podeDesfazer: _count.ajustes > 0 };
}

// --- Compartilhar por link (RF013, RNF006) ---
// O link leva um token aleatório de 256 bits (43 caracteres em base64url), e não o id da
// cápsula: ninguém consegue adivinhar o link de outra cápsula nem chegar nela pelo id.

// gera o token só quando a dona pede. Se a cápsula já está compartilhada, devolve o mesmo
// token (clicar duas vezes não troca o link). Devolve null se a cápsula não for dela.
export async function compartilharDoUsuario(capsulaId, usuarioId) {
  const atual = await prisma.capsula.findFirst({
    where: { id: capsulaId, usuarioId },
    select: { shareToken: true }
  });
  if (!atual) return null;
  if (atual.shareToken) return atual.shareToken;

  const token = gerarTokenAleatorio();
  // "shareToken: null" no filtro: se dois cliques chegarem juntos, só o primeiro grava
  const { count } = await prisma.capsula.updateMany({
    where: { id: capsulaId, usuarioId, shareToken: null },
    data: { shareToken: token }
  });
  if (count === 1) return token;

  // outro clique gravou antes (ou a cápsula foi excluída nesse meio-tempo)
  const depois = await prisma.capsula.findFirst({ where: { id: capsulaId, usuarioId }, select: { shareToken: true } });
  return depois?.shareToken ?? null;
}

// apaga o token: o link para de funcionar na hora. Compartilhar de novo gera outro link.
// Devolve false se a cápsula não for dela (já não compartilhada também devolve true).
export async function pararDeCompartilharDoUsuario(capsulaId, usuarioId) {
  const { count } = await prisma.capsula.updateMany({
    where: { id: capsulaId, usuarioId },
    data: { shareToken: null }
  });
  return count === 1;
}

// o que quem recebeu o link pode ver: nome, data, explicação, peças e (se a dona quis) os
// complementos. Sem o id da cápsula, sem as respostas do questionário (faixa etária,
// prioridades), sem o histórico do chatbot e sem nada da dona.
// Só cápsulas salvas numa conta (usuarioId preenchido) podem ser vistas por link.
export async function buscarCompartilhada(token) {
  const capsula = await prisma.capsula.findFirst({
    where: { shareToken: token, usuarioId: { not: null } },
    select: {
      nome: true,
      salvaEm: true,
      explicacao: true,
      compartilharComplementos: true,
      itens: SELECT_ITENS
    }
  });
  if (!capsula) return null;

  const { itens, compartilharComplementos, ...resto } = capsula;
  const { itens: pecas, complementos } = separarItens(itens);
  return {
    ...resto,
    itens: pecas,
    complementos: compartilharComplementos ? complementos : []
  };
}

// liga ou desliga os complementos no link compartilhado. Devolve false se a cápsula não for dela.
export async function definirCompartilharComplementosDoUsuario(capsulaId, usuarioId, compartilhar) {
  const { count } = await prisma.capsula.updateMany({
    where: { id: capsulaId, usuarioId },
    data: { compartilharComplementos: compartilhar }
  });
  return count === 1;
}
