// Testes automatizados da API (RNF012). Rodar: npm test   |   cobertura: npm run test:cobertura
// Antes, suba o banco de teste: docker compose up -d postgres-teste
import { defineConfig } from "vitest/config";
import { AMBIENTE_TESTE } from "./testes/config.js";

// vale também para o globalSetup (testes/preparar-banco.js), que roda neste processo
Object.assign(process.env, AMBIENTE_TESTE);

export default defineConfig({
  test: {
    environment: "node",
    include: ["testes/**/*.test.js"],
    env: AMBIENTE_TESTE,
    globalSetup: ["./testes/preparar-banco.js"],
    setupFiles: ["./testes/setup.js"],
    // todos os arquivos usam o mesmo banco: um de cada vez
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 120000,
    coverage: {
      provider: "v8",
      include: ["*.js", "db/**/*.js", "routes/**/*.js", "middlewares/**/*.js"],
      // server.js só sobe a porta (o app testado é o de aplicacao.js)
      exclude: ["server.js", "vitest.config.js", "testes/**", "scripts/**", "prisma/**"],
      reporter: ["text", "html", "json-summary"],
      reportsDirectory: "cobertura",
      thresholds: { lines: 95, statements: 95, functions: 95, branches: 95 }
    }
  }
});
