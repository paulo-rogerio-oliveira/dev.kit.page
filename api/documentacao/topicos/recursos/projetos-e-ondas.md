# Projetos e ondas

Tópico `projetos-e-ondas` · categoria recurso.

## O que é

Um **projeto** é um trabalho grande que o Orquestrador quebra em **itens** e **ondas**, num branch próprio. Cada item tem título, descrição, repositórios, componentes, dependências, fluxo e agente. As ondas saem das dependências: a ordem é topológica, dois itens que tocam o mesmo componente nunca ficam na mesma onda, e um ciclo é recusado já na simulação.

Aprovado e disparado, o projeto abre as ondas sozinho (com autonomia), em paralelo até o limite do projeto: o padrão é 3, de 1 a 8. Sem autonomia (`--manual`), cada onda espera um novo Disparar.

## Para começar

Você informa o **nome**, os **repositórios** e **um modelo**. O resto o dev.kit resolve.

- **O modelo é uma escolha só**, a do projeto. Vale para os itens, para o encerramento e para as etapas sem modelo próprio. Trocar o do projeto troca o dos itens que ainda não começaram. Dar um modelo próprio a um item ou ao encerramento é exceção.
- **O CI é descoberto sozinho.** O dev.kit lê os workflows de cada repositório no GitHub e decide o que cobrar ao encerrar. Não há nada a confirmar nem a configurar.
- **Projeto sem modelo** não aprova nem dispara. O aviso traz um passo e um comando, os mesmos na tela, no devcli e no site.

## O CI de cada repositório

Vale o primeiro que existir:

| Ordem | Origem | O que é |
|---|---|---|
| 1 | Arquivo do repositório | o `.devkit/ci-final.json` |
| 2 | Ajustado | a exceção que a equipe gravou |
| 3 | Automático | os workflows ativos que rodam em push ou em pull request para o destino, menos os que só publicam, só rodam por agenda ou só à mão |
| 4 | Sem CI | não há nenhum: a suíte inteira roda na máquina |

"Ainda sem leitura" quer dizer que o GitHub não respondeu: o dev.kit tenta de novo. Não é o mesmo que "Sem CI".

O `.devkit/ci-final.json` é **opcional**: serve para quem quer o CI versionado junto do código. O repositório que o tem não aceita ajuste.

**O workflow mudou no meio do projeto?** Não há nada a fazer. Vale o CI atual, a suíte inteira roda na máquina, e o que mudou aparece no histórico, na conversa e na PR.

**Exceções.** Em **Configurações › Repositórios**, o botão Ajustar oferece Automático, Escolher e Sem CI. Pelo devcli, sem `--aplicar` só simula:

- `devcli repositorios --url <url> --ci`: mostra o CI, a origem e a hora da leitura.
- `devcli repositorios --url <url> --workflow <nome> --aplicar`: cobra só esse workflow (repita a opção para mais de um).
- `devcli repositorios --url <url> --sem-ci --aplicar`: não cobra CI.
- `devcli repositorios --url <url> --automatico --aplicar`: desfaz o ajuste.

## Branches e integração

- **Branch do projeto:** o padrão é `feature/<equipe>/projeto-<slug>`. `--branch` usa um branch existente, e `--base-branch` fixa de onde ele deriva. A base é congelada por SHA na criação, e o branch existente nunca sofre rebase, reset nem force.
- **Branch do item:** `<branch do projeto>-item-<n>`. O push direto no branch do projeto é recusado.
- **Integração do item:** feita pelo **host**, pela etapa do fluxo ou pelo Aprovar explícito, que é o contorno do desenvolvedor. O host confere o snapshot (repositório, origem, SHA enviado, destino e base) e integra sem force. Concluir um item de projeto sem integração registrada é recusado.
- Task concluída, PR mergeada e item integrado são fatos distintos: nenhum implica o outro.

## Finalização única

O projeto novo nasce na política `finalizacao-unica` quando o fluxo [Fechamento do projeto](../fluxos/fechamento-do-projeto.md) está instalado e o projeto tem modelo. Sem isso, fica no `legado`, e a saída diz por quê. O encerramento usa o modelo do projeto. A finalização é **uma** execução, fora das ondas, com uma PR por repositório. Com autonomia, o host a abre sozinho quando a última onda integra. Sem autonomia, use `devcli projeto --finalizar`; repetir o comando recupera a mesma execução. A evidência completa é a regressão local completa ou o CI verde do mesmo SHA, com o job final que conta todas as suítes (a linha `ci-completo:` do log).

## Onde fica

- No painel **Com você**: o link "N projetos" e o botão **+ Novo projeto** abrem a janela **Projetos**.
- **Plano do projeto**: as abas **Plano**, **Ondas**, **Impactos**, **Propostas visuais**, **Entregas** e **Histórico**. No cabeçalho ficam "✓ Aprovar plano", Disparar, Pausar e Retomar, e o menu "Mais ▾" traz Acompanhar, Sincronizar, Atualizar base, Pedir outro plano, Cancelar, Concluir, Arquivar e Reabrir.
- A aba **Ondas** mostra o detalhe do item: Editar, Concluir manualmente, Cancelar item, Ver proposta fixada e Ver entrega.

## Pelo devcli

`devcli projeto` (apelido `projetos`):

- **Consulta:** `--listar`, `--resumos`, `--id <slug> --mostrar [--json]`, `--historico`.
- **Criação:** `--criar --nome <nome> --repo <url> --agente cli:modelo [--definicao <texto>] [--branch] [--base-branch] [--manual] [--paralelismo N] --aplicar`.
- **Modelo:** `--id <slug> --agente cli:modelo` troca o do projeto. Exceções: `--item N --agente cli:modelo` dá um próprio ao item, e `--item N --agente projeto` o devolve ao do projeto.
- **Plano:** `--plano <json>`, ou item a item com `--item novo|N --titulo --descricao --fluxo --onda --depende --componente`.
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
