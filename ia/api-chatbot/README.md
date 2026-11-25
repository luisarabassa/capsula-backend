# Protótipo do chatbot da Cápsula

Primeiro teste de conversa com a IA (julho de 2026): um `POST /api/llm` que manda o texto da pessoa para o OpenRouter com o prompt de estilista da marca ("Versátil; Único; Seu. CPSL.") e devolve um look do dia.

Fica aqui como registro do protótipo. O chatbot de verdade, que troca e adiciona peças na cápsula (RF010 a RF012), está na API principal (`api/chat.js` e `api/routes/chat.js`) e aproveita deste protótipo o tom de voz da marca.

Para rodar: `npm install`, criar um `.env` com `OPENROUTER_API_KEY` e `npm start` (porta 3000).
