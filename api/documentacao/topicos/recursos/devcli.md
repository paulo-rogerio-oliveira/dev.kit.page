# devcli

Tópico `devcli` · categoria recurso.

## O que é

O **devcli** é o braço de linha de comando do dev.kit: um console separado do app, que usa o **mesmo banco e as mesmas credenciais** do dev.kit. Quem chama nunca vê o token. Pelo devcli, o agente e você fazem as mesmas ações das telas: work items, horas, tasks, projetos, matriz, Rules, skills e design. Para o agente, o devcli está **no PATH e pré-aprovado**.

## Regras gerais

- **Simula por padrão.** Toda opção que grava é marcada como escrita no catálogo, e o `--aplicar` é o que grava. As exceções vistas são o `devcli entrega`, que grava direto, e o `config --diaria/--granularidade/--apropriacao`.
- `devcli --help` (ou `devcli` sem argumentos) mostra a ajuda; `devcli <comando> --help` mostra a de um comando.
- `devcli --contrato` publica o índice dos comandos em JSON (nome, descrição, apelidos e se escreve). `devcli <comando> --contrato` publica as opções. Nenhum dos dois precisa de banco nem de credencial.
- Quase todo comando aceita `--json`. As opções globais são `--db <caminho>` e `--saida-maxima <KB>` (padrão 60; 0 desliga).
- Saída diferente de 0 é recusa, e o stderr traz o motivo no formato `ERRO:`, com `Causa:` e `Ação:`, distinguindo 401, 403, rede, banco somente leitura e credencial protegida.
- O catálogo de comandos é a fonte única da ajuda, do contrato, do sandbox, do MCP e da validação das skills.

## Grupos de comandos

| Grupo | Comandos |
|---|---|
| Board e work items | `workitems`, `workitem`, `workitem-alterar`, `comentario`, `anexo`, `review`, `tfs`, `planejar`, `iterations`, `criar-userstory`, `criar-bug`, `criar-workitem`, `plano-tecnico`, `vincular` |
| [Horas](horas.md) | `horas`, `lancamentos`, `config`, `roi` |
| Tasks e fluxos | `processos`, `processo-iniciar`, `sessao`, `mensagem`, `desfecho`, `gatilhos`, `comentarios-comandos`, `fluxos`, `objetivo`, `arbitro`, `nota`, `avaliar`, `entrega`, `best-of` |
| [Automação](automacao.md) | `agendar`, `agendamentos` |
| Git e entrega | `cherry-pick`, `replicar-branch`, `integrar`, `release`, `repositorios`, `compilar`, `pipeline`, `github-actions`, `encoding`, `depurar` |
| [Projetos](projetos-e-ondas.md) e [matriz](matriz-de-impacto.md) | `projeto`, `matrix`, `impacto`, `paridade` |
| Conhecimento e catálogos | `planos` ([Rules](rules.md)), `skills`, `convencoes`, `contexto`, `catalogo-publicacao`, `design` |
| Ambiente e diagnóstico | `ambiente`, `modelos`, `segredos`, `telemetria`, `relatar`, `tool`, `mcp` |

`devcli paridade` mostra, para cada ação de tela, o comando equivalente. A consulta da documentação pelo devcli (`devcli docs`) chega com o item 7 do projeto new-direction e usa o índice desta documentação.

## Servidor MCP

`devcli mcp` sobe o devcli como servidor MCP por **stdio**, para Claude Code, VS Code (Copilot) e Cursor. `devcli mcp --listar` mostra as tools que seriam publicadas.

- Cada comando vira uma tool, com o esquema tirado do catálogo e sem regra reescrita.
- **Escrever exige o argumento `aplicar: true`**. Sem ele, a tool simula.
- Não são publicados `mcp`, `workitems`, `iterations` (o MCP oficial do Azure DevOps responde igual) e `segredos`.

A skill `servidor-mcp-devcli` orienta a configuração.

## Fonte no código

`git.kit`: `CliCommandCatalog*.cs`, `CliContract.cs`, `GitKit.Cli/Program.cs`, `AjudaDoDevcli.cs`, `Mcp/DevCliMcpServer.cs`, `ConfigTool.cs`; `docs/arquitetura/devcli.md`.
