# Tarefa conduzida

Tópico `fluxo-dev` · categoria fluxo · identidade `basico:dev` · tipo Entrega independente.

## Propósito

Você conduz a task: cada comando bloqueado passa por você, e o commit ou o push só acontecem quando você pede no chat da task. Não há avaliador, fechamento nem Rule do fluxo: quem decide quando o trabalho está pronto, e o que vai para o branch, é você. (antes **Dev**; só o nome mostrado mudou, e a identidade `basico:dev` continua a mesma)

## Quando usar

- Mudanças em que você quer acompanhar e decidir cada passo do agente.
- Trabalho sensível, ou num repositório que você ainda não liberou para a autonomia.
- Quando você mesmo vai conferir o resultado e decidir o envio, sem nota de avaliador nem PR aberta pelo dev.kit.

Para uma entrega com nota e fechamento, use a [Tarefa avaliada](tarefa-avaliada.md). Para executar com autonomia, sem nota, use a [Tarefa simples](fluxo-simples.md).

## Quem controla

**O desenvolvedor.** O fluxo tem a marca `conduzidoPeloDev` e mantém as restrições da task sem fluxo:

- a task **não** recebe as Rules de autonomia, nem outra Rule do fluxo;
- o agente abre **sem** as permissões liberadas;
- o comando negado vai a você pelo pedido de execução e espera a sua decisão, como na task sem fluxo;
- a decisão que só você tem vira pergunta no fim da resposta do agente;
- o commit e o push acontecem só quando você os pede no chat da task.

## Como funciona

```text
task (conduzida pelo dev, sem autonomia)
```

1. O agente trabalha no pedido (a orientação ou o work item) e cada comando bloqueado passa por você.
2. Quando você pede no chat da task, ele faz o commit e o push do branch da task.
3. Não há etapa seguinte: nenhum avaliador é disparado pelo envio, e nenhum fechamento abre a PR.

## O que fecha sozinho

Nada. O fluxo **não tem avaliador nem fechamento**: o agente não abre PR, não declara aprovação, não integra em outro branch e não envia sem o seu pedido.

## Como iniciar

A execução abre pelo chat do Orquestrador ou pelo devcli; não existe mais a tela de iniciar ("Executar com o agente") nem a pré-execução da task.

- No chat do [Orquestrador](../recursos/orquestrador.md): menu `/` → **Tarefa conduzida** ("você conduz: cada comando passa por você, e commit ou push só quando você pedir").
- No devcli: `devcli processo-iniciar --fluxo "Tarefa conduzida" --plano "<orientação>"` ou `--workitem <id>`. O work item é opcional.

## Limites

- Tem as mesmas restrições da task sem fluxo. Sem avaliador, a conferência do resultado é sua.
- Um fluxo seu com o mesmo título não herda o tipo do básico: o tipo vem da identidade `basico:dev`, e não do título.

## Fonte no código

`git.kit`: `FlowExamplesDev.cs` (`FlowExamples.Dev`), `ExecutionFlow.ConduzidoPeloDev`, `JobPermissoes`, `CatalogoDosFluxosBasicos.Todos`.
