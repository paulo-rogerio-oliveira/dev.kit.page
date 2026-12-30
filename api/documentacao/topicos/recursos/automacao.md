# Automação

Tópico `automacao` · categoria recurso.

## O que é

São duas formas de uma task do agente rodar sozinha:

- **Agendamento:** dispara pelo relógio (uma vez, diário, semanal, mensal, a cada N minutos ou horas, ou cron). Quem executa é o serviço Windows **GitKit.Scheduler**.
- **Gatilho:** dispara por um evento do dev.kit: push, concluir, revisar, resposta do agente, objetivo cumprido, aprovação, comentário do revisor na PR, falha de CI ou comando em comentário de work item (`/devkit executar`, `#dk`, `#dkfluxo`).

Os avaliadores e fechamentos dos fluxos também são gatilhos: o "ao enviar" é o push, o "ao cumprir o objetivo" é o objetivo cumprido, e o "ao aprovar" é a aprovação.

## Onde fica

A ação **Automação** da janela principal abre a janela **Automação — gatilhos e agendamentos**. No projeto new-direction, ela fica em linha ao lado de **+ Novo projeto**; antes era o card Automação, com o link Abrir. A janela tem:

- **Novo gatilho** e **Novo agendamento**, e "Ver grafo", que abre a Orquestração.
- A tabela **Gatilhos** (Gatilho, Evento, Últimos resultados), com Editar, pausar/ativar e Excluir. A nota diz: "Disparam com o dev.kit aberto."
- A tabela **Agendamentos** (Agendamento, Recorrência, Próxima execução), com **Executar agora**, Editar, pausar/ativar, Excluir e o **Histórico de execuções**. A nota diz: "Disparados pelo serviço."

A janela da task tem a aba **Gatilhos**, com os gatilhos que observam aquela task e o "Rodar agora".

## Pelo devcli

- `devcli agendar --nome <nome> (--uma-vez "AAAA-MM-DD HH:MM" | --diario HH:MM | --semanal seg,qua --horario HH:MM | --mensal N --horario HH:MM | --a-cada-minutos N | --a-cada-horas N | --cron "<5 campos>") [--workitem] [--repo] [--plano] [--fluxo] [--pausado] --aplicar`.
- `devcli agendamentos [--id N] [--pausar | --ativar | --excluir | --executar] --aplicar`.
- `devcli gatilhos`: lista os gatilhos da task e as execuções, só leitura. `--executar <id|nome> --motivo "<o que mudou>" --aplicar` pede a reavaliação ("Rodar agora").
- `devcli comentarios-comandos [--varrer] [--diagnosticar]`: os comandos dos comentários dos work items.
- `devcli desfecho --status sucesso|falha --mensagem "<texto>"`: a task aberta por gatilho reporta como terminou.

Nesta revisão, gatilho só se cria pela tela (**Novo gatilho**). As skills `agendar-tarefa`, `gerenciar-agendamentos` e `reportar-desfecho` orientam o agente.

## Regras e limites

- `agendar`, `agendamentos` e `gatilhos` **simulam por padrão**. Sem `--aplicar`, nada é gravado nem disparado.
- O `gatilhos --executar --aplicar` põe o pedido na fila, e o dev.kit que conduz a task o executa na varredura de 30 s. O pedido é recusado com o gatilho pausado ou com uma execução do mesmo gatilho em curso. Nenhum gatilho aprova portão, apaga execução nem envia.
- O serviço agendador consulta o banco a cada 30 s (`scheduler.pollSeconds`):
  - a ocorrência com a execução anterior ainda rodando é pulada;
  - o teto de paralelismo (`scheduler.maxParallel`, padrão 1) adia a ocorrência sem perdê-la;
  - a máquina que estava desligada recupera a ocorrência perdida dentro de `scheduler.graceMinutes` (padrão 120).
- Os gatilhos de evento só disparam **com o dev.kit aberto**. O vigia dos comentários do work item roda no serviço e só fica ligado enquanto existe um gatilho ativo com esse evento. Ao ligar, ele não dispara o histórico.
- A task aberta por gatilho nasce com "considera gatilhos" desligado, para um gatilho não encadear outro nem a si mesmo.

## Fonte no código

`git.kit`: `AutomacaoWindow.xaml`, `BoardHomeView.xaml`, `AgentHook.cs` (`AgentHookEvent`), `GatilhosTool.cs`, `CliCommandCatalog.cs`, `DisparoPorComentario.cs`; `docs/arquitetura/agendamento.md`.
