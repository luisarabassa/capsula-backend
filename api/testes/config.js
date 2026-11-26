// Variáveis de ambiente dos testes automatizados. Valem no lugar do .env (o dotenv não
// sobrescreve o que já está definido), então os testes nunca usam o banco de
// desenvolvimento, a chave do OpenRouter nem o SMTP de verdade.
// Banco: o "postgres-teste" do docker-compose.yml (porta 5434). Para usar outro, defina
// DATABASE_URL_TESTE antes de rodar (o nome do banco precisa ter "teste").
export const URL_TESTE =
  process.env.DATABASE_URL_TESTE || "postgresql://capsula:capsula@localhost:5434/capsula_teste";

export const AMBIENTE_TESTE = {
  NODE_ENV: "test",
  DOTENV_CONFIG_QUIET: "true",
  DATABASE_URL: URL_TESTE,
  DIRECT_URL: "",
  // a IA é sempre simulada (testes/setup.js troca o fetch); a chave só precisa existir
  OPENROUTER_API_KEY: "chave-falsa-dos-testes",
  OPENROUTER_MODELS: "modelo-teste-a,modelo-teste-b",
  IP_SALT: "sal-do-ip-usado-so-nos-testes-automatizados",
  JWT_SECRET: "segredo-do-jwt-usado-so-nos-testes-automatizados",
  EMAIL_HASH_KEY: "chave-do-email-usada-so-nos-testes-automatizados",
  DADOS_CRYPTO_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  FRONT_URL: "http://localhost:5173",
  // 1 proxy: os testes simulam redes diferentes com o cabeçalho X-Forwarded-For
  TRUST_PROXY: "1",
  SMTP_USER: "",
  SMTP_PASS: "",
  LIMITE_GERACAO_HORA: "5",
  LIMITE_GERACAO_DIA: "20",
  LIMITE_CHAT_HORA: "40",
  LIMITE_CAPSULAS_SALVAS: "3",
  DIAS_RETENCAO_ANONIMAS: "7"
};
