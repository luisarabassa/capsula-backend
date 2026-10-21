# Cápsula API

API do projeto **Cápsula**, plataforma que monta um guarda-roupa cápsula personalizado a partir das respostas de um questionário. A API recebe o perfil da pessoa (estilo, ambientes, paleta de cores e prioridades de consumo), pede a uma IA generativa que escolha as peças de um catálogo e entrega uma cápsula de 12 peças, com uma explicação sobre a escolha.

Projeto desenvolvido para a disciplina de Projeto de Desenvolvimento 2 (Análise e Desenvolvimento de Sistemas, UniSenac).

## Como funciona

1. O front-end envia o perfil para `POST /api/capsula/gerar`.
2. A API monta um prompt com o perfil e o catálogo de peças e consulta um modelo de linguagem pelo [OpenRouter](https://openrouter.ai).
3. A resposta da IA é validada: só são aceitos ids que existem no catálogo.
4. O motor de regras (`capsula.js`) monta a cápsula final. A escolha da IA ganha um bônus, mas a cápsula sempre respeita as regras de composição, variedade e combinação de cores.
5. Se a IA estiver indisponível, a cápsula é montada só pelas regras e a resposta traz `fallback: true`.

### Resiliência

- **Rodízio de modelos:** cada tentativa usa o próximo modelo da lista `OPENROUTER_MODELS`. Se um modelo sair do ar, a tentativa seguinte já usa outro.
- **Orçamento de tempo:** a IA tem no máximo 36 s no total (até 4 tentativas, 18 s cada), o que mantém a geração dentro do limite de 40 s do requisito RNF001.
- **Fallback por regras:** a pessoa nunca fica sem resultado, mesmo se a IA falhar.

## Requisitos

- Node.js 18 ou superior (usa `fetch` e `AbortSignal.timeout` nativos)
- Uma chave de API do OpenRouter

## Instalação e execução

```bash
npm install
cp .env.example .env     # no Windows (PowerShell): Copy-Item .env.example .env
# edite o .env com a sua chave e os modelos
npm run dev
```

A API sobe em `http://localhost:3000`. No ambiente de desenvolvimento, o front-end encaminha as chamadas de `/api` para essa porta (proxy do Vite).

### Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|---|---|---|
| `OPENROUTER_API_KEY` | Sim | Chave de API do OpenRouter |
| `OPENROUTER_MODELS` | Não | Modelos em ordem de prioridade, separados por vírgula (ex.: `modelo-a:free,modelo-b:free`). Sem ela, usa o roteador `openrouter/free`, que sorteia um modelo gratuito a cada chamada |
| `PORT` | Não | Porta do servidor (padrão: `3000`) |

Os modelos gratuitos mudam com frequência. Para ver os que existem hoje, rode `npm run pesquisar:modelos`. Ao subir, a API avisa se algum slug do `.env` não existe mais.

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

- `itens`: as 12 peças da cápsula. `origem` é `ia` quando a peça foi escolhida pela IA e `preenchimento` quando veio das regras.
- `fallback`: `true` quando a IA não respondeu e a cápsula foi montada só pelas regras (nesse caso `explicacao` é um texto padrão).
- `uso`: consumo de tokens informado pelo OpenRouter, ou `null` no fallback.

**Erros**

| Status | Quando |
|---|---|
| 400 | Campo obrigatório ausente ou com formato inválido |
| 500 | Erro interno do servidor |

**Exemplo (PowerShell)**

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/capsula/gerar `
  -ContentType "application/json" `
  -Body '{"estilos":["basico"],"contextos":["trabalho"],"paleta":"neutra","consumo":["versatCusto"]}'
```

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

O catálogo fica em `data/catalogo.json`. Cada peça tem:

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
| `npm run enriquecer:catalogo` | Acrescenta cor, subtipo, estampa e marcante às peças do catálogo |
| `npm run pesquisar:modelos` | Lista os modelos gratuitos disponíveis hoje no OpenRouter |

## Estrutura

```
api/
├── server.js        # rota, prompt e comunicação com o OpenRouter
├── capsula.js       # motor de regras que monta a cápsula
├── data/
│   └── catalogo.json
├── scripts/         # utilitários de uso pontual
└── .env.example
```

Outras pastas do repositório: `ia/cnn` (classificador de peças de roupa com PyTorch, treinado com o DeepFashion2) e `ia/api-chatbot` (protótipo do chatbot).

## Problemas comuns

- **`[IA] AVISO: o modelo "..." não existe`:** o modelo gratuito saiu do ar. Rode `npm run pesquisar:modelos` e atualize `OPENROUTER_MODELS`.
- **Erro 429 nos logs:** o provedor do modelo está com o limite estourado. O rodízio tenta o próximo modelo. Cadastrar uma chave própria do provedor (BYOK) nas configurações do OpenRouter reduz esse problema.
- **`Resposta vazia da IA` com `finish_reason: length`:** o modelo gastou os tokens "pensando". Prefira modelos do tipo instruct, sem raciocínio.
- **Resposta sempre com `fallback: true`:** a IA não está respondendo. Olhe as linhas que começam com `[IA]` no terminal.

## Limitações conhecidas e próximos passos

- Sem autenticação e sem limite de requisições na rota de geração.
- O catálogo é um arquivo JSON, sem banco de dados relacional.
- Os modelos gratuitos têm cota e disponibilidade variáveis.
- Ainda não há testes automatizados (meta do projeto: cobertura acima de 80%).
- Planejado: separar o servidor em módulos, validar as entradas pelas tags do catálogo, restringir o CORS, persistir cápsulas e integrar o chatbot de ajuste da cápsula.
