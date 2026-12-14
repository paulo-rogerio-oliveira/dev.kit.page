# Matrix v1: modelo e operação

O projeto entrega dados, persistência, operações, distribuição automática pelo
host, editores desktop/Board e avaliação por obrigação. A ativação e recuperação
estão em [matrix-ativacao.md](matrix-ativacao.md), e os recibos e a negociação de
avaliação em [matrix-avaliacao.md](matrix-avaliacao.md). Uma edição da matriz nunca
concede aprovação de projeto, envio, PR, integração, merge ou publicação.

## Identidade e revisões

`DocumentoMatrix` identifica `aplicacao`, `tipo`, `id` e `projeto` (slug opcional).
A aplicação é uma identidade estável escolhida para um conjunto de repositórios;
não é o nome da equipe. O mapa tem `id == aplicacao`. Duas aplicações da mesma
equipe têm streams independentes. Cada matriz tem seu próprio id de demanda.

Há quatro streams, versionados separadamente:

- `mapa`: repositórios, componentes com orientação reutilizável, layers livres e
  relações direcionadas com origem/destino, layers, gatilho, motivo, propagação e
  verificação. Relações são dados da aplicação e não criam Rules.
- `matriz`: revisão fixa do mapa, componentes/layers configuráveis e células com
  ids estáveis, obrigação, aplicabilidade/justificativa, origem, responsáveis,
  critério e evidência esperada. Uma célula aplicável precisa de dono. O editor
  não aceita reciclar um id em outro cruzamento ou renomear o id de um cruzamento
  já existente. Vários responsáveis são explícitos, inclusive por item do projeto.
- `vinculo`: associa a identidade do responsável à sessão após o disparo. A matriz
  pode ser atribuída antes de existir sessão. O vínculo é conferido contra a sessão
  local e branch do item; remotamente, contra máquina do usuário e retrato persistido.
  Uma matriz avulsa recusa sessão de projeto/item nos dois canais. Na leitura local,
  isso inclui branches secundários, branches customizados e vínculo não confirmado.
- `registro`: implementação ou avaliação, célula, responsável, revisão da definição,
  resultado, justificativa, evidências e SHAs completos por repositório. Não altera
  definição nem atribui nota aos avaliadores do fluxo.

Toda gravação recebe `EdicaoMatrix { versaoEsperada, documento }`. Zero cria;
qualquer versão diferente da atual é conflito, inclusive entre processos. Autor
e horário vêm do executor, não do arquivo. As revisões são imutáveis. A edição
retorna células e responsáveis afetados, incluindo antigos e novos donos. O helper
`RegistroVigente` compara a definição avaliada com a atual: alteração em outra
célula conserva a avaliação anterior. Mudanças de eixos afetam apenas as células
que os utilizam; eixo sem células e reordenação preservam os resultados. Trocar a
referência de origem do mapa, mantendo obrigações/eixos efetivos, também preserva
as avaliações. O registro histórico continua guardado em todos os casos.

## matrix-v2: obrigação por linha e aceite

O contrato `matrix-v2` (`contrato: 2`) conserva tudo do v1 e acrescenta:

- `matriz.celulas[].obrigacoes[]`: as obrigações da célula, cada uma com `id` estável
  `<id da célula>.N`, `texto`, `origem`, `criterio`, `evidenciaEsperada` e, quando
  desativada, `desativacao { motivo, origem, em }`. A obrigação original da célula vira
  a `.1`; `justificativa`, `criterio` e `evidenciaEsperada` da célula passam a ser
  contexto. Ninguém apaga nem renumera obrigação: desativar exige motivo, origem e
  data, e uma célula aplicável sempre tem alguma obrigação ativa (desativar a última
  é recusado: desative a célula com justificativa).
- `registro.obrigacao`: o resultado é por obrigação; omitido (registro v1) vale para a
  `.1`. O aceite é o registro de `tipo: "aceite"` e `resultado: "aceito"`, com `motivo`,
  `autor` (o dev conectado) e `em`; parte do último resultado parcial ou não atendido
  vigente, conserva as evidências e os SHAs dele e fica no histórico. Parcial ou não
  atendido sem aceite continua pendência de cobertura.
- Editar, acrescentar ou desativar uma obrigação torna obsoleto só o resultado dela;
  mudança de atribuição da célula (aplicabilidade, verbo, responsáveis, eixos,
  cobertura, célula removida) derruba os de todas as obrigações da célula. O estado da
  célula é o pior estado das obrigações ativas, e a cobertura conta atendido ou aceito
  por obrigação aplicável.

Documento v1 é lido como v2 (uma obrigação por célula, a `.1`) e os registros antigos
valem para ela; a API guarda v2 sem migração de esquema. Documento novo nasce em v2.
Cliente sem `X-DevKit-Matrix-Obrigacoes: 1` recebe a projeção v1 (primeira obrigação
nos campos da célula, sem campo que não conheça) e, quando devolve o que leu sobre uma
definição v2, a API eleva o documento: os campos da célula e a `.1` são dele, e as
demais obrigações e as transferências ficam as da revisão anterior. O host só grava
v2 quando o heartbeat anuncia `matrix-v2`. Ordem de publicação e tabela de convivência
estão em [matrix-ativacao.md](matrix-ativacao.md).

No devcli (simulação por padrão; `--help` lista as opções), as obrigações pedem
`--versao` com a revisão atual da matriz:

```text
devcli matrix --aplicacao app --id demanda --acrescentar-obrigacao celula-1 --texto "..." --criterio "..." --evidencia "..." --versao 2
devcli matrix --aplicacao app --id demanda --editar-obrigacao celula-1.2 --texto "..." --versao 3
devcli matrix --aplicacao app --id demanda --desativar-obrigacao celula-1.2 --motivo "Fora do escopo" --versao 3
devcli matrix --aplicacao app --id demanda --aceitar celula-1.1 --motivo "Conferido no cenário"
devcli matrix --aplicacao app --id demanda --cobertura
```

O aceite é decisão do desenvolvedor, em nome do dev conectado; de dentro de uma task,
um agente só o registra com `--por-ordem-do-dev` e a ordem recebida. Na API, as
mesmas operações para o Board e os demais clientes, todas com `?aplicar=`:
`POST /api/matrix/{aplicacao}/matriz/{id}/obrigacoes`,
`PUT /api/matrix/{aplicacao}/matriz/{id}/obrigacoes/{obrigacao}`,
`POST /api/matrix/{aplicacao}/matriz/{id}/obrigacoes/{obrigacao}/desativacao` e
`POST /api/matrix/{aplicacao}/matriz/{id}/obrigacoes/{obrigacao}/aceite` (em nome do
login do token; um agente manda `ordemDoDev` com a ordem recebida).

## matrix-desenho-v1: componente cadastrável e desenho

O recurso `matrix-desenho-v1` (cabeçalho `X-DevKit-Matrix-Desenho: 1`) não muda o
contrato: continua `contrato: 2`, sem nada novo na raiz do documento. O eixo (componente
ou layer, em `mapa` e `matriz`) ganha o cadastro, com campos opcionais e anuláveis,
omitidos do JSON quando vazios:

- `descricao`; `autor { tipo: "agente" | "usuario", nome, em }` (quem cadastrou — o
  agente numa task de agente, o usuário no terminal; editar não troca o autor e qualquer
  um edita o que o agente criou); `papel` (`componente` ou `layer`, o da lista em que o
  eixo está — a layer também é um componente); `referenciaVisual { projeto, tela, versao }`
  (a tela do Design);
- `rotulo`, só no componente da matriz: a intenção do impacto ("recebe work item como
  recurso"). O mapa não tem rótulo.

O `id` é estável e não se renomeia. A comparação que torna resultados obsoletos olha só
`id`, `nome` e `orientacao` do eixo: cadastro, rótulo e posição não derrubam avaliações;
nome e orientação continuam derrubando as células do eixo.

As posições ficam no documento de desenho, um por aplicação e matriz, fora do mapa e
fora da revisão normativa da matriz, com versão esperada própria:
`DesenhoMatrix { aplicacao, matriz, cartoes: [{ componente, x, y }] }`, um cartão por
componente da revisão atual da matriz, posição finita. Rotas (só com o cabeçalho; sem
ele, `GET` responde 404 e `PUT` 400): `GET /api/matrix/{aplicacao}/matriz/{id}/desenho`
(histórico, vazio quando ainda não há desenho) e
`PUT /api/matrix/{aplicacao}/matriz/{id}/desenho?aplicar=` com
`EdicaoDoDesenhoMatrix { versaoEsperada, desenho }` (409 na versão vencida). Leitura
pelo ACL da matriz; gravar exige editor ou dono. A API guarda o desenho no mesmo
journal, com o tipo `desenho`, sem migração; a listagem `GET /api/matrix` só o mostra a
quem manda o cabeçalho, e a rota genérica não o serve.

Cliente sem o cabeçalho recebe os eixos sem o cadastro (só `id`, `nome` e `orientacao`)
e, ao gravar mapa ou matriz, o eixo que ele devolveu sem cadastro recebe o da revisão
anterior, pelo id e na mesma lista — como a elevação do v2 faz com as obrigações. O
host só grava cadastro e desenho quando o heartbeat anuncia `matrix-desenho-v1`; com a
API anterior recusa (409) sem enviar e sem gravar localmente.

No Board, a aba Impactos do projeto abre no Desenho (as visões Grade, Mapa da aplicação e
Histórico seguem ao lado; `?vista=grade` abre direto na grade). O desenho segue o mesmo
mapeamento abaixo: a paleta cadastra componente e layer no mapa em edição (autor: o usuário
logado), a layer solta na porta de cima liga a célula, o diálogo do impacto edita descrição,
referência visual e rótulo (que não derrubam avaliação) e as avaliações e evidências. Os
gestos que mexem nos dois documentos vão à API (`matrix-gesto-v1`, abaixo) e o resultado
entra no rascunho; Salvar mapa e matriz simula e grava num clique só e, depois, as posições no
documento de desenho. O leitor e a API sem a rota do desenho veem o desenho só leitura.

## matrix-gesto-v1: planejar pelo desenho

O desenho é o planejamento (projeto visual, item 9): um gesto sobre o desenho — criar cartão,
cadastrar eixo, ligar layer, marcar não se aplica, a decisão única das layers sem decisão de um
cartão e traçar seta — mexe nos DOIS documentos, o mapa da aplicação e a matriz, e as duas
revisões são gravadas numa operação só. O recurso `matrix-gesto-v1` é anunciado no heartbeat
(`recursosDaApi`); as regras são as mesmas no desktop, no devcli e na API
(`GestosDoDesenhoMatrix`, servida também ao devcli), e o Board só chama — nada duplicado em TS.

- `POST /api/matrix/{aplicacao}/matriz/{id}/gestos` com
  `GestoDoDesenhoV1 { tipo, mapa, matriz, componente, layer, nome, descricao, referencia,
  rotulo, frase, dono, motivo, origem, destino, papel }` (campos não usados omitidos; membro
  desconhecido é recusado): aplica um gesto sobre os dois documentos em edição e devolve
  `ResultadoDoGestoV1 { mapa, matriz, decididas, relacao }`. Nada grava. Tipos: `criar-cartao`
  (o componente que não está no mapa nasce nele no mesmo gesto), `cadastrar-eixo` (exige
  `papel`: componente ou layer), `ligar-layer` (`frase` e `dono` opcionais: sem eles valem os
  das células do cartão, e a célula nasce valendo para as avaliações dele), `nao-se-aplica`
  (exige `motivo`), `decidir-as-demais` (exige `motivo`; `dono` quando o cartão não tem célula
  com dono) e `tracar-seta` (`componente` é a origem, `destino` e `motivo`; o gatilho, a
  propagação e a verificação saem dos rótulos dos dois impactos, e a cobertura é a primeira
  célula ligada do destino).
- `PUT /api/matrix/{aplicacao}/matriz/{id}/mapa-e-matriz?aplicar=` com
  `EdicaoCompostaMatrix { versaoEsperadaDoMapa, mapa, versaoEsperadaDaMatriz, matriz }`: simula
  ou grava as duas revisões, cada uma com a sua versão esperada — entram juntas ou nenhuma entra
  (uma transação; 409 quando uma das versões venceu, e nada é gravado). Devolve
  `ResultadoCompostoMatrix { aplicado, mapa, matriz, mudancas }`. O mapa é anulável: sem mudança
  nele, grava só a matriz e ajusta `revisaoDoMapa` quando a matriz passa a ter eixo que só
  existe em revisão mais nova do mapa. As duas rotas exigem o cabeçalho
  `X-DevKit-Matrix-Desenho`, conferem o alvo e o ACL de editor ou dono.

A célula mínima — dono e uma frase — liga a layer; sem critério e sem evidência valem os do
pedido do item do dono, e a prontidão do disparo aceita a célula. No cartão novo, as layers sem
decisão pedem uma decisão única ("As demais não se aplicam", com o motivo), que pede também o
dono quando o cartão não tem célula de onde tomá-lo; o que continuar faltando segue contado pela
prontidão do disparo.

No Board, a nota sobre o desenho diz o que o Salvar mapa e matriz grava em cada revisão ("mapa
r1 → r2 · +1 componente; matriz r1 → r2 · +1 célula com dono"). A aba Impactos da task abre no
desenho do recorte, só leitura (visões Desenho, Grade e Histórico): os cartões das células da
task, com a barra azul e o fio azul nas layers da task, e os vizinhos a que uma seta os liga,
esmaecidos ("vizinho do recorte · item N"); sem paleta, sem portas e sem edição — o desenho se
edita em Impactos do projeto. O prompt da task ganha a forma textual do desenho do recorte, sem
mudar o JSON fixado que a avaliação relê.

No desktop, a aba Impactos do projeto também abre no Desenho, com as visões Grade (a de
sempre, com o modal da célula), Mapa da aplicação e Histórico; a aba Impactos da task ganha o
desenho do recorte, só leitura, ao lado da grade. O cartão é o componente impactado, com o selo do autor (agente, você, outro usuário ou
mapa), o rótulo e a descrição; a layer solta na porta de cima vira chip laranja, a avaliação
solta na de baixo vira chip ciano, evidência e artefato são chips cinza e a layer sem
decisão aparece tracejada; só o impacto entre componentes tem seta. A paleta traz os
componentes do mapa, as layers, as avaliações e as evidências; + Novo componente, ✎ Editar
e o duplo clique abrem o modal do impacto (componente com id estável, descrição, autor e
referência visual; rótulo; impactado por; layers ligadas, não se aplica com motivo ou sem
decisão; avaliações com as layers; artefato e evidência; próximos impactos). Organizar,
Ajustar e zoom; modos Editar e Execução (só leitura, com o estado das avaliações nos
chips). Um gesto grava mapa e matriz numa operação: Salvar mapa e matriz leva as duas versões
esperadas e as revisões entram juntas ou nenhuma entra (as mesmas regras e gestos do devcli e
da API); mover e Organizar gravam as posições no documento de desenho, sem revisão da matriz.
O usuário cria e edita componentes, inclusive os que o agente criou (autor: o dev
conectado). Sem `matrix-desenho-v1` na API, as posições ficam só na tela, com o aviso do
motivo, e o host recusa o cadastro sem enviar.

O desenho lido sobre o contrato (`devcli matrix --id demanda --desenho --json`), sem
mudar prontidão nem cobertura:

| No desenho | No contrato |
| --- | --- |
| Cartão | Componente da matriz (com `rotulo` e o cadastro), na posição do documento de desenho |
| Layer ligada (porta de cima) | Célula aplicável do componente × layer |
| Não se aplica | Célula com `aplicavel: false`; a `justificativa` é o motivo |
| Sem decisão | Layer sem célula: coordenada não analisada (a prontidão continua cobrando) |
| Avaliação (porta de baixo) | Obrigação v2 ativa das células aplicáveis, agrupada pelas layers em que vale (mesmo texto, critério e evidência), com o pior estado |
| Evidência e artefato | `evidenciaEsperada` da obrigação e as evidências do último resultado de cada obrigação |
| Seta | Relação do mapa (na revisão fixada pela matriz) entre dois componentes da matriz, com as células que a cobrem (`coberturas`) |

No devcli (simulação por padrão, `--versao` com a revisão esperada do documento):

```text
devcli matrix --aplicacao app --tipo mapa --componente chat --nome "Chat" --descricao "..." --referencia-visual git-kit/chat-da-task/3 --versao 14
devcli matrix --aplicacao app --tipo mapa --componente desktop --papel layer --nome "Desktop" --versao 15
devcli matrix --aplicacao app --tipo mapa --relacionar chat --destino tasks --layers web,cli --gatilho "..." --motivo "..." --propagacao "..." --verificacao "..." --versao 16
devcli matrix --aplicacao app --id demanda --rotular chat --rotulo "recebe work item como recurso" --versao 2
devcli matrix --aplicacao app --id demanda --ligar chat --layer web --verbo alterar --justificativa "..." --origem "..." --responsavel task-1 --criterio "..." --evidencia "..." --versao 3
devcli matrix --aplicacao app --id demanda --nao-se-aplica chat --layer cli --motivo "..." --origem "..." --responsavel task-1 --versao 4
devcli matrix --aplicacao app --id demanda --desenho --json
devcli matrix --aplicacao app --id demanda --desenho --arquivo desenho.json --aplicar
```

## devcli

Use `devcli matrix --help` para as opções. A saída é JSON legível em todas as
operações. Cada escrita primeiro simula; repita com `--aplicar` após conferir.

```text
devcli matrix --aplicacao app --tipo mapa --arquivo mapa.json
devcli matrix --aplicacao app --tipo mapa --arquivo mapa.json --aplicar
devcli matrix --aplicacao app --tipo matriz --id demanda --gerar 1 --projeto projeto
devcli matrix --aplicacao app --tipo matriz --id demanda --arquivo matriz.json --aplicar
devcli matrix --aplicacao app --id demanda --atribuir celula-1 --responsavel task-1 --item 1 --versao 1
devcli matrix --aplicacao app --id demanda --versao 2 --recorte task-1
devcli matrix --aplicacao app --id demanda --historico
devcli matrix --aplicacao app --tipo mapa --versao 1 --sugerir chat --gatilho "alterar chat"
devcli matrix --evento gatilho:123
```

`--gerar` copia eixos e fixa a revisão, com células vazias para preenchimento
explícito. Não infere obrigações nem responsáveis silenciosamente. O arquivo da
matriz preenchida contém `matriz.revisaoDoMapa`, `componentes`, `layers` e `celulas`.
Uma task avulsa omite `projeto`; a identidade da demanda continua sendo `id`.
Para associar uma sessão, envie documento do tipo `vinculo`, com `responsavel`,
`sessao`, `item` opcional e `maquina` no remoto. Evidência/avaliação usa `registro`.

`--remoto` usa a API autenticada com o login do dev.kit. Streams recebidos da API
mantêm a origem remota também sem essa opção, inclusive novos registros da mesma
demanda. Falha remota não vira sucesso local. `impacto --sugerir` continua cuidando das sugestões de Rules, sem
interferência deste comando. O serviço e o desktop usam as mesmas operações do devcli
(`ServicoMatrix`/`IArmazemMatrix`, as operações de obrigação, de componente e do desenho);
`devcli paridade` liga cada ação das telas Impactos ao comando e às opções equivalentes.
O agente aprende o caminho completo, do cadastro do componente ao desenho apresentado com
o plano, pelas skills `operar-matrix` e `projetos` do catálogo básico.

## API e compatibilidade

`GET /api/matrix/{aplicacao}/{tipo}/{id}` retorna histórico; `PUT` recebe a edição
e só grava com `?aplicar=true`. Ausente/falso simula as mesmas validações. O recurso
opcional `matrix-v1` é anunciado no heartbeat. `IMatrixRemota` não modifica os
contratos antigos de projetos e o cliente anterior não consegue apagar a matriz
ao reenviar um projeto sem campos novos.

`GET /api/matrix` acrescenta descoberta dos cabeçalhos (aplicação, tipo, id,
projeto e última versão). O catálogo aplica o mesmo ACL antes de retornar qualquer
identidade; não revela documentos de outro usuário/projeto. Não altera as rotas
existentes nem exige campos novos de clientes anteriores. API anterior pode
responder 404: task sem origem remota continua como antes; matriz já vinculada à
API registra pendência em vez de tratar a avaliação como completa.

## Contexto e distribuição pelo host

O Orquestrador consulta pedido, Rules do escopo e mapa da aplicação pelos comandos
existentes. `--sugerir` seleciona relações por componente e gatilho explícitos e
devolve aplicação, revisão do mapa, ID da relação, motivo e obrigações candidatas.
Não grava células. Cabe ao Orquestrador revisar a pertinência e editar a matriz
concreta, com responsáveis e versão esperada; novas descobertas exigem proposta
explícita, preservando as Rules reutilizáveis e os demais projetos.

O host resolve atribuições de item pelas sessões e branches cadastrados, incluindo
branches customizados. Avulsa usa vínculo explícito. Continuidade de fluxo
(`OpensTask`, incluindo Implementador da tela) persiste `MATRIX_ORIGEM` nos
parâmetros da sessão; a cadeia é relida após reinício ou troca de agente.

`ContextoDaMatrix` atende a composição inicial da task e os dois caminhos dos
gatilhos: `AbrirTaskAsync` e `AvisarTaskAbertaAsync`. Roteiro padrão e prompt
próprio recebem células atribuídas, dependências com seus donos, IDs e revisões.
Cada evento distingue a sessão efetivamente avaliada da origem do vínculo da matriz
e fixa um documento imutável `gatilho:<execução>` no journal do host,
consultável por `devcli matrix --evento`. A referência acompanha a entrega e a
correlação já existentes no evento, inclusive os SHAs e a evidência da entrega
conferidos pelo host, que ficam também no documento imutável. Reavaliar fixa um
novo documento sem substituir o anterior. Falha de leitura impede compor o evento
como avaliação completa; a execução falha com pendência explícita.

A revisão efetiva muda quando obrigações/eixos utilizados do responsável mudam.
A revisão do contexto considera também as dependências; `celulasAlteradas`
destaca a mudança. Obrigações alheias não são cobradas como parte da entrega.
A matriz completa permanece consultável na revisão indicada.

`SincronizacaoMatrix` consulta a API autenticada na abertura/evento e a cada
30 segundos no host, sem depender de turno do Orquestrador. Importa o histórico
imutável e recusa definições locais/remotas divergentes sem sobrescrever nenhuma.
A reserva de entrega e o aviso entram na mesma transação SQLite em `TaskMessages`;
processos concorrentes, repetição, reinício e troca de agente reutilizam a mesma
entrega. Cada revisão pertinente recebe uma identidade própria. Alteração apenas
local também usa essa fila, inclusive sem login no site. Salvar uma definição
não reinicia uma execução nem concede PR, merge ou publicação.

API armazena streams por empresa (ou usuário sem empresa), aplicação, tipo, id e
versão. Aplicação/demanda sem projeto pertence somente ao criador. Com projeto,
reutiliza o ACL explícito: leitor consulta, editor/dono grava; sem acesso retorna
404, sem revelar conteúdo. Slug ambíguo é recusado. O escopo do stream é imutável.
Os contratos são espelhados nos dois repositórios para publicação independente;
uma evolução deve atualizar ambos. Contrato futuro/campo desconhecido é recusado
para evitar sobrescrita por um editor incapaz de preservar o novo dado; entre v1 e
v2 não há recusa: o documento v1 devolvido por um editor anterior é elevado,
preservando as obrigações que ele não vê.

## Ativação e impacto nos quatro braços

- Serviço/local: `AppDatabaseMatrix` cria journal SQLite aditivo/idempotente;
  `ServicoMatrix` valida referências e sessão sem dependência da UI.
- devcli: `MatrixTool`, contrato de ajuda e comandos remotos; ações dos editores
  compartilham `ServicoMatrix` e a paridade versionada no git.kit. As skills
  `operar-matrix` e `projetos` do catálogo básico ensinam esses comandos e as telas ao
  agente; o catálogo é publicado depois do host compatível, na ordem de
  [matrix-ativacao.md](matrix-ativacao.md).
- API: `MatrizesNoBanco`, ACL de `ConsultaDosProjetos`/`RegrasDeAcesso`, migração
  `20261110170000_Matrix` e script SQL Server `Matrix.sql`.
- Desktop/Board: a aba Impactos da task (grade e modal da célula) e a aba Impactos do
  projeto (Desenho, Grade, Mapa da aplicação e Histórico), no Board também no celular.
  Consumidores antigos continuam usando `/api/projetos`; o journal é independente dos
  snapshots de projetos.

Publicação: aplicar o script idempotente `api/scripts/sqlserver/Matrix.sql` antes
da API nova (passo Matrix.sql no job SQL, desligado por padrão), conferir a tabela
e índice único e só então disponibilizar o cliente novo. SQLite recebe a migration
na inicialização habitual. Validar simulação, aplicação, releitura e conflito em
ambiente temporário, além de 404 sem acesso e 403 como leitor. Repetir a migração
preserva revisões. Nenhuma publicação de produção é executada por este item.

Após compilar os projetos afetados, `node build/evidenciar-matrix.mjs` no git.kit
executa API e CLI reais em bancos novos fora dos clones. Requer os dois repositórios
lado a lado, Node e .NET. Copia os binários da API para não travar o build e encerra
somente o processo criado pela demonstração. A saída indica a transcrição JSON e
HTML, sem credenciais ou autoria pessoal, para captura da evidência técnica.
