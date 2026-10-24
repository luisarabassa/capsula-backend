// Configuração do Prisma 7 (o CLI lê este arquivo; o .env não é carregado sozinho)
import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node prisma/seed.mjs"
  },
  datasource: {
    url: env("DATABASE_URL")
  }
});
