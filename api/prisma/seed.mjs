// Preenche a tabela "pecas" com o catálogo de data/catalogo.json.
// Uso: npm run db:seed
// Pode rodar quantas vezes quiser: peça que já existe é atualizada, peça nova é criada
// e peça que saiu do JSON é marcada como inativa (não é apagada, porque cápsulas antigas
// podem usá-la).

import "dotenv/config";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { GENEROS_PECA } from "../generos.js";
import { tomValido } from "../tons.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const caminho = path.join(__dirname, "..", "data", "catalogo.json");
const catalogo = JSON.parse(fs.readFileSync(caminho, "utf-8"));

// o seed roda no seu computador, então usa a conexão direta (DIRECT_URL) quando houver
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL })
});

// formato do JSON -> colunas da tabela
function paraBanco(item) {
  return {
    nome: item.nome,
    categoria: item.categoria,
    genero: item.genero ?? "feminino",
    imageUrl: item.imageUrl,
    linkCompra: item.linkCompra ?? null,
    tipo: item.tipo ?? null,
    cor: item.cor,
    corDetalhe: item.corDetalhe ?? null,
    tons: item.tons ?? [],
    subtipo: item.subtipo,
    material: item.material ?? null,
    modelagem: item.modelagem ?? null,
    comprimento: item.comprimento ?? null,
    descricao: item.descricao ?? null,
    estampa: Boolean(item.estampa),
    marcante: Boolean(item.marcante),
    estilos: item.tags?.estilo ?? [],
    contextos: item.tags?.contexto ?? [],
    paletas: item.tags?.paleta ?? [],
    ativa: true
  };
}

async function main() {
  const ids = catalogo.map((item) => item.id);
  if (new Set(ids).size !== ids.length) {
    throw new Error("O catalogo.json tem ids repetidos.");
  }
  const semGenero = catalogo.filter((item) => item.genero !== undefined && !GENEROS_PECA.includes(item.genero));
  if (semGenero.length > 0) {
    throw new Error(`Gênero inválido (use ${GENEROS_PECA.join(", ")}): ${semGenero.map((item) => item.id).join(", ")}`);
  }

  const tonsInvalidos = catalogo.filter((item) => (item.tons ?? []).some((tom) => !tomValido(tom)));
  if (tonsInvalidos.length > 0) {
    throw new Error(`Tom inválido (use pastel, terroso, neutro, vibrante ou escuro): ${tonsInvalidos.map((item) => item.id).join(", ")}`);
  }

  const antes = await prisma.peca.count();

  await prisma.$transaction([
    ...catalogo.map((item) =>
      prisma.peca.upsert({
        where: { id: item.id },
        create: { id: item.id, ...paraBanco(item) },
        update: paraBanco(item)
      })
    ),
    prisma.peca.updateMany({
      where: { id: { notIn: ids }, ativa: true },
      data: { ativa: false }
    })
  ]);

  const ativas = await prisma.peca.count({ where: { ativa: true } });
  const depois = await prisma.peca.count();
  console.log(`Seed ok: ${catalogo.length} peças no JSON, ${depois - antes} novas, ${ativas} ativas no banco.`);
}

main()
  .catch((erro) => {
    console.error("Erro no seed:", erro);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
