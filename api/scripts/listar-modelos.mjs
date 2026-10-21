// Lista os modelos gratuitos que existem hoje no OpenRouter, pra escolher os slugs do OPENROUTER_MODELS.
// Uso: node scripts/listar-modelos.mjs ou node pesquisar:modelos
// Mostra só modelos de texto "de uso geral": tira os de segurança, imagem, embedding e
// os de música, de código e os "thinking/reasoning", que gastam os tokens pensando e
// podem devolver a resposta vazia.

const resposta = await fetch("https://openrouter.ai/api/v1/models");
if (!resposta.ok) {
  console.error(`Não consegui listar os modelos (status ${resposta.status}).`);
  process.exit(1);
}
const { data } = await resposta.json();

const EXCLUIR = [
  "guard", "safety", "embed", "image", "thinking", "vl", "audio",
  "lyria", "music", "code", "coder", "reasoning", "omni"
];

const gratis = data
  .filter((m) => Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0)
  .filter((m) => !EXCLUIR.some((palavra) => m.id.toLowerCase().includes(palavra)))
  .filter((m) => m.id !== "openrouter/free")
  .sort((a, b) => (b.context_length ?? 0) - (a.context_length ?? 0));

console.log(`${gratis.length} modelos gratuitos de texto encontrados:\n`);
for (const m of gratis) {
  console.log(`${m.id.padEnd(60)} contexto: ${m.context_length ?? "?"}`);
}
