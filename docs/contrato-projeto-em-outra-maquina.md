# Contrato do projeto em outra máquina e dos produtos do usuário

O que o dev.kit usa para continuar um projeto em outra máquina e para levar o cadastro de produtos de cada pessoa. Os tipos estão em
`DevKitPage.Contracts/V1/EstadoDoProjetoV1.cs` e `ProdutosV1.cs`, com os limites em constantes.

## Antes de chamar

A resposta do heartbeat (`POST /api/remoto/heartbeat`) traz em `recursos`:

| Recurso | O que a API aceita |
|---|---|
| `estado-do-projeto-v1` | as rotas de estado e de execução, e a descrição do item de até 20.000 caracteres |
| `produtos-do-usuario-v1` | as rotas de `/api/produtos` |

Sem o recurso na lista, não chame a rota: a API é antiga, o plano é o Básico ou falta o script do banco. Todas as rotas exigem login e o
plano Pro, como os projetos: 401 sem login, 403 com `codigo` `plano-basico` no Básico. Com o script do banco por rodar, 503 com `codigo`
`recurso-indisponivel`.

## Estado do projeto

`GET` e `PUT /api/projetos/{id}/estado`. Quem vê o projeto lê; editor e dono gravam (403 para o leitor, 404 sem acesso).

```json
{
  "versao": 3,
  "bases": [{ "repositorio": "https://github.com/acme/portal", "branch": "main", "sha": "<40 ou 64 hexadecimais>" }],
  "priorizado": true,
  "fase": "abrindo-prs",
  "pullRequests": [{ "repositorio": "https://github.com/acme/portal", "numero": 7, "url": "https://github.com/acme/portal/pull/7",
                     "situacao": "conflito", "destino": "main", "sha": null }],
  "itens": [{ "numero": 1, "branch": "feature/dev/projeto-portal-item-1", "nota": 92, "resumo": "Rotas prontas.", "trabalhoNaoEnviado": false,
              "commits": [{ "repositorio": "https://github.com/acme/portal", "shaEnviado": "<sha>", "shaIntegrado": null }] }]
}
```

- **Versão própria.** Não é a do plano: gravar o estado não invalida quem está editando o plano, e o contrário também não. Envie a versão
  lida (0 na primeira vez); outra versão é 409, com o gravado em `atual`.
- **O que não veio fica.** Campo nulo ou ausente e item fora da lista preservam o gravado. A lista enviada substitui a gravada, e a vazia
  remove. Uma nota gravada só muda para outra nota, ou sai com o item (abaixo).
- **Item do plano.** O item do estado precisa existir no plano já enviado (400 se não existir). Os números são os do plano gravado: depois de
  replanejar, envie o plano e só então o estado.
- **Plano renumerado.** O andamento acompanha o item que mudou de número, pelo work item e, sem ele, pelo título. O item que saiu do plano,
  ou que mudou de título sem ter work item, perde o andamento (branch, commits, nota, resumo): o número reaproveitado nunca mostra a nota de
  outro. Depois de renomear um item sem work item, envie o andamento dele de novo. Títulos repetidos só valem enquanto os números não mudam.
- **Situação da PR:** `criada`, `conflito`, `ajustando`, `mesclada` ou `fechada`. **Fase:** o nome é do dev.kit, em minúsculas, dígitos e
  hífen; vazia é fora do encerramento.
- **O que não sai da máquina é recusado.** O corpo é fechado: campo fora do contrato (sessão, log, conversa, pasta) é 400, e não é ignorado.
  Nos textos, caminho de disco (`C:\`, `/c/`, `/home/`, `\\servidor\`), id de sessão (um GUID) e credencial também são 400. A mensagem diz o campo e não repete o texto.

| Campo | Limite |
|---|---|
| corpo | 1 MB (413 acima) |
| `bases`, `commits` de um item | 20 |
| `pullRequests` | 50 |
| `itens` | 100 |
| `repositorio` · `url` · `branch` | 300 · 500 · 250 caracteres |
| `resumo` · `fase` | 1.000 · 40 caracteres |

## Qual máquina executa

O `GET` do estado traz `execucao`: `maquinaId` (o id anônimo do heartbeat), `apelido` (até 80 caracteres), `versao`, `desdeEm` e `usuario`.
`maquinaId` vazio é ninguém.

- **Assumir:** `PUT /api/projetos/{id}/execucao` com `{ "maquinaId", "apelido", "versao" }`, a versão lida (0 se ninguém assumiu ainda).
  De duas máquinas ao mesmo tempo, uma recebe 200; a outra, 409 com quem ganhou em `atual`.
- **Repetir** o pedido pela máquina que já está com a execução é 200, com qualquer versão: a resposta perdida não vira conflito.
- **Trazer de outra máquina:** o mesmo `PUT`, com a versão atual. A máquina anterior descobre ao ler o estado: antes de abrir um item,
  confira se a execução ainda é dela.
- **Liberar:** `DELETE /api/projetos/{id}/execucao?versao=N`.

## Produtos e Rules do usuário

Cada pessoa só alcança o próprio cadastro: o produto de outra é 404, também para o gestor e o admin. As Rules da empresa continuam vindo do
catálogo dela, e nada aqui o muda.

| Rota | O que faz |
|---|---|
| `GET /api/produtos?desde=&excluidos=&inativas=` | os produtos com as Rules, sem o `conteudo`; `desde` traz só o que mudou; `excluidos=true` inclui as marcas de exclusão; `inativas=true` traz a Rule inativa como inativa |
| `GET /api/produtos/{id}?inativas=` | um produto, com o `conteudo` das Rules |
| `GET /api/produtos/projetos` | os projetos que a pessoa vê e que citam cada produto dela: `[{ "produto", "projetos" }]` |
| `POST /api/produtos` | cria: `{ "nome", "descricao" }` |
| `PUT /api/produtos/{id}` | altera: `{ "nome", "descricao", "versao" }` |
| `GET /api/produtos/{id}/projetos` | os projetos que a pessoa vê e que citam o produto |
| `DELETE /api/produtos/{id}?versao=N&confirmar=true` | exclui o produto e as Rules dele |
| `POST /api/produtos/{id}/rules` | cria uma Rule: `descricao`, `conteudo` e, se quiser, `chave`, `stack`, `repositorio`, `obrigatoria`, `somenteComWorkItem`, `instrucaoDoAgente`, `ativa` |
| `PUT` e `DELETE /api/produtos/{id}/rules/{rule}` | altera (com `versao`) e exclui (`?versao=N`) uma Rule |

- **Versão.** O produto e cada Rule têm a sua. Mudar uma Rule não muda a versão do produto. Outra versão é 409, com o gravado em `atual`.
- **Campo nulo preserva** o gravado na alteração. A `chave` da Rule é fixada na criação; sem ela, vem da descrição.
- **Nome e chave únicos** entre os vigentes, sem diferença de caixa no nome. O repetido é 409, com o existente em `atual`.
- **Exclusão com marca.** O excluído sai da lista e aparece com `excluidoEm` (o produto) ou `excluidaEm` (a Rule) em `excluidos=true`,
  para a outra máquina apagar o dela. O texto da Rule excluída sai do banco, e o nome volta a ficar livre.
- **Rule inativa** (item 11). `ativa: false` guarda a Rule só no site: ela não vale para execução nenhuma. Quem não pede `inativas=true` a
  recebe como excluída, com `excluidaEm` e sem o texto, e a máquina que a tinha a retira ao sincronizar, também a do dev.kit que não
  conhece o campo. Ativada de novo, volta a ser entregue. A `chave` dela continua ocupada: criar outra igual é 409.
- **Produto em uso.** Sem `confirmar=true`, excluir um produto citado por projetos é 409 com `codigo` `produto-em-uso` e os `projetos`.
  Confirmado, a resposta traz o produto e os projetos, que continuam como estavam.
- **Limites:** 100 produtos por pessoa e 100 Rules por produto; nome 80, descrição 500, descrição da Rule 200, `chave` 200, `stack` 200,
  `repositorio` 300 caracteres; `conteudo` 256 KB. Credencial no texto da Rule é recusada.

## Gravar um projeto que já está aqui

`PUT /api/projetos/{id}`, com a versão lida. É a rota do editor de um projeto pessoal de outra pessoa: o dono continua o mesmo, o leitor
recebe 403, quem não tem acesso recebe 404 e a versão antiga recebe 409.

`PUT /api/projetos`, sem o id, continua aceito para o dev.kit anterior. Com versão lida e nenhum projeto próprio com aquele `slug`, ele grava
no compartilhado com a pessoa, se houver um só. Um projeto próprio de mesmo `slug` sempre vem antes.

## Descrição do item do plano

`descricao` em `PUT /api/projetos` aceita até 20.000 caracteres; os outros textos do item não mudaram. O erro diz o item, o campo e o limite:
`Item 3, descricao: tem 20001 caracteres; o limite é 20000.`

## Banco

Migrations `ProjetoEmOutraMaquina` e `RuleInativa` no SQLite e `api/scripts/sqlserver/ProjetoEmOutraMaquina.sql` no Azure SQL
([publicação](publicacao-azure.md#scripts-sql-do-controle-remoto-na-ordem), passo 22).
