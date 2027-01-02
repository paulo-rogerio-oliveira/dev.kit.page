# Tarefa avaliada

Tópico `fluxo-tarefa-avaliada` · categoria fluxo · identidade `basico:tarefa-avulsa` · tipo Entrega independente.

## Propósito

Implementa a orientação, avalia o envio e fecha no objetivo. É uma entrega autônoma com avaliação independente: o agente trabalha sozinho, um avaliador dá a nota e, com a nota mínima, o fechamento segue sem você.

O fluxo se chamava **tarefa avulsa**. Só o nome mostrado mudou: a identidade continua `basico:tarefa-avulsa` (o arquivo `tarefa-avulsa.json`). Por isso as referências `ref:basico:tarefa-avulsa@…`, as execuções em curso e os projetos gravados continuam resolvendo, e a escolha pelo nome antigo ("tarefa avulsa") também resolve, pelo alias. A expressão "tarefa avulsa" segue valendo para outra coisa: a task **sem** work item no vínculo do Board.

## Quando usar

- Uma entrega completa (código, testes, evidências) que você não quer conduzir passo a passo, mas que precisa de nota antes da PR.
- Trabalho sem board ou sem planejamento prévio: a orientação da execução é a tarefa.
- É também o fluxo padrão do `#dkfluxo` no comentário do work item quando `fluxo=` não é informado.

Sem nota nem fechamento, use a [Tarefa simples](fluxo-simples.md). Para conduzir a task comando a comando, sem avaliador, use a [Tarefa conduzida](dev.md). Para uma tela, use a [Tela com aprovação](design.md) ou a [Tela avaliada](tela.md).

## Quem controla

O agente, com autonomia. A task recebe *autonomia na implementação*, *autonomia na execução* e *layout e envio da tarefa avulsa*; esta última mantém o título por ser Rule do catálogo, com chave própria. Quem decide se o trabalho está pronto é o avaliador, pela nota.

## Como funciona

```text
task ─entrega→ [logs] [diffs] [screenshots]
  ao enviar            → Avaliador da tarefa avaliada ⟵ [avaliar testes] [avaliar reuso] [avaliar arquitetura]
  ao cumprir o objetivo → Fechamento da tarefa avaliada
```

1. O agente implementa, compila, testa e faz o aceite com os consumidores. Depois envia o branch da task.
2. O avaliador confere o envio e dá a nota. A nota mínima é 90, com até 10 rodadas. O agente corrige e reenvia até alcançá-la.
3. Com a nota mínima de cada avaliador, dada depois da última alteração, o agente declara o objetivo cumprido e o fechamento dispara.

## O que fecha sozinho

O **fechamento**, ao cumprir o objetivo: segue a Rule *fechamento da entrega* (regressão, conflitos, pipelines e a PR do branch da task). Comenta no work item só quando há um vinculado. Se o branch for de item de projeto, a integração segue a etapa do projeto, sem PR do item.

## Como iniciar

- No chat do [Orquestrador](../recursos/orquestrador.md): menu `/` → **Tarefa avaliada** ("implementa, avalia a entrega e fecha").
- No devcli: `devcli processo-iniciar --fluxo "Tarefa avaliada" --plano "<orientação>"`. `--fluxo "tarefa avulsa"` ainda resolve.

## Limites

- Sem orientação e sem work item, a execução é recusada: a orientação é a tarefa.
- A autonomia não concede publicação, deploy nem merge.

## Fonte no código

`git.kit`: `FlowExamplesSeparados.cs` (`FlowExamples.TarefaAvaliada`), `FlowAgentCatalog.FechamentoDaTarefaAvaliada`, `CatalogoDosFluxosBasicos.TarefaAvaliadaNome` e `NomesAntigos`, `docs/fluxos-tipados-finalizacao.md`.
