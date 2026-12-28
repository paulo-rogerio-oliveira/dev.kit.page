# Escolhendo o fluxo da tarefa

O fluxo diz como a task anda: quem implementa, quem avalia e onde você entra. O Orquestrador propõe o fluxo pelo pedido; você pode pedir outro.

## Os fluxos do chat

| Fluxo | Use quando | O agente segue sozinho | Você conduz |
| --- | --- | --- | --- |
| Fluxo simples | Ajuste pequeno, consulta, script, uma pergunta ao código | Executa, testa e entrega direto, sem nota | Confere a entrega e decide o envio |
| Tarefa avaliada | Uma entrega completa, com código e testes | Implementa, envia e corrige até a nota mínima do avaliador | Aprova a entrega e o fechamento (a PR) |
| Tela | Mudança visual numa tela existente | Captura a tela, propõe, implementa e recaptura | Aprova a proposta antes da implementação |
| Design | Tela nova ou redesenho, ainda sem código | Gera as propostas visuais como versões | Escolhe e aprova a versão |
| Dev | Trabalho em conjunto, passo a passo | Faz o que você pede na conversa | Conduz cada etapa |

## Como escolher

- **Quer só o resultado e é pequeno?** Fluxo simples.
- **Vai para revisão e precisa de garantia?** Tarefa avaliada: a nota do avaliador é o portão antes do fechamento.
- **Muda o que a pessoa vê?** Tela (ou Design, se a tela ainda não existe): a proposta aprovada vira o gabarito, e a entrega traz a recaptura real ao lado dela.
- **Ainda está descobrindo o caminho?** Dev: você conduz, e o agente não avança sozinho.
- **São várias entregas encadeadas?** Peça um projeto (veja **Trabalhando com projetos**).

## O que vale em todos

- O agente faz o commit e o push **só do branch da task**.
- Abrir a Pull Request, fazer o merge, publicar e distribuir continuam seus.
- O que apaga ou não tem volta só acontece com pedido explícito.

## Para ir além

A referência de cada fluxo: [Fluxo simples](../fluxos/fluxo-simples.md), [Tarefa avaliada](../fluxos/tarefa-avaliada.md), [Tela](../fluxos/tela.md), [Design](../fluxos/design.md) e [Dev](../fluxos/dev.md).
