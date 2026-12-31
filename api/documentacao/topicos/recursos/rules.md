# Rules

Tópico `rules` · categoria recurso.

## O que é

Uma **Rule** (no código, `TechPlan`) é um texto de regras, padrões e restrições do time que entra **no prompt** da task, junto do planejamento técnico. É diferente da skill, que é um procedimento acionado pelo agente. Uma Rule pode valer em geral ou estar presa a um repositório, a uma stack ou a um **produto**. Ela pode ter as marcas **Obrigatório**, **Somente com Workitem** e **É perfil do agente**.

## Onde fica

A aba **Rules** da janela principal.

- **Lista:** busca, **Nova Rule** e **Importar**, que pergunta antes de substituir uma Rule de mesma descrição. Mais ações: Exportar, Restaurar versão publicada e Excluir.
- **Detalhe:** Duplicar, Editar, a origem (catálogo básico, catálogo da empresa ou esta máquina), o repositório, o **produto** ("Sem produto · vale em todos os projetos" ou o nome), os fluxos que usam a Rule e o conteúdo.
- **Editar Rule:** Descrição, Stack (vazio = qualquer), Repositório (vazio = geral), **Produto** (combo editável com os produtos já usados e a contagem; digitar um nome cria um novo), as marcas e o texto.
- A Rule do catálogo básico não se altera: editá-la grava uma versão nova ao lado.

## Como uma Rule entra na task

1. **Disponibilidade:** a Rule é geral, ou o repositório dela casa com o da task. "Somente com Workitem" exige work item.
2. **Obrigatório:** a Rule já vem marcada. Você pode desmarcá-la, e a recusa fica registrada.
3. **Stack** (`vb6`, `dotnet`, `angular`): a stack é detectada nos arquivos do clone (`.vbp`, `.csproj`, `angular.json`) ou declarada em `.devkit-stack`. A Rule entra depois do clone.
4. **Perfil do agente:** a Rule vira o combo "Perfil do agente", com um perfil por task. Ela pode restringir, mas nunca afrouxa as regras fixas.
5. **Impacto** (`--tipo impacto`): é a Rule do negócio do cliente. Não vai ao catálogo básico, ao pacote nem à exportação de fluxo.

## Regra de produto

O campo **Produto** marca a Rule como **regra de produto**. **Vazio quer dizer Rule comum.** O nome é comparado sem diferença de caixa, e a grafia já gravada prevalece ("uau" vira "UAU"). O campo segue a mesma lista branca do site: até 80 caracteres, com letras, números, espaço e `. - — – _ / & + ( ) , : '`.

A execução dos itens de um projeto passa a receber as Rules dos **produtos do projeto** com o item 10 do projeto new-direction. Projeto sem produto se comporta como hoje. Nesta revisão do código, o projeto ainda não tem produtos, e a Rule de produto entra na task pelos mesmos critérios da Rule comum (repositório, stack e marcas).

## Pelo devcli

`devcli planos` (apelidos `tech-plans` e `techplans`):

- **Consulta:** `--id N`, `--repo <repo>`, `--tipo impacto`, `--produto <nome>` (`--produto ""` lista só as comuns) e `--produtos`, que lista os produtos usados com a contagem.
- **Escrita:** `--criar` ou `--editar --id N`, com `--titulo`, `--conteudo` ou `--arquivo`, `--stack`, `--repositorio`, `--produto`, `--obrigatorio s|n`, `--so-com-workitem s|n` e `--instrucao-agente s|n`; e `--arquivar --id N`.
- Simula por padrão e grava com `--aplicar`.
- **Arquivar não apaga:** a Rule vai em JSON para `rules-arquivadas`, ao lado do banco, e volta com `devcli planos --criar --arquivo <json> --aplicar`.

A skill `consultar-tech-plans` orienta o agente.

## Fonte no código

`git.kit`: `TechPlan.cs` (`Produto`), `ProdutosDasRules.cs`, `TechPlanFilter.cs`, `TechPlanJson.cs`, `TechPlansViewModelProduto.cs`, `TechPlansView.xaml`, `TechPlanEditorWindow.xaml`, `PlanosTool.cs`, `JobRulesDaStack.cs`.
