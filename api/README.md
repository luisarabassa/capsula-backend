# Cápsula API

API do projeto **Cápsula**, plataforma que monta um guarda-roupa cápsula personalizado a partir das respostas de um questionário. A API recebe o perfil da pessoa (como se identifica, faixa etária, estilo, ambientes, paleta de cores e prioridades de consumo), pede a uma IA generativa que escolha as peças de um catálogo e entrega uma cápsula de 12 peças, com uma explicação sobre a escolha.

Projeto desenvolvido para a disciplina de Projeto de Desenvolvimento 2 (Análise e Desenvolvimento de Sistemas, UniSenac).

## Como funciona

1. O front-end envia o perfil para `POST /api/capsula/gerar`. A faixa etária é a primeira pergunta do questionário: a IA usa para ajustar modelagens e propostas, mas o estilo declarado tem prioridade. Para quem está logado, a faixa fica no perfil e vem preenchida na próxima vez.
2. Antes de gerar, a API confere o **limite de gerações por rede** (o IP; no IPv6, o bloco /64; padrão: 5 por hora e 20 por dia). Passou do limite, a resposta é `429` com o tempo de espera. Além disso, toda chamada à IA passa por um **teto diário somando todo mundo** (`LIMITE_IA_DIA`): passou dele, a cápsula sai pelas regras e o chat usa as palavras-chave.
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

Edite o `.env`: coloque a chave do OpenRouter, os modelos e gere um valor diferente para cada segredo (`IP_SALT`, `JWT_SECRET`, `EMAIL_HASH_KEY` e `DADOS_CRYPTO_KEY`):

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
| `DATABASE_URL` | Sim | Endereço do PostgreSQL usado pela API. Local: `postgresql://capsula:capsula@localhost:5433/capsula?schema=public`. No Neon (Vercel), use a URL com pooler (`-pooler` no endereço), que aguenta muitas conexões curtas |
| `DIRECT_URL` | Não | Conexão direta com o banco, usada só pelo Prisma CLI (`db:migrate`, `db:deploy`, `db:studio`) e pelo seed. No Neon, é a URL sem `-pooler`. Vazia: usa `DATABASE_URL` |
| `IP_SALT` | Sim | Segredo aleatório (mín. 32 caracteres) usado no hash do IP. Não compartilhe |
| `LIMITE_GERACAO_HORA` | Não | Gerações por rede por hora (padrão: `5`) |
| `LIMITE_GERACAO_DIA` | Não | Gerações por rede por dia (padrão: `20`) |
| `LIMITE_IA_DIA` | Não | Chamadas à IA por dia, somando todas as pessoas (padrão: `1000`). Protege a conta do OpenRouter |
| `DIAS_RETENCAO_ANONIMAS` | Não | Dias que uma cápsula não salva fica no banco (padrão: `7`) |
| `LIMITE_CAPSULAS_SALVAS` | Não | Máximo de cápsulas salvas por conta (padrão: `10`) |
| `LIMITE_CHAT_HORA` | Não | Mensagens para o chatbot por rede por hora (padrão: `40`) |
| `TRUST_PROXY` | Não | Quantos proxies existem na frente da API: `0` local, `1` atrás do proxy da hospedagem. Um valor alto demais permite forjar o IP e fugir do limite |
| `JWT_SECRET` | Sim | Segredo (mín. 32 caracteres) que assina o token da sessão. Trocar derruba todos os logins |
| `EMAIL_HASH_KEY` | Sim | Segredo (mín. 32 caracteres) do hash do e-mail usado no login. **Não troque depois de ter contas** |
| `DADOS_CRYPTO_KEY` | Sim | Chave AES-256 (64 caracteres hexadecimais) que cifra e-mail e telefone. **Não troque depois de ter contas** |
| `FRONT_URL` | Não | Endereço do front, para o CORS e o link do e-mail de redefinição (padrão: `http://localhost:5173`) |
| `NODE_ENV` | Não | `production` na Vercel: cookie só por HTTPS e respostas de erro sem detalhe técnico |
| `SMTP_HOST`, `SMTP_PORT` | Não | Servidor de e-mail (padrão: Gmail, `smtp.gmail.com`, porta `465`) |
| `SMTP_USER`, `SMTP_PASS` | Não | Conta e senha de app do e-mail. Sem elas, o link de redefinição de senha só aparece no terminal |
| `EMAIL_REMETENTE` | Não | Remetente exibido (padrão: `Cápsula <SMTP_USER>`) |
| `PORT` | Não | Porta do servidor (padrão: `3000`) |

Os modelos gratuitos mudam com frequência. Para ver os que existem hoje, rode `npm run pesquisar:modelos`.

## Endpoints

| Rota | Login | O que faz |
|---|---|---|
| `POST /api/capsula/gerar` | Não | Gera uma cápsula (detalhes abaixo) |
| `POST /api/auth/cadastro` | Não | `nome`, `email`, `telefone` (opcional), `senha` → `202` com a mesma mensagem sempre ("enviamos um link"); a conta só entra depois da confirmação |
| `POST /api/auth/confirmar-email` | Não | `token` (do link do e-mail) e, no cadastro, `senha` (a escolhida no cadastro; sem ela a resposta é `{ precisaSenha: true }`) → confirma o cadastro ou a troca de e-mail e já entra; `capsulaSalva` é a cápsula que a pessoa tinha clicado em Salvar antes do cadastro (o cadastro aceita `capsulaPendente`), salva agora mesmo se o link for aberto em outro aparelho |
| `POST /api/auth/login` | Não | `email`, `senha` → entra |
| `POST /api/auth/logout` | Não | Sai (apaga o cookie) |
| `GET /api/auth/eu` | Não | `{ usuario }` da pessoa logada, ou `{ usuario: null }` |
| `POST /api/auth/esqueci-senha` | Não | `email` → envia o link de redefinição (resposta sempre igual) |
| `POST /api/auth/redefinir-senha` | Não | `token`, `novaSenha` → grava a senha nova e derruba todas as sessões |
| `PATCH /api/conta` | Sim | `nome`, `email`, `telefone`, `faixaEtaria` (só os campos enviados; `telefone: ""` apaga). Trocar o `email` pede `senhaAtual` e não muda na hora: vai um link para o e-mail novo (`emailPendente` + `mensagem` na resposta); depois da troca, o e-mail antigo recebe um aviso |
| `PATCH /api/conta/senha` | Sim | `senhaAtual`, `novaSenha` → manda um link (30 min) para o e-mail da conta; a senha só muda no clique |
| `POST /api/auth/confirmar-troca-senha` | Não | `token` (do link) → grava a senha nova e derruba todas as sessões |
| `DELETE /api/conta` | Sim | `senha` → apaga a conta e as cápsulas salvas |
| `GET /api/capsulas/:id/recente` | Não | Abre de novo a última cápsula gerada e não salva (ex.: depois de atingir o limite de gerações): só para quem a gerou (o id fica no navegador dessa pessoa + mesma rede, até 24 h). Devolve `id`, `explicacao`, `itens`, `complementos` e `podeDesfazer`, sem as respostas do questionário; nos outros casos, `404`. Limite: 60 a cada 15 min por rede |
| `POST /api/capsulas/:id/salvar` | Sim | `nome` (opcional) → salva na conta uma cápsula gerada há menos de 24 h (`409` se a conta já tem o máximo de salvas) |
| `GET /api/capsulas` | Sim | Lista as cápsulas salvas da pessoa, da mais recente para a mais antiga |
| `GET /api/capsulas/:id` | Sim | Uma cápsula salva, com as respostas do questionário e as peças |
| `PATCH /api/capsulas/:id` | Sim | `nome` (texto, ou `null`/`""` para tirar o nome) → renomeia |
| `DELETE /api/capsulas/:id` | Sim | Exclui a cápsula salva (de verdade, sem lixeira) |
| `POST /api/capsulas/:id/compartilhar` | Sim | Cria o link de compartilhamento (ou devolve o que já existe) → `{ shareToken }` |
| `DELETE /api/capsulas/:id/compartilhar` | Sim | Para de compartilhar: o link deixa de funcionar na hora |
| `GET /api/compartilhadas/:token` | Não | Cápsula compartilhada, só leitura: nome, data, explicação, peças e (se a dona quis) complementos |
| `PATCH /api/capsulas/:id/compartilhamento` | Sim | `complementos` (true/false) → o link mostra ou não os complementos |
| `POST /api/capsulas/:id/chat` | Dona* | `mensagem`, `historico` → resposta da estilista (proposta, escolher, confirmar ou mensagem) |
| `POST /api/capsulas/:id/chat/continuar` | Dona* | `pedido` → "Outra opção", peça escolhida na grade ou confirmação, sem chamar a IA |
| `POST /api/capsulas/:id/ajustes` | Dona* | `acao`, `trocas: [{ sai, entra }]` → aplica a mudança confirmada |
| `POST /api/capsulas/:id/ajustes/desfazer` | Dona* | Desfaz a última mudança (de novo, desfaz a anterior) |

\* Cápsula salva: só a dona logada. Cápsula recém-gerada (ainda não salva): quem a gerou, pela mesma rede (IP ou /64), por até 24 h. Os outros recebem `404`.

Todas as requisições que enviam dados (`POST`, `PATCH`, `DELETE`) precisam do cabeçalho `Content-Type: application/json`, mesmo sem corpo (mande `{}`); sem ele, a resposta é `415`.

### Contas e sessão

- **Sessão:** cookie `sessao` (httpOnly, `SameSite=Lax`, `Secure` em produção) com um JWT válido por 7 dias. O JavaScript da página não consegue ler o token. No front, use `fetch` com `credentials: "include"`; no desenvolvimento, o proxy do Vite deixa front e API no mesmo endereço. Na Vercel, o front precisa repassar `/api` para a API (mesmo domínio) para o cookie funcionar.
- **Trocar ou redefinir a senha** aumenta `versaoSessao` do usuário: os tokens emitidos antes deixam de valer (as outras sessões caem).
- **Senha:** bcrypt (custo 12), de 8 a 72 caracteres.
- **E-mail e telefone (RNF005):** o e-mail é guardado como HMAC-SHA256 (`emailHash`, usado no login) e cifrado com AES-256-GCM (`emailCifrado`, para exibir na conta). O telefone é guardado só cifrado.
- **Esqueci a senha:** link com token aleatório de uso único, válido por 30 min. O banco guarda só o hash do token. Pedir um link novo invalida o anterior.
- **Confirmação de e-mail:** o cadastro cria a conta sem poder entrar (`emailConfirmadoEm` nulo) e envia um link de uso único, válido por 2 h (tabela `tokens_confirmacao`, só o hash). Se o e-mail já tem conta confirmada, nada muda nela e a dona recebe um aviso no lugar do link; se havia um cadastro nunca confirmado, os dados são trocados e vai um link novo. O link do cadastro só ativa a conta junto com a senha escolhida no cadastro: sem isso, quem soubesse o e-mail de outra pessoa podia se cadastrar de novo com ele antes do clique e ficar com a conta. A rota responde na hora (o cadastro e o e-mail acontecem em segundo plano), então nem o tempo da resposta revela quem tem conta. O nome só aceita letras (ele aparece nos e-mails; um nome como "www.golpe.com" viraria phishing com o nosso remetente). Cadastros nunca confirmados são apagados depois de 24 h (na limpeza diária). Abrir o link de "esqueci a senha" também confirma o e-mail.
- **Mensagens (ninguém descobre quem tem conta):** o login responde sempre "E-mail ou senha incorretos…" (e-mail inexistente, conta não confirmada ou senha errada, com o mesmo tempo de resposta); o cadastro e o "esqueci a senha" respondem sempre a mesma mensagem; trocar o e-mail na conta para um e-mail de outra conta responde igual (só não envia o link).
- **Limites por rede** (IP; no IPv6, o bloco /64, porque cada casa recebe milhões de endereços), contados no banco (tabela `limites_tentativas`, para valerem em todas as instâncias da Vercel) com uma instrução só (`INSERT ... ON CONFLICT ... RETURNING`), para que pedidos disparados ao mesmo tempo não passem juntos: login 10 tentativas erradas a cada 15 min (as rotas de trocar senha e excluir conta entram na mesma conta) e mais 20 erradas a cada 15 min **por e-mail**, de qualquer rede (contra tentativas distribuídas), links dos e-mails 20 falhas a cada 15 min, cadastro 5 por hora, esqueci a senha 3 por hora. Passou do limite: `429` com `tenteNovamenteEmSegundos`.
- **E-mails para o mesmo endereço:** no máximo 3 por hora de cada tipo (cadastro, esqueci a senha, troca de e-mail), venham de quantas redes vierem. Passou disso, o e-mail não sai e a resposta é a mesma de sempre.
- **Erros de validação** voltam com `400` e uma mensagem por campo:

```json
{ "erro": "Confira os dados enviados.", "campos": { "email": "E-mail inválido.", "senha": "A senha precisa ter pelo menos 8 caracteres." } }
```

### Minhas cápsulas

As rotas de `/api/capsulas` só enxergam as cápsulas de quem está logado (RNF006): a cápsula de outra pessoa, uma que não existe e um id inválido respondem igual, `404` "Cápsula não encontrada.", sem revelar se ela existe.

`GET /api/capsulas`:

```json
{
  "capsulas": [
    { "id": "3f1c…", "nome": "Trabalho", "salvaEm": "2026-10-28T22:10:00.000Z", "totalPecas": 6, "capa": ["/pecas/vestido-….jpg", "…"] }
  ]
}
```

`nome` pode ser `null` (o front mostra "Cápsula de" + a data). `capa` traz até 4 imagens, na ordem de exibição (vestido, camiseta, casaco, calça).

`GET /api/capsulas/:id` devolve `id`, `nome`, `salvaEm`, `criadoEm`, `respostas` (`genero`, `faixaEtaria`, `estilos`, `contextos`, `paleta`, `consumo`), `explicacao`, `fallback`, `shareToken` (`null` se não está compartilhada), `compartilharComplementos`, `itens` (as 12 peças) e `complementos` (até 4) no mesmo formato da geração, com `ativa` em cada peça, e `podeDesfazer` (há mudança do chatbot para desfazer). As peças vêm do banco, então a cápsula continua completa mesmo se uma peça sair do catálogo.

### Chatbot de ajuste (RF010 a RF012)

A pessoa conversa com a "estilista" enquanto vê a cápsula. A IA só **interpreta** o pedido (o que trocar, adicionar, tirar ou trazer de volta, e com que características: tons, cores, material, tipo, estilo, peça com que precisa combinar); quem escolhe a peça é o motor, com os mesmos pesos da geração (`chat.js`). Se a IA falhar, um interpretador por palavras-chave cobre os pedidos básicos (RNF011). Orçamento da IA no chat: 22 s (RNF002: menos de 30 s).

- **Trocar** é o padrão: as 12 peças continuam 12, na mesma categoria (bolsa e cinto dividem a vaga de complemento). Com mais de uma peça possível ("troca uma calça"), a resposta é `escolher` e a pessoa toca na peça.
- **Adicionar** só quando a pessoa pede: a peça vai para os **complementos**, até 4. **Tirar** vale só para complementos; nas 12, vira uma proposta de troca.
- **Sem repetir:** a troca nunca oferece peça que já esteve na cápsula ou que já foi mostrada (`capsulas.pecasVistas`). Quando acabam, a resposta é `confirmar` ("quer rever as que já apareceram?"). A pessoa pode pedir para **voltar** com uma peça de antes.
- **Pedido explícito vence os limites:** com tom, cor, tipo ou material pedidos, o motor ignora as regras de jeans, destaques e idade. Se só existir em outra parte do catálogo (homem pedindo vestido), a resposta é `confirmar` antes de mostrar.
- Nada muda até a pessoa confirmar (`POST .../ajustes`), e o servidor confere tudo de novo. Cada mudança fica em `ajustes_capsula`, e **desfazer** volta uma de cada vez.

Respostas de `.../chat` e `.../chat/continuar`:

| `tipo` | Campos |
|---|---|
| `proposta` | `texto`, `acao` (`trocar`, `adicionar`, `remover`, `voltar`), `trocas: [{ sai, entra }]` (peças completas; `sai` nulo ao adicionar, `entra` nulo ao tirar), `pedido`, `haMais` |
| `escolher` | `texto`, `opcoes` (peças que a pessoa pode tocar), `pedido` |
| `confirmar` | `texto`, `botao`, `pedido` (mande-o em `.../chat/continuar` se a pessoa aceitar) |
| `mensagem` | `texto`, `sugestoes` (opcional) |

`.../ajustes` e `.../ajustes/desfazer` devolvem `texto`, `entraram` (ids, para destacar na grade), `itens`, `complementos` e `podeDesfazer`.

### Compartilhar por link (RF013, RNF006)

- **Link:** o front monta `/c/<shareToken>`. O token tem 256 bits aleatórios (43 caracteres em base64url) e só é criado quando a dona clica em "Compartilhar". O id da cápsula não aparece no link, e não dá para adivinhar o link de outra cápsula.
- **Compartilhar de novo** (com o link ativo) devolve o mesmo token. Depois de parar de compartilhar, compartilhar outra vez gera um link novo, e o antigo continua sem funcionar.
- **Quem vê:** qualquer pessoa com o link, sem login, só leitura. `GET /api/compartilhadas/:token` devolve `nome`, `salvaEm`, `explicacao`, `itens` (com `ativa`) e `complementos` (vazio se a dona escolheu não mostrar). Não devolve o id da cápsula, as respostas do questionário (faixa etária, prioridades etc.) nem nada da dona.
- **Link que não funciona** (token apagado, que nunca existiu ou com formato errado): sempre `404` "Este link não está mais disponível.".
- **Excluir a cápsula ou a conta** apaga o token junto, então o link para de funcionar.
- A resposta pública vai com `Cache-Control: no-store`, para ninguém continuar vendo uma cópia guardada depois que a dona para de compartilhar. Limite: 120 aberturas a cada 15 min por IP (contra robôs tentando adivinhar links).

### `POST /api/capsula/gerar`

**Corpo da requisição**

| Campo | Tipo | Obrigatório | Valores |
|---|---|---|---|
| `genero` | texto | Sim | `mulher`, `homem`, `nao-binario` |
| `faixaEtaria` | texto | Sim | `18a24`, `25a34`, `35a44`, `45a54`, `55a64`, `65mais` |
| `estilos` | lista de texto | Sim | `basico`, `tradicional`, `elegante`, `esportivo`, `criativo`, `romantico` |
| `contextos` | lista de texto | Sim | `trabalho`, `faculdade`, `restaurantes`, `shopping`, `bares`, `passeios` |
| `paleta` | texto | Sim | `neutra`, `contraste`, `colorida` |
| `consumo` | lista de texto | Não | `qualiDurab`, `versatCusto`, `identif` |

Só esses valores são aceitos (`opcoes.js`, até 2 estilos); qualquer outro texto responde `400`. Assim nenhum texto livre chega ao prompt da IA (proteção contra injeção de prompt). A explicação devolvida pela IA também é descartada (e trocada pelo texto padrão) se trouxer link, e-mail, telefone ou HTML.

```json
{
  "genero": "mulher",
  "faixaEtaria": "25a34",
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
  "fallback": false
}
```

- `id`: id da cápsula gravada no banco, ou `null` se a gravação falhou.
- `itens`: as 12 peças da cápsula. `origem` é `ia` quando a peça foi escolhida pela IA e `preenchimento` quando veio das regras.
- `fallback`: `true` quando a IA não respondeu e a cápsula foi montada só pelas regras (nesse caso `explicacao` é um texto padrão).
- Os tokens usados pela IA não vão na resposta: ficam só no banco (`capsulas.tokensUsados`).

**Erros**

| Status | Quando |
|---|---|
| 400 | Campo obrigatório ausente ou com formato inválido |
| 429 | Limite de gerações da rede atingido. Traz o cabeçalho `Retry-After` e o campo `tenteNovamenteEmSegundos` |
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

PostgreSQL 17 com [Prisma](https://www.prisma.io) 7 (ORM e migrações). Localmente o banco roda no Docker (`docker-compose.yml`); no deploy, é um PostgreSQL gerenciado (Neon).

| Tabela | Conteúdo |
|---|---|
| `pecas` | Catálogo de peças, preenchido pelo seed. Tags em colunas de lista (`estilos`, `contextos`, `paletas`). Peça retirada do catálogo fica com `ativa = false` |
| `capsulas` | Cada geração: respostas do questionário, explicação, se usou fallback, modelo, tempo e tokens. `usuarioId` vazio = cápsula anônima (ainda não salva) |
| `capsula_pecas` | As 12 peças de cada cápsula (posições 0 a 11) e os complementos do chatbot (`complemento = true`, até 4) |
| `ajustes_capsula` | Cada mudança feita pelo chatbot (`trocas`, o texto pedido, se foi desfeita), para desfazer e para a análise do TCC |
| `usuarios` | Contas. E-mail guardado como hash (para o login) e cifrado (para exibir); telefone cifrado; senha com bcrypt; `versaoSessao` para derrubar sessões |
| `tokens_redefinicao` | Links de "esqueci minha senha" (só o hash do token, validade e quando foi usado) |

O schema fica em `prisma/schema.prisma` e as migrações em `prisma/migrations/`. Para mudar o banco, edite o schema e rode `npm run db:migrate -- --name descricao-da-mudanca`, depois `npm run db:generate`.

**Desempenho (RNF010):** o catálogo é lido do banco uma única vez, quando a API sobe, e fica em memória. A geração não consulta o catálogo no banco; só grava o resultado e conta o limite, com consultas por índice.

**Privacidade (LGPD):**
- O IP nunca é gravado em texto puro, só um hash (HMAC-SHA256 com o `IP_SALT`).
- Cápsulas anônimas com mais de `DIAS_RETENCAO_ANONIMAS` dias são apagadas automaticamente, quando a API sobe e a cada 24 h. Para rodar na hora: `npm run db:limpar`.
- Na mesma limpeza saem os links de redefinição de senha vencidos ou já usados.
- Excluir a conta apaga também as cápsulas salvas.

## A cápsula

A cápsula tem sempre **12 peças**. A composição e as peças possíveis dependem de como a pessoa se identifica (`generos.js`):

| Resposta | Peças que podem entrar | Composição |
|---|---|---|
| `mulher` | femininas e unissex | 1 bolsa, 3 calças, 3 camisetas, 2 casacos, 2 tênis e 1 vestido |
| `homem` | masculinas e unissex | 3 calças, 4 camisetas, 2 casacos, 2 tênis e 1 complemento (bolsa ou cinto) |
| `nao-binario` | todas | 3 calças, 3 camisetas, 2 casacos, 2 tênis, 1 vestido e 1 complemento (bolsa ou cinto), com pelo menos 1 peça masculina em calças, camisetas, casacos e tênis |

O **complemento** é uma vaga que aceita uma peça de `bolsa` ou de `acessorio`: o motor fica com a que combina mais com o perfil (por exemplo, bolsa transversal para um estilo esportivo e cinto para um estilo tradicional).

O motor de regras (`capsula.js`) escolhe peça por peça, e cada escolha considera o que já foi escolhido:

- **Afinidade:** pontua estilo, contexto e paleta em comum com o perfil.
- **Variedade:** penaliza repetir o mesmo modelo ou a mesma cor dentro de uma categoria.
- **Peças de destaque** (cor forte, estampa ou marcadas como `marcante`): há um limite conforme a paleta escolhida, com 1 para `neutra`, 2 para `contraste` e 4 para `colorida`.
- **Tênis e bolsa (ou acessório)** aparecem em todos os looks, então o primeiro tênis é sempre neutro e há no máximo uma peça de destaque entre eles. Bolsa e acessório só viram destaque na paleta `colorida`.
- **Jeans:** no máximo duas peças jeans na cápsula, e só uma delas pode ser calça (para todos os gêneros).
- **Harmonia:** cores repetidas entre categorias e estilos parecidos ganham um pequeno bônus.
- **Equilíbrio de estilos:** a peça que traz para a categoria um estilo escolhido que ainda não está nela ganha um bônus. Assim, quem escolhe criativo e esportivo vê os dois estilos nas calças, nos tênis, nas camisetas e nos casacos.
- **35 anos ou mais** (`35a44` em diante): saias e vestidos curtos são evitados. Peças conceituais (marcantes, estampadas, cropped, camisa de time, cargo, barrel) também, a não ser que a pessoa tenha escolhido o estilo criativo ou que a peça seja de um estilo dela além de básico, tradicional e elegante (romântico ou esportivo, por exemplo). A penalidade é maior para quem escolheu básico ou tradicional. Na cápsula de mulher 35+, camisetas oversize aparecem bem menos, qualquer que seja o estilo (oversize de estilo tradicional, como a listrada navy, fica de fora da regra), e a camisa de time só entra, raramente, para quem escolheu o estilo esportivo. São penalidades, não proibições: sem alternativa no catálogo, a peça entra.

Os pesos ficam no objeto `PESO` no topo de `capsula.js`.

## Catálogo

O arquivo `data/catalogo.json` é a **fonte do catálogo**: é nele que as peças são editadas (e o histórico fica no Git). A API não lê esse arquivo; ela lê a tabela `pecas`. Depois de mudar o JSON, rode `npm run db:seed` para atualizar o banco. O seed pode rodar quantas vezes for preciso: atualiza as peças que já existem, cria as novas e marca como inativas as que saíram do JSON.

Cada peça tem:

| Campo | Descrição |
|---|---|
| `id` | Identificador fixo, igual ao nome da foto. Não mude depois que a peça estiver em cápsulas salvas |
| `nome` | Nome padronizado: tipo + modelo ou detalhe + cor exata (ex.: "Bolsa Bowling de Verniz Vermelho-Vinho") |
| `categoria` | Grupo da composição da cápsula: `bolsa`, `calca` (calças e saias), `camiseta` (camisetas, blusas, regatas, body, top e as camisas masculinas), `casaco` (jaquetas, moletons, blazer, cardigãs, suéter, camisas e sobretudos), `tenis` (tênis, botas, mocassim e saltos), `vestido` e `acessorio` (cintos) |
| `genero` | `feminino`, `masculino` ou `unissex`. Define para quem a peça pode ser escolhida (ver [A cápsula](#a-cápsula)). Sem o campo, o seed considera `feminino` |
| `tipo` | O que a peça é de fato: saia, blusa, regata, bota, scarpin etc. |
| `subtipo` | Modelo (ex.: `wide-leg`, `meia-lua`, `retro`). O motor evita repetir o mesmo modelo dentro da categoria |
| `cor` | Família de cor usada pelo motor: `preto`, `branco`, `bege`, `marrom`, `cinza`, `jeans` (neutras) ou `azul`, `vermelho`, `verde`, `colorido` (destaque). Off-white conta como `branco`; creme e areia, como `bege` |
| `corDetalhe` | Tom exato (off-white, vinho, azul-marinho, caramelo...) |
| `material` | Tecido ou material (cetim, linho, couro sintético, tricô...) |
| `modelagem` | Forma e caimento (ajustada, ampla, oversize, evasê...) |
| `comprimento` | Comprimento da peça (cropped, regular, midi, longo...); vazio em bolsas e calçados |
| `estampa` | `true` se a estampa domina a peça (zebra, monograma, floral). Listra fina clássica não conta |
| `marcante` | `true` para peças de personalidade forte (franjas, rasgos, laços, babados, risca de giz) |
| `tags` | `estilo` (`basico`, `tradicional`, `elegante`, `criativo`, `romantico`, `esportivo`), `contexto` (`trabalho`, `faculdade`, `restaurantes`, `bares`, `passeios`, `shopping`) e `paleta` (`neutra`, `contraste`, `colorida`), que ligam a peça às respostas do questionário |
| `descricao` | Uma ou duas frases sobre a peça e com o que ela combina. Vai para a IA junto com os outros campos |
| `imageUrl` | Caminho da imagem, servida pelo front-end em `public/catalogo/` |
| `linkCompra` | Reservado para a evolução do projeto |

As peças ficam em ordem de categoria, tipo e nome. `cor`, `subtipo`, `estampa`, `marcante` e as tags alimentam o motor de regras; todos os campos (menos `imageUrl` e `linkCompra`) vão para o prompt da IA.

O script `npm run enriquecer:catalogo` deduz `cor`, `subtipo`, `estampa` e `marcante` pelo id da peça. Ele serve para peças novas e só preenche o que está vazio; o resultado é um ponto de partida, então revise à mão e preencha também os outros campos. O script faz um backup em `data/catalogo.json.bak` (ignorado pelo Git).

### Como adicionar peças

1. Salve a foto em `capsula-frontend/public/catalogo/<categoria>/<id>.jpg`. O nome do arquivo é o `id` da peça (minúsculas, sem acento, palavras separadas por hífen).
2. Acrescente a peça no `data/catalogo.json` com `id`, `nome`, `categoria`, `genero`, `tipo`, `imageUrl` e as tags; mantenha a ordem de categoria, tipo e nome.
3. Rode `npm run enriquecer:catalogo` para pré-preencher `cor`, `subtipo`, `estampa` e `marcante`, e complete à mão `corDetalhe`, `material`, `modelagem`, `comprimento` e `descricao`.
   Rode `npm run classificar:tons` para sugerir os `tons` da peça (`pastel`, `terroso`, `neutro`, `vibrante`, `escuro`; uma peça pode ter mais de um) e confira a sugestão. O chatbot usa os tons para atender pedidos como "um vestido em tons pastéis".
4. Rode `npm run db:seed` e reinicie a API (o catálogo é lido só quando ela sobe).
5. No deploy: com a `DIRECT_URL` do Neon no `.env`, rode `npm run db:deploy` (se houver migração nova) e `npm run db:seed`; depois apague a `DIRECT_URL`.

## Scripts

| Comando | O que faz |
|---|---|
| `npm start` / `npm run dev` | Sobe a API |
| `npm run db:migrate` | Cria uma migração a partir do schema e aplica no banco local |
| `npm run db:deploy` | Aplica as migrações existentes (banco novo ou o Neon de produção) |
| `npm run db:generate` | Gera o Prisma Client (rodar depois de mudar o schema) |
| `npm run db:seed` | Carrega o `data/catalogo.json` na tabela `pecas` |
| `npm run db:studio` | Abre o Prisma Studio no navegador para ver as tabelas |
| `npm run db:limpar` | Apaga na hora as cápsulas anônimas antigas |
| `npm test` | Roda os testes automatizados (precisa do banco de teste, ver abaixo) |
| `npm run test:cobertura` | Roda os testes e gera o relatório de cobertura em `cobertura/` |
| `npm run test:watch` | Roda os testes de novo a cada arquivo salvo |
| `npm run enriquecer:catalogo` | Acrescenta cor, subtipo, estampa e marcante às peças do catálogo |
| `npm run classificar:tons` | Sugere os tons (pastel, terroso, neutro, vibrante, escuro) das peças que ainda não têm (`-- --ver` só mostra) |
| `npm run pesquisar:modelos` | Lista os modelos gratuitos disponíveis hoje no OpenRouter |

Comandos do Docker: `docker compose stop` / `start` para desligar e ligar o banco; `docker compose down -v` apaga o banco inteiro (depois rode `db:deploy` e `db:seed` de novo).

## Testes automatizados (RNF012)

Vitest + Supertest, com o app de verdade (`aplicacao.js`) e um **banco de teste separado** do banco de desenvolvimento.

```bash
docker compose up -d postgres-teste   # banco de teste (porta 5434, fica na memória do contêiner)
npm test                              # roda todos os testes
npm run test:cobertura                # + relatório de cobertura (abra cobertura/index.html)
```

- **Banco:** a cada execução, `testes/preparar-banco.js` apaga tudo no banco de teste, aplica as migrações de `prisma/migrations` e carrega o `data/catalogo.json`. Ele se recusa a rodar se o nome do banco não tiver "teste" (nunca apaga o banco de desenvolvimento). Para usar outro banco: `DATABASE_URL_TESTE=postgresql://.../meu_banco_teste npm test`.
- **Variáveis:** os testes não usam o `.env` (`testes/config.js` define tudo, com segredos falsos).
- **IA e e-mail sempre simulados** (`testes/setup.js`): nenhuma chamada ao OpenRouter e nenhum e-mail de verdade. Os testes leem os links de confirmação dos e-mails simulados.
- **Redes diferentes:** os testes mandam o cabeçalho `X-Forwarded-For` (o app confia em 1 proxy nos testes) para simular pessoas em redes diferentes.
- **Cobertura mínima:** 95% de linhas, comandos, funções e ramificações (cada caminho de um if/else); abaixo disso, `npm run test:cobertura` falha. `server.js` fica de fora (só abre a porta).

| Pasta | O que testa |
|---|---|
| `testes/unidade/` | Funções sem banco: motor da cápsula, chatbot (interpretação, conferência do pedido da IA, validação de ajustes e, em `chat-cenarios.test.js`, cada caminho da escolha de peças com um catálogo pequeno e controlado), IA (prompt, rodízio de modelos, `textoSeguro`), esquemas do Zod, criptografia, e-mails, faixas, gêneros, tons e configuração (a API não sobe sem os segredos; limites com o banco fora do ar; valores padrão sem o `.env`). Em `casos-raros.test.js`, peças com campos faltando e respostas da IA incompletas |
| `testes/rotas/` | Rotas com o banco: cadastro com confirmação por e-mail, login e limites, esqueci a senha, conta (troca de e-mail e de senha pelo e-mail), geração, Minhas cápsulas, compartilhamento por link, chatbot, limpeza e falhas (e-mail que não sai, duas abas mexendo na mesma cápsula, links usados fora de ordem). Em `casos-raros.test.js`, corridas entre dois pedidos e erros inesperados do banco |

Testes de segurança incluídos (vários vieram do pentest de 01/12): pedidos ao mesmo tempo contra os limites, IPv6 trocando de endereço, cadastro de novo com o e-mail de outra pessoa, nome com link, muitos e-mails para o mesmo endereço, teto diário da IA, histórico do chat forjado, mudar o id na URL (IDOR), link compartilhado sem dados da dona, nenhuma resposta revela quem tem conta, links de uso único e com prazo, limites de tentativa, injeção de prompt (geração e chatbot), campos extras ignorados (`admin: true`), escrita só em JSON (CSRF), rotas inexistentes (`/api/admin`) e cabeçalhos de segurança.

## Estrutura

```
api/
├── server.js                 # sobe a API: carrega o catálogo, abre a porta e agenda a limpeza
├── aplicacao.js              # app do Express: middlewares e rotas (usado também pelos testes)
├── opcoes.js                 # respostas aceitas no questionário
├── ia.js                     # prompt, comunicação com o OpenRouter e rodízio de modelos
├── capsula.js                # motor de regras que monta a cápsula
├── chat.js                   # chatbot: interpreta o pedido (IA ou palavras-chave) e escolhe as peças
├── tons.js                   # tons das peças (pastel, terroso, neutro, vibrante, escuro)
├── faixas.js                 # faixas etárias aceitas no questionário
├── generos.js                # respostas de gênero e quais peças servem para cada uma
├── config.js                 # FRONT_URL e PRODUCAO (usados em vários arquivos)
├── email.js                  # envio de e-mail (confirmação, troca de e-mail/senha, redefinição)
├── routes/
│   ├── auth.js               # cadastro, login, logout, eu, esqueci/redefinir senha
│   ├── conta.js              # editar perfil, trocar senha, excluir conta
│   ├── capsulas.js           # gerar, salvar, listar, ver, renomear, excluir e compartilhar cápsula
│   ├── chat.js               # chatbot, ajustes, desfazer e complementos no link
│   └── esquemas.js           # validação das entradas (Zod)
├── db/
│   ├── prisma.js             # conexão única com o banco
│   ├── pecas.js              # leitura do catálogo
│   ├── capsulas.js           # gerações, cápsulas salvas e links de compartilhamento
│   ├── limpeza.js            # limpeza diária dos dados vencidos (LGPD)
│   ├── ajustes.js            # mudanças do chatbot, peças vistas e desfazer
│   ├── usuarios.js           # contas, senhas e links de redefinição
│   └── cripto.js             # hash da rede (IP ou /64) e do e-mail, cifra AES-256-GCM
├── middlewares/
│   ├── limites.js            # limites por rede (no banco), e-mails por endereço e teto diário da IA
│   ├── sessao.js             # cookie de sessão (JWT) e exigirLogin
│   ├── validar.js            # aplica os esquemas do Zod e confere o :id da cápsula
│   └── erros.js              # JSON obrigatório, 404 e tratador de erros
├── prisma/
│   ├── schema.prisma         # tabelas
│   ├── migrations/           # histórico de mudanças do banco
│   └── seed.mjs              # carrega o catálogo no banco
├── data/
│   └── catalogo.json         # fonte do catálogo (usado pelo seed)
├── scripts/                  # utilitários de uso pontual
├── testes/                   # testes automatizados (unidade/ e rotas/) e a preparação do banco de teste
├── vitest.config.js          # configuração dos testes e da cobertura
├── docker-compose.yml        # PostgreSQL local (desenvolvimento e teste)
├── prisma.config.ts          # configuração do Prisma
├── vercel.json               # região da função na Vercel (São Paulo)
└── .env.example
```

O chatbot de ajuste da cápsula está na própria API, em `chat.js` (o primeiro protótipo de conversa com a IA, `ia/api-chatbot`, foi apagado em 01/12/2026 por não ser usado). O protótipo do classificador de peças de roupa (CNN com PyTorch, treinado com o DeepFashion2) não faz parte da versão principal e está arquivado na branch `archive/prototipo-cnn` (pasta `ia/cnn` e a API de inferência em `ia/api-cnn`).

## Deploy na Vercel

São dois projetos na Vercel: a API (este repositório, pasta `api`) e o front (repositório `capsula-frontend`). O front repassa `/api` para a API, assim o navegador enxerga um site só e o cookie de sessão funciona.

**Banco (Neon), pelo seu computador, a cada migração nova:** preencha `DIRECT_URL` no `.env` com a URL direta do Neon (sem `-pooler`) e rode `npm run db:deploy` e `npm run db:seed`. Depois apague a `DIRECT_URL` para voltar ao banco local.

**Projeto da API:**

1. Na Vercel, **Add New → Project**, importe o `capsula-backend` e defina **Root Directory = `api`**. A Vercel reconhece o Express pelo `server.js`; o `vercel.json` põe a função em São Paulo (`gru1`), perto do Neon.
2. Em **Environment Variables**, cadastre as variáveis da tabela acima:
   - `DATABASE_URL`: URL do Neon **com** `-pooler` (a `DIRECT_URL` não vai para a Vercel);
   - `NODE_ENV=production` e `TRUST_PROXY=1`;
   - segredos novos, diferentes dos do seu computador (`IP_SALT`, `JWT_SECRET`, `EMAIL_HASH_KEY`, `DADOS_CRYPTO_KEY`). `EMAIL_HASH_KEY` e `DADOS_CRYPTO_KEY` não podem mudar depois que houver contas;
   - `FRONT_URL`: endereço do front na Vercel, sem barra no fim (dá para preencher depois do passo do front).
3. Faça o deploy. O `postinstall` gera o Prisma Client durante o build. Para conferir, abra `https://<endereço-da-api>/api/auth/eu`: deve responder `{"usuario":null}`.

**Projeto do front:**

1. No `vercel.json` do front, troque `ENDERECO-DA-API.vercel.app` pelo endereço real da API e faça o commit.
2. Importe o `capsula-frontend` na Vercel (a Vercel detecta o Vite). O `vercel.json` repassa `/api` para a API e manda as outras rotas para o `index.html` (sem isso, abrir `/c/<token>` ou `/capsulas/<id>` direto dá 404).
3. Volte no projeto da API, preencha `FRONT_URL` e faça um novo deploy (**Deployments → Redeploy**).

**Na Vercel, a API funciona diferente do seu computador:**

- Cada acesso pode subir uma instância nova da função. O catálogo é lido do banco a cada instância nova, e a limpeza das cápsulas anônimas roda quando uma instância sobe (não de 24 em 24 h).
- Os limites de login, cadastro, chat e link compartilhado são contados no banco, então valem para todas as instâncias.
- **IP de quem acessa:** como as chamadas passam pelo front antes de chegar à API, confira se a API recebe o IP de cada pessoa e não um IP só da Vercel. Teste: gere cápsulas pelo celular no 4G e pelo computador no Wi-Fi; se o limite de um bloquear o outro, todos estão contando como o mesmo IP e o limite por IP precisa ser revisto.

## Problemas comuns

- **`Erro: a porta 3000 já está em uso`:** já existe outro servidor rodando (outro terminal com `npm run dev`). Feche-o ou, no PowerShell, rode `netstat -ano | findstr :3000` e `taskkill /PID <número> /F`.
- **`Erro: não foi possível ler o catálogo do banco`:** o PostgreSQL não está rodando ou as tabelas não existem. Rode `docker compose up -d` e `npm run db:deploy`.
- **`Erro: a tabela de peças está vazia`:** rode `npm run db:seed`.
- **`Erro: configure IP_SALT no .env`** (ou `JWT_SECRET`, `EMAIL_HASH_KEY`, `DADOS_CRYPTO_KEY`): gere o valor com o comando da seção de instalação.
- **Login funciona mas a pessoa "cai" logo em seguida:** o front precisa chamar a API pelo mesmo endereço (proxy `/api`) e com `credentials: "include"`.
- **`415` em alguma rota:** faltou o cabeçalho `Content-Type: application/json`.
- **`[IA] AVISO: o modelo "..." não existe (mais)`:** o modelo gratuito saiu do ar e foi tirado do rodízio. Rode `npm run pesquisar:modelos` e atualize `OPENROUTER_MODELS` quando puder.
- **Erro 429 nos logs da IA:** o provedor do modelo está com o limite estourado. O rodízio tenta o próximo modelo. Cadastrar uma chave própria do provedor (BYOK) nas configurações do OpenRouter reduz esse problema.
- **`Resposta vazia da IA` com `finish_reason: length`:** o modelo gastou os tokens "pensando". Prefira modelos do tipo instruct, sem raciocínio.
- **Resposta sempre com `fallback: true`:** a IA não está respondendo. Olhe as linhas que começam com `[IA]` no terminal.

## Limitações conhecidas e próximos passos

- O catálogo masculino ainda é menor que o feminino; com o motor só de regras (sem a IA), perfis parecidos recebem cápsulas parecidas.
- O limite de gerações é por rede (IP ou /64) e os valores atuais são provisórios; o teto diário da IA (`LIMITE_IA_DIA`) protege a conta do OpenRouter mesmo contra muitas redes. Para o lançamento, a ideia é um limite maior para quem está logado e limite por conta.
- Os modelos gratuitos têm cota e disponibilidade variáveis.
- Quem recebe um link ainda não pode salvar uma cópia da cápsula na própria conta.
- O catálogo tem poucas peças de alguns tons (só 2 vestidos pastéis, poucas calças de moletom femininas); como o chatbot não repete peças, essas opções acabam rápido.
- Planejado: validar a rota de geração com Zod.
