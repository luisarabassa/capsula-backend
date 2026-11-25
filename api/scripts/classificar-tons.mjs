// Preenche o campo "tons" das peças do data/catalogo.json que ainda não têm (sugestão
// automática pela cor; ver tons.js). Peça que já tem tons não muda: depois de rodar,
// revise à mão as sugestões e rode "npm run db:seed".
// Uso: npm run classificar:tons            (grava)
//      npm run classificar:tons -- --ver   (só mostra, não grava)

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { sugerirTons, tomValido } from "../tons.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const caminho = path.join(__dirname, "..", "data", "catalogo.json");
const catalogo = JSON.parse(fs.readFileSync(caminho, "utf-8"));
const soVer = process.argv.includes("--ver");

// coloca "tons" logo depois de "corDetalhe", para o JSON continuar legível
function comTons(item, tons) {
  const novo = {};
  for (const [chave, valor] of Object.entries(item)) {
    if (chave === "tons") continue;
    novo[chave] = valor;
    if (chave === "corDetalhe") novo.tons = tons;
  }
  if (!("tons" in novo)) novo.tons = tons;
  return novo;
}

let preenchidas = 0;
const invalidos = [];
const resultado = catalogo.map((item) => {
  if (Array.isArray(item.tons) && item.tons.length > 0) {
    const errados = item.tons.filter((tom) => !tomValido(tom));
    if (errados.length > 0) invalidos.push(`${item.id}: ${errados.join(", ")}`);
    return item;
  }
  const tons = sugerirTons(item);
  preenchidas++;
  console.log(`${item.id.padEnd(48)} ${(item.corDetalhe || item.cor).padEnd(40)} -> ${tons.join(", ")}`);
  return comTons(item, tons);
});

if (invalidos.length > 0) console.warn(`\nTons inválidos (use pastel, terroso, neutro, vibrante ou escuro):\n${invalidos.join("\n")}`);
if (!soVer && preenchidas > 0) {
  fs.writeFileSync(caminho, JSON.stringify(resultado, null, 2).replace(/\n/g, "\r\n"), "utf-8");
}
console.log(`\n${preenchidas} peças ${soVer ? "sem tons (nada gravado)" : "receberam tons"}.`);
