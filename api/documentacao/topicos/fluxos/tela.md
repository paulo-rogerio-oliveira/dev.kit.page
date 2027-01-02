# Tela avaliada

Tópico `fluxo-tela` · categoria fluxo · identidade `basico:tela` · tipo Entrega independente.

## Propósito

Propõe a tela, avalia a proposta, implementa, avalia código e visual e abre a PR para a origem. Com a proposta na nota mínima, abre a implementação, que é dona da recaptura e passa por avaliação de código e avaliação visual. (antes **Tela**; só o nome mostrado mudou, e a identidade `basico:tela` continua a mesma)

## Quando usar

- Uma tela avulsa (fora de projeto) em que a avaliação da proposta pelo avaliador basta para implementar.
- Quando você quer a proposta e a implementação na mesma execução, sem parar para aprovar.

Se você quer **aprovar** a proposta antes do código, use a [Tela com aprovação](design.md). Em projeto, a proposta vem do planejamento: use [implementar tela de projeto](implementar-tela-de-projeto.md).

## Quem controla

O agente, com autonomia na implementação. O portão é a **nota** do avaliador da proposta, e não a aprovação humana. A recaptura é exclusiva do implementador. Os avaliadores comparam e devolvem lacunas, mas não recapturam.

## Como funciona

```text
task (roteiro: capturar-telas → editar-tela)
  ao responder          → Avaliador da proposta da tela
  ao cumprir o objetivo → Implementador da tela (TASK NOVA) ─entrega→ [logs] [diffs] [screenshots]
      ao enviar            → Avaliador do código da tela
      ao enviar            → Avaliador visual da tela
      ao cumprir o objetivo → Fechamento do item de tela
```

1. A task captura as telas reais e grava a proposta como versão nova.
2. Com a proposta na nota mínima, abre-se a task do **Implementador da tela**. Ela implementa todos os itens da proposta sem ampliar o escopo e recaptura pela skill `capturar-telas` cada tema e estado afetado, com o recurso funcionando. Proposta e recapturas entram na entrega (`devcli entrega --captura`).
3. O **avaliador visual** compara item a item a proposta, identificada por projeto, tela, versão e hash, com a recaptura do SHA enviado. Ele não aprova por aproximação.

## O que fecha sozinho

Tudo, a partir da nota: a implementação abre no objetivo da proposta, e o fechamento (PR do branch para a origem e pipelines, como na Tarefa avaliada) dispara no objetivo da implementação. Não há portão humano no caminho.

## Como iniciar

A execução abre pelo chat do Orquestrador ou pelo devcli; não existe mais a tela de iniciar ("Executar com o agente") nem a pré-execução da task.

- No chat do [Orquestrador](../recursos/orquestrador.md): menu `/` → **Tela avaliada** ("propõe a tela, avalia a proposta, implementa, avalia código e visual e abre a PR para a origem").
- No devcli: `devcli processo-iniciar --fluxo "Tela avaliada" --plano "<tela e mudanças>"`. Funciona com ou sem board: o work item é opcional.

## Fonte no código

`git.kit`: `FlowExamplesTela.cs` (`FlowExamples.Tela`), `FlowAgentCatalogTela.cs` (`ImplementadorDaTela`, `AvaliadorDaTela`, `ComparacaoVisual`).
