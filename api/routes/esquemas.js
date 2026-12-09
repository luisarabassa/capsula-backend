// Validação das entradas com o Zod. As mensagens de erro aparecem para a pessoa no front
import { z } from "zod";
import { FAIXAS_ETARIAS } from "../faixas.js";
import { GENEROS } from "../generos.js";
import { ESTILOS, CONTEXTOS, PALETAS, PRIORIDADES, MAX_ESTILOS, MAX_PRIORIDADES } from "../opcoes.js";

const texto = (mensagem) => z.string({ error: mensagem });

// nome: só letras (com acento), espaço, hífen, apóstrofo e ponto de abreviação ("Maria S. Souza").
// Como o nome vai nos e-mails, sem essa regra dava para cadastrar o e-mail de outra pessoa com o
// nome "www.golpe.com/pix" e ela receberia um e-mail nosso com o link do golpe
export const nome = texto("Informe seu nome.")
  .trim()
  .min(2, "O nome precisa ter pelo menos 2 letras.")
  .max(80, "O nome pode ter no máximo 80 caracteres.")
  .regex(/^[\p{L}\p{M}]+(?:[ '’.-]+[\p{L}\p{M}]+)*\.?$/u, "Use só letras no nome.")
  .refine((n) => !/\.\S/.test(n), "Use só letras no nome.");

export const email = texto("Informe seu e-mail.")
  .trim()
  .toLowerCase()
  .max(254, "E-mail longo demais.")
  .pipe(z.email("E-mail inválido."));

// o bcrypt só usa os primeiros 72 bytes da senha, por isso o limite
export const senhaNova = texto("Informe uma senha.")
  .min(8, "A senha precisa ter pelo menos 8 caracteres.")
  .refine((s) => Buffer.byteLength(s, "utf8") <= 72, "A senha pode ter no máximo 72 caracteres.");

// senha que já existe (login, excluir conta): não passa pelas regras de senha nova
export const senhaInformada = texto("Informe sua senha.")
  .min(1, "Informe sua senha.")
  .max(200, "Senha inválida.");

// telefone opcional: guarda só os dígitos (DDD + número, com ou sem o 55). Vazio vira null
export const telefone = z
  .union([z.string(), z.null()], { error: "Telefone inválido." })
  .transform((t) => (t ? t.replace(/\D/g, "") : null))
  .refine((t) => t === null || t === "" || (t.length >= 10 && t.length <= 13), "Telefone inválido. Use DDD + número.")
  .transform((t) => t || null);

export const cadastro = z.object({
  nome,
  email,
  telefone: telefone.optional(),
  senha: senhaNova,
  // cápsula em que a pessoa clicou em "Salvar" antes de ter conta (id inválido é ignorado)
  capsulaPendente: z.uuid().optional().catch(undefined)
});

export const login = z.object({
  email: texto("Informe seu e-mail.").trim().toLowerCase().min(1, "Informe seu e-mail.").max(254, "E-mail inválido."),
  senha: senhaInformada
});

export const faixaEtaria = z.enum(Object.keys(FAIXAS_ETARIAS), { error: "Faixa etária inválida." });

// senhaAtual só é obrigatória quando o e-mail muda (a rota confere)
export const editarPerfil = z
  .object({
    nome: nome.optional(),
    email: email.optional(),
    telefone: telefone.optional(),
    faixaEtaria: faixaEtaria.optional(),
    senhaAtual: senhaInformada.optional()
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), "Nada para atualizar.");

export const trocarSenha = z.object({
  senhaAtual: senhaInformada,
  novaSenha: senhaNova
});

export const excluirConta = z.object({ senha: senhaInformada });

export const esqueciSenha = z.object({ email });

// token dos links enviados por e-mail
const tokenLink = texto("Link inválido.").min(20, "Link inválido.").max(200, "Link inválido.");

export const confirmarTrocaSenha = z.object({ token: tokenLink });

// a senha é pedida no link do cadastro
export const confirmarEmail = z.object({ token: tokenLink, senha: senhaInformada.optional() });

export const redefinirSenha = z.object({ token: tokenLink, novaSenha: senhaNova });

// nome da cápsula: opcional, até 60 caracteres (vazio vira null)
const nomeCapsula = z
  .string({ error: "Nome inválido." })
  .trim()
  .max(60, "O nome da cápsula pode ter no máximo 60 caracteres.")
  .transform((n) => n || null);

// --- geração da cápsula ---
// só aceita os ids do questionário, então nenhum texto livre chega no prompt (contra injeção de prompt)
function listaDe(valores, campo, maximo) {
  return z
    .array(z.enum(valores, { error: `Valor inválido em '${campo}'.` }), { error: `Campo '${campo}' deve ser uma lista.` })
    .max(maximo, `Escolha no máximo ${maximo} opções em '${campo}'.`)
    .transform((lista) => [...new Set(lista)]);
}

export const gerarCapsula = z.object({
  genero: z.enum(Object.keys(GENEROS), { error: "Campo 'genero' é obrigatório (mulher, homem ou nao-binario)." }),
  faixaEtaria: z.enum(Object.keys(FAIXAS_ETARIAS), { error: "Campo 'faixaEtaria' é obrigatório (18a24, 25a34, 35a44, 45a54, 55a64 ou 65mais)." }),
  estilos: listaDe(ESTILOS, "estilos", MAX_ESTILOS).refine((l) => l.length > 0, "Campo 'estilos' é obrigatório."),
  contextos: listaDe(CONTEXTOS, "contextos", CONTEXTOS.length).refine((l) => l.length > 0, "Campo 'contextos' é obrigatório."),
  paleta: z.enum(PALETAS, { error: "Campo 'paleta' é obrigatório (neutra, contraste ou colorida)." }),
  consumo: listaDe(PRIORIDADES, "consumo", MAX_PRIORIDADES).default([])
});

export const salvarCapsula = z.object({ nome: nomeCapsula.optional() });

// renomear: nome novo, ou null/"" para tirar o nome
export const renomearCapsula = z.object({ nome: nomeCapsula.nullable() });

export const idCapsula = z.uuid();

// --- chatbot (RF010 a RF012) ---
const idPeca = z.string().regex(/^[a-z0-9-]{1,80}$/, "Peça inválida.");

export const mensagemChat = z.object({
  mensagem: texto("Escreva sua mensagem.").trim().min(1, "Escreva sua mensagem.").max(500, "A mensagem pode ter no máximo 500 caracteres."),
  // as últimas mensagens da conversa, que ficam guardadas no front (RNF009)
  historico: z
    .array(z.object({ autor: z.enum(["pessoa", "estilista"]), texto: z.string().max(600) }))
    .max(10)
    .default([])
});

// "Outra opção", escolha da peça e confirmações devolvem o pedido que a API mandou
// (o conteúdo é conferido de novo no sanitizarPedido)
export const continuarChat = z.object({ pedido: z.record(z.string(), z.unknown(), { error: "Pedido inválido." }) });

export const ajuste = z.object({
  acao: z.enum(["trocar", "adicionar", "remover", "voltar"], { error: "Ação inválida." }),
  trocas: z
    .array(z.object({ sai: idPeca.nullable(), entra: idPeca.nullable() }))
    .min(1, "Nada para mudar.")
    .max(12),
  pedido: z.string().max(500).optional(),
  liberarGenero: z.boolean().optional()
});

export const compartilharComplementos = z.object({ complementos: z.boolean({ error: "Informe se o link mostra os complementos." }) });

// token do link compartilhado: 32 bytes em base64url dão 43 caracteres
export const tokenCompartilhamento = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
