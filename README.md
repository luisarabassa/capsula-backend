# Cápsula: back-end

**Cápsula** plataforma que monta um guarda-roupa cápsula personalizado com IA. A pessoa responde um questionário e recebe 12 peças escolhidas de um catálogo, com uma explicação sobre a escolha.

Front-end: [capsula-frontend](https://github.com/luisarabassa/capsula-frontend)

## Funcionalidades

- **Geração de cápsula:** a IA (via OpenRouter) sugere as peças e um motor de regras garante composição, variedade e combinação de cores
- **Funciona sem a IA:** se ela falhar, a cápsula é montada só pelas regras
- **Estilista virtual:** chat para trocar, adicionar ou remover peças, com opção de desfazer
- **Contas:** cadastro com confirmação por e-mail, login e recuperação de senha
- **Minhas cápsulas:** salvar, renomear, excluir e compartilhar por link
- **Segurança e privacidade:** senhas com bcrypt, e-mail e telefone cifrados (AES-256-GCM), sessão em cookie httpOnly e limites de requisições

## Tecnologias

Node.js, Express 5, Prisma 7, PostgreSQL, Zod, JWT, Nodemailer, OpenRouter, Vitest, Supertest, Docker e Vercel

## Como rodar

Você precisa de Node.js (20.19+, 22.12+ ou 24+), Docker e uma chave do OpenRouter.

```bash
git clone https://github.com/luisarabassa/capsula-backend.git
cd capsula-backend/api
npm install
cp .env.example .env     # preencha a chave e os segredos
docker compose up -d     # sobe o PostgreSQL
npm run db:deploy        # cria as tabelas
npm run db:seed          # carrega o catálogo
npm run dev              # http://localhost:3000
```

Para rodar os testes (com o Docker ligado):

```bash
npm test
```

## Documentação

A documentação completa (variáveis de ambiente, endpoints, regras da cápsula, banco de dados, testes e deploy) está em [api/README.md](api/README.md).

## Protótipo de visão computacional

O projeto teve um protótipo de classificação de peças de roupa (CNN com PyTorch, treinada com o DeepFashion2). Ele não faz parte da versão principal e está na branch [archive/prototipo-cnn](https://github.com/luisarabassa/capsula-backend/tree/archive/prototipo-cnn), na pasta `ia/`.

## Contexto acadêmico

Projeto desenvolvido no curso de Análise e Desenvolvimento de Sistemas do UniSenac nas disciplinas Projeto de Desenvolvimento I e Projeto de Desenvolvimento II.
