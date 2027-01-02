# Tarefa simples

Tópico `fluxo-simples` · categoria fluxo · identidade `basico:fluxo-simples` · tipo Simples.

## Propósito

Executa o pedido com autonomia, sem nota nem fechamento. Serve para tarefas autônomas rápidas: o agente faz o que foi pedido e entrega, sem etapa seguinte. (antes **Fluxo simples**; só o nome mostrado mudou, e a identidade `basico:fluxo-simples` continua a mesma)

## Quando usar

- Ajustes pequenos e de baixo risco: corrigir um texto, gerar um relatório, responder uma dúvida sobre o código, rodar uma consulta.
- Pedido que não precisa de avaliação independente nem de PR aberta pelo dev.kit.
- Quando você quer o resultado logo e vai conferir por conta própria.

Para uma entrega que precisa de nota e de fechamento, use a [Tarefa avaliada](tarefa-avaliada.md). Para conduzir a task comando a comando, use a [Tarefa conduzida](dev.md).

## Quem controla

O agente, com autonomia. A task recebe as Rules *autonomia na implementação*, *autonomia no planejamento*, *autonomia na execução* e *testes mínimos*, além da Rule de saída *screenshots*. Ele resolve as decisões reversíveis dentro do pedido e registra as relevantes na entrega.

## Como funciona

```text
task (executa o pedido com autonomia) ─entrega→ [screenshots]
```

O agente executa a orientação ou o work item. Quando o pedido envolve código, ele implementa, compila e testa o menor escopo afetado e então faz o commit e o push **somente do branch da task**, pela skill `commitar-e-enviar`, sem aprovação adicional. Sem alteração de código, ele entrega o resultado pedido, sem commit vazio.

## O que fecha sozinho

Nada além do envio do branch da task. O fluxo **não tem objetivo, avaliador, nota nem fechamento**: não abre PR, não integra em outro branch e não abre task nova. É o tipo Simples, e o host recusa um desenho desse tipo que tenha objetivo, avaliador, task nova ou fechamento.

## Como iniciar

A execução abre pelo chat do Orquestrador ou pelo devcli; não existe mais a tela de iniciar ("Executar com o agente") nem a pré-execução da task.

- No chat do [Orquestrador](../recursos/orquestrador.md): é o fluxo padrão. No menu `/` aparece primeiro, como **Tarefa simples**.
- No devcli: `devcli processo-iniciar --fluxo "Tarefa simples" --plano "<orientação>"`. O work item é opcional (`--workitem <id>`).

## Limites

- A autonomia não concede PR, merge, publicação nem integração.
- O que apaga ou não tem volta continua exigindo pedido explícito.
- Os comandos proibidos nunca rodam. Os tetos e a auditoria continuam valendo.

## Fonte no código

`git.kit`: `FlowExamplesSimples.cs` (`FlowExamples.Simples`), `FlowAgentCatalog.ExecucaoSimples`, `CatalogoDosFluxosBasicos.Todos`, `TiposDosFluxos.ValidarDesenho` (regra do tipo Simples).
