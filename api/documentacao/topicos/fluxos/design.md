# Tela com aprovação

Tópico `fluxo-design` · categoria fluxo · identidade `basico:design` · tipo Especializado (design).

## Propósito

Propõe a tela, espera a sua aprovação, implementa, avalia e abre a PR para a origem. Captura as telas reais, propõe a mudança visual como versão nova do projeto de design e só implementa depois que **você aprova** a proposta. (antes **design**; só o nome mostrado mudou, e a identidade `basico:design` continua a mesma)

## Quando usar

- Antes de mexer numa tela, quando você quer ver e aprovar a proposta (cores, espaçamento, disposição) antes de qualquer código.
- Para inventariar as telas de um repositório no projeto de design.
- Para propor uma tela nova.

Se a proposta não precisa da sua aprovação, e basta a nota do avaliador, use a [Tela avaliada](tela.md). Dentro de projeto, a proposta é fixada no planejamento, e o item usa [implementar tela de projeto](implementar-tela-de-projeto.md).

## Quem controla

O agente captura e propõe. **Você** decide: a aprovação da proposta é o portão do fluxo. Sem ela, nada é implementado, e a proposta é só imagem.

## Como funciona

```text
task (roteiro: capturar-telas → editar-tela)
  ao responder → Avaliador da proposta de design
  ao aprovar (o PORTÃO, seu) → Implementador da proposta (TASK NOVA) ─entrega→ [logs] [diffs] [screenshots]
      ao enviar            → Avaliador da implementação ⟵ [avaliar testes] [avaliar reuso] [avaliar arquitetura]
      ao enviar            → Avaliador das capturas
      ao cumprir o objetivo → Fechamento da proposta de design
```

1. **Capturar** (`capturar-telas`): pela janela ou pela URL, nunca a tela inteira, com banco ou dados temporários de demonstração e no branch da execução. As imagens são conferidas para não mostrar dado pessoal.
2. **Propor** (`editar-tela`): uma proposta por tela pedida, como versão nova ligada à base. Só o pedido muda, o original fica preservado, e cada PNG é conferido.
3. O **Avaliador da proposta** confere as capturas e as propostas e dá a nota.
4. Com a sua **aprovação**, abre-se uma task nova de implementação. Ela implementa, recaptura a tela e compara com a proposta. Os avaliadores de código e de capturas dão a nota, e o fechamento segue no objetivo.

## O que fecha sozinho

Depois da sua aprovação, a implementação, as avaliações e o fechamento seguem sozinhos. O fechamento reaproveita o da Tarefa avaliada: PR do branch para a origem e pipelines. Antes da aprovação, nada fecha.

## Como iniciar

A execução abre pelo chat do Orquestrador ou pelo devcli; não existe mais a tela de iniciar ("Executar com o agente") nem a pré-execução da task.

- No chat do [Orquestrador](../recursos/orquestrador.md): menu `/` → **Tela com aprovação** ("propõe a tela, espera a sua aprovação, implementa, avalia e abre a PR para a origem").
- No devcli: `devcli processo-iniciar --fluxo "Tela com aprovação" --plano "<repositório e telas>"`. O work item é opcional.

## Fonte no código

`git.kit`: `FlowExamplesDesign.cs` (`FlowExamples.Design`, `ObjetivoDoDesign`), `FlowAgentCatalog.AvaliadorDaProposta` e `ImplementadorDaProposta`. Veja também o tópico [Design e propostas](../recursos/design-e-propostas.md).
