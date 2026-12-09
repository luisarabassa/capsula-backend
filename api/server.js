// o dotenv vem primeiro porque os outros arquivos leem o .env assim que são carregados
import "dotenv/config";
import { prisma } from "./db/prisma.js";
import { carregarCatalogo } from "./db/pecas.js";
import { limparDadosVencidos, DIAS_RETENCAO_ANONIMAS } from "./db/limpeza.js";
import { prepararCatalogo, verificarModelos, descreverModelos } from "./ia.js";
// a Vercel acha a entrada da API pelo arquivo que importa o express, por isso ele é criado aqui
import express from "express";
import { criarApp } from "./aplicacao.js";

const PORT = process.env.PORT || 3000;

// o catálogo é lido do banco uma vez só, quando o servidor sobe, e fica em memória: a geração
// não precisa consultar o banco (RNF010). O data/catalogo.json só serve para o db:seed.
let catalogo;
try {
  catalogo = await carregarCatalogo();
} catch (erro) {
  console.error("Erro: não foi possível ler o catálogo do banco. O Postgres está rodando (docker compose up -d) e a migração foi aplicada (npm run db:migrate)?");
  console.error(erro.message);
  process.exit(1);
}
if (catalogo.length === 0) {
  console.error("Erro: a tabela de peças está vazia. Rode npm run db:seed.");
  process.exit(1);
}
prepararCatalogo(catalogo);

// mostra quantas peças de cada gênero vieram (sem masculinas, a cápsula de homem sai vazia)
const porGenero = {};
for (const item of catalogo) porGenero[item.genero ?? "sem gênero"] = (porGenero[item.genero ?? "sem gênero"] ?? 0) + 1;
console.log(`Catálogo: ${catalogo.length} peças (${Object.entries(porGenero).map(([g, n]) => `${n} ${g}`).join(", ")})`);
if (!porGenero.masculino) {
  console.warn("AVISO: nenhuma peça masculina no catálogo. Pare a API, rode npm run db:generate e npm run db:seed e suba de novo.");
}

const app = criarApp(catalogo, express());

// no Express 5, se a porta não abrir o erro chega aqui; sem essa checagem o servidor fechava sem avisar
app.listen(PORT, (erro) => {
  if (erro) {
    if (erro.code === "EADDRINUSE") {
      console.error(`Erro: a porta ${PORT} já está em uso. Feche o outro servidor (outro terminal com npm run dev) ou mude PORT no .env.`);
    } else {
      console.error("Erro ao iniciar o servidor:", erro.message);
    }
    process.exit(1);
  }
  console.log(`Servidor da API rodando em http://localhost:${PORT}`);
  console.log(descreverModelos());
  verificarModelos();
  setInterval(verificarModelos, 24 * 60 * 60 * 1000).unref();
  agendarLimpeza();
});

// limpeza dos dados vencidos ao subir e depois a cada 24 h (LGPD)
function agendarLimpeza() {
  const limpar = async () => {
    try {
      const apagadas = await limparDadosVencidos();
      if (apagadas > 0) console.log(`[limpeza] ${apagadas} cápsula(s) anônima(s) com mais de ${DIAS_RETENCAO_ANONIMAS} dias apagada(s).`);
    } catch (erro) {
      console.error("[limpeza] falhou:", erro.message);
    }
  };
  limpar();
  setInterval(limpar, 24 * 60 * 60 * 1000).unref();
}

// fecha a conexão com o banco quando o servidor para
for (const sinal of ["SIGINT", "SIGTERM"]) {
  process.on(sinal, async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}
