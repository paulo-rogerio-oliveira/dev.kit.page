# Cherry-pick

Tópico `cherry-pick` · categoria recurso.

## O que é

O Cherry-pick leva commits de um branch para outro numa **cópia temporária**, sem tocar o seu clone, e envia o resultado com push. Há dois modos:

- **replicar os commits marcados** num branch de destino, existente ou novo;
- **replicar um branch inteiro** num branch novo, com a PR ("Replicar e criar PR").

O trabalho roda em background e aparece na aba **Atividades**.

## Onde fica

A ação **Cherry-pick** da janela principal abre a janela **Cherry-pick — replicar commits**. No projeto new-direction, ela fica em linha ao lado de **+ Novo projeto**; antes ficava no card Começar. A janela tem:

- **Repositório:** a URL do GitHub ou uma pasta local. **Carregar branches** busca os branches por `gh` (URL) ou por `git` (pasta).
- **Origem e destino:** o branch de origem, com **Carregar commits**, e o branch de destino. Um destino que não existe é criado a partir de develop, quando o nome termina em "dev", ou de master/main.
- **Commits a replicar:** filtro por hash, autor ou mensagem, e os botões Marcar todos e Limpar.
- **Estratégia:** "Cherry-pick (replica o commit)" ou "Integração de diff (aplica as diferenças)".
- **Replicar selecionados:** aplica os commits na ordem cronológica.

## Pelo devcli

- `devcli cherry-pick --repo <url|pasta> --commits a1b2c3,d4e5f6 --destino <branch> [--modo cherry-pick|diff] [--aplicar] [--json]` (apelido `cherrypick`).
- `devcli replicar-branch --repo <url> --origem <branch> --destino <branch> [--novo-branch] [--titulo] [--revisores] [--aplicar]` (apelido `replicar`): replica os commits da origem num branch novo, envia e abre a PR.

As skills `cherry-pick` e `replicar-branch` orientam o agente: identificar os hashes, simular, mostrar e aplicar com os mesmos parâmetros.

## Regras e limites

- A simulação, sem `--aplicar`, **clona de verdade**: confere cada commit, lista o que seria aplicado e avisa quando o destino não existe. Depois descarta a cópia ("SIMULAÇÃO — nada foi aplicado nem enviado").
- **Conflito:** na tela, o processo pausa para você resolver no TortoiseGitMerge. No devcli, a aplicação é abortada, nada é enviado e os arquivos em conflito são listados. A skill `resolver-conflitos` cobre a resolução.
- **Push recusado:** a cópia com os commits aplicados é mantida, e o caminho dela vem na saída. Ela só é descartada depois de um push bem-sucedido.
- O primeiro commit do repositório, que não tem pai, não se replica. `--modo diff` só a seu pedido.
- A limpeza só alcança as pastas descartáveis do workspace, nunca um clone do agente.
- O fim do cherry-pick dispara os gatilhos do evento "concluir" (veja [Automação](automacao.md)).
- Não serve para enviar o trabalho da própria task: isso é a skill `commitar-e-enviar`.

## Fonte no código

`git.kit`: `CherryPickWindow.xaml`, `CherryPickView.xaml`, `BranchReplicationView.xaml`, `CherryPickTool.cs`, `CommitReplicationRunner.cs`, `CliCommandCatalog.cs`.
