# Dev

Tópico `fluxo-dev` · categoria fluxo · identidade `basico:dev` · tipo Entrega independente.

## Propósito

Você conduz a task: cada comando bloqueado passa por você, o envio é avaliado e o fechamento espera a sua aprovação. É o caminho do antigo "Executar com o agente" do Board, agora iniciado pelo chat.

## Quando usar

- Mudanças em que você quer acompanhar e decidir cada passo do agente.
- Trabalho sensível, ou num repositório que você ainda não liberou para a autonomia.
- Quando a entrega precisa de nota, mas o fechamento (a PR) só deve acontecer depois que você conferir.

## Quem controla

**O desenvolvedor.** O fluxo tem a marca `conduzidoPeloDev` e mantém as restrições de quando a task era iniciada pela tela:

- a task **não** recebe as Rules de autonomia;
- o agente abre **sem** as permissões liberadas;
- o comando negado vai a você pelo pedido de execução e espera a sua decisão, como na task sem fluxo;
- a decisão que só você tem vira pergunta no fim da resposta do agente.

## Como funciona

```text
task (conduzida pelo dev, sem autonomia) ─entrega→ [screenshots]
  ao enviar  → Avaliador do Dev      ⟵ [avaliar testes] [avaliar reuso] [avaliar arquitetura]
  ao aprovar → Fechamento do Dev     ⟵ validação e integração, finalização e CI, fechamento da entrega
```

1. O agente implementa, compila e testa o menor escopo afetado. Depois registra o resumo item a item e as evidências na entrega e envia só o branch da task pela skill `commitar-e-enviar`.
2. O envio dispara o **Avaliador do Dev**. Ele confere o envio contra o work item (quando houver) e a orientação (o `pedido.md`), com a evidência de cada item, e dá a nota de 0 a 100. A nota mínima é 90, com até 10 rodadas. A nota orienta você, mas não fecha nada.
3. Quando você **aprova** a entrega, o **Fechamento do Dev** segue o roteiro da Rule *fechamento da entrega*: regressão, conflitos, pipelines e a PR. Comenta no work item só se houver um vinculado.

## O que fecha sozinho

Nada antes da sua aprovação. O fechamento dispara no evento "ao aprovar", **nunca** no objetivo cumprido. Enquanto você não aprova, o agente não abre PR, não declara aprovação e não integra em outro branch.

## Como iniciar

- No chat: menu `/` → **Dev** ("você conduz: cada comando passa por você").
- No devcli: `devcli processo-iniciar --fluxo Dev --plano "<orientação>"` ou `--workitem <id>`. O work item é opcional, como no Board.

## Limites

- Tem as mesmas restrições da task sem fluxo. O avaliador não substitui a sua aprovação.
- Um fluxo seu chamado "Dev" não herda o tipo do básico: o tipo vem da identidade `basico:dev`, e não do título.

## Fonte no código

`git.kit`: `FlowExamplesDev.cs` (`FlowExamples.Dev`), `FlowAgentCatalogDev.cs` (`ExecucaoDoDev`, `AvaliadorDoDev`, `FechamentoDoDev`), `ExecutionFlow.ConduzidoPeloDev`, `JobPermissoes`, `CatalogoDosFluxosBasicos.Todos`.
