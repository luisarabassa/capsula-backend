// Regras de validação das entradas (Zod). As mensagens aparecem para a pessoa no front.
import { z } from "zod";
import { FAIXAS_ETARIAS } from "../faixas.js";

const texto = (mensagem) => z.string({ error: mensagem });

export const nome = texto("Informe seu nome.")
  .trim()
  .min(2, "O nome precisa ter pelo menos 2 letras.")
  .max(80, "O nome pode ter no máximo 80 caracteres.");

export const email = texto("Informe seu e-mail.")
  .trim()
  .toLowerCase()
  .max(254, "E-mail longo demais.")
  .pipe(z.email("E-mail inválido."));

// o bcrypt só considera os primeiros 72 bytes da senha, por isso o limite
export const senhaNova = texto("Informe uma senha.")
  .min(8, "A senha precisa ter pelo menos 8 caracteres.")
  .refine((s) => Buffer.byteLength(s, "utf8") <= 72, "A senha pode ter no máximo 72 caracteres.");

// para conferir uma senha já existente (login, excluir conta) não aplicamos as regras novas
export const senhaInformada = texto("Informe sua senha.")
  .min(1, "Informe sua senha.")
  .max(200, "Senha inválida.");

// telefone opcional: guarda só os dígitos (DDD + número, com ou sem o 55 do Brasil).
// Vazio ou null = sem telefone.
export const telefone = z
  .union([z.string(), z.null()], { error: "Telefone inválido." })
  .transform((t) => (t ? t.replace(/\D/g, "") : null))
  .refine((t) => t === null || t === "" || (t.length >= 10 && t.length <= 13), "Telefone inválido. Use DDD + número.")
  .transform((t) => t || null);

export const cadastro = z.object({
  nome,
  email,
  telefone: telefone.optional(),
  senha: senhaNova
});

export const login = z.object({
  email: texto("Informe seu e-mail.").trim().toLowerCase().min(1, "Informe seu e-mail.").max(254, "E-mail inválido."),
  senha: senhaInformada
});

export const faixaEtaria = z.enum(Object.keys(FAIXAS_ETARIAS), { error: "Faixa etária inválida." });

export const editarPerfil = z
  .object({ nome: nome.optional(), email: email.optional(), telefone: telefone.optional(), faixaEtaria: faixaEtaria.optional() })
  .refine((d) => Object.values(d).some((v) => v !== undefined), "Nada para atualizar.");

export const trocarSenha = z.object({
  senhaAtual: senhaInformada,
  novaSenha: senhaNova
});

export const excluirConta = z.object({ senha: senhaInformada });

export const esqueciSenha = z.object({ email });

export const redefinirSenha = z.object({
  token: texto("Link inválido.").min(20, "Link inválido.").max(200, "Link inválido."),
  novaSenha: senhaNova
});

// nome da cápsula: opcional, até 60 caracteres; vazio vira null (sem nome)
const nomeCapsula = z
  .string({ error: "Nome inválido." })
  .trim()
  .max(60, "O nome da cápsula pode ter no máximo 60 caracteres.")
  .transform((n) => n || null);

export const salvarCapsula = z.object({ nome: nomeCapsula.optional() });

// renomear: manda o nome novo, ou null (ou "") para tirar o nome
export const renomearCapsula = z.object({ nome: nomeCapsula.nullable() });

export const idCapsula = z.uuid();

// token do link de compartilhamento: 32 bytes em base64url = 43 caracteres
export const tokenCompartilhamento = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
