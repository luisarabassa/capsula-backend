// Funções de hash para dados pessoais (LGPD / RNF005)
import crypto from "crypto";

// HMAC-SHA256 com um segredo do .env: o mesmo valor sempre gera o mesmo hash
// (dá para comparar e contar), mas sem o segredo não dá para descobrir o valor original
function hmac(valor, segredo) {
  return crypto.createHmac("sha256", segredo).update(String(valor)).digest("hex");
}

function segredoObrigatorio(nome) {
  const valor = process.env[nome];
  if (!valor || valor.length < 32) {
    console.error(`Erro: configure ${nome} no .env (texto aleatório com pelo menos 32 caracteres).`);
    process.exit(1);
  }
  return valor;
}

const IP_SALT = segredoObrigatorio("IP_SALT");

// o IP nunca é gravado em texto puro, só este hash
export function hashIp(ip) {
  return hmac(ip ?? "desconhecido", IP_SALT);
}
