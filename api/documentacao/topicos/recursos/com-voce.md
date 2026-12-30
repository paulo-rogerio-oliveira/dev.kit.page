# Com você

Tópico `com-voce` · categoria recurso.

## O que é

O **Com você** é o painel à direita da aba **Board** da janela principal; antes se chamava "Executando". Ele mostra um card por US ou task do agente, de **todas as instâncias** do dev.kit e de qualquer origem: app, devcli, agendador ou comentário do work item. Os cards vêm ordenados pela urgência: com problema, decidir, aprovar, rodando, informando, na fila e concluídas.

## O que tem

- **Cabeçalho:** o período (Hoje, Ontem, Semana, Mês, pela última atividade), a lupa da pesquisa e o total de processos. Na vista Por projeto, o total dá lugar ao link "N projetos", que abre a janela Projetos.
- **Pesquisa:** filtra pelo título (inclusive o `#N`), pela pasta da task e pelo agente. Na vista por projeto, também pelo nome ou pelo branch do projeto. O **✕** limpa.
- **Fileira de chips:** **Por projeto**, **+ Novo projeto** e os contadores clicáveis ("N com problema", "N decidir", "N aprovar", "N rodando"). Cada contador filtra o painel e, clicado de novo, desfaz o filtro.
- **Vista Por projeto** (o padrão): grupos por projeto e pela semana, com branch, andamento por onda, CI do branch, PR e os itens. A seção **FORA DE PROJETO** fica embaixo. As ações do grupo são Ver itens, ↗ Acompanhar, Gerar pacote, Aprovar plano, Pausar, Retomar, Concluir, Cancelar, Arquivar e Reabrir.
- **Card:** traz os chips da etapa, do problema (sem atividade há mais de 1 h, limite de uso, falha), da origem, de outra instância e de "Orquestrador tentando". As ações seguem a etapa: Iniciar, Cancelar, Retomar, Encerrar, Aprovar, Devolver, Resolver, Responder, Ver PR e Arquivar. Expandido, o card mostra as sessões, a linha do tempo e a entrega (pedido, commits com Comparar, logs).
- **Lote:** com cards marcados, aparece "Aprovar N selecionado(s)", que aprova um por vez, com confirmação.
- **Retração:** o botão « / » (atalho **Ctrl+Shift+B**) reduz o painel a um trilho, com as pendências e um ícone por projeto. Com a janela abaixo de 1440 px, o painel abre retraído.

No projeto new-direction, a janela principal passa a ter as ações **Cherry-pick**, **Automação** e **Horas** em linha, ao lado de **+ Novo projeto**, no painel dos projetos (veja [Cherry-pick](cherry-pick.md), [Automação](automacao.md) e [Horas](horas.md)).

## Regras e limites

- A pesquisa, os contadores e o Por projeto filtram o **mesmo conjunto**. O estado vazio aparece só quando não há nem grupos nem cards na tela, nunca por cima deles. Com a pesquisa ativa, ele oferece **Limpar a pesquisa** e **Desligar Por projeto**.
- Só a instância que conduz a sessão age direto. Na sessão de outra instância, a ação vira "Pedir", pela ponte do Orquestrador.
- Só a pergunta que o Orquestrador escalou vira "Decidir". A que ele ainda está tentando resolver conta como rodando.
- **Aprovar** pede confirmação e diz quantas PRs, para qual branch, com qual revisor e quais itens fecham. Cancelar e Encerrar também pedem confirmação.
- **Arquivar** tira a US concluída do painel e dos Processos. Ela continua consultável e volta com `devcli sessao --reabrir`.

## Pelo devcli

- `devcli processos [--encerrados] [--workitem N] [--projeto <slug>] [--id <sessão>] [--json]`: o mesmo conjunto do painel.
- `devcli sessao --alvo <sessão> [--encerrar | --reabrir | --acao aprovar-etapa] --aplicar`: as ações do card.

## Fonte no código

`git.kit`: `BoardExecutandoView.xaml`, `BoardExecutandoProjetos.xaml`, `ExecutandoViewModel*.cs`, `PainelExecutando.cs`, `PainelExecutandoProjetos.cs` (`AgruparPorProjeto`), `PainelExecutandoPesquisa.cs`.
