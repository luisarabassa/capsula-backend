// Configurações do .env que mais de um arquivo usa

// endereço do front: o único site que pode chamar a API com o cookie e a base dos links dos e-mails
export const FRONT_URL = process.env.FRONT_URL || "http://localhost:5173";

// em produção: cookie só em HTTPS, erro sem detalhe técnico e e-mail só pelo SMTP.
// A Vercel sempre define VERCEL, então lá conta como produção mesmo se o NODE_ENV estiver errado
export const PRODUCAO = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
