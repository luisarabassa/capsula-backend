// Configurações lidas do .env usadas em mais de um arquivo (um lugar só para cada uma)

// endereço do front: único site que pode chamar a API com o cookie de sessão e base dos
// links enviados por e-mail
export const FRONT_URL = process.env.FRONT_URL || "http://localhost:5173";

// na produção (Vercel): cookie só em HTTPS, erros sem detalhe técnico e e-mail só pelo SMTP
export const PRODUCAO = process.env.NODE_ENV === "production";
