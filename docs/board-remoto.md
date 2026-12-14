# Board remoto

`/board` lê o [contrato remoto atual](contrato-remoto-v1.md), com autenticação e isolamento por usuário/máquina.
O polling lê máquinas e retrato sem cache e descarta resposta atrasada da seleção anterior. Máquina desconectada
mostra o último estado conhecido; ausência de máquina/retrato, listas vazias e falha de atualização têm estado próprio.

O Board atual reúne projetos, execuções, pendências e artefatos, com Chat/Board em abas no celular. Chat, decisões,
reinício, pacote e preview seguem seus contratos e portões atuais; a fase anterior somente leitura não é reinstalada.
Texto no chat não aprova uma decisão. A revisão exige identidade, login confirmado e SHA conferido, conforme o recurso.
O pacote e as operações locais são pedidos ao host; a página não executa comandos nem publica por conta própria.

## PWA e privacidade

`boardPwa.ts` registra manifesto e worker somente em `/board`. O manifesto declara entrada/escopo do Board, modo
standalone e ícones de 192/512 pixels. A instalação é a oferecida pelo navegador, com HTTPS ou localhost; no iPhone/iPad,
usa-se Compartilhar → Adicionar à Tela de Início. A instalação não envia comando ao desktop.

`board-sw.js` não armazena API, retrato ou sessão. Sem internet, a navegação mostra apenas o aviso de conexão necessária;
nenhum estado privado fica disponível offline. Push recebe identificador opaco, mostra texto fixo e abre o Board,
onde o servidor volta a conferir o acesso. O tema claro atual também vale no aviso offline.

O protótipo de 02/11 tinha botão próprio de instalação e temas claro/escuro locais. Esses componentes e ícones antigos
não substituem o desenho posterior nem são apresentados como equivalência visual. O contrato anterior
`/api/remoto/v1` também não é anunciado como suportado pelo produto atual.

## Verificação

`Board.test.tsx`, `ChatRemoto.test.tsx` e os testes de artefatos/pacote verificam os contratos atuais; `boardWorker.test.ts`
exercita o worker. `web/e2e/board.spec.ts` cobre o retrato real com SQLite temporário, polling, sessão, viewport,
manifesto, instalabilidade em perfil novo, cache vazio e navegação offline sem retrato privado. Executar somente
contra ambiente temporário, sem dados ou perfil de produção. Capturas finais da consolidação devem usar o SHA final;
as imagens históricas do protótipo não são evidência dessa revisão.
