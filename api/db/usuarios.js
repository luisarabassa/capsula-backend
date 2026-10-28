// Acesso às tabelas "usuarios" e "tokens_redefinicao"
import bcrypt from "bcryptjs";
import { prisma } from "./prisma.js";
import { hashEmail, normalizarEmail, cifrar, decifrar, gerarTokenAleatorio, hashToken } from "./cripto.js";

const CUSTO_BCRYPT = 12;
const VALIDADE_TOKEN_MS = 30 * 60 * 1000; // link de redefinição vale 30 min

// hash de uma senha qualquer, usado para o login demorar o mesmo tempo
// quando o e-mail não existe (assim não dá para descobrir quais e-mails têm conta)
const HASH_FALSO = bcrypt.hashSync("senha-que-nao-existe", CUSTO_BCRYPT);

export function gerarHashSenha(senha) {
  return bcrypt.hash(senha, CUSTO_BCRYPT);
}

// formato devolvido para o front: nunca inclui hash de senha nem campos cifrados
export function paraPublico(usuario) {
  return {
    id: usuario.id,
    nome: usuario.nome,
    email: decifrar(usuario.emailCifrado),
    telefone: decifrar(usuario.telefoneCifrado),
    faixaEtaria: usuario.faixaEtaria,
    criadoEm: usuario.criadoEm
  };
}

// e-mail já cadastrado: o Prisma lança P2002 por causa do @unique em emailHash
export function emailDuplicado(erro) {
  return erro?.code === "P2002";
}

export async function criarUsuario({ nome, email, telefone, senha }) {
  return prisma.usuario.create({
    data: {
      nome,
      emailHash: hashEmail(email),
      emailCifrado: cifrar(normalizarEmail(email)),
      telefoneCifrado: telefone ? cifrar(telefone) : null,
      senhaHash: await gerarHashSenha(senha)
    }
  });
}

export function buscarPorId(id) {
  return prisma.usuario.findUnique({ where: { id } });
}

// devolve o usuário só se o e-mail existir E a senha estiver certa; senão, null
export async function conferirCredenciais(email, senha) {
  const usuario = await prisma.usuario.findUnique({ where: { emailHash: hashEmail(email) } });
  const confere = await bcrypt.compare(senha, usuario?.senhaHash ?? HASH_FALSO);
  return usuario && confere ? usuario : null;
}

export function senhaConfere(usuario, senha) {
  return bcrypt.compare(senha, usuario.senhaHash);
}

// atualiza só os campos enviados; telefone null ou vazio apaga o telefone
export function atualizarPerfil(id, { nome, email, telefone, faixaEtaria }) {
  const data = {};
  if (nome !== undefined) data.nome = nome;
  if (email !== undefined) {
    data.emailHash = hashEmail(email);
    data.emailCifrado = cifrar(normalizarEmail(email));
  }
  if (telefone !== undefined) data.telefoneCifrado = telefone ? cifrar(telefone) : null;
  if (faixaEtaria !== undefined) data.faixaEtaria = faixaEtaria;
  return prisma.usuario.update({ where: { id }, data });
}

export function definirFaixaEtaria(id, faixaEtaria) {
  return prisma.usuario.update({ where: { id }, data: { faixaEtaria } });
}

// troca a senha e soma 1 na versão da sessão: todos os tokens antigos deixam de valer.
// Os links de redefinição pendentes também são apagados.
export async function trocarSenha(id, novaSenha) {
  const senhaHash = await gerarHashSenha(novaSenha);
  const [usuario] = await prisma.$transaction([
    prisma.usuario.update({
      where: { id },
      data: { senhaHash, versaoSessao: { increment: 1 } }
    }),
    prisma.tokenRedefinicao.deleteMany({ where: { usuarioId: id } })
  ]);
  return usuario;
}

// apaga a conta; as cápsulas e os tokens vão junto (onDelete: Cascade)
export function excluirUsuario(id) {
  return prisma.usuario.delete({ where: { id } });
}

// --- esqueci minha senha ---

// cria um link novo para o e-mail, se existir conta. Devolve { usuario, token } ou null.
// Os links anteriores dessa pessoa são apagados: só o último vale.
export async function criarTokenRedefinicao(email) {
  const usuario = await prisma.usuario.findUnique({ where: { emailHash: hashEmail(email) } });
  if (!usuario) return null;

  const token = gerarTokenAleatorio();
  await prisma.$transaction([
    prisma.tokenRedefinicao.deleteMany({ where: { usuarioId: usuario.id } }),
    prisma.tokenRedefinicao.create({
      data: {
        usuarioId: usuario.id,
        tokenHash: hashToken(token),
        expiraEm: new Date(Date.now() + VALIDADE_TOKEN_MS)
      }
    })
  ]);
  return { usuario, token };
}

// usa o token (uma vez só) e grava a senha nova. Devolve false se o link for inválido,
// expirado ou já usado.
export async function redefinirSenhaComToken(token, novaSenha) {
  const registro = await prisma.tokenRedefinicao.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!registro || registro.usadoEm || registro.expiraEm < new Date()) return false;

  // marca como usado só se ainda não estiver: se duas requisições chegarem juntas, só uma passa
  const { count } = await prisma.tokenRedefinicao.updateMany({
    where: { id: registro.id, usadoEm: null },
    data: { usadoEm: new Date() }
  });
  if (count === 0) return false;

  await trocarSenha(registro.usuarioId, novaSenha);
  return true;
}

// apaga links vencidos ou já usados (chamado junto com a limpeza das cápsulas anônimas)
export async function limparTokensVencidos() {
  const { count } = await prisma.tokenRedefinicao.deleteMany({
    where: { OR: [{ expiraEm: { lt: new Date() } }, { usadoEm: { not: null } }] }
  });
  return count;
}
