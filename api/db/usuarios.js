// Acesso às tabelas "usuarios", "tokens_redefinicao" e "tokens_confirmacao"
import bcrypt from "bcryptjs";
import { prisma } from "./prisma.js";
import { hashEmail, normalizarEmail, cifrar, decifrar, gerarTokenAleatorio, hashToken } from "./cripto.js";
import { podeSalvar } from "./capsulas.js";

const CUSTO_BCRYPT = 12;
const VALIDADE_TOKEN_MS = 30 * 60 * 1000; // link de redefinição vale 30 min
const HORA_MS = 60 * 60 * 1000;
const VALIDADE_CONFIRMACAO_MS = 2 * HORA_MS; // link de confirmação de e-mail vale 2 h
const HORAS_CONTA_NAO_CONFIRMADA = 24; // conta nunca confirmada é apagada depois disso

// hash de uma senha qualquer, usado para o login demorar o mesmo tempo
// quando o e-mail não existe (assim não dá para descobrir quais e-mails têm conta)
const HASH_FALSO = bcrypt.hashSync("senha-que-nao-existe", CUSTO_BCRYPT);

function gerarHashSenha(senha) {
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
function emailDuplicado(erro) {
  return erro?.code === "P2002";
}

// cria (ou apaga e recria) o link de confirmação; os anteriores da pessoa deixam de valer.
// novoEmail: na troca de e-mail, o endereço que só vai para a conta depois do clique.
// capsulaId: no cadastro, a cápsula que será salva na conta quando o link for aberto.
async function criarTokenConfirmacao(usuarioId, { novoEmail = null, capsulaId = null } = {}) {
  const token = gerarTokenAleatorio();
  await prisma.$transaction([
    prisma.tokenConfirmacao.deleteMany({ where: { usuarioId } }),
    prisma.tokenConfirmacao.create({
      data: {
        usuarioId,
        tokenHash: hashToken(token),
        novoEmailHash: novoEmail ? hashEmail(novoEmail) : null,
        novoEmailCifrado: novoEmail ? cifrar(normalizarEmail(novoEmail)) : null,
        capsulaId,
        expiraEm: new Date(Date.now() + VALIDADE_CONFIRMACAO_MS)
      }
    })
  ]);
  return token;
}

// Cadastro sem revelar se o e-mail já tem conta: a rota responde sempre a mesma coisa (antes
// de chamar esta função) e quem decide o que acontece é o e-mail que chega na caixa de entrada. Devolve:
// - { tipo: "nova", usuario, token }: conta criada, ainda sem poder entrar (falta o link);
// - { tipo: "pendente", usuario, token }: já havia cadastro nunca confirmado com este e-mail;
//   os dados são trocados pelos novos e um link novo é enviado (quem confirma é a dona do e-mail);
// - { tipo: "existente", usuario }: a conta já existe e está confirmada; nada muda nela.
// capsulaPendente: a cápsula que a pessoa queria salvar; só vai para o link se puder ser salva
// por quem está cadastrando (ipHash = rede de quem gerou). Se não puder, é ignorada em silêncio.
export async function registrarCadastro({ nome, email, telefone, senha, capsulaPendente }, ipHash) {
  const emailHash = hashEmail(email);
  const existente = await prisma.usuario.findUnique({ where: { emailHash } });
  if (existente?.emailConfirmadoEm) return { tipo: "existente", usuario: existente };

  const dados = { nome, telefoneCifrado: telefone ? cifrar(telefone) : null, senhaHash: await gerarHashSenha(senha) };

  let usuario;
  let tipo;
  if (existente) {
    tipo = "pendente";
    usuario = await prisma.usuario.update({ where: { id: existente.id }, data: dados });
  } else {
    tipo = "nova";
    try {
      usuario = await prisma.usuario.create({
        data: { ...dados, emailHash, emailCifrado: cifrar(normalizarEmail(email)) }
      });
    } catch (erro) {
      // duas requisições com o mesmo e-mail ao mesmo tempo: a outra criou primeiro
      if (emailDuplicado(erro)) return registrarCadastro({ nome, email, telefone, senha, capsulaPendente }, ipHash);
      throw erro;
    }
  }
  const capsulaId = capsulaPendente && (await podeSalvar(capsulaPendente, ipHash)) ? capsulaPendente : null;
  return { tipo, usuario, token: await criarTokenConfirmacao(usuario.id, { capsulaId }) };
}

// usa o link de confirmação (uma vez só). No cadastro, libera a conta; na troca de e-mail,
// grava o e-mail novo. Devolve:
// - { usuario, capsulaId, emailAntigo } (capsulaId: cápsula a salvar, do cadastro;
//   emailAntigo: na troca de e-mail);
// - { precisaSenha: true } ou { senhaErrada: true }: link de cadastro sem a senha certa
//   (o link continua valendo);
// - null: link inválido, vencido, ou o e-mail novo foi usado por outra conta.
//
// No cadastro, o link sozinho não basta: é preciso digitar a senha escolhida no cadastro.
// Sem isso, alguém que soubesse o e-mail de outra pessoa podia se cadastrar com ele logo depois
// dela (o cadastro pendente fica com os dados do último pedido) e, quando a dona abrisse o link,
// a conta nascia com a senha de quem atacou (testado em 01/12).
export async function confirmarEmailComToken(token, senha) {
  const registro = await prisma.tokenConfirmacao.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { usuario: { select: { senhaHash: true, emailCifrado: true } } }
  });
  if (!registro || registro.expiraEm < new Date()) return null;
  const ehCadastro = !registro.novoEmailHash;
  if (ehCadastro) {
    if (!senha) return { precisaSenha: true };
    if (!(await bcrypt.compare(senha, registro.usuario.senhaHash))) return { senhaErrada: true };
  }

  // apaga antes de usar: se duas requisições chegarem juntas, só uma passa
  const { count } = await prisma.tokenConfirmacao.deleteMany({ where: { id: registro.id } });
  if (count === 0) return null;

  const data = { emailConfirmadoEm: new Date() };
  // na troca de e-mail, o endereço antigo recebe um aviso de que a troca aconteceu
  let emailAntigo = null;
  if (!ehCadastro) {
    emailAntigo = decifrar(registro.usuario.emailCifrado);
    data.emailHash = registro.novoEmailHash;
    data.emailCifrado = registro.novoEmailCifrado;
  }
  try {
    const usuario = await prisma.usuario.update({ where: { id: registro.usuarioId }, data });
    return { usuario, capsulaId: registro.capsulaId, emailAntigo };
  } catch (erro) {
    if (emailDuplicado(erro)) return null;
    throw erro;
  }
}

// troca de e-mail na conta: o e-mail novo só entra depois do clique no link enviado a ele.
// Se o e-mail já for de outra conta, nada é enviado, mas quem pediu não fica sabendo (a rota
// responde igual). Devolve o token para enviar ou null.
export async function pedirTrocaDeEmail(usuario, novoEmail) {
  const emailHash = hashEmail(novoEmail);
  if (emailHash === usuario.emailHash) return null;
  const dono = await prisma.usuario.findUnique({ where: { emailHash }, select: { id: true } });
  if (dono) return null;
  return criarTokenConfirmacao(usuario.id, { novoEmail });
}

export function buscarPorId(id) {
  return prisma.usuario.findUnique({ where: { id } });
}

// devolve o usuário só se o e-mail existir, estiver confirmado E a senha estiver certa; senão, null
export async function conferirCredenciais(email, senha) {
  const usuario = await prisma.usuario.findUnique({ where: { emailHash: hashEmail(email) } });
  const confere = await bcrypt.compare(senha, usuario?.senhaHash ?? HASH_FALSO);
  return usuario?.emailConfirmadoEm && confere ? usuario : null;
}

export function senhaConfere(usuario, senha) {
  return bcrypt.compare(senha, usuario.senhaHash);
}

// atualiza só os campos enviados; telefone null ou vazio apaga o telefone.
// O e-mail não muda aqui: passa por pedirTrocaDeEmail e pelo link de confirmação.
export function atualizarPerfil(id, { nome, telefone, faixaEtaria }) {
  const data = {};
  if (nome !== undefined) data.nome = nome;
  if (telefone !== undefined) data.telefoneCifrado = telefone ? cifrar(telefone) : null;
  if (faixaEtaria !== undefined) data.faixaEtaria = faixaEtaria;
  return prisma.usuario.update({ where: { id }, data });
}

export function definirFaixaEtaria(id, faixaEtaria) {
  return prisma.usuario.update({ where: { id }, data: { faixaEtaria } });
}

// troca a senha e soma 1 na versão da sessão: todos os tokens antigos deixam de valer.
// Os links de redefinição pendentes também são apagados.
async function gravarSenhaHash(id, senhaHash) {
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
  // o link da troca de senha pela conta não serve para escolher outra senha aqui
  if (!registro || registro.novaSenhaHash || registro.usadoEm || registro.expiraEm < new Date()) return false;

  // marca como usado só se ainda não estiver: se duas requisições chegarem juntas, só uma passa
  const { count } = await prisma.tokenRedefinicao.updateMany({
    where: { id: registro.id, usadoEm: null },
    data: { usadoEm: new Date() }
  });
  if (count === 0) return false;

  await gravarSenhaHash(registro.usuarioId, await gerarHashSenha(novaSenha));
  // o link chegou no e-mail e foi aberto: isso também confirma o e-mail de uma conta pendente
  await prisma.usuario.updateMany({ where: { id: registro.usuarioId, emailConfirmadoEm: null }, data: { emailConfirmadoEm: new Date() } });
  return true;
}

// --- troca de senha pela conta (sempre confirmada pelo e-mail) ---

// a pessoa logada informou a senha atual e a nova: a nova fica guardada (em hash) num link
// enviado ao e-mail da conta e só passa a valer no clique. Os links anteriores deixam de valer.
export async function pedirTrocaDeSenha(usuario, novaSenha) {
  const novaSenhaHash = await gerarHashSenha(novaSenha);
  const token = gerarTokenAleatorio();
  await prisma.$transaction([
    prisma.tokenRedefinicao.deleteMany({ where: { usuarioId: usuario.id } }),
    prisma.tokenRedefinicao.create({
      data: { usuarioId: usuario.id, tokenHash: hashToken(token), novaSenhaHash, expiraEm: new Date(Date.now() + VALIDADE_TOKEN_MS) }
    })
  ]);
  return token;
}

// clique no link da troca de senha: grava a senha nova e derruba todas as sessões
export async function confirmarTrocaDeSenha(token) {
  const registro = await prisma.tokenRedefinicao.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!registro || !registro.novaSenhaHash || registro.usadoEm || registro.expiraEm < new Date()) return false;
  const { count } = await prisma.tokenRedefinicao.updateMany({
    where: { id: registro.id, usadoEm: null },
    data: { usadoEm: new Date() }
  });
  if (count === 0) return false;
  await gravarSenhaHash(registro.usuarioId, registro.novaSenhaHash);
  return true;
}

// apaga links vencidos ou já usados e cadastros nunca confirmados (chamado junto com a
// limpeza das cápsulas anônimas)
export async function limparTokensVencidos() {
  const agora = new Date();
  const [{ count }] = await prisma.$transaction([
    prisma.tokenRedefinicao.deleteMany({ where: { OR: [{ expiraEm: { lt: agora } }, { usadoEm: { not: null } }] } }),
    prisma.tokenConfirmacao.deleteMany({ where: { expiraEm: { lt: agora } } }),
    prisma.usuario.deleteMany({
      where: { emailConfirmadoEm: null, atualizadoEm: { lt: new Date(agora.getTime() - HORAS_CONTA_NAO_CONFIRMADA * HORA_MS) } }
    })
  ]);
  return count;
}
