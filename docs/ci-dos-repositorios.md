# CI dos repositórios (contrato)

O CI que o dev.kit cobra de cada repositório (projeto funcionamento-workflow, item 3). O dev.kit lê os workflows no GitHub,
decide sozinho e manda para cá o que leu; a equipe só ajusta a exceção. **A API não consulta o GitHub** e não guarda conteúdo de
workflow, log, caminho de disco nem segredo: só nomes de workflow e de job, datas e valores de lista.

Tipos em `api/src/DevKitPage.Contracts/V1/CiDosRepositoriosV1.cs`; regras puras em `RegrasDoCi`
(`api/src/DevKitPage.Core/CiDosRepositorios.cs`); gravação em `api/src/DevKitPage.Infrastructure/CiDosRepositorios.cs`.

## Sinais de suporte

Nos `recursos` do heartbeat ([contrato remoto](contrato-remoto-v1.md), seção 1). Sem o sinal, o dev.kit não envia. O site não lê
o heartbeat: para ele, `GET /api/projetos/recursos` também anuncia `modelo-no-novo-projeto-v1`.

| Recurso | O que a API aceita | Plano |
|---|---|---|
| `ci-dos-repositorios-v1` | as rotas `/api/repositorios/ci` | todos, como o catálogo de repositórios |
| `ci-do-projeto-v1` | `ciDosRepositorios` em `/api/projetos` | Pro (o dos Projetos) |
| `modelo-no-novo-projeto-v1` | `modelo` no formulário do Novo projeto | Pro (o do controle remoto) |

## De quem é o cadastro

O espaço sai do **token**: a empresa dele ou, para quem não tem empresa (o individual e o admin), o próprio usuário. O corpo
não leva empresa nem usuário. Na empresa, qualquer usuário lê e grava, como no catálogo de repositórios. Ninguém alcança o
cadastro de outra empresa ou de outro usuário; sem login, 401.

O repositório é a URL normalizada (`DesignV1.ChaveDoRepositorio`): https, ssh, com ou sem `.git` e em qualquer caixa são a
mesma linha. Pasta de disco e URL com senha ou token são 400.

## Rotas

`GET /api/repositorios/ci?repositorio=` devolve a lista (com o filtro, zero ou um):

```json
[{ "repositorio": "github.com/acme/portal", "origem": "ajuste", "workflows": ["ci-completo"], "regressaoCompleta": null,
   "leitura": { "origem": "automatico", "workflows": ["ci"], "regressaoCompleta": null, "lidaEm": "...",
                "mudancas": [{ "tipo": "renomeado", "workflow": "ci", "anterior": "build" }], "autor": "Ana", "recebidaEm": "..." },
   "ajuste": { "modo": "workflows", "workflows": ["ci-completo"], "regressaoCompleta": null, "versao": 2, "autor": "Bia", "ajustadoEm": "..." } }]
```

`origem`, `workflows` e `regressaoCompleta` do primeiro nível são o CI que **vale**, calculado pela API nesta ordem:

1. `arquivo`: o repositório tem o arquivo próprio;
2. `ajuste`: a escolha da equipe (sem workflow, é o "sem CI" escolhido por ela);
3. `automatico`: o descoberto nos workflows;
4. `sem-ci`: lido, e não há o que cobrar.

Sem leitura e sem ajuste é `sem-leitura`, que não é o mesmo que `sem-ci`.

A ordem e os nomes são os do dev.kit (`docs/fluxos-tipados-finalizacao.md` do git.kit, Configuração mínima):

| Código na API e no `--json` do devcli | App e site | devcli |
|---|---|---|
| `arquivo` | Arquivo do repositório | arquivo do repositório |
| `ajuste` | Ajustado | ajustado |
| `automatico` | Automático | automático |
| `sem-ci` | Automático, com "Sem CI" | automático, com "sem CI" |
| `sem-leitura` | Ainda sem leitura | ainda sem leitura |

O arquivo é o `.devkit/ci-final.json`, **opcional**: serve para quem quer o CI versionado junto do código. Ninguém precisa criá-lo,
confirmar o CI nem configurá-lo para começar um projeto.

O workflow que muda no meio do projeto não pede decisão. O dev.kit cobra o CI atual, roda a suíte inteira na máquina que encerra e
manda para cá a mudança (`mudancas`), que a página do projeto mostra.

`PUT /api/repositorios/ci/leitura`: `{ repositorio, origem, workflows, lidaEm, regressaoCompleta?, mudancas? }`.

- `origem` é `arquivo`, `automatico` ou `sem-ci`. A leitura que falhou não é enviada: ela apagaria a última boa.
- A leitura mais nova (`lidaEm`) substitui a anterior. A atrasada é **200** com `aplicada: false` e o CI atual. O relógio
  adiantado de uma máquina é limitado à hora da API, para não segurar a leitura das outras.
- Não mexe no ajuste.

`PUT /api/repositorios/ci/ajuste`: `{ repositorio, modo, workflows?, regressaoCompleta?, versaoEsperada? }`.

- `modo` é `workflows` (com ao menos um), `sem-ci` ou `automatico` (desfaz o ajuste; a versão continua subindo).
- `versaoEsperada` é a versão que quem ajusta leu; ausente ou 0 é o primeiro ajuste. Outra é **409** com o `atual`: dois
  ajustes ao mesmo tempo gravam um e o outro recebe o conflito. O reenvio do mesmo ajuste pelo mesmo autor (a resposta que se
  perdeu) é 200, sem subir a versão.

Recusas dos dois `PUT`: 415 (não é JSON), 413 (acima de 128 KB), 400 (JSON inválido, **campo que não é do contrato**, forma ou
teto), 422 `dado-sensivel` com os `campos`, 429 (o limite por minuto dos envios do design, dividido com ele). Tetos: 30
workflows, 60 mudanças e 200 caracteres por nome, numa linha só.

## O CI usado no projeto

`ciDosRepositorios` em `PUT /api/projetos` e na leitura do projeto: por repositório do projeto, `{ repositorio, origem,
workflows?, lidaEm?, regressaoCompleta?, mudancas? }`, com as cinco origens. É o retrato que explica com que CI o projeto
encerra e o que mudou no caminho.

- **Ausente preserva** o gravado (o dev.kit antigo); a lista vazia remove. Ao preservar, sai o CI do repositório que deixou o
  projeto. O projeto sem CI não leva a propriedade na resposta: o JSON é o de antes.
- 400 para o repositório que não é do projeto ou se repete, o campo a mais, a forma e o dado sensível.
- O papel é o do projeto: o leitor vê e recebe 403 ao gravar; quem não tem acesso recebe 404.

## No site

Só para consulta: nenhuma tela do dev.kit.page altera o CI, para nenhum perfil. O ajuste é no dev.kit, em Configurações ›
Repositórios.

- **Repositórios e convenções**: a coluna **CI ao encerrar**, com a origem (Automático, Ajustado ou Arquivo do repositório). O
  repositório do catálogo sem linha em `/api/repositorios/ci` aparece como "Ainda sem leitura", nunca como "Sem CI". Rota ausente
  (404, a API anterior) ou sem a tabela (503): a página fica como antes, sem a coluna. Outra falha vira aviso, e o catálogo segue.
- **Página do projeto**: o cartão **CI dos repositórios**, do `ciDosRepositorios` do projeto, com a hora da leitura e o que
  mudou. Projeto sem o campo não mostra o cartão.

## O modelo do projeto

O desenvolvedor escolhe **um** modelo por projeto, também no Novo projeto do Board: `modelo`, no formato `cli:modelo`, entre os que a
máquina informa ([contrato remoto](contrato-remoto-v1.md)). Vale para os itens, o encerramento e as etapas sem modelo próprio.
A escolha só aparece quando a API e a máquina anunciam `modelo-no-novo-projeto-v1`.

## Ordem de publicação

1. **O script** `CiDosRepositorios.sql` ([publicacao-azure.md](publicacao-azure.md), passo 16).
2. **A API**, com o site. Publicada depois do script, já sobe anunciando os três recursos. Se ela subiu antes, reinicie-a.
3. **O dev.kit** que envia o CI e aplica o modelo do Novo projeto.
4. **O catálogo 37**, com as skills e a Rule desta regra: pede o dev.kit 9 e sai junto com ele, nunca antes.

Fora de ordem, nada quebra:

| Situação | O que acontece |
|---|---|
| API nova sem o script | `/api/repositorios/ci` responde 503, o heartbeat não anuncia `ci-dos-repositorios-v1`, e o site fica sem a coluna |
| dev.kit novo com a API anterior | não envia o CI nem recebe ajuste; encerra pelo que lê do GitHub |
| dev.kit anterior com a API nova | não envia os campos, a API preserva o gravado, e o Novo projeto não mostra a escolha do modelo |

## Banco

Tabela `CiDosRepositorios`: migration `CiDosRepositorios` (SQLite) e `api/scripts/sqlserver/CiDosRepositorios.sql` (Azure SQL,
idempotente, nos jobs `sql` dos dois workflows). O CI do projeto vai no documento do projeto, sem coluna. Publicada sem o
script, a API segue de pé: as rotas `/api/repositorios/ci` respondem **503** com o nome do script, o heartbeat não anuncia
`ci-dos-repositorios-v1` e o resto não muda. Aplicado o script, reinicie a API.
