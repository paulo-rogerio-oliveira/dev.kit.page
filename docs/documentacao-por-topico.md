# Documentação por tópico: API e aba (projeto new-direction, item 6)

A documentação do produto mora no [dev.kit.docs](https://github.com/paulo-rogerio-oliveira/dev.kit.docs), em
`docs/topicos`: um markdown por recurso e por fluxo e o índice versionado `indice.json` (contrato v1, `indice.schema.json`).
O dev.kit.page a serve **só com login** e mostra na aba **Documentação** do site.

## As rotas

| Rota | Quem | Resposta |
|---|---|---|
| `GET /api/docs/indice` | Qualquer usuário logado (JWT do usuário, todo papel e plano), política `Autenticado` | `IndiceDaDocumentacaoV1`: `versao`, `revisao` (o commit do dev.kit.docs), `atualizadoEm` e os `topicos` (`id`, `titulo`, `descricao`, `categoria`, `grupo`, `identidade`), na ordem do índice. |
| `GET /api/docs/{topico}` | Idem | `ConteudoDaDocumentacaoV1`: o `topico` como no índice e o `markdown` (UTF-8, LF), com a `revisao` e a data. |

- **Anônimo, token inválido e chave de máquina (`X-Machine-Key`) recebem 401** nas duas rotas, inclusive para um tópico que não
  existe: sem login, a API nem diz se o tópico existe.
- O `{topico}` é o `id` do índice. Fora do índice, ou fora do formato `^[a-z0-9]+(-[a-z0-9]+)*$` (até 64), é **404**. A API
  **nunca monta caminho** com o que o cliente envia: o arquivo sai sempre do `caminho` da entrada do índice.
- O `caminho` do índice não sai na API (é detalhe da fonte); o app e o devcli guardam só `id`, `titulo`, `descricao` e
  `categoria` (item 7) e pedem o conteúdo pelo `id`, com o login do usuário.
- `grupo` é a apresentação da aba: `recursos`, `fluxos` (os do chat) e `fluxos-de-projeto`. O índice v1 não tem campo para o
  fluxo de projeto; a regra (`RegrasDaDocumentacao.Grupo`) usa a descrição que o dev.kit.docs abre com "Só em projeto". Se o
  índice ganhar um campo opcional para isso, a regra passa a lê-lo, sem mudar o contrato da API.
- Contrato: `DevKitPage.Contracts.V1.DocumentacaoV1` (e os records ao lado); no OpenAPI (só em Development, como os demais),
  sob a tag "Documentação", com 200, 401 e 404.

## A decisão: a cópia embutida num commit fixo

**Escolhido: embutido na publicação.** A cópia de `docs/topicos` do dev.kit.docs, num commit fixo, fica versionada em
`api/documentacao` (`fonte.json` diz o repositório, o commit e a data; `topicos/` tem o `indice.json` e os markdowns) e vai
como recurso embutido do `DevKitPage.Infrastructure` (`DocumentacaoEmbutida`). A API lê e confere tudo uma vez, na primeira
consulta.

Por quê, no lugar de ler do release (ou do GitHub) em tempo de execução:

- **A versão servida é a revisada**: o commit fixo entra no PR do dev.kit.page e passa pelos mesmos testes. Uma mudança no
  dev.kit.docs só chega ao site quando alguém atualiza a cópia e o CI aprova.
- **Sem dependência em tempo de execução**: o dev.kit.docs é privado; ler do GitHub exigiria a `REPO_KEY` na API e cache, e a
  documentação cairia junto com o GitHub. Embutida, ela sobe com a API e funciona no SQLite local, nos testes e no e2e.
- **Sem segredo novo nem rota de escrita**: nada no Azure muda; o `Dockerfile` e o `Dockerfile.provisao` copiam a pasta.
- **Recusa a cópia quebrada**: índice fora do esquema v1, tópico sem markdown, markdown fora do índice ou `fonte.json` sem
  um SHA de 40 caracteres não servem nada pela metade (`DocumentacaoEmbutidaTests`).

O custo é atualizar a cópia quando o dev.kit.docs muda, um passo explícito:

```sh
node api/scripts/documentacao/atualizar-topicos.mjs <sha-de-40-caracteres-do-dev.kit.docs>
```

O script lê pelo `gh api` (GET, com o login do gh de quem roda) o índice e cada markdown do índice **naquele commit**, regrava
`api/documentacao/topicos` e o `fonte.json`. Depois: rodar `DocumentacaoEmbutidaTests` e `DocumentacaoApiTests` e fazer o commit.

A cópia atual é a do commit `358a2ae4d7a8d9ba3616ad930b86e4f6c90508ed` (a integração do item 5 no branch do projeto
new-direction do dev.kit.docs).

**Alterados só nesta cópia** (funcionamento-workflow, item 9): `recursos/projetos-e-ondas.md` e `fluxos/fechamento-do-projeto.md`, com o
modelo único do projeto e o CI descoberto. O dev.kit.docs ainda não tem esses textos, e a `revisao` que a API devolve continua a do
commit acima. Leve-os para o dev.kit.docs **antes** de rodar o `atualizar-topicos.mjs`: ele regrava a pasta e os perderia. O teste
`Os_topicos_do_projeto_explicam_a_configuracao_minima` (`DocumentacaoEmbutidaTests`) falha se isso acontecer.

**Alterados só nesta cópia** (ajuste-fluxos, item 3): os nomes de hoje dos fluxos básicos (a troca de nome do catálogo 37;
a identidade e o id do tópico não mudaram). Arquivos:

- `topicos/indice.json`: título e descrição de `fluxo-simples` (Tarefa simples), `fluxo-dev` (Tarefa conduzida), `fluxo-design`
  (Tela com aprovação) e `fluxo-tela` (Tela avaliada), com o nome antigo numa nota "(antes ...)";
- `topicos/fluxos/fluxo-simples.md`, `topicos/fluxos/dev.md`, `topicos/fluxos/design.md` e `topicos/fluxos/tela.md`: o título, o
  propósito, quem controla, o que fecha sozinho e como iniciar; a Tarefa conduzida não tem mais avaliador nem fechamento, e o
  commit ou o push só acontecem quando o dev pede no chat da task;
- `topicos/fluxos/tarefa-avaliada.md`, `topicos/recursos/orquestrador.md` e `topicos/recursos/design-e-propostas.md`: as
  citações cruzadas, o menu `/` e o `devcli processo-iniciar --fluxo`.

Como os de cima, leve-os para o dev.kit.docs **antes** de rodar o `atualizar-topicos.mjs`. Os testes
`Os_fluxos_renomeados_tem_o_titulo_de_hoje_com_o_mesmo_id_caminho_categoria_e_identidade` e
`Nenhum_topico_cita_os_fluxos_pelo_nome_antigo_fora_da_nota_antes` (`DocumentacaoEmbutidaTests`) falham se a cópia voltar aos
nomes antigos.

## A aba Documentação (web)

`/documentacao`, no grupo Trabalho do menu de todo perfil (o usuário a vê depois do Remote control), rota protegida
(`RotaProtegida`): sem sessão, volta ao login; o 401 da API (sessão vencida) também. Conforme a proposta
`nd-documentacao` v2: o índice à esquerda, com a busca e os grupos Recursos do dev.kit, Fluxos e Fluxos de projeto; à direita
o tópico (`?topico=<id>`): o grupo, a data e a revisão do dev.kit.docs, o título, a descrição, as etiquetas (categoria, id e
identidade do fluxo) e o markdown renderizado sem HTML cru (`componentes/Markdown.tsx`): o link para outro tópico abre na aba,
http(s) abre em outra aba, e o resto fica só texto.

Testes: `DocumentacaoApiTests` (401/200/404 e a política das rotas), `DocumentacaoEmbutidaTests`, `RegrasDaDocumentacaoTests`,
`web/src/paginas/Documentacao.test.tsx` e o e2e `web/e2e/documentacao.spec.ts`.
