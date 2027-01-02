# A landing de venda do dev.kit — mensagem e roteiro das mídias (US #283)

O que a página precisa responder ao visitante (dev, tech lead, gestor) em segundos: **o que o
dev.kit faz, como ele trabalha, por que confiar nele e como vê-lo funcionando**. O texto mora em
[`web/src/conteudo/landing.ts`](../web/src/conteudo/landing.ts) (dados tipados, separados dos
componentes) e as mídias em [`web/public/midia`](../web/public/midia).

## Desde o ajuste-fluxos (item 1): os modos e os recursos com os fluxos e os tipos de hoje, e o site devkit.chat

O pedido do projeto *ajuste_fluxos* — "ajustar a landing page para refletir os novos tipos de fluxos; procurar por outras
discrepâncias" — trouxe as propostas **home-motivos-e-modos v5** e **home-recursos v5** (projeto de design do
dev.kit.page, a página real com o conteúdo trocado). Os fluxos básicos foram renomeados sem trocar a identidade
(`basico:<arquivo>`), ganharam um tipo, e a execução passou a ser aberta só pelo chat do Orquestrador (menu "/") ou pelo
`devcli processo-iniciar`: a tela de iniciar ("Executar com o agente") e a pré-execução da task não existem mais.

**Os fluxos básicos que a página cita** (conferidos em 01/01/2027 com `devcli fluxos --json` e `devcli fluxos --tipos --json`):

| Fluxo (antes) | Identidade | Tipo | Como termina |
|---|---|---|---|
| Tarefa simples (Fluxo simples) | `basico:fluxo-simples` | Simples | executa o pedido com autonomia, sem nota nem fechamento |
| Tarefa conduzida (Dev) | `basico:dev` | Entrega independente | você conduz: cada comando passa por você; commit ou push só quando você pede |
| Tarefa avaliada (tarefa avulsa) | `basico:tarefa-avulsa` | Entrega independente | implementa, avalia o envio e, no objetivo cumprido, abre a PR para a origem |
| Tela com aprovação (design) | `basico:design` | Especializado (design) | propõe a tela, espera a sua aprovação, implementa, avalia e abre a PR |
| Tela avaliada (Tela) | `basico:tela` | Entrega independente | propõe, avalia a proposta, implementa, avalia código e visual e abre a PR |
| implementar item de projeto | `basico:implementar-item-de-projeto` | Item de projeto | só em projeto: implementa, avalia e integra no branch do projeto |
| implementar tela de projeto | `basico:implementar-tela-de-projeto` | Item de projeto | só em projeto: a proposta fixada no plano, com recaptura |
| Fechamento do projeto | `basico:fechamento-do-projeto` | Finalização de projeto | só em projeto: a finalização única, com uma PR por repositório |

- **Modos de uso** (`MODOS`): as colunas **Duração · Modo · Tipo de fluxo · Quando usar** e sete linhas — Orquestrador
  (Chat, sem fluxo), Tarefa conduzida, Tarefa simples, Tela com aprovação, Tarefa avaliada, Tela avaliada e Projetos (Item
  de projeto e Finalização de projeto) —, o subtítulo "Cada modo abre um fluxo do catálogo, e o tipo do fluxo diz como ele
  termina." e, abaixo da régua, a **legenda dos cinco tipos** (a lista "Os tipos de fluxo"). No celular a linha continua
  empilhada, com o tipo abaixo do modo.
- **Recursos:** o 02 diz que o pedido é feito no chat do Orquestrador ou pelo devcli, com um work item ou só com o pedido
  (saiu "Escolha a US, o Bug ou uma tarefa avulsa, marque os repositórios"); o 03 diz que o harness é "Escolhido no chat
  para a execução inteira, no projeto e em cada agente do fluxo" (saiu a pré-execução); o 05 conta os **oito fluxos
  prontos em cinco tipos**, e os três marcadores ficam.
- **Outras discrepâncias corrigidas:** a fábrica agêntica roda "pelo chat do Orquestrador, por agendamento ou por gatilho"
  (não mais "pelo Board"); em Integrações, o Azure é publicado por **skills** prontas (o catálogo não tem fluxo de
  deploy); no FAQ do commit e do push, a Tarefa conduzida só envia quando você pede, e nos fluxos avaliados a PR abre no
  objetivo cumprido.
- **Mantidos, por decisão (Orquestrador, 01/01/2027):** o exemplo de ponta a ponta dos Conceitos é o da task comum — a
  Rule de exemplo ("NÃO faça commit nem push…", a regra fixa literal da task comum), o passo "As rules" ("sem commit") e
  o passo "A entrega" ("com a mínima, o resumo vai para você aprovar") —, coerente de ponta a ponta; e "Cada entrega passa
  por avaliadores com nota mínima" (Por que uma fábrica) e o motivo 02 são os textos da definição do landing-2: a tabela
  dos Modos de uso é que diz quais modos têm nota.
- **O nome do site:** desde 01/01/2027 o site se chama **devkit.chat**; `dev.kit.page` é só o nome do repositório. O
  rótulo "Recursos do devkit.chat", a peça Remote control ("O devkit.chat com login"), o subtítulo do Remote control e o
  "O que é preciso" dizem o nome novo; o `landing.test.ts` recusa `dev.kit.page` em todo texto do conteúdo e nas meta tags.
  Rotas, URLs, variáveis, pastas e comentários sobre o repositório não mudaram.

### Promessas dos modos e dos recursos e onde elas moram (conferidas em 01/01/2027)

| Promessa na landing | Onde mora no produto | Dono | Teste |
|---|---|---|---|
| Cada modo abre um fluxo do catálogo, com o tipo dele | O catálogo básico (`catalogo/base/fluxos` do dev.kit.catalogo) e o tipo declarado no fluxo (`devcli fluxos --tipos`) | catálogo básico (git.kit lê, não altera) | `landing.test.ts` (linhas e tipos), `Landing.test.tsx` (as quatro colunas e a legenda) |
| O pedido pelo chat do Orquestrador ou pelo devcli, com ou sem work item | O menu "/" do chat (`ContextoDaMensagem`) e `devcli processo-iniciar --fluxo` (o work item é opcional na Tarefa simples, conduzida e avaliada) | git.kit | `landing.test.ts` (recurso 02 e o negativo da tarefa avulsa) |
| O harness escolhido no chat, no projeto e em cada agente do fluxo | O chat do Orquestrador (o agente da execução), o agente do projeto e o de cada agente do fluxo | git.kit | `landing.test.ts` (recurso 03 e o negativo da pré-execução) |
| Oito fluxos prontos em cinco tipos; fluxos próprios, exportar e importar | O catálogo básico e o editor de fluxos (exportar e importar) | catálogo básico e git.kit | `landing.test.ts` (recurso 05) |
| Tarefa avaliada: a PR abre no objetivo cumprido; Projetos: um fechamento único, uma PR por repositório | Os fluxos `basico:tarefa-avulsa` e `basico:fechamento-do-projeto` | catálogo básico | `landing.test.ts` (o "quando usar" de cada modo) |

## Desde o landing-2 (item 1): o argumento novo, um vídeo no primeiro enquadramento e sem os GIFs

O projeto *landing_2* trouxe o argumento de venda novo — **Autonomia de agente, controle de desenvolvedor.** — e o pedido
do desenvolvedor (16/12/2026): "Vamos remover os gifs e deixar um vídeo que deve estar no primeiro enquadro". As propostas
fixadas no planejamento (design.revisao=2, projeto de design do dev.kit.page) são **home v010** (o topo com o vídeo),
**home-motivos-e-modos v002** (a sequência), **home-mobile v008** (390 px) e **home-recursos v003** (Recursos sem mídia).

- **Topo:** o menu Por que o dev.kit · Modos de uso · Recursos · Planos, com **Entrar** e **Testar grátis** (o download)
  no lugar do Pedir demonstração. TODAS as outras seções estão no rodapé (o `landing.test.ts` confere: só o início e a
  chamada final ficam fora).
- **Hero:** o rótulo *Fábrica de software agêntica · .NET e React/Angular*, o título com *controle de desenvolvedor.* em
  destaque, o subtítulo da definição, **Testar grátis por 14 dias →** (o mesmo download do `BaixarDevKit`) e **Por que o
  dev.kit**, e a nota *App para Windows. Comece com uma pergunta ao Orquestrador.* No lugar da amostra, o **vídeo**
  (`VIDEO_DO_HERO`): a moldura clara, a legenda *Do projeto criado ao projeto entregue · cerca de 55 s, sem som* abaixo dele,
  o botão **Pausar/Reproduzir** e os seis capítulos em texto. A 1440×900 o vídeo e o controle cabem no primeiro
  enquadramento; a 390×844 o vídeo, a legenda com o Pausar e os botões ficam no primeiro enquadramento, e — como na
  home-mobile v008 — a nota e os capítulos não aparecem no hero do celular (o texto alternativo do vídeo descreve a
  história; o aviso "Download indisponível no momento." continua visível).
- **Seções novas, na ordem:** Por que uma fábrica (o pitch, O que é e Para quem) → O que você recebe (8 itens) → Por que
  o dev.kit (7 motivos, no lugar dos 3 cartões) → Um modo para cada duração de trabalho (a tabela e a régua de 0% a 100%)
  → Como ajuda (Harnesses suportados e dev.kit e backlog). A chamada final é *Comece com uma pergunta ao Orquestrador.
  Termine com o projeto entregue.*, com Testar grátis por 14 dias e Ver os planos.
- **Recursos em cartões:** número, título, texto e marcadores — sem moldura, sem mídia, sem abas e sem o selo "novo".
- **Seções preservadas, revisadas:** Como funciona vai *do pedido* à Pull Request (o work item aparece só "quando
  houver"); Recursos, Integrações e FAQ citam os harnesses **Codex, Claude e o desenvolvedor** (Kiro, Kimi e GLM saíram
  da página) e o **Azure Boards como opcional**. O Contato virou **Fale com a gente, para empresas** — o MESMO formulário
  (`POST /api/demonstracoes`, sem mudar a API) —, alcançado pelo plano para empresas, pela seção Empresas e pelo rodapé; o
  FAQ fala dos dados do contato.
- **Meta tags** (`index.html`): o título e o subtítulo novos em title, description, og e twitter; a `compartilhar.jpg`
  é refeita pelo gravador em tema claro, com o título novo e a tela principal clara.

**Decisões (e por quê):**
- *Demonstração:* o argumento novo é de uso direto (comece com uma pergunta ao Orquestrador), então a chamada principal é
  o teste grátis; pedir demonstração saiu do topo, do hero e da chamada final e ficou só como o contato para empresas.
- *Testar grátis = download com login (new-direction, item 8):* o topo, o hero, os planos e a chamada final são o MESMO
  botão (`useDownloadDoDevKit`). Logado, baixa direto o alias `/api/versoes/ultima/download` com o token da sessão; sem
  login, abre o "Baixar o dev.kit" — Criar cadastro (nome, e-mail e o aceite LGPD; `POST /api/conta/cadastro`, o link vai
  por e-mail) ou Já tenho conta · Entrar — e, depois do cadastro, a confirmação "Confira o seu e-mail" (propostas
  nd-baixar-cadastro v2 e nd-baixar-confirmacao v2): a resposta da API é a mesma quando o envio falha, e a página não
  afirma que ele saiu.
- *A conta de teste só baixa pelo e-mail (assinaturas-e-leads, itens 4 e 6):* logada, o botão vira **Enviar o link para o meu
  e-mail**, e a confirmação diz se ele saiu. O link abre `/baixar?token=…`, com a versão, o botão que baixa e, no link
  vencido, usado até o limite ou inválido, como pedir outro. Só assinante, usuário de empresa e admin baixam logados; se o
  site e a API divergirem, vale o 403 `teste-pelo-email` do alias. O `/?baixar=1` dos e-mails antigos abre o diálogo no
  Entrar, e o `/?baixar=cadastro`, no cadastro.
- *A versão:* a página
  lê `/api/versoes/ultima` (anônima) UMA vez (`useUltimaVersao`) e reparte a resposta. Sem versão (503), todos viram
  botões desabilitados e a nota do hero diz *Download indisponível no momento.*; a versão, a data e o tamanho ficam no
  cartão do teste grátis, em Planos — sem o endereço para copiar, que sem o token daria 401.
- *Rodapé completo:* "sem seção sem caminho" — o rodapé lista toda seção fora do menu, inclusive Fale com a gente,
  Catálogo e Empresas, que a proposta home-motivos-e-modos v002 não mostrava no recorte dela; a disposição é a da
  proposta (a marca à esquerda e os links na mesma faixa, quebrando à direita).
- *Orçamento do vídeo:* o mp4 da vitrine usa `-crf 34` (com 33 ficava a menos de 1 KB do teto de 1,5 MiB).

### Promessas do argumento novo e onde elas moram

| Promessa na landing | Onde mora no produto | Como se usa |
|---|---|---|
| Um projeto planejado e entregue do zero aos 100%; o projeto avança em ondas paralelas | Projetos do dev.kit (Orquestrador → Novo projeto → plano em ondas → Aprovar e Disparar) e `/projetos` no Board web | o chat do Orquestrador ou a tela de projetos; `devcli projeto` |
| Artefatos para conferir durante o desenvolvimento; pacotes e previews | Gerar artefato do projeto (o pacote .NET ou o preview da página) e `ArtefatosDoProjeto` no Board web | o botão Gerar artefato; pela conversa remota, com a fila liberada |
| Propostas visuais antes de implementar telas | O Design (captura, proposta e recaptura comparada na avaliação) e `/design` | o chat do Orquestrador; `devcli design` |
| Execução sem supervisão até o projeto terminar, inclusive numa máquina virtual | A autonomia do projeto (o Orquestrador dispara as ondas) e o serviço do Windows, que roda em qualquer máquina Windows com o dev.kit | o modo de autonomia na criação do projeto |
| Retomada automática de onde parou quando os tokens acabam; não para quando os tokens acabam | A retomada do turno pelo dev.kit depois do limite de uso do harness (o reinício automático da task) | automático |
| Controle remoto | O Board web com a fila do controle remoto (`/board`): conversa, ligar e reiniciar | com login e a fila liberada pelo administrador |
| Qualquer recurso pelo chat ou pelo agente; telas que não gastam tokens | O `devcli` (as mesmas ações e permissões das telas), o chat do Orquestrador e as telas do app | `devcli <comando>`; as telas não chamam o harness |
| Um catálogo para a sua pilha, com skills, regras e agentes | O catálogo básico (skills, Rules e fluxos para .NET Framework, .NET e React/Angular) e `/catalogo` | atualiza sozinho; `devcli catalogo` |
| Fluxos de trabalho criados por você; fluxos próprios quando o catálogo não bastar | O editor de fluxos (agentes, gatilhos, avaliadores e objetivo), exportar e importar | a aba Fluxos do app |
| Avaliadores com nota mínima; a regressão roda antes da integração | Os fluxos básicos dos projetos (avaliador do código, avaliador visual, integração do item com as catracas e a regressão na finalização) | automático no fluxo do item |
| Você também é um harness: a tarefa passa entre Claude, Codex e você, mesmo com 0 tokens | A task do dev.kit: o desenvolvedor assume a pasta, o branch e a entrega, e o agente continua dela | assumir a tarefa na janela da task |
| Do seu jeito: chat, app desktop, board na web, devcli e controle remoto; o Azure Boards é opcional | O app, o Board web, o `devcli`; o espelho no Azure Boards (work items, sprints, horas) só quando o time usa | Configurações do board |

## Desde o ajustes-2 (item 9): a hierarquia da proposta ajustes-2-landing v1

*(Histórico: o landing-2 trocou o hero, o menu, os recursos e a chamada final; o resto desta seção continua valendo.)*

O pedido do projeto *ajustes_2* — "ajustar a landing page para refletir os recursos que estão no dev.kit.page" — trouxe a
proposta `ajustes-2-landing` v1 do projeto de design do dev.kit.page. Ela orienta o topo da página, e os mesmos tokens do
tema claro (item 7) se estendem ao resto, sem inventar disponibilidade:

- **Topo:** o menu da proposta tem quatro itens — Como funciona, Recursos, Catálogo e Planos —, com o Entrar e o Pedir
  demonstração ao lado. As seções que saíram do topo (Plataforma, Board web, Conceitos, Fábrica agêntica, Comparativo,
  Integrações, Segurança, Empresas e Perguntas) estão no rodapé: o `landing.test.ts` confere que nenhuma seção fica sem
  caminho (só o início, o por que, o contato e o CTA final, alcançados pela marca e pelos CTAs).
- **Hero:** o rótulo "Seu trabalho, do plano à entrega", o título *Planeje, acompanhe e entregue com agentes de código.*
  (o destaque em vermelho), o texto das quatro peças, os dois botões, o link "Baixar o dev.kit para Windows" (a versão, a
  data e o tamanho seguem na nota ao lado) e, no lugar da amostra do Board, o cartão "dev.kit · projetos" marcado como
  **Demonstração**: planejar e conferir propostas, implementar no branch do item, comparar proposta e recaptura.
- **Recursos do dev.kit.page** (`#plataforma`): os três cartões da proposta, cada um com o link para o detalhe —
  `#board-web`, `#recurso-design` e a vitrine pública `/catalogo` — e as **quatro peças**: o app desktop, o serviço do
  Windows, o devcli e o Board web.
- **Board web** (`#board-web`): os recursos remotos que existem hoje, cada um com a etiqueta do que ele exige — *Com
  login*, *Com a fila liberada* (a fila do controle remoto, criada quando o administrador do dev.kit libera a provisão) ou
  *Depende do navegador* —, o "O que é preciso" e as chamadas *Entrar no Board web* (`/board`, que cai no login sem
  sessão) e *Ver os planos*.
- **Catálogo e contexto:** o catálogo segue igual, e o contexto do time (três níveis, as sugestões dos agentes e os
  repositórios e convenções) entra dito para quem ele existe: a conta de uma empresa ou da assinatura individual.

**Decisão (e por quê):** desde a US #381 a página não explicava a área logada. O pedido do ajustes_2 é refletir os
recursos do dev.kit.page, então a landing passou a contar o Board web no nível do *que ele faz e do que exige*. Continua
sem explicar o painel do gestor e do admin: o teste segue recusando "dashboard" e "métricas" em todo o conteúdo.

### Promessas e onde elas moram (conferidas no código em 22/11/2026)

| Promessa na landing | Onde mora | Quem acessa | Teste |
|---|---|---|---|
| O retrato de cada máquina (projetos, execuções, o que precisa de você), também com o app fechado | `/board` (`Board.tsx`); heartbeat do serviço e retrato ([contrato remoto](contrato-remoto-v1.md) §1–3) | qualquer papel logado; a máquina é só do dono | `Landing.test.tsx` (`podeAbrir` de cada rota) |
| Decisões com as evidências; sem o snapshot, a aprovação fica no dev.kit | `/board` (`DecisoesRemotas.tsx`, [decisões remotas](decisoes-remotas.md): snapshot, cinco minutos, auditoria) | o dono da máquina | idem |
| Projetos em ondas: plano, impactos, propostas visuais, entregas e histórico; o Sincronizar recupera | `/projetos` (`Projetos.tsx`) | logado, com o nível de compartilhamento do projeto | idem |
| Design compartilhado: lado a lado, uma a uma, sobreposto; o link estável da versão | `/design` e `/design/:projeto/:tela/:versao` (`Design.tsx`, `DesignCompartilhado.tsx`) | logado; o acesso do projeto (dono, leitor, editor) | idem |
| Conversa remota, Novo projeto/design e Gerar artefato (nunca produção) | `/board` pela fila do usuário ([contrato remoto](contrato-remoto-v1.md) §4–5.1, `ArtefatosDoProjeto.tsx`) | **com a fila liberada** pelo administrador (`FilaDoControleRemoto.tsx`) | `landing.test.ts` (nenhum texto oferece o remoto sem a fila) |
| Ligar e reiniciar o dev.kit, com o aviso do turno em andamento | `/board` → serviço do Windows (comandos `ligar`/`reiniciar`, `confirmarReinicio`) | com a fila liberada | idem |
| Avisos no dispositivo, sem o conteúdo da decisão | Web Push ([push do Board](push-board.md)) | depende do navegador e do sistema | `Landing.test.tsx` (etiqueta) |
| O contexto do time em três níveis e as sugestões dos agentes | `/conta` (Meu contexto) e `/empresa/conhecimento` | conta de empresa ou da assinatura individual (gestor e dev; o admin não é de empresa) | `Landing.test.tsx` (`podeAbrir`) |
| O catálogo básico, público | `/catalogo` (a vitrine; fora do ar, diz "indisponível no momento") | público | `Landing.test.tsx` (Explorar o catálogo) |
| O download e o teste grátis | `/api/versoes/ultima/download` com o token da sessão; sem login, o cadastro curto (`POST /api/conta/cadastro`) ou o Entrar; a conta de teste baixa pelo link do e-mail (`/api/versoes/link`); no 503, "Download indisponível no momento." | login (o cadastro é público) | `Landing.test.tsx` (o teste grátis é o download do dev.kit com LOGIN), `VersoesApiTests`, `CadastroApiTests`, `LinkDeDownloadApiTests` |

O teste de links do `Landing.test.tsx` confere toda âncora (o alvo existe na página), toda rota (é uma das rotas do site, e
a que pede login diz "Entrar" no rótulo) e que nenhum link leva ao zip (desde o new-direction, item 8, ele exige o login). Foi ele que achou o "Pular para
o conteúdo" quebrado: o `FocoDaRota` do App dá ao `<main>` o id `conteudo-principal`, e o `#conteudo` da landing sumia —
a landing usa agora a âncora do site inteiro.

## Referências de mercado

| Produto | O que a landing dele faz bem | O que trouxemos |
|---|---|---|
| Cursor | Hero com o produto em movimento logo abaixo da promessa | Hero com vídeo em loop do fluxo completo |
| Devin (Cognition) | A tarefa de ponta a ponta contada em etapas nomeadas | "Como funciona" em 7 etapas nomeadas, do work item à PR (US #381) |
| GitHub Copilot | Um recurso por bloco, cada um com a sua demonstração | Um vídeo curto por recurso |
| Linear | Texto curto, muito espaço, CTA repetido | CTA no topo, no hero, no contato e no fechamento |
| Warp | Terminal como cenário de demonstração | As cenas do `devcli` e do depurador em terminal |

Planos, preços e checkout estão **fora** do escopo: o CTA é o pedido de demonstração (B2B).

## Pesquisa comparativa e a estratégia (US #381)

Levantada em **07/10/2026** nas páginas públicas de cada produto — revise a cada versão da landing.
A tabela da página (`COMPARATIVO` em `landing.ts`) só afirma o que essas páginas mostram, e não cita
preço de ninguém. "Em parte" é o recurso que existe com integração ou configuração extra.

| Produto | Fonte | O que a página faz bem | O que falta e o dev.kit tem |
|---|---|---|---|
| Devin | devin.ai | O fluxo em etapas nomeadas (planejar → codar e testar → revisar → automatizar); a revisão como produto | Nota numérica e nota mínima por avaliador; horas no work item; rodar na máquina do dev |
| GitHub Copilot coding agent + Azure Boards | github.com/features/copilot/agents | O botão no work item do Azure Boards; o trabalho assíncrono | Exige o código no GitHub; sem avaliadores com nota, agendamento local nem horas |
| Cursor | cursor.com/pricing | Prova social; o uso por time no plano Teams; convite por domínio | Sem fluxo com avaliadores; sem Azure Boards |
| Factory | factory.com | Separa as "missões" (várias etapas) das "automações" (evento ou agendamento) | Sem Azure DevOps nem horas |
| Sentry | docs.sentry.io/concepts/data-management/event-grouping | Agrupamento por impressão digital, estados (novo, resolvido, regressão) e o trace com contexto | Referência do painel de exceções, não concorrente |
| Copilot Business / Tabnine (admin) | docs.github.com/en/copilot/concepts/copilot-usage-metrics, docs.tabnine.com | O painel do gestor (ativos por período, uso por pessoa) e a exportação em CSV | Nenhum fala em consentimento do colaborador — o argumento de venda do plano empresarial |

**A estratégia aplicada na página:**
- **Tabela "dev.kit × Copilot + Azure Boards × Devin × Cursor"**, porque nenhum concorrente tem a sua
  e nenhum mostra nota mínima. As linhas são o que pesa para quem está no Azure DevOps: Azure Repos sem
  GitHub, o work item como ponto de partida, avaliadores com nota e nota mínima, gatilhos entre agentes,
  agendamento local, horas no work item, cherry-pick, depurador para o agente e rodar na máquina do dev.
- **O fluxo contado em etapas nomeadas**, como a Devin faz: work item → executor → avaliadores com nota
  mínima → gatilhos entre agentes → objetivo cumprido (com teto de rodadas e impasse) → sua aprovação →
  fechamento com a PR.
- **"Para empresas"**: o acompanhamento do time pelo gestor, com o **consentimento do colaborador** e a
  exportação auditada como diferenciais; o contato é o mesmo formulário de demonstração.
- **A página não explica o painel do gestor e do admin** (o que eles veem e como): ela vende o produto,
  e quem tem acesso entra pelo link "Entrar". O teste `landing.test.ts` recusa a palavra "dashboard"
  e "métricas" em todo o conteúdo. Desde o ajustes-2 (item 9), o Board web — o que ele faz e o que cada
  recurso exige — é contado na página (ver a seção do ajustes-2 acima).

## A mensagem

- **Proposta de valor (hero):** desde o ajustes-2, *Planeje, acompanhe e entregue com agentes de código.* — o desktop, o
  serviço, o devcli e o Board web conectados, com projetos, Design e entregas num só lugar. Até então era *O agente de IA
  que leva a sua task do work item à Pull Request*, que segue contada no "Como funciona".
- **Benefícios (verificáveis no produto, sem número inventado):**
  1. Da task à PR sem trocar de janela.
  2. Qualidade com nota mínima — o objetivo só é aceito com a nota de cada avaliador.
  3. Horas lançadas sozinhas, rateadas pelos turnos do agente.
- **Como funciona (o fluxo, em sete etapas nomeadas):** work item → executor → avaliadores com nota
  mínima → gatilhos entre agentes (ao enviar, ao revisar, ao cumprir o objetivo, ao aprovar) → objetivo
  cumprido → sua aprovação → fechamento com a PR.
- **Conceitos (trabalhar com agentes):** as três peças, cada uma com um exemplo no formato do arquivo em
  que mora — o **agente** (o `pedido.md` com o planejamento técnico), a **skill** (um `SKILL.md`, com o nome, quando
  usar e os passos) e a **rule** (o `CLAUDE.md` com as Rules do time; as do catálogo somam os padrões) — e um exemplo de ponta a ponta
  em quatro passos (o pedido, as rules, as skills, a entrega).
- **Fábrica agêntica e time agêntico:** a fábrica é a linha de produção de agentes — as estações Planejar,
  Implementar, Verificar, Avaliar, Arbitrar e Entregar, ligadas por gatilhos, com a nota mínima como critério
  de passagem (no produto, um fluxo salvo; com Best-of-N e a medida de falhas, notas, impasses e custo). O time
  agêntico são os papéis: desenvolvedor, agente executor, agente avaliador, árbitro, agentes entre tasks e gestor.
- **Comparativo:** a tabela acima.
- **Para empresas:** o gestor acompanha o time, o colaborador consente no próprio dev.kit, a exportação
  é auditada e a adesão é por código, dentro dos assentos do plano.
- **Provedor cognitivo:** o usuário escolhe o melhor provedor e modelo para cada papel (o agente que implementa,
  o avaliador, o Orquestrador) — Claude Code, Codex (OpenAI), Kiro, Kimi e GLM. O Codex é um dos provedores, e
  não "o" agente; a página só cita provedor que o produto suporta.
- **Nomes do produto:** Rules (o antigo Tech Plan; o tipo `plan` do contrato não muda), skill, fluxo, gatilho,
  avaliador e nota mínima, Orquestrador, catálogo (básico e da empresa), Design, entrega.
- **Integrações:** Azure DevOps, GitHub, os provedores cognitivos (Claude Code, Codex, Kiro, Kimi e GLM),
  TortoiseGit, o serviço do Windows.
- **Segurança e privacidade:** o agente nunca vê o token; gravar é explícito (simula por padrão);
  o código fica na máquina; a telemetria é anônima, vem ligada e o usuário a desliga — o trace de erro
  vai sem caminhos, e-mails nem URLs, e o nome só é compartilhado com o gestor com o consentimento.
- **Contato:** o formulário *Quero uma demonstração* (nome, e-mail, empresa e mensagem opcionais,
  consentimento LGPD obrigatório) — ver [arquitetura](arquitetura.md#pedido-de-demonstração).
- **FAQ:** processo no Azure DevOps, provedores suportados, commit e push sozinho, onde o código roda,
  como funciona o plano para empresas, o que acontece com os dados do pedido.

## Roteiro das mídias

Todas em 1280×720, 24 fps, muted e em loop, com o poster no quadro zero (que já mostra o primeiro
destaque — é o que aparece com *prefers-reduced-motion*). As telas são as capturas do modo
`--screenshots` do git.kit, com **dados de demonstração** (nenhum dado de cliente). O roteiro executável
é [`web/midia/roteiro.mjs`](../web/midia/roteiro.mjs).

*(Histórico até o landing-2: as mídias dos recursos abaixo saíram da página e de `public/`; hoje o único vídeo é o do
hero, na seção seguinte.)*

**Desde a US #467 (a proposta da home)** a home tem só os QUATRO recursos da proposta, cada um com a
mídia numa moldura de janela do app ("dev.kit - Agente") e a **legenda abaixo dela, na página** — o
vídeo não tem mais legenda sobreposta: fica só a tela do app, o destaque e o cursor. O vídeo do fluxo
(`hero`) saiu do "Como funciona", e `agendamento`, `depurador` e `devcli` saíram da home (os recursos
continuam no comparativo e nas integrações); as mídias e as capturas que deixaram de ser usadas
saíram de `public/`, e o `landing.test.ts` confere que o roteiro e a pasta só têm as que a home usa.

| Mídia | Duração | Cenário e o que aparece | Legenda na página |
|---|---|---|---|
| `agente` | 12 s | Pedido de comando (Permitir sempre) → suíte verde → mensagem de commit para aprovar | Propõe o commit com Ab#1234 — e você aprova |
| `fluxos` | 12 s | Abas de estado → task em execução → task pronta para enviar | Com a nota mínima de cada avaliador, o trabalho segue para o push |
| `replicacao` | 12 s | Branches de origem/destino → commits marcados → Replicar selecionados | Marque os commits a replicar |
| `board` | 12 s | Board: horas de hoje → hoje/ontem/semanal/mensal → os work items do "Precisa de você" (captura `tela-board.png`, a `tela-board-precisa-de-voce` do gerador) | Horas de hoje, já rateadas |
| `codex` | 12 s | Pré-execução de uma tarefa avulsa: o seletor do Modelo (o provedor da task) → o modelo no Resumo → Executar com o agente (captura `tela-codex.png`); é a mídia do recurso "Provedor cognitivo" | O provedor e o modelo da task, no resumo antes de executar |
| `design` | 12 s | Painel Design do Orquestrador: as telas (captura e proposta) → a galeria lado a lado → o agente avisando que gravou as propostas (captura `tela-design.png`) | A proposta aparece como versão nova, ao lado da captura |

**Desde a versão 5 do dev.kit** a home tem SETE recursos: o Orquestrador, o Provedor cognitivo (a escolha do
provedor de cada papel; o Codex entrou como um deles) e o Design entraram (marcados "novo" na aba). O **Orquestrador** não é gravado pelo roteiro: é o GIF das Novidades da versão 5
(`src/GitKit.Core/Updates/Novidades/versao-5.gif` do git.kit, em `public/midia/orquestrador.gif`), com o
primeiro quadro como poster (`orquestrador.jpg`, o que fica parado com *prefers-reduced-motion*). As capturas
do `codex` e do `design` são as **escuras** (v001) do projeto de design do git.kit @ `feature/dev/semana4`,
recortadas sem a margem branca — nunca a v002 do login do app, que mostra um usuário real. O hero ganhou a
fala do Orquestrador no topo da amostra do Board.

O texto alternativo completo de cada uma está no campo `alt` da mídia em `landing.ts`, e a legenda no
campo `legenda` do recurso.

### O vídeo do hero (`vitrine`) — desde o landing-2, o único vídeo da página

Desde o landing-2 a home tem **um vídeo só**, no primeiro enquadramento: a **vitrine**, o uso do dev.kit num projeto,
da criação à entrega, em TEMA CLARO e num palco claro (`fundo: 'claro'`), terminando na chamada nova da landing. As
mídias dos recursos (o `orquestrador.gif` e os vídeos `agente`, `codex`, `design`, `fluxos`, `replicacao` e `board`, com
os pôsteres e as capturas base) saíram da página, do roteiro e de `public/`; o `landing.test.ts` confere que
`public/midia` só tem `vitrine.mp4`, `vitrine.webm` e `vitrine.jpg`, e `public/capturas` só as telas do roteiro. Cerca
de 55 s, sem som e sem legenda por cima: a legenda e os capítulos são os da página (`VIDEO_DO_HERO`), e o
`vitrine.test.ts` confere que os capítulos do roteiro são os mesmos, na mesma ordem. Cada tela entra no enquadramento
mais aberto antes de aproximar o que importa.

| Capítulo | Quadros | O que aparece (captura em `public/capturas`) |
|---|---|---|
| Criar o projeto | 12,5 s | a janela inteira, com o chat do Orquestrador no centro → o formulário **Novo projeto** (repositório, branch próprio e nome) → a autonomia "O Orquestrador dispara" e **Pedir o plano ao Orquestrador** — `tela-principal-claro.png` (visual-board-principal v001), `tela-novo-projeto-claro.png` (projetos-criacao v018) e `tela-pedir-plano-claro.png` (boards-estados-novo-light v011) |
| Plano em ondas | 5 s | o plano: 5 itens em 3 ondas, até 2 em paralelo → as ondas 1, 2 e 3, cada item com o fluxo e o agente — `tela-plano-claro.png` |
| Propostas visuais | 9 s | a galeria do Design com as telas enviadas ao Orquestrador → as propostas gravadas como versões novas → o pedido no chat e a resposta do Orquestrador — `tela-propostas-claro.png` (chat-orquestrador v004) e `tela-principal-claro.png` |
| Aprovar e disparar | 15 s | a confirmação de **Aprovar plano** → "Aprovado · aguardando disparo" → **Disparar projeto** → a onda 1 rodando — `tela-aprovar-claro.png`, `tela-disparo-claro.png` (boards-estados-plano-light v011), `tela-disparar-claro.png` e `tela-execucao-claro.png` (boards-estados-plano-execucao-light v008) |
| Avaliadores | 5,5 s | o fluxo "Exemplo: planejar e executar" com 3 execuções → o **Avaliador do planejamento** e o **Avaliador da implementação**, que devolvem a nota — `tela-fluxos-claro.png` (fluxos-aba v009) |
| Projeto entregue | 8,5 s | o painel lateral: **deploy-azure v2 · 9 de 9 itens**, com a PR aberta e verde → a chamada nova, *Comece com uma pergunta ao Orquestrador. Termine com o projeto entregue.*, com **Testar grátis por 14 dias** — `tela-principal-claro.png` e `tela-chamada-claro.png` (a seção `#comecar` do site compilado, recapturada no landing-2 a 1280×720) |

A captura da chamada é a da página implementada: depois de mudar a chamada final, recapture `#comecar` do site compilado
(1280×720, centralizada) em `tela-chamada-claro.png`, ajuste o destaque do último passo e o pixel do botão no
`vitrine.test.ts` (`CHAMADA.botao`) e regrave o vídeo.

As capturas são do projeto de design do git.kit, com **dados de demonstração** e sem caminho de usuário. As
do plano e dos dois diálogos são reconstruídas das capturas de contexto do modal pelo
`node midia/reconstruir-capturas.mjs <pasta telas do design>`: o véu do diálogo sai da tela do plano (e o botão
**Aprovar plano**, que aparece desabilitado com o diálogo aberto, volta ao vermelho primário) e cada recorte de
diálogo é composto sobre o seu contexto, com a moldura da janela da captura clara da mesma tela. Com quase um
minuto, a vitrine usa um `-crf` maior que o das mídias da home (`crf` da mídia no
roteiro) para caber no orçamento. O `vitrine.test.ts` confere o tema na luminância média de cada captura, os
capítulos e as telas de cada um, os destaques dentro da tela, o documento do gravador e o orçamento — e
guarda a correção do gravador em que o quadro inicial de uma mídia com vários quadros esvaía ao longo do quadro
(dois pontos da animação no mesmo instante).

## Regravar as mídias (a cada versão do produto)

1. **Telas novas** (quando a interface mudar): no git.kit, gere as capturas com um banco de
   DEMONSTRAÇÃO — nunca o `gitkit.db` real, que o modo de capturas leria (configurações, usuário e
   ferramentas da máquina): `GitKit.exe --screenshots <pasta>`, com o `devcli --db <arquivo
   temporário>` para preparar os dados. Copie as telas para `web/public/capturas` e ajuste as
   coordenadas dos destaques e o `largura`/`altura` úteis em `web/midia/roteiro.mjs`. As da vitrine que vêm
   das capturas de contexto do modal (`tela-plano`, `tela-aprovar` e `tela-disparar`) são reconstruídas de
   novo pelo `node midia/reconstruir-capturas.mjs <pasta telas do design>`.
2. **Gerar:** com o Chromium do Playwright (`npx playwright install chromium`) e um ffmpeg com
   libx264 e libvpx-vp9 (no PATH ou em `FFMPEG`):

   ```bash
   cd web
   npm run midia                  # o vídeo do hero e a imagem de compartilhamento (clara)
   npm run midia -- vitrine       # só o vídeo
   npm run midia -- compartilhar  # só a compartilhar.jpg
   ```

   No Windows desta equipe o ffmpeg fica fora do PATH: rode com `FFMPEG=C:\ffmpeg\bin\ffmpeg.exe` (libx264 e
   libvpx-vp9). Com `--gif=<pasta>` (ex.: `npm run midia -- vitrine --gif=../saida/gifs`), ele grava também um GIF
   curto (12 fps, 800px), fora de `public` — para as notas da versão e a entrega.

   O gravador pausa as animações CSS de cada cena e fotografa quadro a quadro (o resultado não
   depende da velocidade da máquina). Os comandos de conversão que ele roda, por mídia:

   ```bash
   ffmpeg -framerate 24 -i %04d.png -c:v libx264 -preset slow -crf 27 -pix_fmt yuv420p -movflags +faststart -an NOME.mp4
   ffmpeg -framerate 24 -i %04d.png -c:v libvpx-vp9 -b:v 0 -crf 40 -row-mt 1 -deadline good -cpu-used 2 -pix_fmt yuv420p -an NOME.webm
   ffmpeg -i 0000.png -q:v 4 NOME.jpg
   ```

3. **Orçamento:** o gravador falha se um arquivo passar de **1,5 MB** ou a pasta de **25 MB**. Acima
   disso, encurte a cena ou suba o `-crf`; se ainda assim não couber, a mídia vai para um Blob
   Storage com CDN e a URL entra no `landing.ts` (ver [arquitetura](arquitetura.md#mídias-da-landing)).
4. **Gravação de tela de verdade** (opcional): uma gravação do app rodando (por exemplo
   `ffmpeg -f gdigrab -framerate 24 -i title="dev.kit" bruto.mp4`, só com o banco de demonstração na
   tela) passa pelos mesmos dois comandos de conversão, com `-i bruto.mp4` no lugar dos quadros.
