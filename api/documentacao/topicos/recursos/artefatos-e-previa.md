# Artefatos e prévia

Tópico `artefatos-e-previa` · categoria recurso.

## O que é

Toda task tem a pasta **`entrega/`** com o que ela entrega. É contra ela que os avaliadores e você conferem o trabalho:

- **`pedido.md`**: o pedido inicial, gravado uma vez pelo dev.kit, mais as mudanças de definição acrescentadas com data e hora;
- **`resumo.md`**: o que foi feito, item a item contra o pedido, escrito pelo agente;
- **`capturas/`**: as imagens das telas alteradas;
- os **logs** dos comandos que o dev.kit executa, agrupados por comando, com correlação e SHA;
- os **diffs** por repositório, gerados pelo host a cada envio, em `entrega/revisoes/<data-hora-id>/`. Na raiz, `diffs.md` e `diffs-revisao.json` apontam para a geração atual.

Numa task aberta por agente de fluxo (avaliador ou fechamento), a entrega da task dona é a origem, só para leitura. O que a etapa registra vai para a entrega dela mesma.

Os **artefatos de projeto** são outra coisa: o pacote .NET e a prévia web que o executor delegado gera a partir do SHA do projeto.

## Onde fica

- **Janela da task → aba Entrega:** Abrir pasta, Atualizar, "pedido.md — O que foi pedido", "resumo.md — O que foi entregue", Avaliar entrega, Artefatos, **Preview local** (Abrir no navegador e Parar) e Comparar no TortoiseGit.
- **Plano do projeto → aba Entregas:** o pacote do projeto, a configuração, Configurar destino, Renovar link, Abrir no navegador, o último pacote e os anteriores. O botão **Gerar pacote** fica no cabeçalho do plano.

## Pelo devcli

- `devcli entrega` (apelido `artefatos`) lista a entrega. Também aceita:
  - `--pedido "<mudança>"`, que acrescenta ao `pedido.md`;
  - `--resumo "<texto>"` ou `--resumo-arquivo <md>`;
  - `--log <arquivo>` e `--captura <imagem|pasta>`;
  - `--conferir`, que confere os diffs do SHA enviado;
  - `--gerar-diffs`, que regenera os diffs sem commit, push ou fetch.
- `devcli sessao --alvo <sessão> --acao abrir-preview-entrega --valor "<alvo>" --aplicar` abre a prévia da entrega.
- `devcli projeto --projeto <slug> --artefato [--formato pacote|preview] [--sha] --aplicar` pede o artefato do projeto.

## Prévia

- **Prévia da entrega:** detecta, na pasta da task, um `package.json` com script `start` ou `dev` (vite, angular, next, react) ou uma DLL ASP.NET Core compilada, e a roda em `127.0.0.1`.
- **Prévia de artefato do projeto:** nunca em produção. Os slots `production` e `default` não são usados, e a prévia não faz login, instalação nem cria recurso. Sem destino completo no Static Web Apps, fica **local** (`local-pronto`), servida pelo app em `127.0.0.1` só com GET e HEAD, e o endereço local nunca é publicado.
- Estados do artefato: enfileirando, enfileirado, gerando, local-pronto, envio-pendente, registro-pendente, publicado e falhou.

## Regras e limites

- O `devcli entrega` grava direto, sem simulação e sem `--aplicar`.
- O `--conferir` só lê. Ele sai com 1 se faltar diff ou houver SHA, base ou arquivo divergente.
- Evidência ausente se recupera com o devcli (`--gerar-diffs`, `--log`, `--captura`), **sem commit vazio**.
- O avaliador e a aprovação humana exigem os diffs atuais. Conferir não dá nota.
- A pasta `entrega/` nunca entra em commit.

## Fonte no código

`git.kit`: `EntregaTool.cs`, `FlowDelivery.cs`, `PreviewWebDaEntrega.cs`, `CliCommandCatalogProjeto.cs` (`--artefato`), `AgentDeliveryView.xaml`, `ArtefatosDoProjetoView.xaml`; `docs/artefatos-preview.md`, `docs/entrega-por-revisao.md`.
