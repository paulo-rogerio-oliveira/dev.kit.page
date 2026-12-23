# implementar tela de projeto

Tópico `fluxo-implementar-tela-de-projeto` · categoria fluxo · identidade `basico:implementar-tela-de-projeto` · tipo Item de projeto.

## Propósito

Implementa a proposta de tela **já fixada no planejamento** do projeto, com avaliação de código, avaliação visual e recaptura, e integra o item no branch do projeto.

## Quando usar

Somente dentro de um [projeto](../recursos/projetos-e-ondas.md), nos itens que alteram tela e cuja proposta (projeto, tela, versão e hash) foi aprovada no planejamento. Não aparece no menu `/` do chat.

## Quem controla

O agente implementa, com autonomia, no branch do item. A proposta **não** é gerada, recapturada nem reavaliada na execução: usa-se a mesma referência do plano, e proposta ausente ou hash divergente é pendência, sem escolha automática de outra versão. A recaptura real é exclusiva do implementador.

## Como funciona

```text
task (a tela do item) ─entrega→ [screenshots]
  ao enviar             → Avaliador do código da tela de projeto ⟵ [avaliar testes] [avaliar reuso] [avaliar arquitetura]
  ao enviar             → Avaliador visual da tela de projeto
  ao cumprir o objetivo → Integração da tela de projeto (no branch do projeto)
```

O avaliador visual compara item a item a proposta com a recaptura do SHA enviado (cores, espaçamento, disposição, textos, temas, estados e interações). Divergência impede o aceite visual.

## O que fecha sozinho

A integração no branch do projeto, depois da nota mínima de cada avaliador, como no [implementar item de projeto](implementar-item-de-projeto.md). Sem PR do item. A PR única é do [Fechamento do projeto](fechamento-do-projeto.md).

## Fonte no código

`git.kit`: `FlowExamplesItemDeProjeto.cs` (`ImplementarTelaDeProjeto`), `FlowAgentCatalogItemDeProjeto.cs` (`ImplementacaoDaTelaDeProjeto`, `AvaliadorDaTelaDeProjeto`), `FlowAgentCatalogTela.cs` (`PropostaDoPlanejamento`, `ComparacaoVisual`).
