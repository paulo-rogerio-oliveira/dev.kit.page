import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { transferableAbortController } from 'node:util';
import { renderizar } from '../testes/renderizar';
import { API, servidor, tokenDoDev } from '../testes/servidor';
import type { EventoDaConversa, MaquinaRemota, RetratoDaMaquina } from '../api/remoto';
import { destinoDa } from '../sessao';

// O fetch do Node exige o AbortSignal do próprio Node, em vez do construtor do jsdom.
beforeAll(() => vi.stubGlobal('AbortController', transferableAbortController().constructor));
afterAll(() => vi.unstubAllGlobals());

const maquina = (id = 'notebook'): MaquinaRemota => ({
  maquinaId: id, nome: id === 'notebook' ? 'Notebook' : 'Outra máquina', versaoDevKit: '79', origem: 'servico',
  appAberto: true, estadoDoAgente: 'ativo', turnoEmAndamento: false, conectada: true,
  ultimoHeartbeatEm: new Date().toISOString(), retratoGeradoEm: new Date().toISOString(),
});
const retrato = (m = maquina()): RetratoDaMaquina => ({
  maquina: m, recebidoEm: new Date().toISOString(),
  retrato: { contrato: 1, maquinaId: m.maquinaId, geradoEm: new Date().toISOString(),
    pendencias: [{ id: 'p1', tipo: 'pergunta', titulo: 'Integrar o item 20 no projeto?', pergunta: 'Escolha o destino', jaTentei: 'Nota 100 · regressão sem falhas', opcoes: ['Integrar', 'Aguardar'] }],
    projetos: [{ slug: 'projeto', nome: 'Projeto de demonstração', ondaAtual: 10, situacao: 'aprovado',
      repositorios: ['github.com/acme/app-desktop', 'github.com/acme/portal-web'], branch: 'feature/projeto', podeGerarArtefato: true, itens: [
      { numero: 1, titulo: 'Base', onda: 1, situacao: 'integrado' }, { numero: 20, titulo: 'Layout', onda: 10, situacao: 'rodando' },
    ] }],
    fluxos: [{ id: 'f1', nome: 'Item 20 · layout do plano', etapa: 'Implementação', situacao: 'rodando', agente: 'codex' }],
  },
});

function responder(lista = [maquina()]) {
  servidor.use(
    http.get(`${API}/api/remoto/maquinas`, () => HttpResponse.json(lista)),
    http.get(`${API}/api/remoto/maquinas/:id/retrato`, ({ params }) => HttpResponse.json(retrato(maquina(String(params.id))))),
    http.get(`${API}/api/remoto/maquinas/:id/decisoes`, ({ params }) => HttpResponse.json(retrato(maquina(String(params.id))).retrato.pendencias!.map(p => ({ pendencia: p, snapshotId: 'a'.repeat(64), bloqueio: null, resposta: null })))),
    http.get(`${API}/api/remoto/maquinas/:id/conversa`, () => HttpResponse.json({ comandos: [], respostas: [], ultimoEvento: 0 })),
    http.get(`${API}/api/remoto/conversa/eventos`, () => new HttpResponse('', { headers: { 'Content-Type': 'text/event-stream' } })),
  );
}

describe('Board remoto · conversa da task (semana 7, item 4)', () => {
  const comTask = (m = maquina()): RetratoDaMaquina => {
    const r = retrato(m);
    return { ...r, retrato: { ...r.retrato!, fluxos: [
      { id: 'exec-7a1', nome: 'Item 4 · chat da task', etapa: 'Implementação', situacao: 'rodando', agente: 'claude', conversavel: true },
      { id: 'exec-antiga', nome: 'Execução do dev.kit antigo', etapa: 'Avaliação', situacao: 'rodando' },
    ] } };
  };

  it('isola SSE e rascunho ao trocar de task e volta ao Orquestrador ao trocar de máquina com o mesmo id', async () => {
    responder([maquina(), maquina('outra')]);
    const pedidos: Record<string, unknown>[] = [];
    const leituras: string[] = [];
    const agora = new Date().toISOString();
    const eventos: EventoDaConversa[] = ['exec-7a1', 'exec-7b2'].map((sessao, i) => ({
      id: 11 + i, tipo: 'fala', maquinaId: 'notebook', comando: null, resposta: null, em: agora,
      fala: { id: `f-${sessao}`, maquinaId: 'notebook', autor: 'agente', origem: 'desktop', texto: `Evento ${sessao}`,
        comandoId: null, ditaEm: agora, recebidaEm: agora, sessao },
    }));
    servidor.use(
      http.get(`${API}/api/remoto/maquinas/:id/retrato`, ({ params }) => {
        const foto = comTask(maquina(String(params.id)));
        foto.retrato.fluxos = [
          { ...foto.retrato.fluxos![0], nome: params.id === 'outra' ? 'Task da outra máquina' : 'Item 4 · chat da task' },
          { id: 'exec-7b2', nome: 'Outra task atual', etapa: 'Teste', situacao: 'rodando', conversavel: true },
        ];
        return HttpResponse.json(foto);
      }),
      http.get(`${API}/api/remoto/maquinas/:id/sessoes/:sessao/conversa`, ({ params }) => {
        leituras.push(String(params.id));
        return HttpResponse.json({ comandos: [], respostas: [], falas: [], ultimoEvento: 10 });
      }),
      http.get(`${API}/api/remoto/conversa/eventos`, () => new HttpResponse(eventos.map(e =>
        `id: ${e.id}\nevent: fala\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } })),
      http.post(`${API}/api/remoto/comandos`, async ({ request }) => {
        const pedido = await request.json() as Record<string, unknown>;
        pedidos.push(pedido);
        return HttpResponse.json({ ...pedido, estado: 'na-fila', criadoEm: agora, expiraEm: new Date(Date.now() + 600_000).toISOString(),
          entregueEm: null, concluidoEm: null, erro: '' }, { status: 202 });
      }),
    );
    renderizar('/board?aba=chat', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    await userEvent.click(await board.findByRole('button', { name: 'Conversar com a task Item 4 · chat da task' }));
    expect(await screen.findByText('Evento exec-7a1')).toBeInTheDocument();
    expect(screen.queryByText('Evento exec-7b2')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Mensagem à task'), 'Não enviar este rascunho');
    await userEvent.click(board.getByRole('button', { name: 'Conversar com a task Outra task atual' }));
    expect(await screen.findByText('Evento exec-7b2')).toBeInTheDocument();
    expect(screen.queryByText('Evento exec-7a1')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Mensagem à task')).toHaveValue('');
    expect(pedidos.filter(p => p.tipo !== 'catalogo')).toEqual([]);
    await userEvent.type(screen.getByLabelText('Mensagem à task'), 'Pergunta só para esta task{Enter}');
    await waitFor(() => expect(pedidos.filter(p => p.tipo === 'mensagem')).toHaveLength(1));
    expect(pedidos.find(p => p.tipo === 'mensagem')).toMatchObject({ maquinaId: 'notebook', sessao: 'exec-7b2', texto: 'Pergunta só para esta task' });
    await userEvent.selectOptions(screen.getByLabelText('Máquina'), 'outra');
    await board.findByRole('button', { name: 'Conversar com a task Task da outra máquina' });
    await waitFor(() => expect(screen.getByLabelText('Mensagem ao Orquestrador')).toBeEnabled());
    expect(screen.queryByLabelText('Mensagem à task')).not.toBeInTheDocument();
    expect(screen.queryByText('Evento exec-7b2')).not.toBeInTheDocument();
    expect(leituras).not.toContain('outra');
    expect(pedidos.filter(p => p.tipo === 'mensagem')).toHaveLength(1);
  });

  it('preserva timeout, duração, limite e saída parcial no contrato textual existente da task', async () => {
    responder();
    const texto = 'Estado: falhou. Tempo de fila: 7200s; execução: 1s; limite: 1s; motivo: timeout. Saída parcial preservada; não repita o comando.';
    servidor.use(
      http.get(`${API}/api/remoto/maquinas/:id/retrato`, () => HttpResponse.json(comTask())),
      http.get(`${API}/api/remoto/maquinas/:id/sessoes/:sessao/conversa`, ({ params }) => HttpResponse.json({
        comandos: [], respostas: [], ultimoEvento: 0, falas: [{ id: 'timeout-1', maquinaId: 'notebook', autor: 'dev', origem: 'desktop',
          texto, comandoId: null, ditaEm: new Date().toISOString(), recebidaEm: new Date().toISOString(), sessao: params.sessao }],
      })),
    );
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    await userEvent.click(await board.findByRole('button', { name: 'Conversar com a task Item 4 · chat da task' }));
    const chat = within(await screen.findByRole('region', { name: 'Conversa da task Item 4 · chat da task' }));
    expect(await chat.findByText(texto)).toBeInTheDocument();
    expect(chat.getByLabelText('Mensagem à task')).toBeEnabled();
    expect(chat.queryByText('Processo concluído com sucesso')).not.toBeInTheDocument();
  });

  it('a task conversável abre o chat DELA com as últimas falas, e a mensagem vai só como texto com o destino', async () => {
    responder();
    let enviado: Record<string, unknown> | undefined;
    const pedidos: Record<string, unknown>[] = [];
    const agora = Date.now();
    servidor.use(
      http.get(`${API}/api/remoto/maquinas/:id/retrato`, ({ params }) => HttpResponse.json(comTask(maquina(String(params.id))))),
      http.get(`${API}/api/matrix`, () => HttpResponse.json([])),
      http.get(`${API}/api/remoto/maquinas/:id/sessoes/:sessao/conversa`, ({ params }) => HttpResponse.json({
        comandos: [], respostas: [], ultimoEvento: 0, falas: params.sessao !== 'exec-7a1' ? [] : [
          { id: 'ft-1', maquinaId: 'notebook', autor: 'dev', origem: 'desktop', texto: 'Comece pelo contrato da API.', comandoId: null, ditaEm: new Date(agora - 120_000).toISOString(), recebidaEm: new Date().toISOString(), sessao: 'exec-7a1' },
          { id: 'ft-2', maquinaId: 'notebook', autor: 'agente', origem: 'desktop', texto: 'Contrato feito; rodando os testes da API.', comandoId: null, ditaEm: new Date(agora - 60_000).toISOString(), recebidaEm: new Date().toISOString(), sessao: 'exec-7a1' },
        ],
      })),
      http.post(`${API}/api/remoto/comandos`, async ({ request }) => {
        enviado = await request.json() as Record<string, unknown>;
        pedidos.push(enviado);
        return HttpResponse.json({ id: enviado.id, maquinaId: 'notebook', tipo: enviado.tipo, texto: enviado.texto, dispositivo: 'navegador', estado: 'na-fila',
          criadoEm: new Date().toISOString(), expiraEm: new Date(Date.now() + 600_000).toISOString(), entregueEm: null, concluidoEm: null, erro: '', sessao: enviado.sessao ?? null }, { status: 202 });
      }),
    );
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    // A execução do dev.kit antigo não abre conversa: fica como antes, só informativa.
    expect(await board.findByText('Execução do dev.kit antigo')).toBeInTheDocument();
    expect(board.queryByRole('button', { name: 'Conversar com a task Execução do dev.kit antigo' })).not.toBeInTheDocument();

    // Impactos mantém sua ação própria: abrir o recorte não abre a conversa nem envia mensagem.
    await userEvent.click(board.getAllByRole('button', { name: 'Impactos' })[0]);
    const impactos = within(await screen.findByRole('dialog', { name: 'Impactos da task' }));
    expect(await impactos.findByText(/Nenhum recorte vinculado/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Conversa da task Item 4 · chat da task' })).not.toBeInTheDocument();
    expect(pedidos.filter(p => p.tipo !== 'catalogo')).toEqual([]);
    await userEvent.click(impactos.getByRole('button', { name: 'Fechar painel' }));

    await userEvent.type(screen.getByLabelText('Mensagem ao Orquestrador'), 'Rascunho do Orquestrador');
    await userEvent.click(screen.getByRole('button', { name: '# Work item' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Work item' }), '812');
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar contexto' }));
    await userEvent.click(board.getByRole('button', { name: 'Conversar com a task Item 4 · chat da task' }));
    const chat = within(await screen.findByRole('region', { name: 'Conversa da task Item 4 · chat da task' }));
    expect(chat.getByText('Agente da task · Implementação · claude')).toBeInTheDocument();
    const log = within(chat.getByRole('log', { name: 'Mensagens da task Item 4 · chat da task' }));
    expect(await log.findByText('Contrato feito; rodando os testes da API.')).toBeInTheDocument();
    expect(log.getByText(/^Agente · no dev.kit/)).toBeInTheDocument();
    expect(log.getByText(/^Você · no dev.kit/)).toBeInTheDocument();
    // O chat do Orquestrador sai de cena enquanto a task está aberta.
    expect(screen.queryByRole('region', { name: 'Orquestrador' })).not.toBeInTheDocument();

    await userEvent.type(chat.getByLabelText('Mensagem à task'), 'Rode só os testes do Board.');
    await userEvent.click(chat.getByRole('button', { name: 'Enviar à task' }));
    await waitFor(() => expect(enviado).toMatchObject({ maquinaId: 'notebook', tipo: 'mensagem', texto: 'Rode só os testes do Board.', sessao: 'exec-7a1' }));
    // Só texto: nada de fluxo, agente ou parâmetro na mensagem à task.
    expect(enviado).not.toHaveProperty('fluxo');
    expect(enviado).not.toHaveProperty('parametros');
    expect(await log.findByText('Rode só os testes do Board.')).toBeInTheDocument();
    expect(log.getByText('aguardando o dev.kit')).toBeInTheDocument();

    await userEvent.click(chat.getByRole('button', { name: '‹ Orquestrador' }));
    expect(await screen.findByRole('region', { name: 'Orquestrador' })).toBeInTheDocument();
    expect(screen.getByLabelText('Mensagem ao Orquestrador')).toHaveValue('Rascunho do Orquestrador');
    expect(screen.getByRole('button', { name: '# Work item' })).toHaveTextContent('# 812');
    expect(screen.queryByText('Rode só os testes do Board.')).not.toBeInTheDocument();
  });
});

describe('Board remoto', () => {
  it('selecionar projeto lista somente suas execuções e mantém as avulsas acessíveis', async () => {
    responder();
    const foto = retrato();
    foto.retrato.projetos = [
      { slug: 'alpha', nome: 'Projeto Alpha', situacao: 'aprovado', ondaAtual: 1, itens: [] },
      { slug: 'beta', nome: 'Projeto Beta', situacao: 'aprovado', ondaAtual: 1, itens: [] },
    ];
    foto.retrato.fluxos = [
      { id: 'a', nome: 'Task Alpha', etapa: 'Implementação', situacao: 'rodando', projeto: 'alpha' },
      { id: 'b', nome: 'Task Beta', etapa: 'Implementação', situacao: 'rodando', projeto: 'beta' },
      { id: 'c', nome: 'Task Avulsa', etapa: 'Implementação', situacao: 'rodando' },
    ];
    servidor.use(http.get(`${API}/api/remoto/maquinas/:id/retrato`, () => HttpResponse.json(foto)));
    renderizar('/board', tokenDoDev());
    const projetos = await screen.findByRole('combobox', { name: 'Projetos em execução' });
    await userEvent.selectOptions(projetos, 'alpha');
    expect(screen.getByText('Task Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Task Beta')).not.toBeInTheDocument();
    expect(screen.queryByText('Task Avulsa')).not.toBeInTheDocument();
    await userEvent.selectOptions(projetos, '-');
    expect(screen.getByText('Task Avulsa')).toBeInTheDocument();
    expect(screen.queryByText('Task Alpha')).not.toBeInTheDocument();
    await userEvent.selectOptions(projetos, '');
    expect(screen.getByText('Task Alpha')).toBeInTheDocument();
    expect(screen.getByText('Task Beta')).toBeInTheDocument();
  });

  it('preserva a notificação após login e recusa destino externo', () => {
    expect(destinoDa(tokenDoDev(), '/board?notificacao=' + 'a'.repeat(32))).toBe('/board?notificacao=' + 'a'.repeat(32));
    expect(destinoDa(tokenDoDev(), '//evil.test/board')).toBe('/conta'); // o início do usuário (projeto sync)
  });

  it('abre diretamente a revisão da aprovação indicada pelo push sem autorizar nenhum ato', async () => {
    responder(); const id = 'a'.repeat(32);
    servidor.use(
      http.get(`${API}/api/remoto/push/entregas/${id}`, () => HttpResponse.json({ maquinaId: 'notebook', pendenciaId: 'p1', snapshotId: 'b'.repeat(64) })),
      http.get(`${API}/api/remoto/maquinas/:id/decisoes`, () => HttpResponse.json([{ pendencia: { id: 'p1', tipo: 'aprovacao', titulo: 'Revisar este snapshot?' }, snapshotId: 'b'.repeat(64), bloqueio: null, resposta: null }])),
    );
    renderizar('/board?notificacao=' + id, tokenDoDev());
    expect(await screen.findByRole('main', { name: 'Revisão da decisão' })).toBeInTheDocument();
    // (semana 7) Abrir a revisão não decide: o ato só sai no clique explícito, e não há mais o código do segundo fator.
    expect(screen.getByRole('button', { name: 'Aprovar este SHA' })).toBeEnabled();
    expect(screen.queryByLabelText('Código de 6 dígitos')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('notificação de pergunta seleciona a máquina e dá foco à pergunta atual', async () => {
    responder([maquina(), maquina('outra')]); const id = 'c'.repeat(32);
    servidor.use(http.get(`${API}/api/remoto/push/entregas/${id}`, () => HttpResponse.json({ maquinaId: 'outra', pendenciaId: 'p1', snapshotId: 'a'.repeat(64) })));
    renderizar('/board?aba=chat&notificacao=' + id, tokenDoDev());
    await waitFor(() => expect(screen.getByLabelText('Máquina')).toHaveValue('outra'));
    await waitFor(() => expect(document.getElementById('board-decisao-p1')).toHaveFocus());
    expect(await screen.findByText(/Decisão aberta a partir da notificação/)).toBeInTheDocument();
    // O cartão apontado pela notificação já vem com os detalhes abertos.
    expect(within(document.getElementById('board-decisao-p1')!).getByRole('button', { name: 'Ocultar detalhes' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(document.getElementById('board-decisao-p1')!).getByRole('button', { name: 'Integrar' })).toBeInTheDocument();
  });

  it('notificação resolvida ou de outra conta informa indisponibilidade sem abrir aprovação', async () => {
    responder(); const id = 'd'.repeat(32);
    servidor.use(http.get(`${API}/api/remoto/push/entregas/${id}`, () => HttpResponse.json({ detail: 'Esta decisão não está mais pendente ou não pertence à sua conta.' }, { status: 404 })));
    renderizar('/board?notificacao=' + id, tokenDoDev());
    expect(await screen.findByText(/Esta decisão não está mais pendente/)).toBeInTheDocument();
    expect(screen.queryByRole('main', { name: 'Revisão da decisão' })).not.toBeInTheDocument();
  });
  it('exige login e preserva o destino do desenvolvedor após autenticar', async () => {
    renderizar('/board');
    expect(await screen.findByRole('heading', { name: /Entrar/i })).toBeInTheDocument();
    expect(destinoDa(tokenDoDev(), '/board')).toBe('/board');
  });

  it('mostra o retrato, progresso, execuções e opções auditadas no Board e no Chat', async () => {
    responder();
    const chamadas: Request[] = [];
    const registrar = ({ request }: { request: Request }) => { chamadas.push(request.clone()); };
    servidor.events.on('request:start', registrar);
    try {
      renderizar('/board', tokenDoDev());
      // A decisão aparece só no painel (remote-control-v3, item 3): o chat não renderiza aprovação.
      expect(await screen.findAllByText('Integrar o item 20 no projeto?')).toHaveLength(1);
      expect(within(screen.getByRole('region', { name: 'Orquestrador' })).queryByText('Integrar o item 20 no projeto?')).not.toBeInTheDocument();
      // No painel o cartão nasce recolhido: as opções aparecem depois do Ver detalhes.
      expect(screen.queryAllByRole('button', { name: 'Integrar' })).toHaveLength(0);
      await userEvent.click(within(screen.getByRole('complementary', { name: 'Board' })).getByRole('button', { name: 'Ver detalhes' }));
      expect(screen.getAllByRole('button', { name: 'Integrar' })).toHaveLength(1);
      expect(within(screen.getByRole('complementary', { name: 'Board' })).getByText('Pergunta')).toBeInTheDocument();
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
      expect(screen.getByText('Item 20 · layout do plano')).toBeInTheDocument();
      expect(screen.getByText(/Implementação · codex/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Enviar mensagem' })).toBeDisabled();
      await waitFor(() => expect(screen.getByLabelText('Mensagem ao Orquestrador')).toBeEnabled());
      // (item 8) Com o dev.kit aberto e a máquina conectada, o Reiniciar vai ao serviço — sem clique, nada é escrito. Ele mora
      // no cabeçalho do Orquestrador, com o selo do chat (proposta chat-remoto v016): o topo fica só com o estado da máquina, e
      // o rodapé saiu — o "Ligar e Reiniciar…" é a dica do botão.
      const orquestrador = within(screen.getByRole('region', { name: 'Orquestrador' }));
      expect(orquestrador.getByRole('button', { name: 'Reiniciar dev.kit' })).toBeEnabled();
      expect(orquestrador.getByRole('button', { name: 'Reiniciar dev.kit' })).toHaveAttribute('title', expect.stringContaining('Ligar e Reiniciar são executados pelo serviço do dev.kit na máquina.'));
      expect(document.querySelector('.br-top button')).toBeNull();
      expect(orquestrador.getByText('Texto do chat não aprova')).toBeInTheDocument();
      expect(orquestrador.getByText('Chat não aprova · decisões auditadas')).toBeInTheDocument();
      expect(document.querySelector('footer')).toBeNull();
      expect(screen.getByRole('button', { name: 'Trocar fluxo' })).toBeEnabled();
      // (repo-e-matriz · item 9, pedido do dev de 27/12 19:22) Sem a identidade no cabeçalho do chat: o avatar, o
      // "Orquestrador" e o "Mesma conversa do Board do dev.kit" saíram; o selo e o Reiniciar continuam.
      expect(orquestrador.queryByText('Mesma conversa do Board do dev.kit')).not.toBeInTheDocument();
      expect(orquestrador.queryByText('Orquestrador', { selector: 'b' })).not.toBeInTheDocument();
      expect(document.querySelector('.br-chat .br-chathead .br-logo')).toBeNull();
      // O terminal e a linha das iterações nunca existiram no Board do site: nada a tirar, e nada aparece.
      expect(screen.queryByText(/Terminal do Orquestrador/)).not.toBeInTheDocument();
      expect(screen.queryByText(/iteração\(ões\) disponíveis no combo/)).not.toBeInTheDocument();
      expect(chamadas.length).toBeGreaterThan(0);
      expect(chamadas.every(r => r.headers.has('Authorization'))).toBe(true);
      // (remote-control-v3) A única escrita sem clique é o handshake do catálogo dos atalhos: ele pede, não executa nada.
      const escritas = chamadas.filter(r => r.method !== 'GET');
      expect(escritas.length).toBeLessThanOrEqual(1);
      for (const r of escritas) {
        expect([r.method, new URL(r.url).pathname]).toEqual(['POST', '/api/remoto/comandos']);
        expect(await r.json()).toMatchObject({ tipo: 'catalogo', texto: '' });
      }
    } finally { servidor.events.removeListener('request:start', registrar); }
  });

  it('responde com o botão do snapshot e mostra o registro comum sem segundo fator', async () => {
    responder();
    let recebido: unknown;
    servidor.use(http.post(`${API}/api/remoto/maquinas/:id/decisoes/:pendencia`, async ({ request }) => {
      recebido = await request.json();
      return HttpResponse.json({ id: 1, maquinaId: 'notebook', pendenciaId: 'p1', snapshotId: 'a'.repeat(64), acao: 'responder', opcao: 'Aguardar', em: new Date().toISOString(), segundoFator: false, estado: 'registrada' });
    }));
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    await userEvent.click(await board.findByRole('button', { name: 'Ver detalhes' }));
    await userEvent.click(board.getByRole('button', { name: 'Aguardar' }));
    expect(recebido).toEqual({ snapshotId: 'a'.repeat(64), acao: 'responder', opcao: 'Aguardar', dispositivo: 'navegador' });
    expect(await board.findByRole('status')).toHaveTextContent('Resposta: Aguardar registrada');
    expect(board.queryByRole('button', { name: 'Aguardar' })).not.toBeInTheDocument();
  });

  it('o × dispensa o card só no site, o filtro Dispensadas o traz de volta e o Restaurar o devolve', async () => {
    responder();
    const pedidos: Array<{ pendencia: string; corpo: unknown }> = [];
    servidor.use(http.post(`${API}/api/remoto/maquinas/:id/decisoes/:pendencia`, async ({ request, params }) => {
      const corpo = await request.json() as { acao: string };
      pedidos.push({ pendencia: String(params.pendencia), corpo });
      return HttpResponse.json({ maquinaId: 'notebook', pendenciaId: String(params.pendencia), dispensada: corpo.acao === 'dispensar', em: new Date().toISOString() });
    }));
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    await userEvent.click(await board.findByRole('button', { name: 'Dispensar Integrar o item 20 no projeto?' }));
    await waitFor(() => expect(board.queryByRole('region', { name: 'Integrar o item 20 no projeto?' })).not.toBeInTheDocument());
    expect(pedidos).toEqual([{ pendencia: 'p1', corpo: { acao: 'dispensar' } }]);
    expect(board.getByRole('heading', { name: 'Precisa de você · 0' })).toBeInTheDocument();
    expect(board.getByText(/as outras foram dispensadas no site/)).toBeInTheDocument();

    await userEvent.click(within(board.getByRole('group', { name: 'Filtro das pendências' })).getByRole('button', { name: /Dispensadas/ }));
    const cartao = within(board.getByRole('region', { name: 'Integrar o item 20 no projeto?' }));
    await userEvent.click(cartao.getByRole('button', { name: 'Restaurar' }));
    expect(pedidos.at(-1)).toEqual({ pendencia: 'p1', corpo: { acao: 'restaurar' } });
    await userEvent.click(within(board.getByRole('group', { name: 'Filtro das pendências' })).getByRole('button', { name: 'Pendentes' }));
    expect(board.getByRole('heading', { name: 'Precisa de você · 1' })).toBeInTheDocument();
    expect(board.getByRole('region', { name: 'Integrar o item 20 no projeto?' })).toBeInTheDocument();
  });

  it('o painel de projetos lista os em andamento, e o Mostrar concluídos traz os em fechamento e os concluídos', async () => {
    responder();
    const item = (numero: number, situacao: string) => ({ numero, titulo: `Item ${numero}`, onda: 1, situacao });
    servidor.use(http.get(`${API}/api/remoto/maquinas/:id/retrato`, () => {
      const r = retrato();
      return HttpResponse.json({ ...r, retrato: { ...r.retrato, projetos: [
        { slug: 'andando', nome: 'Projeto em andamento', ondaAtual: 1, situacao: 'aprovado', itens: [item(1, 'integrado'), item(2, 'rodando')] },
        { slug: 'fechando', nome: 'Projeto em fechamento', ondaAtual: 1, situacao: 'fechando', itens: [item(1, 'integrado')] },
        { slug: 'feito', nome: 'Projeto concluído', ondaAtual: 1, situacao: 'concluido', itens: [item(1, 'integrado')] },
      ] } });
    }));
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    expect(await board.findByRole('link', { name: 'Abrir Projeto em andamento' })).toBeInTheDocument();
    expect(board.queryByRole('link', { name: 'Abrir Projeto em fechamento' })).not.toBeInTheDocument();
    expect(board.queryByRole('link', { name: 'Abrir Projeto concluído' })).not.toBeInTheDocument();
    await userEvent.click(board.getByRole('checkbox', { name: /Mostrar concluídos \(2\)/ }));
    expect(board.getByRole('link', { name: 'Abrir Projeto em fechamento' })).toHaveTextContent('em fechamento · todos os itens integrados');
    expect(board.getByRole('link', { name: 'Abrir Projeto concluído' })).toHaveTextContent('incorporado ao projeto');
  });

  describe('card do projeto enxuto e Acompanhar (repo-e-matriz · item 9, proposta nd-board-com-dados v16)', () => {
    const comProjetos = () => {
      const foto = retrato();
      foto.retrato.projetos = [
        { ...foto.retrato.projetos![0], slug: 'alpha', nome: 'Projeto Alpha', artefatos: [] },
        { slug: 'beta', nome: 'Projeto Beta', situacao: 'aguardando', ondaAtual: 1, itens: [{ numero: 1, titulo: 'Só planejado', onda: 1, situacao: 'planejado' }] },
      ];
      foto.retrato.fluxos = [
        { id: 'a', nome: 'Task Alpha', etapa: 'Implementação', situacao: 'rodando', projeto: 'alpha' },
        { id: 'c', nome: 'Task Avulsa', etapa: 'Implementação', situacao: 'rodando' },
      ];
      servidor.use(http.get(`${API}/api/remoto/maquinas/:id/retrato`, () => HttpResponse.json(foto)),
        // O painel do pacote aberto pelo menu consulta o projeto no site: aqui ele ainda não sincronizou.
        http.get(`${API}/api/projetos/resumos`, () => HttpResponse.json([])));
    };

    it('o card mostra só o ↗ Acompanhar e o ···; o pacote e o preview local ficam fora até o Ver pacote do menu', async () => {
      responder(); comProjetos();
      renderizar('/board', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      const card = within((await painel.findByRole('link', { name: 'Abrir Projeto Alpha' })).closest('.br-proj-card') as HTMLElement);
      expect(card.getByRole('button', { name: 'Acompanhar Projeto Alpha' })).toBeEnabled();
      expect(card.getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(['Acompanhar Projeto Alpha', 'Mais ações de Projeto Alpha']);
      expect(card.queryByRole('button', { name: 'Ver pacote do projeto' })).not.toBeInTheDocument();
      expect(card.queryByRole('button', { name: 'Gerar pacote' })).not.toBeInTheDocument();
      expect(card.queryByRole('region', { name: /Artefatos de/ })).not.toBeInTheDocument();
      // O menu tem as demais ações que o site oferece, pelo teclado também.
      card.getByRole('button', { name: 'Mais ações de Projeto Alpha' }).focus();
      await userEvent.keyboard('{ArrowDown}');
      const menu = within(card.getByRole('menu', { name: 'Mais ações de Projeto Alpha' }));
      expect(menu.getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Editar projeto', 'Ver pacote do projeto', 'Gerar pacote']);
      expect(menu.getByRole('menuitem', { name: 'Editar projeto' })).toHaveFocus();
      await userEvent.keyboard('{ArrowDown}{Enter}');
      expect(card.getByRole('button', { name: 'Mais ações de Projeto Alpha' })).toHaveFocus();
      expect(card.getByRole('button', { name: 'Recolher pacote' })).toBeInTheDocument();
      // O mesmo item do menu recolhe; o projeto que a máquina não anuncia para pacote tem o Gerar desligado com o motivo.
      await userEvent.click(card.getByRole('button', { name: 'Mais ações de Projeto Alpha' }));
      await userEvent.click(card.getByRole('menuitem', { name: 'Recolher pacote' }));
      expect(card.queryByRole('button', { name: 'Recolher pacote' })).not.toBeInTheDocument();
      const beta = within((painel.getByRole('link', { name: 'Abrir Projeto Beta' })).closest('.br-proj-card') as HTMLElement);
      await userEvent.click(beta.getByRole('button', { name: 'Mais ações de Projeto Beta' }));
      expect(beta.getByRole('menuitem', { name: 'Gerar pacote' })).toBeDisabled();
      expect(beta.getByRole('menuitem', { name: 'Gerar pacote' })).toHaveAttribute('title', 'Esta máquina não anunciou a geração de pacote para este projeto.');
      await userEvent.keyboard('{Escape}');
      expect(beta.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('↗ Acompanhar filtra o Executando pelo projeto, grava na URL e leva o foco; o projeto sem execução tem o vazio próprio', async () => {
      responder(); comProjetos();
      renderizar('/board', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      await painel.findByText('Task Avulsa');
      await userEvent.click(painel.getByRole('button', { name: 'Acompanhar Projeto Alpha' }));
      const executando = painel.getByRole('heading', { name: /^Executando · 1/ });
      expect(executando).toHaveFocus();
      expect(painel.getByRole('combobox', { name: 'Projetos em execução' })).toHaveValue('alpha');
      expect(painel.getByText('Task Alpha')).toBeInTheDocument();
      expect(painel.queryByText('Task Avulsa')).not.toBeInTheDocument();
      // O projeto sem execução aberta: o mesmo filtro, com o vazio próprio e a opção dele no combo.
      await userEvent.click(painel.getByRole('button', { name: 'Acompanhar Projeto Beta' }));
      expect(painel.getByRole('combobox', { name: 'Projetos em execução' })).toHaveValue('beta');
      expect(within(painel.getByRole('combobox', { name: 'Projetos em execução' })).getByRole('option', { name: 'Projeto Beta · 0' })).toBeInTheDocument();
      expect(painel.getByText('Nenhuma execução deste projeto no período.')).toBeInTheDocument();
      expect(painel.queryByText('Task Alpha')).not.toBeInTheDocument();
      // O combo volta a Todos e tira o filtro da URL.
      await userEvent.selectOptions(painel.getByRole('combobox', { name: 'Projetos em execução' }), '');
      expect(painel.getByText('Task Alpha')).toBeInTheDocument();
      expect(painel.getByText('Task Avulsa')).toBeInTheDocument();
    });

    it('quem chega pelo link do Acompanhar de Projetos abre o Executando já filtrado; o slug desconhecido mostra todos', async () => {
      responder(); comProjetos();
      const { unmount } = renderizar('/remote-control?aba=board&acompanhar=alpha', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      expect(await painel.findByText('Task Alpha')).toBeInTheDocument();
      expect(painel.queryByText('Task Avulsa')).not.toBeInTheDocument();
      await waitFor(() => expect(painel.getByRole('heading', { name: /^Executando · 1/ })).toHaveFocus());
      unmount();
      renderizar('/remote-control?aba=board&acompanhar=inexistente', tokenDoDev());
      const outro = within(await screen.findByRole('complementary', { name: 'Board' }));
      expect(await outro.findByText('Task Avulsa')).toBeInTheDocument();
      expect(outro.getByText('Task Alpha')).toBeInTheDocument();
      expect(outro.getByRole('combobox', { name: 'Projetos em execução' })).toHaveValue('');
    });
  });

  // (runners · item 6, F10) As ondas que encerraram com item retirado por decisão humana (no retrato, ainda "planejado": limite
  // F5) levam o projeto a fechamento, mas o card não diz "todos os itens integrados" — nem com zero integrados.
  it('o projeto em fechamento com item retirado diz ondas encerradas e não todos os itens integrados', async () => {
    responder();
    const item = (numero: number, situacao: string) => ({ numero, titulo: `Item ${numero}`, onda: numero, situacao });
    servidor.use(http.get(`${API}/api/remoto/maquinas/:id/retrato`, () => {
      const r = retrato();
      return HttpResponse.json({ ...r, retrato: { ...r.retrato, projetos: [
        { slug: 'misto', nome: 'Projeto misto', ondaAtual: 2, situacao: 'fechando', itens: [item(1, 'integrado'), item(2, 'planejado')] },
        { slug: 'retirados', nome: 'Projeto retirado', ondaAtual: 2, situacao: 'fechando', itens: [item(1, 'planejado'), item(2, 'planejado')] },
      ] } });
    }));
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    await userEvent.click(await board.findByRole('checkbox', { name: /Mostrar concluídos \(2\)/ }));
    const misto = board.getByRole('link', { name: 'Abrir Projeto misto' });
    expect(misto).toHaveTextContent('em fechamento · ondas encerradas · 1 de 2 integrados');
    expect(misto).not.toHaveTextContent('todos os itens integrados');
    const retirados = board.getByRole('link', { name: 'Abrir Projeto retirado' });
    expect(retirados).toHaveTextContent('em fechamento · ondas encerradas · 0 de 2 integrados');
    expect(retirados).not.toHaveTextContent('todos os itens integrados');
  });

  it('(boards-estados, item 5) o card separa o aprovado que aguarda disparo do em execução e diz onde aprovar e disparar', async () => {
    responder();
    const item = (numero: number, situacao: string, onda = 1) => ({ numero, titulo: `Item ${numero}`, onda, situacao });
    servidor.use(http.get(`${API}/api/remoto/maquinas/:id/retrato`, () => {
      const r = retrato();
      return HttpResponse.json({ ...r, retrato: { ...r.retrato, projetos: [
        { slug: 'aprovado', nome: 'Aprovado sem disparo', ondaAtual: 1, situacao: 'aprovado', itens: [item(1, 'planejado'), item(2, 'planejado', 2)] },
        { slug: 'disparado', nome: 'Disparado sem item iniciado', ondaAtual: 1, situacao: 'aprovado', itens: [item(1, 'planejado')] },
        { slug: 'andando', nome: 'Em execução', ondaAtual: 1, situacao: 'aprovado', itens: [item(1, 'integrado'), item(2, 'rodando', 2)] },
        { slug: 'aguardando', nome: 'Aguardando aprovação', ondaAtual: 0, situacao: 'aguardando', itens: [item(1, 'planejado')] },
        { slug: 'pausado', nome: 'Pausado', ondaAtual: 2, situacao: 'pausado', itens: [item(1, 'integrado'), item(2, 'planejado', 2)] },
      ], fluxos: [{ id: 'f9', nome: 'Item 1 · começo', etapa: 'Implementação', situacao: 'rodando', projeto: 'disparado', item: 1 }] } });
    }));
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    expect(await board.findByRole('link', { name: 'Abrir Aprovado sem disparo' })).toHaveTextContent('aprovado · aguardando disparo');
    expect(board.getByRole('link', { name: 'Abrir Disparado sem item iniciado' })).toHaveTextContent('em execução · onda 1 de 1 · 0 rodando');
    expect(board.getByRole('link', { name: 'Abrir Em execução' })).toHaveTextContent('em execução · onda 1 de 2 · 1 rodando');
    expect(board.getByRole('link', { name: 'Abrir Aguardando aprovação' })).toHaveTextContent('aguardando aprovação');
    expect(board.getByRole('link', { name: 'Abrir Pausado' })).toHaveTextContent('pausado · onda 2 de 2');
    expect(board.getByText(/Aprovar o plano e disparar o projeto também viram pedido, na página do projeto/)).toBeInTheDocument();
    expect(board.queryByText(/Aprovar e disparar continuam no dev\.kit/)).not.toBeInTheDocument();
    expect(board.queryByRole('button', { name: /Aprovar|Disparar/ })).not.toBeInTheDocument();
  });

  it('(boards-estados r3) a marca de disparo do retrato põe o aprovado em execução; sem ela, a derivação de antes', async () => {
    responder();
    const item = (numero: number, situacao: string, onda = 1) => ({ numero, titulo: `Item ${numero}`, onda, situacao });
    const disparadoEm = '2026-11-27T19:40:00Z';
    servidor.use(http.get(`${API}/api/remoto/maquinas/:id/retrato`, () => {
      const r = retrato();
      return HttpResponse.json({ ...r, retrato: { ...r.retrato, fluxos: [], projetos: [
        { slug: 'com-marca', nome: 'Disparado pela marca', ondaAtual: 1, situacao: 'aprovado', disparadoEm, itens: [item(1, 'planejado'), item(2, 'planejado', 2)] },
        { slug: 'marca-nula', nome: 'Marca nula', ondaAtual: 1, situacao: 'aprovado', disparadoEm: null, itens: [item(1, 'planejado')] },
        { slug: 'sem-campo', nome: 'Sem o campo', ondaAtual: 1, situacao: 'aprovado', itens: [item(1, 'planejado')] },
        { slug: 'sem-marca-andando', nome: 'Sem marca andando', ondaAtual: 1, situacao: 'aprovado', itens: [item(1, 'rodando'), item(2, 'planejado', 2)] },
        { slug: 'pausado', nome: 'Pausado com marca', ondaAtual: 2, situacao: 'pausado', disparadoEm, itens: [item(1, 'integrado'), item(2, 'planejado', 2)] },
      ] } });
    }));
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    expect(await board.findByRole('link', { name: 'Abrir Disparado pela marca' })).toHaveTextContent('em execução · onda 1 de 2 · 0 rodando');
    expect(board.getByRole('link', { name: 'Abrir Marca nula' })).toHaveTextContent('aprovado · aguardando disparo');
    expect(board.getByRole('link', { name: 'Abrir Sem o campo' })).toHaveTextContent('aprovado · aguardando disparo');
    expect(board.getByRole('link', { name: 'Abrir Sem marca andando' })).toHaveTextContent('em execução · onda 1 de 2 · 1 rodando');
    expect(board.getByRole('link', { name: 'Abrir Pausado com marca' })).toHaveTextContent('pausado · onda 2 de 2');
    expect(board.getByRole('link', { name: 'Abrir Pausado com marca' })).not.toHaveTextContent('em execução');
  });

  it('a decisão já dispensada vem marcada da API e fica fora da contagem', async () => {
    responder();
    servidor.use(http.get(`${API}/api/remoto/maquinas/:id/decisoes`, ({ request }) => {
      expect(new URL(request.url).searchParams.get('dispensadas')).toBe('true');
      return HttpResponse.json(retrato().retrato.pendencias!.map(p => ({ pendencia: p, snapshotId: 'a'.repeat(64), bloqueio: null, resposta: null, dispensada: true })));
    }));
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    expect(await board.findByRole('heading', { name: 'Precisa de você · 0' })).toBeInTheDocument();
    expect(board.queryByRole('region', { name: 'Integrar o item 20 no projeto?' })).not.toBeInTheDocument();
    expect(within(board.getByRole('group', { name: 'Filtro das pendências' })).getByRole('button', { name: /Dispensadas/ })).toHaveTextContent('Dispensadas 1');
  });

  it('o card de Design mostra a miniatura da última versão e o clique abre o modal', async () => {
    responder();
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='), c => c.charCodeAt(0));
    servidor.use(
      http.get(`${API}/api/remoto/maquinas/:id/catalogo`, () => HttpResponse.json({ maquinaId: 'notebook', recebidoEm: new Date().toISOString(), catalogo: {
        contrato: 1, maquinaId: 'notebook', geradoEm: new Date().toISOString(), comandoId: null, workItems: [], repositorios: [], fluxos: [], projetos: [],
        designs: [{ nome: 'dev.kit.page', telas: 2, repositorio: 'github.com/empresa/dev.kit.page', miniatura: '/api/design/dev-kit-page/chat-remoto/v16' }] } })),
      http.get(`${API}/api/design/dev-kit-page/chat-remoto/v16`, () => new HttpResponse(png, { headers: { 'Content-Type': 'image/png' } })),
    );
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    await userEvent.click(await board.findByRole('button', { name: 'Ampliar dev.kit.page · última versão' }));
    const modal = await screen.findByRole('dialog', { name: 'dev.kit.page · última versão' });
    expect(await within(modal).findByRole('img', { name: 'dev.kit.page · última versão' })).toHaveAttribute('src', 'blob:teste');
    await userEvent.click(within(modal).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(board.getByRole('link', { name: 'Abrir o design de dev.kit.page' })).toBeInTheDocument();
  });

  it('a autorização mostra o escopo exato e sai com o login confirmado, sem segundo fator, como autorizar', async () => {
    responder();
    let recebido: unknown;
    const escopo = { ato: 'executar-comando', alvo: '#515 Implementar', comando: 'dotnet test tests/App.Tests' };
    servidor.use(
      http.get(`${API}/api/remoto/maquinas/:id/decisoes`, () => HttpResponse.json([{ pendencia: { id: 'p1', tipo: 'autorizacao', titulo: 'Comando bloqueado', escopo }, snapshotId: 'c'.repeat(64), bloqueio: null, resposta: null }])),
      http.post(`${API}/api/remoto/maquinas/:id/decisoes/:pendencia`, async ({ request }) => { recebido = await request.json(); return HttpResponse.json({ id: 2, acao: 'autorizar', em: new Date().toISOString(), segundoFator: false, estado: 'registrada' }); }),
    );
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    expect(await board.findByText('Autorização')).toBeInTheDocument();
    await userEvent.click(board.getByRole('button', { name: 'Autorizar' }));
    const escopoNaTela = within(await screen.findByLabelText('Escopo da autorização'));
    expect(escopoNaTela.getByText('Executar o comando')).toBeInTheDocument();
    expect(escopoNaTela.getByText('dotnet test tests/App.Tests')).toBeInTheDocument();
    expect(recebido).toBeUndefined();
    expect(screen.queryByLabelText('Código de 6 dígitos')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Autorizar este pedido' }));
    await waitFor(() => expect(recebido).toEqual({ snapshotId: 'c'.repeat(64), acao: 'autorizar', dispositivo: 'navegador' }));
    expect(await screen.findAllByText(/login confirmado · pelo|login confirmado\./)).not.toHaveLength(0);
  });

  it('arquivar as tasks pedidas pelo Orquestrador mostra a lista e a decisão no celular leva o dispositivo', async () => {
    responder();
    const celular = vi.spyOn(window, 'matchMedia').mockImplementation(consulta => ({ matches: consulta === '(max-width:700px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
    onTestFinished(() => celular.mockRestore());
    let recebido: unknown;
    const escopo = { ato: 'arquivar-tasks', alvo: 'Orquestrador', itens: ['#901', '#902'], comando: 'devcli sessao --acao arquivar --alvo #901,#902 --aplicar' };
    servidor.use(
      http.get(`${API}/api/remoto/maquinas/:id/decisoes`, () => HttpResponse.json([{ pendencia: { id: 'p1', tipo: 'autorizacao', titulo: 'Arquivar 2 task(s) pedidas pelo Orquestrador', escopo }, snapshotId: 'd'.repeat(64), bloqueio: null, resposta: null }])),
      http.post(`${API}/api/remoto/maquinas/:id/decisoes/:pendencia`, async ({ request }) => { recebido = await request.json(); return HttpResponse.json({ id: 3, acao: 'autorizar', em: new Date().toISOString(), segundoFator: false, estado: 'registrada', dispositivo: 'celular' }); }),
    );
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    await userEvent.click(await board.findByRole('button', { name: 'Autorizar' }));
    const escopoNaTela = within(await screen.findByLabelText('Escopo da autorização'));
    expect(escopoNaTela.getByText('Arquivar as tasks')).toBeInTheDocument();
    expect(escopoNaTela.getByText('#901, #902')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Autorizar este pedido' }));
    await waitFor(() => expect(recebido).toEqual({ snapshotId: 'd'.repeat(64), acao: 'autorizar', dispositivo: 'celular' }));
    // O registro aparece no cartão e na revisão: os dois dizem o dispositivo.
    expect(await screen.findAllByText(/login confirmado · pelo celular/)).not.toHaveLength(0);
  });

  it('revisa evidências e aprova o SHA com o login confirmado, sem o código do segundo fator', async () => {
    responder();
    const snapshot = { origem: 'feature/item-9', destino: 'feature/projeto', sha: 'a'.repeat(40), notas: [{ avaliador: 'Código', nota: 96, minima: 90 }], testesAprovados: 128, testesFalhos: 0, regressaoConcluida: true, arquivos: 4, commits: 2, alteracoes: '+ decisão', capturas: [] };
    let recebido: unknown;
    servidor.use(
      http.get(`${API}/api/remoto/maquinas/:id/decisoes`, () => HttpResponse.json([{ pendencia: { id: 'p1', tipo: 'aprovacao', titulo: 'Integrar?', snapshot }, snapshotId: 'b'.repeat(64), bloqueio: null, resposta: null }])),
      http.post(`${API}/api/remoto/maquinas/:id/decisoes/:pendencia`, async ({ request }) => { recebido = await request.json(); return HttpResponse.json({ id: 1, acao: 'aprovar', sha: snapshot.sha, em: new Date().toISOString(), segundoFator: false, estado: 'registrada' }); }),
    );
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    await board.findByRole('button', { name: 'Decidir' });
    const cartao = within(board.getByRole('region', { name: 'Integrar?' }));
    expect(cartao.getAllByRole('button').map(b => b.textContent)).toEqual(['×', 'Ver detalhes', 'Decidir']);
    expect(cartao.getByText('Nota 96 · regressão sem falhas')).toBeInTheDocument();
    await userEvent.click(cartao.getByRole('button', { name: 'Decidir' }));
    expect(await screen.findByText(snapshot.origem)).toBeInTheDocument();
    expect(screen.getByText(snapshot.destino)).toBeInTheDocument();
    expect(screen.getByText(snapshot.sha)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Ver alterações' }));
    expect(screen.getByText('+ decisão').closest('details')).toHaveAttribute('open');
    expect(recebido).toBeUndefined();
    expect(screen.queryByLabelText('Código de 6 dígitos')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar este SHA' }));
    expect(recebido).toEqual({ snapshotId: 'b'.repeat(64), acao: 'aprovar', dispositivo: 'navegador' });
    expect(await screen.findByRole('status')).toHaveTextContent('login confirmado');
    expect(screen.getByRole('status')).toHaveTextContent(`SHA ${snapshot.sha}`);
  });

  it('registra pedido de ajuste sem autorizar aprovação', async () => {
    responder();
    let recebido: unknown;
    servidor.use(
      http.get(`${API}/api/remoto/maquinas/:id/decisoes`, () => HttpResponse.json([{ pendencia: { id: 'p1', tipo: 'aprovacao', titulo: 'Revisar entrega?' }, snapshotId: 'c'.repeat(64), bloqueio: 'Regressão pendente ou com falhas: a aprovação está bloqueada.', resposta: null }])),
      http.post(`${API}/api/remoto/maquinas/:id/decisoes/:pendencia`, async ({ request }) => { recebido = await request.json(); return HttpResponse.json({ id: 2, acao: 'ajuste', em: new Date().toISOString(), segundoFator: false, estado: 'registrada' }); }),
    );
    renderizar('/board', tokenDoDev());
    await userEvent.click(await within(screen.getByRole('complementary', { name: 'Board' })).findByRole('button', { name: 'Decidir' }));
    expect(screen.getByRole('button', { name: 'Aprovar este SHA' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Pedir ajuste' }));
    expect(recebido).toEqual({ snapshotId: 'c'.repeat(64), acao: 'ajuste', dispositivo: 'navegador' });
    expect(await screen.findByRole('status')).toHaveTextContent('Pedido de ajuste registrada');
    expect(screen.getByRole('status')).toHaveTextContent('Nenhum ato foi autorizado.');
    expect(screen.queryByLabelText('Código de 6 dígitos')).not.toBeInTheDocument();
  });

  it('preserva rascunho e contexto do Chat ao revisar e voltar', async () => {
    responder();
    servidor.use(
      http.get(`${API}/api/remoto/maquinas/:id/decisoes`, () => HttpResponse.json([{ pendencia: { id: 'p1', tipo: 'aprovacao', titulo: 'Integrar?' }, snapshotId: 'b'.repeat(64), bloqueio: null, resposta: null }])),
    );
    renderizar('/board?aba=chat', tokenDoDev());
    await waitFor(() => expect(screen.getByLabelText('Mensagem ao Orquestrador')).toBeEnabled());
    const caixa = screen.getByLabelText('Mensagem ao Orquestrador');
    await userEvent.type(caixa, 'rascunho antes da revisão');
    await userEvent.click(screen.getByRole('button', { name: 'Trocar fluxo' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Fluxo, projeto ou design' }), 'Tela');
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar contexto' }));
    await userEvent.click(screen.getByRole('button', { name: '@ Repositório' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Repositório' }), 'dev.kit.page');
    await userEvent.type(screen.getByRole('textbox', { name: 'Branch existente' }), 'feature/item-9');
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar contexto' }));
    // A decisão fica só no painel de decisões: o chat não tem cartão de aprovação.
    const decidir = await within(screen.getByRole('complementary', { name: 'Board' })).findByRole('button', { name: 'Decidir' });
    expect(screen.queryByRole('button', { name: 'Revisar e aprovar' })).not.toBeInTheDocument();
    await userEvent.click(decidir);
    expect(screen.queryByRole('textbox', { name: 'Mensagem ao Orquestrador' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Voltar ao Board/ }));
    expect(screen.getByLabelText('Mensagem ao Orquestrador')).toBe(caixa);
    expect(caixa).toHaveValue('rascunho antes da revisão');
    expect(screen.getByRole('button', { name: 'Trocar fluxo' })).toHaveTextContent('Tela');
    expect(screen.getByRole('button', { name: '@ Repositório' })).toHaveTextContent('dev.kit.page');
    expect(screen.getByText('Branch existente · feature/item-9')).toBeInTheDocument();
  });

  it('permite revisar uma autorização vencida e registrar uma nova tentativa', async () => {
    responder();
    const antiga = { id: 1, acao: 'aprovar', em: new Date().toISOString(), segundoFator: true, estado: 'vencida' };
    let respostaAtual = antiga;
    servidor.use(
      http.get(`${API}/api/remoto/maquinas/:id/decisoes`, () => HttpResponse.json([{ pendencia: { id: 'p1', tipo: 'aprovacao', titulo: 'Renovar?' }, snapshotId: 'c'.repeat(64), bloqueio: null, resposta: respostaAtual }])),
      http.post(`${API}/api/remoto/maquinas/:id/decisoes/:pendencia`, () => { respostaAtual = { ...antiga, id: 2, estado: 'registrada', segundoFator: false }; return HttpResponse.json(respostaAtual); }),
    );
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    await userEvent.click(await board.findByRole('button', { name: 'Decidir' }));
    expect(screen.getByRole('status')).toHaveTextContent('A autorização anterior venceu');
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar este SHA' }));
    expect(await screen.findByRole('status')).toHaveTextContent('aguardando a máquina');
    expect(screen.queryByRole('button', { name: 'Aprovar este SHA' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Voltar ao Board/ }));
    expect(board.getByRole('status')).toHaveTextContent('aguardando a máquina');
    expect(board.queryByRole('button', { name: 'Decidir' })).not.toBeInTheDocument();
  });

  it('ignora POST atrasado ao trocar de máquina mesmo com o mesmo hash e identificador', async () => {
    responder([maquina(), maquina('outra')]);
    let liberar!: () => void;
    const espera = new Promise<void>(resolve => { liberar = resolve; });
    let inicio = false, concluiu = false;
    servidor.use(http.post(`${API}/api/remoto/maquinas/:id/decisoes/:pendencia`, async ({ params }) => {
      inicio = true; await espera;
      concluiu = true;
      return HttpResponse.json({ id: 1, maquinaId: params.id, pendenciaId: 'p1', snapshotId: 'a'.repeat(64), acao: 'responder', opcao: 'Aguardar', em: new Date().toISOString(), segundoFator: false, estado: 'registrada' });
    }));
    renderizar('/board', tokenDoDev());
    const board = within(screen.getByRole('complementary', { name: 'Board' }));
    await userEvent.click(await board.findByRole('button', { name: 'Ver detalhes' }));
    await userEvent.click(board.getByRole('button', { name: 'Aguardar' }));
    await waitFor(() => expect(inicio).toBe(true));
    await userEvent.selectOptions(screen.getByLabelText('Máquina'), 'outra');
    // A outra máquina monta os cartões de novo, recolhidos.
    await userEvent.click(await board.findByRole('button', { name: 'Ver detalhes' }));
    await board.findByRole('button', { name: 'Aguardar' });
    await act(async () => { liberar(); await espera; });
    await waitFor(() => expect(concluiu).toBe(true));
    await act(() => new Promise(resolve => setTimeout(resolve, 50)));
    expect(screen.getByLabelText('Máquina')).toHaveValue('outra');
    expect(board.getByRole('button', { name: 'Aguardar' })).toBeEnabled();
    expect(board.queryByText(/Resposta: Aguardar registrada/)).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Orquestrador' })).queryByRole('button', { name: 'Aguardar' })).not.toBeInTheDocument();
  });

  it('navega entre Chat e Board mantendo somente essas duas abas', async () => {
    responder();
    renderizar('/board', tokenDoDev());
    await screen.findByText('Projeto de demonstração');
    const chat = screen.getByRole('tab', { name: 'Chat' });
    const board = screen.getByRole('tab', { name: 'Board' });
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    await userEvent.click(chat);
    expect(chat).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowRight}');
    expect(board).toHaveAttribute('aria-selected', 'true');
    expect(board).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(chat).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{End}');
    expect(board).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowLeft}');
    expect(chat).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(board);
    expect(board).toHaveAttribute('aria-selected', 'true');
    // A navegação continua só Chat e Board: o cabeçalho não leva a outras páginas (os projetos abrem pelo painel, item 4).
    expect(within(document.querySelector('.br-top') as HTMLElement).queryAllByRole('link')).toHaveLength(0);
  });

  it('mostra estado sem máquinas e permite recuperar uma falha', async () => {
    servidor.use(http.get(`${API}/api/remoto/maquinas`, () => HttpResponse.json({ detail: 'Serviço indisponível' }, { status: 503 })));
    renderizar('/board', tokenDoDev());
    expect(await screen.findByRole('alert')).toHaveTextContent('Serviço indisponível');
    responder([]);
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText(/Nenhuma máquina cadastrada/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('diferencia máquina desconectada, agente pausado e ausência de retrato', async () => {
    responder([{ ...maquina(), conectada: false, appAberto: false, estadoDoAgente: 'pausado' }]);
    servidor.use(http.get(`${API}/api/remoto/maquinas/:id/retrato`, () => new HttpResponse(null, { status: 404 })));
    renderizar('/board', tokenDoDev());
    expect(await screen.findByText(/Aguardando o primeiro retrato/)).toBeInTheDocument();
    expect(screen.getByText(/O último retrato pode estar desatualizado/)).toBeInTheDocument();
    expect(screen.getByText(/Agente pausado/)).toBeInTheDocument();
    expect(screen.getAllByText(/dev.kit fechado/)).toHaveLength(2);
  });

  it('limpa o retrato ao trocar de máquina e ignora a resposta tardia da anterior', async () => {
    responder([maquina(), maquina('outra')]);
    let atrasar = false;
    servidor.use(http.get(`${API}/api/remoto/maquinas/:id/retrato`, async ({ params }) => {
      if (params.id === 'outra' && atrasar) await delay(150);
      const foto = retrato(maquina(String(params.id)));
      foto.retrato.projetos![0].nome = `Projeto ${params.id}`;
      return HttpResponse.json(foto);
    }));
    renderizar('/board', tokenDoDev());
    await screen.findByText('Projeto notebook');
    atrasar = true;
    await userEvent.selectOptions(screen.getByLabelText('Máquina'), 'outra');
    expect(screen.queryByText('Projeto notebook')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Máquina'), 'notebook');
    await screen.findByText('Projeto notebook');
    await act(() => new Promise(resolve => setTimeout(resolve, 200)));
    expect(screen.queryByText('Projeto outra')).not.toBeInTheDocument();
  });

  describe('fiel ao Board do dev.kit (US #858)', () => {
    const horas = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
    // Meia-noite de hoje + 1 min: "hoje" sem depender da hora em que o teste roda.
    const hojeCedo = () => { const d = new Date(); d.setHours(0, 1, 0, 0); return d.toISOString(); };
    const ontem = () => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - 1); return d.toISOString(); };
    function comDatas() {
      responder();
      servidor.use(http.get(`${API}/api/remoto/maquinas/:id/retrato`, () => {
        const foto = retrato();
        foto.retrato.pendencias!.push({ id: 'p2', tipo: 'pergunta', titulo: 'Pendência antiga sem decisão', pergunta: 'De dez dias atrás', jaTentei: 'Nada ainda', projeto: 'projeto', item: 3 });
        foto.retrato.fluxos = [
          { id: 'f-hoje', nome: 'Execução de hoje', etapa: 'Implementação', situacao: 'rodando', desdeEm: hojeCedo() },
          { id: 'f-ontem', nome: 'Execução de ontem', etapa: 'Avaliação', situacao: 'fila', desdeEm: ontem() },
          { id: 'f-semana', nome: 'Execução de três dias', etapa: 'Fechamento', situacao: 'rodando', desdeEm: horas(72) },
          { id: 'f-antiga', nome: 'Execução de dez dias', etapa: 'Regressão', situacao: 'rodando', desdeEm: horas(240) },
          { id: 'f-sem-data', nome: 'Execução sem data', etapa: 'Planejamento', situacao: 'rodando' },
        ];
        foto.retrato.projetos = Array.from({ length: 7 }, (_, i) => ({ slug: `p${i}`, nome: `Projeto ${i + 1}`, ondaAtual: 1, situacao: 'aprovado', itens: [] }));
        return HttpResponse.json(foto);
      }));
    }
    const nomes = (painel: ReturnType<typeof within>) => painel.queryAllByText(/^Execução /).map((e: HTMLElement) => e.textContent);

    it('põe o painel de auxílio à direita do chat, na mesma ordem de leitura', async () => {
      responder();
      renderizar('/board', tokenDoDev());
      const painel = await screen.findByRole('complementary', { name: 'Board' });
      const chat = screen.getByRole('region', { name: 'Orquestrador' });
      expect(chat.compareDocumentPosition(painel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(painel.closest('main')).toBe(chat.closest('main'));
      // No celular a aba Board traz o número de pendências, sem mudar o nome acessível da aba.
      await within(painel).findByText('Integrar o item 20 no projeto?');
      expect(screen.getByRole('tab', { name: 'Board' })).toHaveTextContent('Board1');
    });

    it('filtra as execuções por dia, preserva as pendências e guarda o período na URL', async () => {
      comDatas();
      renderizar('/board', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      await painel.findByText('Execução de hoje');
      const filtro = within(painel.getByRole('group', { name: 'Filtro de dia' }));
      expect(filtro.getByRole('button', { name: 'Hoje' })).toHaveAttribute('aria-pressed', 'true');
      expect(nomes(painel)).toEqual(['Execução de hoje', 'Execução sem data']);
      await userEvent.click(filtro.getByRole('button', { name: 'Ontem' }));
      expect(nomes(painel)).toEqual(['Execução de ontem', 'Execução sem data']);
      // O período só existe no parâmetro dia: o botão pressionado depois do clique é a URL escrita.
      expect(filtro.getByRole('button', { name: 'Ontem' })).toHaveAttribute('aria-pressed', 'true');
      await userEvent.click(filtro.getByRole('button', { name: 'Semana' }));
      expect(nomes(painel)).toEqual(['Execução de hoje', 'Execução de ontem', 'Execução de três dias', 'Execução sem data']);
      await userEvent.click(filtro.getByRole('button', { name: 'Tudo' }));
      expect(nomes(painel)).toHaveLength(5);
      // As pendências nunca são filtradas por data.
      expect(painel.getByRole('heading', { name: 'Precisa de você · 2' })).toBeInTheDocument();
      expect(painel.getByText('Pendência antiga sem decisão')).toBeInTheDocument();
    });

    it('o período escolhido sobrevive ao recarregar pelo parâmetro dia', async () => {
      comDatas();
      renderizar('/board?dia=semana', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      await painel.findByText('Execução de três dias');
      expect(painel.getByRole('button', { name: 'Semana' })).toHaveAttribute('aria-pressed', 'true');
      expect(painel.queryByText('Execução de dez dias')).not.toBeInTheDocument();
      expect(painel.getByRole('heading', { name: /Executando · 4/ })).toBeInTheDocument();
    });

    it('cartões nascem recolhidos, abrem com Ver detalhes e listas longas mostram Ver mais', async () => {
      comDatas();
      renderizar('/board?dia=tudo', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      const cartao = within(await painel.findByRole('region', { name: 'Integrar o item 20 no projeto?' }));
      expect(cartao.queryByText('Escolha o destino')).not.toBeInTheDocument();
      expect(cartao.queryByRole('button', { name: 'Integrar' })).not.toBeInTheDocument();
      const detalhes = cartao.getByRole('button', { name: 'Ver detalhes' });
      expect(detalhes).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(detalhes);
      expect(cartao.getByRole('button', { name: 'Ocultar detalhes' })).toHaveAttribute('aria-expanded', 'true');
      expect(cartao.getByText('Escolha o destino')).toBeInTheDocument();
      expect(cartao.getByText('Nota 100 · regressão sem falhas')).toBeInTheDocument();
      expect(cartao.getByRole('button', { name: 'Integrar' })).toBeEnabled();
      // A pendência ainda sem dados de decisão também nasce recolhida, com o projeto e o item.
      const antiga = within(painel.getByRole('region', { name: 'Pendência antiga sem decisão' }));
      expect(antiga.getByText('projeto · item 3')).toBeInTheDocument();
      expect(antiga.queryByText('De dez dias atrás')).not.toBeInTheDocument();
      await userEvent.click(antiga.getByRole('button', { name: 'Ver detalhes' }));
      expect(antiga.getByText('De dez dias atrás')).toBeInTheDocument();
      // Sete projetos: cinco na tela e o Ver mais com o restante.
      expect(painel.getAllByRole('progressbar')).toHaveLength(5);
      await userEvent.click(painel.getByRole('button', { name: 'Ver mais (2)' }));
      expect(painel.getAllByRole('progressbar')).toHaveLength(7);
      expect(painel.getByRole('button', { name: 'Ver menos' })).toHaveAttribute('aria-expanded', 'true');
    });

    it('o aviso da notificação vira aviso com timer, fica em Avisos e o push está no painel', async () => {
      responder();
      renderizar('/board?notificacao=xyz', tokenDoDev());
      expect(await screen.findByText('Notificação inválida. Consulte as pendências do Board.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Fechar aviso' })).toBeInTheDocument();
      const painel = within(screen.getByRole('complementary', { name: 'Board' }));
      const avisos = painel.getByRole('button', { name: 'Avisos · 1' });
      expect(avisos).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }));
      expect(screen.queryByRole('button', { name: 'Fechar aviso' })).not.toBeInTheDocument();
      await userEvent.click(avisos);
      expect(painel.getByText('Notificação inválida. Consulte as pendências do Board.')).toBeInTheDocument();
      // O controle do push saiu da faixa do topo e mora no painel.
      expect(painel.getByText('Notificações neste dispositivo')).toBeInTheDocument();
    });
  });

  describe('projetos e projetos de design pelo site (item 4 do remote-control-v3)', () => {
    const catalogo = () => ({
      maquinaId: 'notebook', recebidoEm: new Date().toISOString(),
      catalogo: { contrato: 1, maquinaId: 'notebook', geradoEm: new Date().toISOString(), comandoId: null, workItems: [], fluxos: [],
        repositorios: [{ nome: 'github.com/acme/portal' }, { nome: 'github.com/acme/api' }], projetos: [],
        designs: [{ nome: 'github.com/acme/portal · main', telas: 2, repositorio: 'github.com/acme/portal' }] },
    });
    const unico = <T,>(lista: T[]) => { expect(lista).toHaveLength(1); return lista[0]; };
    /**
     * A fila e o dev.kit: o POST entra na-fila, e o desfecho que o teste escolhe (o concluido, ou a recusa) chega pelo SSE da
     * conversa — a resposta do dev.kit e o comando no estado final, como a API os publica.
     */
    function comFila(desfecho: (comando: { id: string; tipo: string; texto: string }) => { estado: string; texto: string }) {
      const enviados: Array<{ id: string; tipo: string; texto: string }> = [];
      const eventos: Array<{ id: number; tipo: string; maquinaId: string; comando: unknown; resposta: unknown; em: string }> = [];
      servidor.use(
        http.get(`${API}/api/remoto/maquinas/:id/catalogo`, () => HttpResponse.json(catalogo())),
        http.get(`${API}/api/design/uso`, () => HttpResponse.json({ versoes: 500, tetoDeVersoes: 500, bytes: 0, tetoDeBytes: 1, plano: 'Empresarial' })),
        http.get(`${API}/api/remoto/conversa/eventos`, ({ request }) => {
          const desde = Number(request.headers.get('Last-Event-ID') ?? 0);
          const corpo = eventos.filter(e => e.id > desde).map(e => `id: ${e.id}\nevent: ${e.tipo}\ndata: ${JSON.stringify(e)}\n\n`).join('');
          return new HttpResponse(corpo, { headers: { 'Content-Type': 'text/event-stream' } });
        }),
        http.post(`${API}/api/remoto/comandos`, async ({ request }) => {
          const pedido = await request.json() as { id: string; tipo: string; texto: string };
          const base = { ...pedido, maquinaId: 'notebook', dispositivo: 'navegador', criadoEm: new Date().toISOString(),
            expiraEm: new Date(Date.now() + 900_000).toISOString(), entregueEm: null, concluidoEm: null, erro: '' };
          if (pedido.tipo === 'catalogo') return HttpResponse.json({ ...base, estado: 'na-fila' }, { status: 202 });
          enviados.push(pedido);
          const fim = desfecho(pedido);
          const em = new Date().toISOString();
          eventos.push({ id: eventos.length + 1, tipo: 'resposta', maquinaId: 'notebook', comando: null, em, resposta: { id: `r-${pedido.id}`, maquinaId: 'notebook',
            comandoId: pedido.id, tipo: fim.estado === 'concluido' ? 'concluido' : 'recusado', texto: fim.texto, geradaEm: em, recebidaEm: em } });
          eventos.push({ id: eventos.length + 1, tipo: 'comando', maquinaId: 'notebook', resposta: null, em, comando: { ...base, estado: fim.estado, concluidoEm: em } });
          return HttpResponse.json({ ...base, estado: 'na-fila' }, { status: 202 });
        }),
      );
      return enviados;
    }

    it('lista projetos e designs com o Abrir de cada um, sem escrever nada sem clique', async () => {
      responder(); comFila(() => ({ estado: 'concluido', texto: '' }));
      renderizar('/board', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      expect(await painel.findByRole('link', { name: 'Abrir Projeto de demonstração' })).toHaveAttribute('href', '/projetos?slug=projeto&retorno=%2Fremote-control');
      expect(await painel.findByRole('link', { name: 'Abrir o design de github.com/acme/portal · main' }))
        .toHaveAttribute('href', '/design?repositorio=github.com%2Facme%2Fportal&retorno=%2Fremote-control');
      expect(painel.getAllByRole('link', { name: 'Ver todos' }).map(l => l.getAttribute('href'))).toEqual(['/projetos?retorno=%2Fremote-control', '/design?retorno=%2Fremote-control']);
      expect(painel.getByText('2 telas')).toBeInTheDocument();
    });

    it('o card do projeto pede o artefato pela fila com a ação e, no desfecho, mostra os últimos links (item 2 do controle-v4)', async () => {
      responder();
      const artefato = (id: number, tipo: 'pacote' | 'preview') => ({
        id, projetoId: 11, tipo, sha: '3f9c2a1b4d', autor: 'Ana', criadoEm: new Date().toISOString(),
        repositorio: tipo === 'pacote' ? 'https://github.com/acme/app-desktop.git' : 'https://github.com/acme/portal-web',
        link: tipo === 'pacote' ? 'https://conta.blob.core.windows.net/artefatos/projetos/11/a.zip?sv=2025-01-05&se=amanha&sp=r&sig=assinatura' : 'https://portal-projeto.eastus2.azurestaticapps.net',
        expiraEm: tipo === 'pacote' ? new Date(Date.now() + 23.5 * 3_600_000).toISOString() : null,
        hash: tipo === 'pacote' ? 'ab'.repeat(32) : '', tamanho: tipo === 'pacote' ? 43_200_000 : 0, ambiente: tipo === 'preview' ? 'projeto' : '',
      });
      let leituras = 0;
      servidor.use(http.get(`${API}/api/projetos/resumos`, () => HttpResponse.json([{ id: 11, slug: 'projeto' }])),
        http.get(`${API}/api/projetos/11/artefatos/pedidos`, () => HttpResponse.json([])),
        http.get(`${API}/api/projetos/11`, () => HttpResponse.json({ id: 11, slug: 'projeto', papel: 'editor', versao: 1, skillsDoPacote: [] })),
        http.get(`${API}/api/projetos/11/artefatos`, () => {
        leituras++;
        return HttpResponse.json([artefato(2, 'preview'), artefato(1, 'pacote')]);
      }));
      const enviados = comFila(c => ({ estado: 'concluido', texto: JSON.parse(c.texto).conferir
        ? JSON.stringify({ tipo: 'origens-artefato', projeto: 'projeto', resultados: [{ repositorio: 'github.com/acme/app-desktop', aplicavel: true, formato: 'pacote', motivo: 'Executável principal' }] })
        : 'Artefato nº 7 pedido ao executor do dev.kit: pacote .NET de app-desktop no 3f9c2a1.' }));
      renderizar('/board', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      expect(leituras).toBe(0);
      // (repo-e-matriz · item 9) O Gerar pacote mora no menu ··· do card: escolher abre o painel do pacote e pede.
      await userEvent.click(await painel.findByRole('button', { name: 'Mais ações de Projeto de demonstração' }));
      await userEvent.click(painel.getByRole('menuitem', { name: 'Gerar pacote' }));
      const card = within(await painel.findByRole('region', { name: 'Artefatos de Projeto de demonstração' }));
      const pedido = enviados.find(c => !JSON.parse(c.texto).conferir)!;
      // O mesmo comando projeto, com a ação no texto: o site não gera nada, quem gera é o dev.kit da máquina.
      expect(pedido.tipo).toBe('projeto');
      expect(JSON.parse(pedido.texto)).toEqual({ acao: 'artefato', projeto: 'projeto' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(card.queryByRole('button', { name: 'Confirmar geração' })).not.toBeInTheDocument();
      const desfecho = await painel.findByRole('status', { name: 'Desfecho da criação' }, { timeout: 6000 });
      await waitFor(() => expect(desfecho).toHaveTextContent('Gerar pacote'), { timeout: 6000 });
      await waitFor(() => expect(desfecho).toHaveTextContent(/pedido aceito|previsão atualizada/), { timeout: 6000 });
      expect(desfecho).not.toHaveTextContent('concluído');

      // O desfecho relê os links: o pacote baixa pelo link assinado com prazo, e o preview abre a URL do ambiente.
      const baixar = await card.findByRole('link', { name: 'Baixar o pacote de app-desktop · 3f9c2a1' }, { timeout: 6000 });
      expect(baixar.getAttribute('href')).toContain('sig=');
      expect(card.getByText(/41,2 MB/)).toBeInTheDocument();
      expect(card.getByRole('link', { name: 'Abrir a prévia de portal-web · 3f9c2a1' })).toHaveAttribute('href', 'https://portal-projeto.eastus2.azurestaticapps.net');
      // O card continua abrindo o projeto.
      expect(painel.getByRole('link', { name: 'Abrir Projeto de demonstração' })).toHaveAttribute('href', '/projetos?slug=projeto&retorno=%2Fremote-control');
    }, 15_000);

    it('cria o projeto pelo formulário com os repositórios do catálogo e mostra o desfecho do dev.kit, sem aprovar nem disparar', async () => {
      responder();
      const enviados = comFila(c => ({ estado: 'concluido', texto: `Projeto '${JSON.parse(c.texto).nome}' criado (portal-de-pedidos, branch feature/dev/projeto-portal-de-pedidos), em rascunho: o plano, a aprovação e o disparo seguem no dev.kit.` }));
      renderizar('/board', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      await userEvent.click(await painel.findByRole('button', { name: '+ Novo projeto' }));
      const dialogo = within(screen.getByRole('dialog', { name: 'Novo projeto no dev.kit' }));
      const criar = dialogo.getByRole('button', { name: 'Criar no dev.kit' });
      expect(criar).toBeDisabled();
      await userEvent.type(dialogo.getByLabelText('Nome'), 'Portal de pedidos');
      await userEvent.click(await dialogo.findByRole('checkbox', { name: 'github.com/acme/api' }));
      await userEvent.type(dialogo.getByLabelText('Definição (opcional)'), 'Pedidos no portal');
      // (new-direction, item 10) Sem produtos na máquina nem no site: a dica e nenhum checkbox; o envio não leva `produtos`.
      expect(await dialogo.findByText('Nenhum produto cadastrado: crie na página Produtos do site ou no dev.kit (tela Rules).')).toBeInTheDocument();
      expect(dialogo.getAllByRole('checkbox')).toHaveLength(2);
      expect(criar).toBeEnabled();
      await userEvent.click(criar);

      const pedido = unico(enviados);
      expect(pedido.tipo).toBe('projeto');
      expect(JSON.parse(pedido.texto)).toEqual({ nome: 'Portal de pedidos', repositorios: ['github.com/acme/api'], definicao: 'Pedidos no portal', nivel: 'usuario' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      // O desfecho é o do dev.kit, no painel; o chat não o repete.
      const desfecho = await painel.findByRole('status', { name: 'Desfecho da criação' }, { timeout: 6000 });
      await waitFor(() => expect(desfecho).toHaveTextContent('Novo projeto'), { timeout: 6000 });
      await waitFor(() => expect(desfecho).toHaveTextContent("Projeto 'Portal de pedidos' criado"), { timeout: 6000 });
      expect(within(screen.getByRole('log', { name: 'Conversa com o Orquestrador' })).queryByText(/Portal de pedidos/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Aprovar|Disparar/ })).not.toBeInTheDocument();
    }, 15_000);

    it('o Novo projeto oferece os produtos do catálogo e o comando leva os marcados (new-direction, item 10)', async () => {
      responder();
      const enviados = comFila(() => ({ estado: 'concluido', texto: "Projeto 'Fiscal' criado (fiscal)." }));
      servidor.use(http.get(`${API}/api/remoto/maquinas/:id/catalogo`, () => {
        const base = catalogo();
        return HttpResponse.json({ ...base, catalogo: { ...base.catalogo, produtos: [
          { nome: 'UAU 2.0 — Fiscal e NFS-e Nacional (Reforma Tributária)', rules: 3 },
          { nome: 'UAU 2.0 — Financeiro e Contas a Pagar', rules: 1 },
          { nome: 'dev.kit', rules: 4 },
        ] } });
      }));
      renderizar('/board', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      await userEvent.click(await painel.findByRole('button', { name: '+ Novo projeto' }));
      const dialogo = within(screen.getByRole('dialog', { name: 'Novo projeto no dev.kit' }));
      await userEvent.type(dialogo.getByLabelText('Nome'), 'Fiscal');
      await userEvent.click(await dialogo.findByRole('checkbox', { name: 'github.com/acme/api' }));
      // O rótulo leva a contagem, com o singular "1 Rule", e a dica explica o efeito.
      expect(dialogo.getByRole('checkbox', { name: 'UAU 2.0 — Financeiro e Contas a Pagar · 1 Rule' })).not.toBeChecked();
      expect(dialogo.getByText('As Rules dos produtos marcados entram na execução dos itens; nenhum marcado, só as Rules gerais.')).toBeInTheDocument();
      await userEvent.click(dialogo.getByRole('checkbox', { name: 'UAU 2.0 — Fiscal e NFS-e Nacional (Reforma Tributária) · 3 Rules' }));
      await userEvent.click(dialogo.getByRole('checkbox', { name: 'dev.kit · 4 Rules' }));
      await userEvent.click(dialogo.getByRole('button', { name: 'Criar no dev.kit' }));

      expect(JSON.parse(unico(enviados).texto)).toEqual({
        nome: 'Fiscal', repositorios: ['github.com/acme/api'], nivel: 'usuario',
        produtos: ['UAU 2.0 — Fiscal e NFS-e Nacional (Reforma Tributária)', 'dev.kit'],
      });
    }, 15_000);

    it('o Novo projeto junta os produtos do site aos da máquina, sem repetir o nome (new-sync, item 11)', async () => {
      responder();
      const enviados = comFila(() => ({ estado: 'concluido', texto: "Projeto 'Pedidos' criado (pedidos)." }));
      const doSite = (id: number, nome: string, ativas: boolean[]) => ({ id, nome, descricao: '', versao: 1, alteradoEm: '2026-12-27T10:00:00Z',
        rules: ativas.map((ativa, i) => ({ id: id * 10 + i, chave: `r${i}`, descricao: `R${i}`, conteudo: null, stack: '', repositorio: '', obrigatoria: false,
          somenteComWorkItem: false, instrucaoDoAgente: false, versao: 1, alteradaEm: '2026-12-27T10:00:00Z', ativa })) });
      servidor.use(
        http.get(`${API}/api/remoto/maquinas/:id/catalogo`, () => {
          const base = catalogo();
          return HttpResponse.json({ ...base, catalogo: { ...base.catalogo, produtos: [{ nome: 'dev.kit', rules: 4 }] } });
        }),
        http.get(`${API}/api/produtos`, () => HttpResponse.json([doSite(1, 'DEV.KIT', [true]), doSite(2, 'Portal', [true, false])])),
      );
      renderizar('/board', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      await userEvent.click(await painel.findByRole('button', { name: '+ Novo projeto' }));
      const dialogo = within(screen.getByRole('dialog', { name: 'Novo projeto no dev.kit' }));
      // A Rule inativa não vai à máquina: não conta.
      await userEvent.click(await dialogo.findByRole('checkbox', { name: 'Portal · 1 Rule · do site' }));
      const produtos = within(dialogo.getByRole('group', { name: 'Produtos (da máquina e do site)' }));
      expect(produtos.getAllByRole('checkbox').map(c => c.closest('label')!.textContent)).toEqual(['dev.kit · 4 Rules', 'Portal · 1 Rule · do site']);
      expect(produtos.getByText(/Os do site chegam à máquina ao sincronizar\./)).toBeInTheDocument();
      await userEvent.type(dialogo.getByLabelText('Nome'), 'Pedidos');
      await userEvent.click(await dialogo.findByRole('checkbox', { name: 'github.com/acme/api' }));
      await userEvent.click(dialogo.getByRole('button', { name: 'Criar no dev.kit' }));
      expect(JSON.parse(unico(enviados).texto).produtos).toEqual(['Portal']);
    }, 15_000);

    it('NEGATIVO: sem ler os produtos do site, o Novo projeto diz a falha e não afirma que não há produto', async () => {
      responder();
      servidor.use(http.get(`${API}/api/produtos`, () => HttpResponse.json({ detail: 'Banco fora do ar.' }, { status: 503 })));
      renderizar('/board', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      await userEvent.click(await painel.findByRole('button', { name: '+ Novo projeto' }));
      const dialogo = within(screen.getByRole('dialog', { name: 'Novo projeto no dev.kit' }));
      expect(await dialogo.findByText('Não foi possível ler os produtos do site. Banco fora do ar.')).toBeInTheDocument();
      expect(dialogo.queryByText(/Nenhum produto cadastrado/)).not.toBeInTheDocument();
    }, 15_000);

    /** (funcionamento-workflow, item 7) A API que aceita o modelo, a máquina com os agentes dados e o formulário aberto e preenchido. */
    async function novoProjeto(agentes: string[] | undefined, recursos: string[] | null = ['ciclo-humano-item-v1', 'modelo-no-novo-projeto-v1'],
      daMaquina: string[] | undefined = ['modelo-no-novo-projeto-v1']) {
      responder();
      const enviados = comFila(() => ({ estado: 'concluido', texto: "Projeto 'Fiscal' criado (fiscal)." }));
      servidor.use(http.get(`${API}/api/remoto/maquinas/:id/catalogo`, () => {
        const base = catalogo();
        return HttpResponse.json({ ...base, catalogo: { ...base.catalogo, ...(agentes ? { agentes } : {}), ...(daMaquina?.length ? { recursos: daMaquina } : {}) } });
      }));
      if (recursos) servidor.use(http.get(`${API}/api/projetos/recursos`, () => HttpResponse.json({ recursos })));
      renderizar('/board', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      await userEvent.click(await painel.findByRole('button', { name: '+ Novo projeto' }));
      const dialogo = within(screen.getByRole('dialog', { name: 'Novo projeto no dev.kit' }));
      await userEvent.type(dialogo.getByLabelText('Nome'), 'Fiscal');
      await userEvent.click(await dialogo.findByRole('checkbox', { name: 'github.com/acme/api' }));
      return { enviados, dialogo, criar: dialogo.getByRole('button', { name: 'Criar no dev.kit' }) };
    }
    const semModelo = { nome: 'Fiscal', repositorios: ['github.com/acme/api'], nivel: 'usuario' };

    it('o Novo projeto pede o modelo entre os da máquina, começa vazio e o comando leva o escolhido, só com o teclado', async () => {
      const { enviados, dialogo, criar } = await novoProjeto(['claude', 'claude:opus', 'claude:opus[1m]', 'codex:gpt-6.1-sol', 'novo:x1', 'inválido']);
      const campo = await dialogo.findByRole('combobox', { name: 'Modelo do projeto' });
      expect(campo).toHaveValue('');
      expect(campo).toBeRequired();
      expect(campo).toHaveAccessibleDescription('Usado em todos os itens e na finalização.');
      // Só o que inicia um projeto: o agente sem modelo e o formato que a API recusa ficam de fora.
      expect(within(campo).getAllByRole('option').map(o => o.textContent)).toEqual(
        ['Escolha o modelo', 'Claude Code · Opus', 'Claude Code · Opus[1m]', 'Codex · gpt-6.1-sol', 'novo · x1']);
      expect(criar).toBeDisabled();

      for (let i = 0; i < 20 && document.activeElement !== campo; i++) await userEvent.tab();
      expect(campo).toHaveFocus();
      await userEvent.selectOptions(campo, 'claude:opus');
      expect(criar).toBeEnabled();
      criar.focus();
      await userEvent.keyboard('{Enter}');
      expect(JSON.parse(unico(enviados).texto)).toEqual({ ...semModelo, modelo: 'claude:opus' });
    }, 15_000);

    it.each([['não enviou agentes', undefined], ['só enviou agentes sem modelo', ['claude', 'codex']]])(
      'a máquina que %s cria como antes, com o aviso de que o modelo será escolhido no dev.kit', async (_, agentes) => {
        const { enviados, dialogo, criar } = await novoProjeto(agentes);
        expect(await dialogo.findByText('Esta máquina não enviou modelos: o modelo do projeto será escolhido no dev.kit.')).toBeInTheDocument();
        expect(dialogo.queryByLabelText('Modelo do projeto')).not.toBeInTheDocument();
        await waitFor(() => expect(criar).toBeEnabled());
        await userEvent.click(criar);
        expect(JSON.parse(unico(enviados).texto)).toEqual(semModelo);
      }, 15_000);

    it.each([['não manda recursos', []], ['manda outros recursos', ['capacidade-futura-v1']]])(
      'a máquina que envia modelos mas não conhece o campo (%s) tem o formulário de antes, com o aviso, e o pedido vai sem o modelo', async (_, daMaquina) => {
        const { enviados, dialogo, criar } = await novoProjeto(['claude:opus', 'codex:gpt-6.1-sol'], undefined, daMaquina);
        expect(await dialogo.findByText('O dev.kit desta máquina ainda não recebe o modelo pelo site: o modelo do projeto será escolhido no dev.kit.')).toBeInTheDocument();
        expect(dialogo.queryByLabelText('Modelo do projeto')).not.toBeInTheDocument();
        await waitFor(() => expect(criar).toBeEnabled());
        await userEvent.click(criar);
        expect(JSON.parse(unico(enviados).texto)).toEqual(semModelo);
      }, 15_000);

    it.each([['sem a rota', null], ['sem a capacidade', ['ciclo-humano-item-v1']]])(
      'a API %s deixa o formulário como antes: sem campo, sem aviso e sem o modelo no pedido', async (_, recursos) => {
        const { enviados, dialogo, criar } = await novoProjeto(['claude:opus'], recursos);
        await waitFor(() => expect(criar).toBeEnabled());
        expect(dialogo.queryByLabelText('Modelo do projeto')).not.toBeInTheDocument();
        expect(dialogo.queryByText(/modelo/i)).not.toBeInTheDocument();
        await userEvent.click(criar);
        expect(JSON.parse(unico(enviados).texto)).toEqual(semModelo);
      }, 15_000);

    it('enquanto confere a capacidade não cria; a falha é dita, deixa criar sem o modelo e tentar de novo', async () => {
      let liberar = () => {};
      const espera = new Promise<void>(r => { liberar = r; });
      let leituras = 0;
      servidor.use(http.get(`${API}/api/projetos/recursos`, async () => {
        if (++leituras > 1) return HttpResponse.json({ recursos: ['modelo-no-novo-projeto-v1'] });
        await espera;
        return HttpResponse.json({ detail: 'Fora do ar.' }, { status: 500 });
      }));
      const { dialogo, criar } = await novoProjeto(['claude:opus'], null);
      expect(dialogo.getByText('Conferindo os modelos da máquina…')).toBeInTheDocument();
      expect(criar).toBeDisabled();
      liberar();
      expect(await dialogo.findByText(/Não foi possível conferir os modelos/)).toBeInTheDocument();
      expect(criar).toBeEnabled();
      await userEvent.click(dialogo.getByRole('button', { name: 'Tentar novamente' }));
      expect(await dialogo.findByLabelText('Modelo do projeto')).toHaveValue('');
      expect(criar).toBeDisabled();
    }, 15_000);

    it('o design mostra o teto de versões cheio e a recusa do dev.kit antigo volta com o motivo', async () => {
      responder();
      const enviados = comFila(() => ({ estado: 'recusado', texto: "Não executado: o tipo de comando 'design' não é conhecido por esta versão do dev.kit." }));
      renderizar('/board', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      await userEvent.click(await painel.findByRole('button', { name: '+ Novo design' }));
      const dialogo = within(screen.getByRole('dialog', { name: 'Novo projeto de design' }));
      // O repositório que ainda não tem design vem escolhido; o teto cheio é avisado (regra de impacto #25).
      expect(dialogo.getByLabelText('Repositório (catálogo da máquina)')).toHaveValue('github.com/acme/api');
      const teto = await dialogo.findByRole('alert');
      expect(teto).toHaveTextContent('Você já enviou 500 de 500 versões de design');
      expect(teto).toHaveTextContent('até você apagar versões suas');
      expect(teto).not.toHaveTextContent(/gestor|Empresarial/);
      await userEvent.click(dialogo.getByRole('button', { name: 'Criar no dev.kit' }));

      expect(JSON.parse(unico(enviados).texto)).toEqual({ repositorio: 'github.com/acme/api' });
      const desfecho = await painel.findByRole('status', { name: 'Desfecho da criação' }, { timeout: 6000 });
      await waitFor(() => expect(desfecho).toHaveTextContent('Novo design'), { timeout: 6000 });
      await waitFor(() => expect(desfecho).toHaveTextContent("o tipo de comando 'design' não é conhecido por esta versão do dev.kit"), { timeout: 6000 });
      expect(within(desfecho).getByText(/Novo design · .* · recusado/)).toBeInTheDocument();
    }, 15_000);

    it('a API que não conhece o tipo recusa e o formulário mostra o motivo, sem fechar', async () => {
      responder(); comFila(() => ({ estado: 'concluido', texto: '' }));
      servidor.use(http.post(`${API}/api/remoto/comandos`, async ({ request }) => {
        const pedido = await request.json() as { tipo: string };
        return pedido.tipo === 'catalogo'
          ? HttpResponse.json({ ...pedido, estado: 'na-fila', criadoEm: new Date().toISOString(), expiraEm: new Date(Date.now() + 900_000).toISOString() }, { status: 202 })
          : HttpResponse.json({ detail: 'O tipo é um de: mensagem, ligar, reiniciar, catalogo.' }, { status: 400 });
      }));
      renderizar('/board', tokenDoDev());
      const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
      await userEvent.click(await painel.findByRole('button', { name: '+ Novo design' }));
      const dialogo = within(screen.getByRole('dialog', { name: 'Novo projeto de design' }));
      await userEvent.click(dialogo.getByRole('button', { name: 'Criar no dev.kit' }));
      expect(await dialogo.findByText(/Não enviado\. O tipo é um de: mensagem, ligar, reiniciar, catalogo/)).toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: 'Novo projeto de design' })).toBeInTheDocument();
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('encerra a sessão quando a API responde 401', async () => {
    servidor.use(http.get(`${API}/api/remoto/maquinas`, () => new HttpResponse(null, { status: 401 })));
    renderizar('/board', tokenDoDev());
    await waitFor(() => expect(screen.getByRole('heading', { name: /Entrar/i })).toBeInTheDocument());
  });
});
