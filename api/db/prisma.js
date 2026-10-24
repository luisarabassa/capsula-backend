// Conexão única com o Postgres, usada pelo servidor inteiro
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

if (!process.env.DATABASE_URL) {
  console.error("Erro: configure DATABASE_URL no arquivo .env.");
  process.exit(1);
}

export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL })
});
