# Trabalhando com projetos

Um projeto junta várias entregas de um mesmo pedido: cada item tem o seu fluxo e o seu agente, e tudo chega ao destino numa finalização única.

## Do pedido ao plano

1. **Crie pelo Orquestrador:** "crie um projeto para ..." com o pedido como você o descreveria a um colega. Ele cria o projeto e começa o planejamento.
2. **Confira o plano em ondas:** os itens que podem andar juntos ficam na mesma onda; o que depende de outro vem na onda seguinte. Cada item traz o fluxo, o agente e os repositórios.
3. **Confira a matriz de impacto:** o que cada item altera ou só verifica (serviço, desktop, site, devcli), com o critério e a evidência esperada.
4. **Aprove as propostas visuais:** item que muda tela vem com a proposta fixada no plano. É ela que o implementador segue e o avaliador compara.
5. **Ajuste o que precisar:** peça para juntar, separar ou trocar o fluxo de um item antes de aprovar.

## Aprovar e disparar

- **Aprovar o plano é seu.** Com o ok, o Orquestrador dispara a primeira onda; as seguintes começam quando as de que dependem terminam.
- **Cada item trabalha no próprio branch**, nascido do branch do projeto, e é integrado nele quando passa nas avaliações.
- **Acompanhe pelo chat:** "como está o projeto X?" mostra a onda atual, o que está pronto e o que espera por você.

## A finalização

Com todos os itens integrados, a finalização confere a matriz, roda a validação completa uma única vez e prepara a Pull Request do projeto. Abrir a PR e fazer o merge no destino continuam seus.

## Para ir além

A referência completa está em [Projetos e ondas](../recursos/projetos-e-ondas.md), [Matriz de impacto](../recursos/matriz-de-impacto.md), [Design e propostas](../recursos/design-e-propostas.md) e no fluxo [Fechamento do projeto](../fluxos/fechamento-do-projeto.md).
