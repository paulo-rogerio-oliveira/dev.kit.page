# Projetos e ondas

Tópico `projetos-e-ondas` · categoria recurso.

## O que é

Um **projeto** é um trabalho grande que o Orquestrador quebra em **itens** e **ondas**, num branch próprio. Cada item tem título, descrição, repositórios, componentes, dependências, fluxo e agente. As ondas saem das dependências: a ordem é topológica, dois itens que tocam o mesmo componente nunca ficam na mesma onda, e um ciclo é recusado já na simulação.

Aprovado e disparado, o projeto abre as ondas sozinho (com autonomia), em paralelo até o limite do projeto: o padrão é 3, de 1 a 8. Sem autonomia (`--manual`), cada onda espera um novo Disparar.

## Branches e integração

- **Branch do projeto:** o padrão é `feature/<equipe>/projeto-<slug>`. `--branch` usa um branch existente, e `--base-branch` fixa de onde ele deriva. A base é congelada por SHA na criação, e o branch existente nunca sofre rebase, reset nem force.
- **Branch do item:** `<branch do projeto>-item-<n>`. O push direto no branch do projeto é recusado.
- **Integração do item:** feita pelo **host**, pela etapa do fluxo ou pelo Aprovar explícito, que é o contorno do desenvolvedor. O host confere o snapshot (repositório, origem, SHA enviado, destino e base) e integra sem force. Concluir um item de projeto sem integração registrada é recusado.
- Task concluída, PR mergeada e item integrado são fatos distintos: nenhum implica o outro.

## Finalização única

O projeto novo nasce na política `finalizacao-unica` quando o fluxo [Fechamento do projeto](../fluxos/fechamento-do-projeto.md) está instalado e o projeto tem agente. Sem isso, fica no `legado`, e a saída diz por quê. A finalização é **uma** execução, fora das ondas, com uma PR por repositório. Com autonomia, o host a abre sozinho quando a última onda integra. Sem autonomia, use `devcli projeto --finalizar`; repetir o comando recupera a mesma execução. A evidência completa é a regressão local completa ou o CI verde do mesmo SHA.

## Onde fica

- No painel **Com você**: o link "N projetos" e o botão **+ Novo projeto** abrem a janela **Projetos**.
- **Plano do projeto**: as abas **Plano**, **Ondas**, **Impactos**, **Propostas visuais**, **Entregas** e **Histórico**. No cabeçalho ficam "✓ Aprovar plano", Disparar, Pausar e Retomar, e o menu "Mais ▾" traz Acompanhar, Sincronizar, Atualizar base, Pedir outro plano, Cancelar, Concluir, Arquivar e Reabrir.
- A aba **Ondas** mostra o detalhe do item: Editar, Concluir manualmente, Cancelar item, Ver proposta fixada e Ver entrega.

## Pelo devcli

`devcli projeto` (apelido `projetos`):

- **Consulta:** `--listar`, `--resumos`, `--id <slug> --mostrar [--json]`, `--historico`.
- **Criação:** `--criar --nome <nome> --repo <url> [--definicao <texto>] [--branch] [--base-branch] [--manual] [--paralelismo N] [--agente cli:modelo] --aplicar`.
- **Plano:** `--plano <json>`, ou item a item com `--item novo|N --titulo --descricao --fluxo --agente --onda --depende --componente`.
- **Ciclo:** `--aprovar` (não dispara), `--disparar [--item N | --onda N]`, `--pausar`, `--retomar`, `--cancelar --confirmar --motivo`, `--concluir`, `--arquivar`, `--reabrir`.
- **Fechamento:** `--finalizar`, `--fechar [--pasta]`, `--regressao`, `--politica legado|finalizacao-unica`.
- **Sincronia com o site:** `--enviar`, `--sincronizar`, `--baixar`.

A skill `projetos` orienta o Orquestrador a operar projetos pelo chat.

## Regras e limites

- Toda escrita simula sem `--aplicar`. `--confirmar` representa uma decisão real do dev, com a origem em `--motivo`; o `--aplicar` sozinho não a supre.
- **Aprovar e disparar são dois oks do dev.** O Orquestrador cria, propõe o plano e ajusta itens, mas não aprova nem dispara sem o ok no chat.
- O disparo exige a [matriz de impacto](matriz-de-impacto.md) definida. Projeto sem matriz, ou item sem célula ou sem responsável, bloqueia o disparo ("Disparo bloqueado · matriz de impacto incompleta").
- Fixar uma proposta de tela no item (`--item N --design <json>`) devolve o projeto a "aguardando aprovação".
- Nenhuma ação do ciclo de vida apaga branches, PRs, itens, sessões, entregas ou histórico. Arquivar oculta e pausa.
- Memória ou disco abaixo do limite seguram o disparo.

## Fonte no código

`git.kit`: `ProjetosDoDevKit.cs` (`ProjetoDoDevKit`, `ItemDoProjeto`), `PlanoEmOndas`, `ProntidaoDaMatrix.cs`, `IntegracaoDoItemPeloHost`, `ProjetosDoOrquestrador.cs`, `CliCommandCatalogProjeto.cs`, `PlanoDoProjetoView.xaml`, `JobOrquestradorProjetos.cs`; `docs/ciclo-de-vida-projetos.md`, `docs/reconciliacao-projetos.md`.
