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

// hash de uma senha qualquer: quando o e-mail não existe o login compara com ele, para demorar
// o mesmo tempo e não dar para descobrir quem tem conta
const HASH_FALSO = bcrypt.hashSync("senha-que-nao-existe", CUSTO_BCRYPT);

function gerarHashSenha(senha) {
  return bcrypt.hash(senha, CUSTO_BCRYPT);
}

// o que vai para o front: nunca o hash da senha nem os campos cifrados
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

// e-mail já cadastrado (o @unique do emailHash dá o erro P2002)
function emailDuplicado(erro) {
  return erro?.code === "P2002";
}

// cria o link de confirmação (os anteriores param de valer).
// novoEmail: na troca de e-mail. capsulaId: no cadastro, a cápsula para salvar quando o link abrir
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

// cadastro sem revelar se o e-mail já tem conta (a rota já respondeu antes). Devolve:
// - "nova": conta criada, mas só entra depois do link;
// - "pendente": já tinha um cadastro não confirmado; os dados são trocados e vai um link novo;
// - "existente": a conta já existe e nada muda nela.
// A cápsula pendente só vai para o link se quem está cadastrando puder salvar ela (mesma rede)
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

// usa o link de confirmação (uma vez só): no cadastro libera a conta, na troca de e-mail grava o novo.
// Devolve { usuario, capsulaId, emailAntigo }, { precisaSenha } / { senhaErrada } (o link continua
// valendo) ou null (link inválido, vencido ou e-mail já usado por outra conta).
// No cadastro o link sozinho não basta, tem que digitar a senha: senão alguém podia se cadastrar
// com o e-mail da pessoa logo depois dela e a conta nasceria com a senha de quem atacou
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

// troca de e-mail: o novo só entra depois do clique no link. Se ele já for de outra conta,
// devolve null e nada é enviado (a rota responde igual). Senão devolve o token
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

// devolve o usuário só se o e-mail existir, estiver confirmado e a senha estiver certa
export async function conferirCredenciais(email, senha) {
  const usuario = await prisma.usuario.findUnique({ where: { emailHash: hashEmail(email) } });
  const confere = await bcrypt.compare(senha, usuario?.senhaHash ?? HASH_FALSO);
  return usuario?.emailConfirmadoEm && confere ? usuario : null;
}

export function senhaConfere(usuario, senha) {
  return bcrypt.compare(senha, usuario.senhaHash);
}

// atualiza só os campos enviados (o e-mail não muda aqui, passa pelo link)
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

// troca a senha e soma 1 na versão da sessão, então todos os tokens antigos param de valer.
// Os links de redefinição pendentes também são apagados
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

// apaga a conta (as cápsulas e os tokens vão junto pelo cascade)
export function excluirUsuario(id) {
  return prisma.usuario.delete({ where: { id } });
}

// --- esqueci minha senha ---

// cria um link novo se o e-mail tiver conta (só o último link vale). Devolve { usuario, token } ou null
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

// usa o token (uma vez só) e grava a senha nova. false se o link for inválido ou já usado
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

// a senha nova fica guardada (em hash) junto com o link enviado ao e-mail e só vale no clique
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

// apaga links vencidos ou usados e cadastros nunca confirmados (limpeza diária)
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
