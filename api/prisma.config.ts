// Configuração do Prisma 7 (o CLI lê este arquivo; o .env não é carregado sozinho)
// O CLI (migrate, deploy, studio) usa DIRECT_URL quando ela existe: no Neon, é a conexão
// direta, sem o pooler, que é a mais segura para migrações. Sem ela, usa DATABASE_URL.
import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node prisma/seed.mjs"
  },
  datasource: {
    url: process.env.DIRECT_URL || env("DATABASE_URL")
  }
});
