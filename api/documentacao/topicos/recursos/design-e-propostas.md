# Design e propostas

Tópico `design-e-propostas` · categoria recurso.

## O que é

Cada repositório tem um **projeto de design**, guardado fora dos clones; URLs https, ssh e com `.git` apontam para o mesmo projeto. Cada tela tem **versões**:

- **capturas** reais, de uma aplicação web (URL) ou de um executável desktop (janela);
- **propostas** visuais, em HTML/CSS renderizado pelo navegador ou PNG.

Branch e commit são atributos da versão. O original nunca é sobrescrito: uma proposta é sempre uma versão nova ligada à base. A proposta é imagem e permanece identificada como **não implementada**.

A pasta local funciona como cache do design do dev.kit.page. A versão gravada entra numa fila e sobe à API; sem conexão, fica pendente.

## Onde fica

- No Board, o painel **Design**, acima do chat do Orquestrador, mostra os cards das telas, o "+" (projeto novo ou tela nova), o filtro e a seleção. "Anexar ao chat (N)" leva as telas selecionadas para a conversa.
- No modal de versões, você vê uma versão, duas lado a lado ou sobrepostas. Ali também ficam "Usar vN no chat" e **Encaminhar para implementação**, que abre a task pelo fluxo [design](../fluxos/design.md) com a proposta e a base anexadas.
- No projeto, a aba **Propostas visuais** e "Ver proposta fixada" no item.
- A versão gravada de dentro de uma task aparece como miniatura no chat dela.

## Pelo devcli

`devcli design`:

- `--listar [--projeto <id> | --repo <url>]`;
- `--capturar --url <http(s)>`, ou `--exe <caminho> [--janela <título>]`, com `--tela`, `--estado`, `--tema light|dark` e `--branch`;
- `--proposta --html <arquivo>` ou `--arquivo <png>`, com `--base N` (obrigatória em tela existente) e `--tela`;
- `--links --repo --branch`, que monta o bloco markdown com os links para a PR;
- `--enviar`, `--sincronizar`, e o acesso com `--conceder <usuario> --papel leitor|editor` e `--remover`.

Sem `--aplicar`, o comando simula. As skills `capturar-telas` e `editar-tela` orientam o agente na captura e na proposta.

Para fixar uma proposta num item de projeto, use `devcli projeto --item N --design <json>` com projeto, tela, versão e hash. A alteração exige nova aprovação do plano.

## Aprovação

O `devcli design` **não aprova** proposta. A aprovação é o portão humano do fluxo [design](../fluxos/design.md) ("ao aprovar"). No fluxo [Tela](../fluxos/tela.md), quem abre a implementação é a nota mínima do avaliador. Em projeto, a proposta é aprovada no planejamento e fixada no item.

## Regras e limites

- A captura é feita pela janela ou pela URL, nunca da tela inteira, e com dados temporários de demonstração, nunca de produção.
- A recaptura da tela implementada é exclusiva do implementador. Os avaliadores comparam a proposta com a implementação e devolvem lacunas.
- O PNG do design não vai para o Git: a PR leva os links.
- No envio ao site, um 409 é conflito, um 400 é dado inválido, um 413 é o teto do usuário (500 versões ou 2 GB enviados por ele; apagar uma versão sua abre a vaga), e um 403 (sem papel) deixa a versão pendente.

## Fonte no código

`git.kit`: `CliCommandCatalogDesign.cs`, `DesignTool.cs`, `ProjetoToolDesign.cs`, `SincroniaDoDesign.cs`, `DesignView.xaml`, `DesignVersoesWindow.xaml`, `BoardOrquestradorView.xaml`; `docs/arquitetura/design.md`.
