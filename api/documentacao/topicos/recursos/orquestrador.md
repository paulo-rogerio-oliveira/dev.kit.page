# Orquestrador

Tópico `orquestrador` · categoria recurso.

## O que é

O Orquestrador é um **agente com um chat único e persistente**. Ele vê todas as tasks pelo banco, mantém uma linha do tempo e age como **procurador** do dev: tenta resolver as perguntas das tasks pela fila de mensagens e só leva a você o que não consegue resolver. Não confunda com a janela "Orquestração", o grafo, que só desenha.

O agente e o modelo ficam em `orquestrador.agente` e `orquestrador.modelo`; vazio é o agente padrão com o modelo mais barato. O Orquestrador só tem turno quando você escreve, quando chega um lote de eventos relevantes (a varredura é a cada 30 s) ou quando chega uma resposta pela ponte do site. A varredura determinística (ondas, board, fechamento, repasse de perguntas) roda mesmo com o agente pausado. A pausa e o limite de uso seguram só os turnos.

## Onde fica

No Board, o chat **Orquestrador** ("vê todos os processos e agentes · fala com você só o que é para você"), com os botões **Pode ir** e **Mudar a ordem**, o painel [Design](design-e-propostas.md) acima do chat e o painel [Com você](com-voce.md) ao lado.

## Como recebe pedidos

- Tudo o que você digita é um turno. Citar `@agente #N` repassa a mensagem à task.
- Os agentes falam com você por `devcli mensagem --para dev`. As perguntas das tasks chegam no formato fixo, e o painel transforma as opções em botões.
- Pelo menu `/` do chat você escolhe o fluxo: [Tarefa simples](../fluxos/fluxo-simples.md) (o padrão), [Tarefa conduzida](../fluxos/dev.md), [Tarefa avaliada](../fluxos/tarefa-avaliada.md), [Tela com aprovação](../fluxos/design.md) e [Tela avaliada](../fluxos/tela.md). Os fluxos de projeto são escolhidos pelo plano do [projeto](projetos-e-ondas.md).
- Pelo site, as mensagens chegam pela ponte, uma por vez. O que pede confirmação é **recusado**, e não perguntado.

## O que faz sozinho e o que pede você

- **Abre sozinho** só diante de um pedido **explícito** seu de trabalho no chat, com work item ("implemente a #N", "corrija o bug #N"). Um lote de eventos ou um agente pela fila nunca abre nada.
- **Nunca sozinho:** aprovar portão, enviar (commit/push), PR e merge. O irreversível vence: "implemente a #12 e faça o PR" não abre a task sozinho.
- **Pede confirmação** para cancelar, excluir, apagar, descartar ou interromper.
- Só uma *pergunta* ou um *impasse* pode ser resolvido sem você. Aprovação de push ou PR, comando bloqueado, login e conflito nunca são.
- Em projetos, aprovar e disparar são **dois oks** seus.
- O Orquestrador não altera código.

## Skills

- `montar-fluxo`: compõe a execução pela demanda (bug, pequeno, tela, risco alto) e abre por `devcli processo-iniciar --etapas`. Reaproveita o fluxo de mesma composição ou grava um SUGERIDO, que você promove ou descarta na aba Fluxos.
- `iniciar-processo`: abre uma task pelo `devcli processo-iniciar`, simulando antes.
- `projetos`: cria projetos, propõe o plano em ondas, ajusta itens e responde "como está o projeto X".
- A skill de documentação: quando você tem uma dúvida sobre o produto, o Orquestrador escolhe o tópico pelo **índice** desta documentação (`docs/topicos/indice.json`) e consulta o conteúdo na API com o **seu login**. Sem login, não há conteúdo.

## Pelo devcli

`devcli processo-iniciar` (apelidos `iniciar-processo` e `executar`) é, com o menu `/` do chat, o caminho para abrir uma execução: a antiga tela "Executar com agente" do Board e a pré-execução da task não existem mais. Ele grava um agendamento de uma vez e simula sem `--aplicar`. As opções principais são `--workitem`, `--plano`, `--repo`, `--fluxo <id|nome>`, `--etapas`, `--agente cli[:modelo]` e `--best-of`. `--fluxo` exige `--workitem`, exceto nos fluxos de item opcional (Tarefa simples, Tarefa conduzida, Tarefa avaliada, Tela com aprovação e Tela avaliada), que aceitam `--plano`; por exemplo, `devcli processo-iniciar --fluxo "Tarefa conduzida" --plano "<orientação>"`.

## Fonte no código

`git.kit`: `AutonomiaDoOrquestrador.cs`, `ProjetosDoOrquestrador.cs`, `JobOrquestrador.cs`, `JobOrquestradorAutonomia.cs`, `JobOrquestradorProjetos.cs`, `ProcessoIniciarTool.cs`, `BoardOrquestradorView.xaml`, `CatalogoDosFluxosBasicos.cs`; `docs/arquitetura/orquestracao.md`.
