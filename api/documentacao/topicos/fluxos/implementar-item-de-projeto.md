# implementar item de projeto

Tópico `fluxo-implementar-item-de-projeto` · categoria fluxo · identidade `basico:implementar-item-de-projeto` · tipo Item de projeto.

## Propósito

Implementa, avalia e integra **um item** de um projeto no branch do projeto. O CI final e a PR são da finalização única do projeto.

## Quando usar

Somente dentro de um [projeto](../recursos/projetos-e-ondas.md): é o fluxo padrão dos itens sem tela. Ele não aparece no menu `/` do chat. Quem o escolhe é o plano do projeto, item a item.

## Quem controla

O agente, com autonomia na implementação, no branch do **item** preparado pelo dev.kit (`feature/<...>/projeto-<slug>-item-<n>`). A integração é do **host**, pela etapa declarada e com o snapshot persistido.

## Como funciona

```text
task (o item, no branch do item) ─entrega→ [screenshots]
  ao enviar             → Avaliador do item de projeto ⟵ [avaliar testes] [avaliar reuso] [avaliar arquitetura]
  ao cumprir o objetivo → Integração do item de projeto ⟵ [validação e integração]
```

1. O implementador faz o item como o pedido do item e o do projeto descrevem. Compila e testa o menor escopo, mais as catracas do repositório, sem rodar a regressão. Registra o resumo item a item, as evidências e o aceite com os consumidores. Envia **só o branch do item**.
2. O avaliador independente dá a nota. A mínima é 90, com até 10 rodadas.
3. Com o objetivo cumprido, a **Integração do item** valida o SHA reconciliado com o branch do projeto, confere conflitos preservando os dois lados e integra no branch do projeto. Só o Git confirma a integração. Conflito, defeito ou falha mantém o item aberto, com diagnóstico e dono.

## O que fecha sozinho

A integração do item no branch do projeto, depois da nota mínima. **Não** abre PR do item, não espera o CI do conjunto e não fecha o projeto. A regressão completa, o CI do SHA final e a PR única ficam com o [Fechamento do projeto](fechamento-do-projeto.md).

## Limites

- Não abre task nova. A regra do tipo Item de projeto exige avaliador no envio e integração no objetivo.
- Se a integração falhar, a task fica aberta, e o Aprovar com confirmação do snapshot é o contorno do desenvolvedor.

## Fonte no código

`git.kit`: `FlowExamplesItemDeProjeto.cs` (`ImplementarItemDeProjeto`), `FlowAgentCatalogItemDeProjeto.cs` (`ImplementacaoDoItemDeProjeto`, `FechamentoDoItemDeProjeto`), `TiposDosFluxos.ValidarDesenho`.
