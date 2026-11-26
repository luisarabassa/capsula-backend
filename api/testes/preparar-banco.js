// Roda uma vez antes de todos os testes (globalSetup do Vitest): apaga tudo no banco de
// teste, aplica as migrações de prisma/migrations em ordem e preenche o catálogo com
// data/catalogo.json. Assim cada execução começa do zero e testa as migrações de verdade.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { URL_TESTE } from "./config.js";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export default async function prepararBanco() {
  // trava de segurança: nunca apagar um banco que não seja de teste
  const nomeDoBanco = new URL(URL_TESTE).pathname.slice(1);
  if (!nomeDoBanco.includes("teste")) {
    throw new Error(`O banco dos testes precisa ter "teste" no nome (recebido: "${nomeDoBanco}").`);
  }

  const cliente = new pg.Client({ connectionString: URL_TESTE });
  try {
    await cliente.connect();
  } catch (erro) {
    // no Windows, "localhost" tenta IPv6 e IPv4 e o erro vem agrupado, sem mensagem: mostra o código
    const motivo = erro.message || erro.code || erro.errors?.map((e) => e.code || e.message).join(", ") || String(erro);
    throw new Error(
      `Não consegui conectar no banco de teste em ${new URL(URL_TESTE).host} (${motivo}). ` +
        "Suba o contêiner com: docker compose up -d postgres-teste (na pasta api) e confira com: docker ps"
    );
  }

  try {
    await cliente.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');

    const pasta = path.join(raiz, "prisma", "migrations");
    const migracoes = fs.readdirSync(pasta).filter((nome) => fs.statSync(path.join(pasta, nome)).isDirectory()).sort();
    for (const migracao of migracoes) {
      await cliente.query(fs.readFileSync(path.join(pasta, migracao, "migration.sql"), "utf-8"));
    }

    // catálogo real: os testes do motor e do chatbot usam as mesmas peças do site
    const catalogo = JSON.parse(fs.readFileSync(path.join(raiz, "data", "catalogo.json"), "utf-8"));
    for (const item of catalogo) {
      await cliente.query(
        `INSERT INTO pecas (id, nome, categoria, genero, "imageUrl", "linkCompra", tipo, cor, "corDetalhe", tons,
           subtipo, material, modelagem, comprimento, descricao, estampa, marcante, estilos, contextos, paletas, ativa)
         VALUES ($1, $2, $3::"Categoria", $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, true)`,
        [
          item.id, item.nome, item.categoria, item.genero ?? "feminino", item.imageUrl, item.linkCompra ?? null,
          item.tipo ?? null, item.cor, item.corDetalhe ?? null, item.tons ?? [], item.subtipo, item.material ?? null,
          item.modelagem ?? null, item.comprimento ?? null, item.descricao ?? null, Boolean(item.estampa),
          Boolean(item.marcante), item.tags?.estilo ?? [], item.tags?.contexto ?? [], item.tags?.paleta ?? []
        ]
      );
    }
  } finally {
    await cliente.end();
  }
}
