# Cápsula API

API do projeto **Cápsula**, plataforma que monta um guarda-roupa cápsula personalizado a partir das respostas de um questionário. A API recebe o perfil da pessoa (estilo, ambientes, paleta de cores e prioridades de consumo), pede a uma IA generativa que escolha as peças de um catálogo e entrega uma cápsula de 12 peças, com uma explicação sobre a escolha.

Projeto desenvolvido para a disciplina de Projeto de Desenvolvimento 2 (Análise e Desenvolvimento de Sistemas, UniSenac).

## Como funciona

1. O front-end envia o perfil para `POST /api/capsula/gerar`.
2. Antes de gerar, a API confere o **limite de gerações por IP** (padrão: 5 por hora e 20 por dia). Passou do limite, a resposta é `429` com o tempo de espera.
3. A API monta um prompt com o perfil e o catálogo de peças e consulta um modelo de linguagem pelo [OpenRouter](https://openrouter.ai).
4. A resposta da IA é validada: só são aceitos ids que existem no catálogo.
5. O motor de regras (`capsula.js`) monta a cápsula final. A escolha da IA ganha um bônus, mas a cápsula sempre respeita as regras de composição, variedade e combinação de cores.
6. Se a IA estiver indisponível, a cápsula é montada só pelas regras e a resposta traz `fallback: true`.
7. A geração é gravada no banco como uma cápsula **anônima** e a resposta traz o `id` dela. Na fase de login, esse id será usado para salvar a cápsula na conta da pessoa.

### Resiliência

- **Rodízio de modelos:** cada tentativa usa o próximo modelo da lista `OPENROUTER_MODELS`. Se um modelo sair do ar, a tentativa seguinte já usa outro.
- **Modelos que saem do OpenRouter:** ao subir e a cada 24 h, a API confere a lista do OpenRouter e tira do rodízio os modelos do `.env` que não existem mais (e devolve os que voltarem). Se nenhum sobrar, usa o roteador `openrouter/free`.
- **Orçamento de tempo:** a IA tem no máximo 36 s no total (até 4 tentativas, 18 s cada), o que mantém a geração dentro do limite de 40 s do requisito RNF001.
- **Fallback por regras:** a pessoa nunca fica sem resultado, mesmo se a IA falhar (RNF011).
- **Falha ao gravar:** se o banco não conseguir gravar a geração, a pessoa recebe a cápsula mesmo assim, com `id: null`.

## Requisitos

- Node.js 20.19+, 22.12+ ou 24+ (exigência do Prisma 7)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) para o PostgreSQL local
- Uma chave de API do OpenRouter

## Instalação e execução

Todos os comandos rodam dentro da pasta `api`.

```bash
npm install
cp .env.example .env     # no Windows (PowerShell): Copy-Item .env.example .env
```

Edite o `.env`: coloque a chave do OpenRouter, os modelos e gere um valor para `IP_SALT`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Suba o banco, crie as tabelas e carregue o catálogo:

```bash
docker compose up -d      # sobe o PostgreSQL (porta 5433)
npm run db:deploy         # aplica as migrações (cria as tabelas)
npm run db:generate       # gera o Prisma Client
npm run db:seed           # carrega as peças do data/catalogo.json
npm run dev               # sobe a API
```

A API sobe em `http://localhost:3000`. No ambiente de desenvolvimento, o front-end encaminha as chamadas de `/api` para essa porta (proxy do Vite).

No dia a dia, basta o Docker estar ligado e rodar `npm run dev`.

### Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|---|---|---|
| `OPENROUTER_API_KEY` | Sim | Chave de API do OpenRouter |
| `OPENROUTER_MODELS` | Não | Modelos em ordem de prioridade, separados por vírgula (ex.: `modelo-a:free,modelo-b:free`). Sem ela, usa o roteador `openrouter/free` |
| `DATABASE_URL` | Sim | Endereço do PostgreSQL. Local: `postgresql://capsula:capsula@localhost:5433/capsula?schema=public` |
| `IP_SALT` | Sim | Segredo aleatório (mín. 32 caracteres) usado no hash do IP. Não compartilhe |
| `LIMITE_GERACAO_HORA` | Não | Gerações por IP por hora (padrão: `5`) |
| `LIMITE_GERACAO_DIA` | Não | Gerações por IP por dia (padrão: `20`) |
| `DIAS_RETENCAO_ANONIMAS` | Não | Dias que uma cápsula não salva fica no banco (padrão: `7`) |
| `TRUST_PROXY` | Não | Quantos proxies existem na frente da API: `0` local, `1` atrás do proxy da hospedagem. Um valor alto demais permite forjar o IP e fugir do limite |
| `PORT` | Não | Porta do servidor (padrão: `3000`) |

Os modelos gratuitos mudam com frequência. Para ver os que existem hoje, rode `npm run pesquisar:modelos`.

## Endpoint

### `POST /api/capsula/gerar`

**Corpo da requisição**

| Campo | Tipo | Obrigatório | Valores |
|---|---|---|---|
| `estilos` | lista de texto | Sim | `basico`, `tradicional`, `elegante`, `esportivo`, `criativo`, `romantico` |
| `contextos` | lista de texto | Sim | `trabalho`, `faculdade`, `restaurantes`, `shopping`, `bares`, `passeios` |
| `paleta` | texto | Sim | `neutra`, `contraste`, `colorida` |
| `consumo` | lista de texto | Não | `qualiDurab`, `versatCusto`, `identif` |

```json
{
  "estilos": ["basico", "criativo"],
  "contextos": ["passeios", "bares"],
  "paleta": "contraste",
  "consumo": ["identif"]
}
```

**Resposta (200)**

```json
{
  "id": "8f1c2e4a-3b5d-4c6e-9f70-1a2b3c4d5e6f",
  "itens": [
    {
      "id": "casaco-couro-preto",
      "nome": "Casaco de Couro Preto",
      "categoria": "casaco",
      "imageUrl": "/catalogo/casaco/casaco-couro-preto.jpg",
      "tags": { "estilo": ["elegante"], "contexto": ["bares"], "paleta": ["neutra"] },
      "cor": "preto",
      "subtipo": "couro",
      "estampa": false,
      "marcante": false,
      "origem": "ia"
    }
  ],
  "explicacao": "Texto curto explicando a lógica da escolha.",
  "fallback": false,
  "uso": { "total_tokens": 0 }
}
```

- `id`: id da cápsula gravada no banco, ou `null` se a gravação falhou.
- `itens`: as 12 peças da cápsula. `origem` é `ia` quando a peça foi escolhida pela IA e `preenchimento` quando veio das regras.
- `fallback`: `true` quando a IA não respondeu e a cápsula foi montada só pelas regras (nesse caso `explicacao` é um texto padrão).
- `uso`: consumo de tokens informado pelo OpenRouter, ou `null` no fallback.

**Erros**

| Status | Quando |
|---|---|
| 400 | Campo obrigatório ausente ou com formato inválido |
| 429 | Limite de gerações do IP atingido. Traz o cabeçalho `Retry-After` e o campo `tenteNovamenteEmSegundos` |
| 503 | Banco indisponível na hora de conferir o limite |
| 500 | Erro interno do servidor |

```json
{
  "erro": "Você atingiu o limite de gerações. Tente novamente em 42 min.",
  "tenteNovamenteEmSegundos": 2520
}
```

**Exemplo (PowerShell)**

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/capsula/gerar `
  -ContentType "application/json" `
  -Body '{"estilos":["basico"],"contextos":["trabalho"],"paleta":"neutra","consumo":["versatCusto"]}'
```

## Banco de dados

PostgreSQL 17 com [Prisma](https://www.prisma.io) 7 (ORM e migrações). Localmente o banco roda no Docker (`docker-compose.yml`); no staging, será um PostgreSQL gerenciado (Neon).

| Tabela | Conteúdo |
|---|---|
| `pecas` | Catálogo de peças, preenchido pelo seed. Tags em colunas de lista (`estilos`, `contextos`, `paletas`). Peça retirada do catálogo fica com `ativa = false` |
| `capsulas` | Cada geração: respostas do questionário, explicação, se usou fallback, modelo, tempo e tokens. `usuarioId` vazio = cápsula anônima (ainda não salva) |
| `capsula_pecas` | As 12 peças de cada cápsula, na ordem |
| `usuarios` | Contas (usada a partir da fase de login). E-mail guardado como hash (para o login) e cifrado (para exibir); senha com hash |

O schema fica em `prisma/schema.prisma` e as migrações em `prisma/migrations/`. Para mudar o banco, edite o schema e rode `npm run db:migrate -- --name descricao-da-mudanca`, depois `npm run db:generate`.

**Desempenho (RNF010):** o catálogo é lido do banco uma única vez, quando a API sobe, e fica em memória. A geração não consulta o catálogo no banco; só grava o resultado e conta o limite, com consultas por índice.

**Privacidade (LGPD):**
- O IP nunca é gravado em texto puro, só um hash (HMAC-SHA256 com o `IP_SALT`).
- Cápsulas anônimas com mais de `DIAS_RETENCAO_ANONIMAS` dias são apagadas automaticamente, quando a API sobe e a cada 24 h. Para rodar na hora: `npm run db:limpar`.

## A cápsula

A cápsula tem sempre **12 peças**: 1 bolsa, 3 calças, 3 camisetas, 2 casacos, 2 tênis e 1 vestido.

O motor de regras (`capsula.js`) escolhe peça por peça, e cada escolha considera o que já foi escolhido:

- **Afinidade:** pontua estilo, contexto e paleta em comum com o perfil.
- **Variedade:** penaliza repetir o mesmo modelo ou a mesma cor dentro de uma categoria.
- **Peças de destaque** (cor forte, estampa ou marcadas como `marcante`): há um limite conforme a paleta escolhida, com 1 para `neutra`, 2 para `contraste` e 4 para `colorida`.
- **Tênis e bolsa** aparecem em todos os looks, então o primeiro tênis é sempre neutro e há no máximo uma peça de destaque entre tênis e bolsa. A bolsa só vira destaque na paleta `colorida`.
- **Jeans:** no máximo duas peças jeans na cápsula, e só uma delas pode ser calça.
- **Harmonia:** cores repetidas entre categorias e estilos parecidos ganham um pequeno bônus.

Os pesos ficam no objeto `PESO` no topo de `capsula.js`.

## Catálogo

O arquivo `data/catalogo.json` é a **fonte do catálogo**: é nele que as peças são editadas (e o histórico fica no Git). A API não lê esse arquivo; ela lê a tabela `pecas`. Depois de mudar o JSON, rode `npm run db:seed` para atualizar o banco. O seed pode rodar quantas vezes for preciso: atualiza as peças que já existem, cria as novas e marca como inativas as que saíram do JSON.

Cada peça tem:

| Campo | Descrição |
|---|---|
| `id`, `nome`, `categoria` | Identificação (`bolsa`, `calca`, `camiseta`, `casaco`, `tenis`, `vestido`) |
| `imageUrl` | Caminho da imagem, servida pelo front-end em `public/catalogo/` |
| `tags` | `estilo`, `contexto` e `paleta`, que ligam a peça às respostas do questionário |
| `cor` | Cor principal (`preto`, `branco`, `bege`, `marrom`, `cinza`, `jeans`, `azul`, `vermelho`, `verde`, `colorido`) |
| `subtipo` | Modelo da peça (por exemplo `oversize`, `wide-leg`, `mocassim`) |
| `estampa` | `true` se a peça é estampada |
| `marcante` | `true` para peças de personalidade forte (franjas, rasgos, cores vibrantes) |
| `linkCompra` | Reservado para a evolução do projeto |

O script `npm run enriquecer:catalogo` deduz `cor`, `subtipo`, `estampa` e `marcante` pelo id da peça. O resultado é um ponto de partida, então revise o arquivo à mão. O script faz um backup em `data/catalogo.json.bak` (ignorado pelo Git).

## Scripts

| Comando | O que faz |
|---|---|
| `npm start` / `npm run dev` | Sobe a API |
| `npm run db:migrate` | Cria uma migração a partir do schema e aplica no banco local |
| `npm run db:deploy` | Aplica as migrações existentes (banco novo, staging) |
| `npm run db:generate` | Gera o Prisma Client (rodar depois de mudar o schema) |
| `npm run db:seed` | Carrega o `data/catalogo.json` na tabela `pecas` |
| `npm run db:studio` | Abre o Prisma Studio no navegador para ver as tabelas |
| `npm run db:limpar` | Apaga na hora as cápsulas anônimas antigas |
| `npm run enriquecer:catalogo` | Acrescenta cor, subtipo, estampa e marcante às peças do catálogo |
| `npm run pesquisar:modelos` | Lista os modelos gratuitos disponíveis hoje no OpenRouter |

Comandos do Docker: `docker compose stop` / `start` para desligar e ligar o banco; `docker compose down -v` apaga o banco inteiro (depois rode `db:deploy` e `db:seed` de novo).

## Estrutura

```
api/
├── server.js                 # rota, prompt, comunicação com o OpenRouter e agendamentos
├── capsula.js                # motor de regras que monta a cápsula
├── db/
│   ├── prisma.js             # conexão única com o banco
│   ├── pecas.js              # leitura do catálogo
│   ├── capsulas.js           # gravação das gerações, contagem por IP e limpeza
│   └── cripto.js             # hash do IP
├── middlewares/
│   └── limiteGeracao.js      # limite de gerações por IP
├── prisma/
│   ├── schema.prisma         # tabelas
│   ├── migrations/           # histórico de mudanças do banco
│   └── seed.mjs              # carrega o catálogo no banco
├── data/
│   └── catalogo.json         # fonte do catálogo (usado pelo seed)
├── scripts/                  # utilitários de uso pontual
├── docker-compose.yml        # PostgreSQL local
├── prisma.config.ts          # configuração do Prisma
└── .env.example
```

Outras pastas do repositório: `ia/cnn` (classificador de peças de roupa com PyTorch, treinado com o DeepFashion2) e `ia/api-chatbot` (protótipo do chatbot).

## Problemas comuns

- **`Erro: a porta 3000 já está em uso`:** já existe outro servidor rodando (outro terminal com `npm run dev`). Feche-o ou, no PowerShell, rode `netstat -ano | findstr :3000` e `taskkill /PID <número> /F`.
- **`Erro: não foi possível ler o catálogo do banco`:** o PostgreSQL não está rodando ou as tabelas não existem. Rode `docker compose up -d` e `npm run db:deploy`.
- **`Erro: a tabela de peças está vazia`:** rode `npm run db:seed`.
- **`Erro: configure IP_SALT no .env`:** gere o valor com o comando da seção de instalação.
- **`[IA] AVISO: o modelo "..." não existe (mais)`:** o modelo gratuito saiu do ar e foi tirado do rodízio. Rode `npm run pesquisar:modelos` e atualize `OPENROUTER_MODELS` quando puder.
- **Erro 429 nos logs da IA:** o provedor do modelo está com o limite estourado. O rodízio tenta o próximo modelo. Cadastrar uma chave própria do provedor (BYOK) nas configurações do OpenRouter reduz esse problema.
- **`Resposta vazia da IA` com `finish_reason: length`:** o modelo gastou os tokens "pensando". Prefira modelos do tipo instruct, sem raciocínio.
- **Resposta sempre com `fallback: true`:** a IA não está respondendo. Olhe as linhas que começam com `[IA]` no terminal.

## Limitações conhecidas e próximos passos

- Ainda sem cadastro e login: as cápsulas são gravadas, mas ainda não podem ser salvas numa conta, listadas ou compartilhadas.
- O limite de gerações é só por IP e os valores atuais são provisórios. Para o lançamento, a ideia é um limite maior para quem está logado e limite por conta.
- Os modelos gratuitos têm cota e disponibilidade variáveis.
- Ainda não há testes automatizados (meta do projeto: cobertura acima de 80%) nem ambiente de staging.
- Planejado: cadastro e login, salvar, listar e compartilhar cápsulas, restringir o CORS, validar as entradas com Zod e integrar o chatbot de ajuste da cápsula.
