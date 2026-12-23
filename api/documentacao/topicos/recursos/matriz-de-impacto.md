# Matriz de impacto

Tópico `matriz-de-impacto` · categoria recurso.

## O que é

A matriz diz, antes de implementar, **quem altera o quê** num projeto e como isso será provado. Ela se apoia no **mapa da aplicação**: os componentes, as layers (serviço, desktop, board, devcli, catálogo, docs…) e as relações entre os componentes. Sobre o mapa, cada projeto tem **matrizes versionadas**. Cada **célula** cruza um componente com uma layer e tem:

- o verbo: `alterar`, `preservar` ou `verificar`;
- aplicável, ou "não se aplica" com justificativa;
- os responsáveis (a task ou o item do projeto);
- as **obrigações** (`<célula>.N`), cada uma com texto, critério e evidência esperada.

Cada obrigação é **avaliada** separadamente, vinculada pelo host ao evento, ao avaliador, à revisão efetiva e à revisão da entrega. O **aceite** do desenvolvedor resolve a pendência da obrigação, conservando as evidências e os SHAs.

A matriz não dá nota, não dispara task e não concede envio nem integração.

## Onde fica

- **Plano do projeto → aba Impactos:** a matriz em desenho e em grade, com os modos Editar e Execução, a Paleta, "Salvar mapa e matriz", as revisões e "O que mudou na revisão". As legendas são: Sem decisão, Conferido, Aceito, A avaliar, Falta implementar e Parcial ou não atendido.
- **Mapa da aplicação:** Componentes da aplicação, Matriz do projeto e Histórico.
- **Janela da task → aba Impactos:** o **Desenho do recorte**, só leitura, com as células da task em destaque ("Sua célula", "Outra task", "Vizinho do recorte"). O desenho se edita em Impactos do projeto.

## Pelo devcli

`devcli matrix --aplicacao <app> --tipo mapa|matriz|registro|vinculo --id <id> [--versao N] [--json]`:

- **Leitura:** `--historico`, `--recorte <responsável>`, `--evento <ref>`, `--cobertura`, `--desenho`.
- **Desenho:** `--componente <id> [--papel layer] --nome --descricao --orientacao`; `--relacionar <origem> --destino <id>`; `--ligar <comp> --layer <layer> [--verbo] [--responsavel]`; `--nao-se-aplica <comp> --layer <layer> --motivo`.
- **Gesto composto:** `--mapa-e-matriz <arquivo>` grava mapa e matriz numa operação, com as duas revisões ou nenhuma.
- **Obrigações:** `--acrescentar-obrigacao <célula> --texto --criterio --evidencia`, `--editar-obrigacao <célula.N>`, `--desativar-obrigacao <célula.N> --motivo`.
- **Aceite:** `--aceitar <célula.N> --motivo`. De dentro de uma task, exige `--por-ordem-do-dev`.
- **Responsáveis:** `--atribuir <célula> --responsavel <id>`, `--transferir-validacao`.

A skill `operar-matrix` orienta o agente nessas operações.

## Regras e limites

- Simula por padrão. `--aplicar` grava depois da validação e exige a versão exata. Num conflito, releia o `--historico` e reaplique.
- As revisões são imutáveis. Desativar uma obrigação não a apaga nem renumera; editá-la torna obsoleto só o resultado dela.
- Célula ausente quer dizer "não analisada". Marcar `aplicavel=false` exige justificativa.
- Matriz incompleta **bloqueia o disparo** do [projeto](projetos-e-ondas.md).
- A avaliação exige a sessão do avaliador e o recorte persistido no evento: avaliação de outra task ou de recorte obsoleto é recusada.
- Impacto novo descoberto durante a execução é proposta explícita ao Orquestrador e não amplia o escopo sozinho.

## Fonte no código

`git.kit`: `CliCommandCatalogMatrix.cs`, `MatrixTool.cs`, `ProntidaoDaMatrix.cs`, `ImpactosDoProjetoView.xaml`, `DesenhoDaMatrixView.xaml`, `DesenhoDoRecorteView.xaml`, `MapaDaAplicacaoView.xaml`, `AgentWindow.xaml`.
