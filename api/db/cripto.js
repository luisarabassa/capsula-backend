// Funções de hash e cifra para dados pessoais (LGPD / RNF005)
import crypto from "node:crypto";
import { isIPv6 } from "node:net";

// HMAC-SHA256 com um segredo do .env: o mesmo valor sempre gera o mesmo hash
// (dá para comparar e contar), mas sem o segredo não dá para descobrir o valor original
function hmac(valor, segredo) {
  return crypto.createHmac("sha256", segredo).update(String(valor)).digest("hex");
}

export function segredoObrigatorio(nome) {
  const valor = process.env[nome];
  if (!valor || valor.length < 32) {
    console.error(`Erro: configure ${nome} no .env (texto aleatório com pelo menos 32 caracteres).`);
    process.exit(1);
  }
  return valor;
}

const IP_SALT = segredoObrigatorio("IP_SALT");
const EMAIL_HASH_KEY = segredoObrigatorio("EMAIL_HASH_KEY");

// a chave do AES-256 precisa ter exatamente 32 bytes: 64 caracteres hexadecimais no .env
const DADOS_CRYPTO_KEY = Buffer.from(segredoObrigatorio("DADOS_CRYPTO_KEY"), "hex");
if (DADOS_CRYPTO_KEY.length !== 32) {
  console.error("Erro: DADOS_CRYPTO_KEY deve ter 64 caracteres hexadecimais (32 bytes). Gere com o comando do .env.example.");
  process.exit(1);
}

// a "rede" de quem fez o pedido: o próprio IP, no IPv4; no IPv6, o bloco /64 (os primeiros
// 4 grupos). Um provedor entrega um bloco /64 inteiro para cada casa ou celular, então quem
// tem IPv6 pode trocar de endereço à vontade sem sair da própria rede: contar por endereço
// deixaria passar pelos limites (testado: 12 gerações com limite de 5).
export function redeDoIp(ip) {
  if (!ip) return "desconhecido";
  const ipv4 = /^::ffff:(\d{1,3}(\.\d{1,3}){3})$/i.exec(ip); // IPv4 escrito como IPv6
  if (ipv4) return ipv4[1];
  const endereco = ip.split("%")[0]; // tira a interface (fe80::1%eth0)
  if (!isIPv6(endereco)) return ip;
  const [antes, depois] = endereco.split("::");
  const inicio = antes ? antes.split(":") : [];
  const fim = depois ? depois.split(":") : [];
  const grupos = depois === undefined ? inicio : [...inicio, ...Array(8 - inicio.length - fim.length).fill("0"), ...fim];
  return `${grupos.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

// o IP nunca é gravado em texto puro, só o hash da rede (ver redeDoIp)
export function hashIp(ip) {
  return hmac(redeDoIp(ip), IP_SALT);
}

// e-mail sempre comparado sem espaços e em minúsculas
export function normalizarEmail(email) {
  return String(email).trim().toLowerCase();
}

// usado no login e para impedir dois cadastros com o mesmo e-mail
export function hashEmail(email) {
  return hmac(normalizarEmail(email), EMAIL_HASH_KEY);
}

// AES-256-GCM: cifra e também detecta se o valor foi alterado no banco.
// Formato gravado: "v1:" + base64(iv de 12 bytes | tag de 16 bytes | texto cifrado)
export function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const cifra = crypto.createCipheriv("aes-256-gcm", DADOS_CRYPTO_KEY, iv);
  const cifrado = Buffer.concat([cifra.update(String(texto), "utf8"), cifra.final()]);
  const tag = cifra.getAuthTag();
  return "v1:" + Buffer.concat([iv, tag, cifrado]).toString("base64");
}

export function decifrar(valor) {
  if (!valor) return null;
  if (!valor.startsWith("v1:")) throw new Error("Formato de dado cifrado desconhecido.");
  const dados = Buffer.from(valor.slice(3), "base64");
  const decifra = crypto.createDecipheriv("aes-256-gcm", DADOS_CRYPTO_KEY, dados.subarray(0, 12));
  decifra.setAuthTag(dados.subarray(12, 28));
  return Buffer.concat([decifra.update(dados.subarray(28)), decifra.final()]).toString("utf8");
}

// token aleatório dos links (e-mails e compartilhamento)
export function gerarTokenAleatorio() {
  return crypto.randomBytes(32).toString("base64url");
}

// o token já é aleatório e longo, então um SHA-256 simples basta para guardar no banco
export function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}
