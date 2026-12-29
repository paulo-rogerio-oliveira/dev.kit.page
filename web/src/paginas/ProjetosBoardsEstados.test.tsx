import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ItemDoProjeto, Projeto, ResumoDoProjeto } from '../api/projetos';
import { api, ErroDaApi } from '../api/cliente';
import { renderizar } from '../testes/renderizar';
import { API, servidor, tokenDoDev } from '../testes/servidor';

afterEach(() => vi.restoreAllMocks());

/** (boards-estados, item 5) Aprovar e Disparar separados, a situação do disparo e o espelho só leitura no site. */
const item = (numero: number, onda: number, extra: Partial<ItemDoProjeto> = {}): ItemDoProjeto => ({
  numero, titulo: `Item ${numero}`, descricao: '', fluxo: '14', repositorios: [], componentes: ['web'], dependencias: [], onda,
  workItemId: 0, situacao: 'planejado', tipo: '', prioridade: 1, horas: 0, branch: '', agente: 'codex', modelo: 'gpt-6.1-sol', ...extra });

const aprovado: Projeto = {
  id: 9, slug: 'boards-estados', nome: 'Projetos em qualquer nível do Boards', nivel: 'usuario', time: '',
  repositorios: ['https://github.com/acme/dev.kit.page'], branch: 'feature/dev/projeto-boards-estados', semanaConvertida: false,
  definicao: 'Espelho em qualquer nível.', anexos: [], autonomia: true, paralelismo: 2, destinoDaPr: 'develop', situacao: 'aprovado',
  versao: 4, autor: 'Dev', atualizadoEm: '2026-11-27T12:00:00Z', podeApagar: true, papel: 'dono', featureId: 812, epicId: 0,
  iteracao: '', board: 'criar', agente: 'codex', modelo: 'gpt-6.1-sol', modelos: [{ agente: 'codex', modelo: 'gpt-6.1-sol' }],
  nivelNoBoard: 'feature', estadosNoBoard: { pai: { inicial: '', execucao: '', finalizacao: '' }, itens: { inicial: '', execucao: '', finalizacao: 'Resolved' } },
  disparadoEm: null,
  itens: [
    item(1, 1, { titulo: 'Espelho configurável', workItemId: 813, tipo: 'User Story' }),
    item(2, 2, { titulo: 'Separar Aprovar de Disparar', dependencias: [1], workItemId: 814, tipo: 'User Story' }),
    item(3, 3, { titulo: 'Aplicar os estados', dependencias: [1, 2], workItemId: 815, tipo: 'User Story' }),
    item(4, 3, { titulo: 'Corrigir o nível', dependencias: [1], workItemId: 816, tipo: 'Bug' }),
    item(5, 1, { titulo: 'Board web: Aprovar e Disparar', workItemId: 817, tipo: 'User Story' }),
    item(6, 3, { titulo: 'Desktop', dependencias: [2], workItemId: 818, tipo: 'User Story' }),
  ],
};
const aguardando: Projeto = { ...aprovado, situacao: 'aguardando', featureId: 0, itens: aprovado.itens.map(i => ({ ...i, workItemId: 0 })) };

const resumo = (p: Projeto, extra: Partial<ResumoDoProjeto> = {}): ResumoDoProjeto => ({
  id: p.id, slug: p.slug, nome: p.nome, nivel: p.nivel, time: p.time, situacao: p.situacao, versao: p.versao, atualizadoEm: p.atualizadoEm,
  papel: p.papel!, totalDeItens: p.itens.length, itensConcluidos: p.itens.filter(i => i.situacao === 'integrado').length,
  itensEmExecucao: p.itens.filter(i => i.situacao === 'rodando').length, itensComPergunta: 0, itensFalhos: 0, progresso: 0,
  temPendencias: false, disparadoEm: p.disparadoEm, ...extra });

function servir(p: Projeto, pendencia: string | null = null, outros: ResumoDoProjeto[] = []) {
  const prontidao: string[] = [];
  const comandos: { tipo: string; texto: string; maquinaId: string }[] = [];
  servidor.use(
    http.get(`${API}/api/projetos/resumos`, () => HttpResponse.json([resumo(p), ...outros])),
    http.get(`${API}/api/projetos/:id`, () => HttpResponse.json(p)),
    http.get(`${API}/api/projetos/:id/prontidao-disparo`, ({ request }) => {
      prontidao.push(new URL(request.url).searchParams.get('acao') ?? '');
      return HttpResponse.json({ pendencia });
    }),
    http.get(`${API}/api/projetos/:id/acessos`, () => HttpResponse.json({ recurso: 'projeto', projeto: p.id, nome: p.nome, papel: p.papel,
      dono: { id: 1, login: 'ana', nome: 'Ana' }, acessos: [], candidatos: [] })),
    http.get(`${API}/api/remoto/maquinas`, () => HttpResponse.json([{ maquinaId: 'desktop-paulo', nome: 'DESKTOP-PAULO' }])),
    http.post(`${API}/api/remoto/comandos`, async ({ request }) => {
      const pedido = await request.json() as { id: string; tipo: string; texto: string; maquinaId: string };
      comandos.push(pedido);
      return HttpResponse.json({ ...pedido, estado: 'na-fila', erro: '' }, { status: 202 });
    }),
    http.get(`${API}/api/remoto/comandos/:id`, ({ params }) => HttpResponse.json({ id: params.id, estado: 'na-fila', erro: '' })),
  );
  return { prontidao, comandos };
}

const detalhe = async () => within(await screen.findByRole('article', { name: 'Detalhe do projeto' }));
/** (repo-e-matriz · item 9) O work item do item saiu do card e mora no detalhamento do modal, que o clique no card abre. */
async function workItemNoModal(numero: number) {
  await userEvent.click(await screen.findByRole('button', { name: new RegExp(`^${numero} · `) }));
  const dialogo = screen.getByRole('dialog');
  const valor = within(dialogo).getByText('Work item', { selector: 'dt' }).nextElementSibling!.textContent;
  await userEvent.click(within(dialogo).getByRole('button', { name: /^(Cancelar|Fechar)$/ }));
  return valor;
}
async function maisAcoes() {
  await userEvent.click(await screen.findByRole('button', { name: 'Mais ações do projeto Projetos em qualquer nível do Boards' }));
  return within(screen.getByRole('menu'));
}

it('aguardando aprovação: Aprovar plano manda o pedido tipado aprovar, sem disparar e sem afirmar a aprovação', async () => {
  const { prontidao, comandos } = servir(aguardando);
  renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  const aprovar = await screen.findByRole('button', { name: 'Aprovar plano' });
  await waitFor(() => expect(aprovar).toBeEnabled());
  expect(prontidao).toEqual(['aprovar']);
  // (repo-e-matriz · item 9, proposta projeto-ondas v4) Aprovar e Disparar à vista: o Disparar desligado até a aprovação.
  expect(screen.getByRole('button', { name: 'Disparar projeto' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Disparar projeto' })).toHaveAttribute('title', 'Disponível depois da aprovação do plano.');
  // Sem a linha da situação e do branch embaixo do título.
  expect(document.querySelector('.cabecalho-da-pagina .subtitulo')).toBeNull();
  expect(screen.queryByText('feature/dev/projeto-boards-estados')).not.toBeInTheDocument();
  await userEvent.click(aprovar);
  expect(aprovar).toHaveAttribute('aria-expanded', 'true');
  const pedido = within(screen.getByRole('group', { name: 'Aprovar plano · Projetos em qualquer nível do Boards' }));
  expect(pedido.getByText(/Aprovar cria a Feature e os itens no Azure Boards como New e não dispara\./)).toBeInTheDocument();
  const enviar = pedido.getByRole('button', { name: 'Enviar pedido' });
  await waitFor(() => expect(enviar).toBeEnabled());
  await userEvent.click(enviar);
  expect(await screen.findByText(/Pedido .*: na-fila\./)).toHaveTextContent('A execução é confirmada pelo host.');
  expect(comandos).toEqual([expect.objectContaining({ tipo: 'projeto', maquinaId: 'desktop-paulo' })]);
  expect(JSON.parse(comandos[0].texto)).toEqual({ acao: 'aprovar', projeto: 'boards-estados' });
  // Enfileirar não aprova: o Aprovar segue oferecido e o Disparar desligado até o host sincronizar a aprovação.
  expect(screen.getByRole('button', { name: 'Aprovar plano' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Disparar projeto' })).toBeDisabled();
});

it('aprovado sem marca: situação aguardando disparo, aviso do que a aprovação criou e Disparar projeto com a ação disparar', async () => {
  const { prontidao, comandos } = servir(aprovado);
  renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  const disparar = await screen.findByRole('button', { name: 'Disparar projeto' });
  await waitFor(() => expect(disparar).toBeEnabled());
  expect(prontidao).toEqual(['disparar']);
  expect(screen.queryByRole('button', { name: 'Aprovar plano' })).not.toBeInTheDocument();
  const d = await detalhe();
  expect(d.getByText(/Plano aprovado · 7 work items criados/)).toHaveTextContent('Plano aprovado · 7 work items criados no board como New.');
  expect(d.getByText(/Disparar abre a onda 1/)).toHaveTextContent('com autonomia, o Orquestrador segue as próximas');
  await userEvent.click(disparar);
  const pedido = within(screen.getByRole('group', { name: 'Disparar projeto · Projetos em qualquer nível do Boards' }));
  await userEvent.click(pedido.getByRole('button', { name: 'Enviar pedido' }));
  await waitFor(() => expect(comandos).toHaveLength(1));
  expect(JSON.parse(comandos[0].texto)).toEqual({ acao: 'disparar', projeto: 'boards-estados' });
});

it.each(['plano', 'ondas', 'impactos', 'propostas', 'entregas', 'historico'])(
  '(repo-e-matriz · item 9) a aba %s não tem a linha de resumo do projeto nem a linha da situação e do branch', async visao => {
    servir(aprovado);
    // O conteúdo das abas fica fora do teste: a matriz e as propostas respondem vazio ou indisponível.
    vi.spyOn(api, 'matrizes').mockRejectedValue(new ErroDaApi(404, 'Rota inexistente'));
    vi.spyOn(api, 'propostasDeDesign').mockResolvedValue([]);
    vi.spyOn(api, 'projetosDeDesign').mockResolvedValue([]);
    renderizar(`/projetos?slug=boards-estados&visao=${visao}`, tokenDoDev());
    const d = await detalhe();
    expect(screen.getByRole('button', { name: ({ plano: 'Plano', ondas: 'Ondas', impactos: 'Impactos', propostas: 'Propostas visuais',
      entregas: 'Entregas', historico: 'Histórico' } as Record<string, string>)[visao] })).toHaveAttribute('aria-pressed', 'true');
    // A linha de resumo (itens encerrados, ondas, modelo, board e estados) saiu de todas as abas.
    for (const texto of ['itens integrados', /\d+ ondas/, /em paralelo/, 'Feature #812', /Azure Boards$/, /Estados no board/, 'modelos'])
      expect(d.queryByText(texto)).not.toBeInTheDocument();
    expect(document.querySelector('.projeto-metricas')).toBeNull();
    // Nem a situação e o branch embaixo do título.
    expect(document.querySelector('.cabecalho-da-pagina .subtitulo')).toBeNull();
    // A situação de cada projeto continua só na lista lateral da aba Plano, não no cabeçalho nem no detalhe.
    const cabecalho = within(document.querySelector('.cabecalho-da-pagina') as HTMLElement);
    expect(cabecalho.queryByText('Aprovado · aguardando disparo')).not.toBeInTheDocument();
    expect(d.queryByText('Aprovado · aguardando disparo', { ignore: '.projetos-lista *' })).not.toBeInTheDocument();
    expect(cabecalho.queryByText('feature/dev/projeto-boards-estados')).not.toBeInTheDocument();
    expect(cabecalho.getByRole('heading', { level: 1 })).toHaveTextContent('Projetos em qualquer nível do Boards');
    // O aviso do aprovado continua: ele some quando não há o que avisar.
    expect(d.getByText(/Plano aprovado · 7 work items criados/)).toBeInTheDocument();
  });

it('o work item do item, só leitura, fica no detalhamento do modal: o tipo, o id e o estado configurado para a fase', async () => {
  servir(aprovado);
  renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  const d = await detalhe();
  expect(d.queryByText('User Story #813 · New')).not.toBeInTheDocument();
  expect(await workItemNoModal(1)).toBe('User Story #813 · New');
  expect(await workItemNoModal(4)).toBe('Bug #816 · New');
});

it('em execução (marca do host) com autonomia: nenhuma ação de aprovar nem disparar, sem conferência nem aviso', async () => {
  const { prontidao } = servir({ ...aprovado, disparadoEm: '2026-11-27T13:00:00Z',
    itens: aprovado.itens.map(i => i.onda === 1 ? { ...i, situacao: 'rodando' } : i) });
  renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  const menu = await maisAcoes();
  expect(menu.getByRole('menuitem', { name: 'Gerar pacote' })).toBeEnabled();
  expect(menu.getByRole('menuitem', { name: 'Editar projeto' })).toBeEnabled();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('button', { name: /^(Disparar|Aprovar plano)\b/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/Plano aprovado/)).not.toBeInTheDocument();
  expect(screen.queryByText(/bloquead/)).not.toBeInTheDocument();
  expect(await workItemNoModal(1)).toBe('User Story #813 · Active');
  expect(prontidao).toEqual([]);
});

it('modo manual: a onda que espera vira Disparar onda N, pelo mesmo pedido disparar', async () => {
  const { comandos } = servir({ ...aprovado, autonomia: false, disparadoEm: '2026-11-27T13:00:00Z',
    itens: aprovado.itens.map(i => i.onda === 1 ? { ...i, situacao: 'integrado' } : i) });
  renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  const disparar = await screen.findByRole('button', { name: 'Disparar onda 2' });
  await waitFor(() => expect(disparar).toBeEnabled());
  expect(await workItemNoModal(1)).toBe('User Story #813 · Resolved');
  await userEvent.click(disparar);
  const pedido = within(screen.getByRole('group', { name: 'Disparar onda 2 · Projetos em qualquer nível do Boards' }));
  await userEvent.click(pedido.getByRole('button', { name: 'Enviar pedido' }));
  await waitFor(() => expect(comandos).toHaveLength(1));
  expect(JSON.parse(comandos[0].texto)).toEqual({ acao: 'disparar', projeto: 'boards-estados' });
});

it.each([aguardando, aprovado])('o leitor não vê ação de aprovar ou disparar ($situacao); Gerar pacote e Editar seguem no ···', async p => {
  const { prontidao } = servir({ ...p, papel: 'leitor' });
  renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  const menu = await maisAcoes();
  expect(menu.getByRole('menuitem', { name: 'Gerar pacote' })).toBeDisabled();
  expect(menu.getByRole('menuitem', { name: 'Editar projeto' })).toBeDisabled();
  expect(menu.getByRole('menuitem', { name: 'Acompanhar' })).toBeEnabled();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('button', { name: /^(Aprovar plano|Disparar)\b/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/bloquead/)).not.toBeInTheDocument();
  expect(prontidao).toEqual([]);
});

it('a pendência da matriz bloqueia o Aprovar plano com o motivo, sem pedido', async () => {
  const { comandos } = servir(aguardando, 'Pendência matrix: Projeto sem matriz definida.');
  renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  const aprovar = await screen.findByRole('button', { name: 'Aprovar plano' });
  expect(await screen.findByText('Aprovação bloqueada · conferir matriz e plano')).toBeInTheDocument();
  expect(screen.getByText(/Projeto sem matriz definida/)).toBeInTheDocument();
  expect(aprovar).toBeDisabled();
  expect(comandos).toEqual([]);
});

it('o cliente antigo sem os campos novos: estados no padrão e em execução pelos itens', async () => {
  const antigo = { ...aprovado, nivelNoBoard: undefined, estadosNoBoard: undefined, disparadoEm: undefined, board: 'vincular', featureId: 700,
    itens: aprovado.itens.map(i => ({ ...i, tipo: '', situacao: i.numero === 1 ? 'rodando' : 'planejado' })) };
  servir(antigo);
  renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  // Em execução pelos itens: a onda 1 é a atual, e não há Aprovar nem Disparar.
  expect(await (await detalhe()).findByRole('region', { name: 'Onda 1' })).toHaveAttribute('aria-current', 'step');
  expect(await workItemNoModal(1)).toBe('Work item #813 · Active');
  expect(screen.queryByRole('button', { name: /^(Disparar|Aprovar plano)\b/ })).not.toBeInTheDocument();
});

it('sem espelho: o aviso não fala de work items, e o modal do item não mostra work item', async () => {
  servir({ ...aprovado, board: 'nao', featureId: 0, nivelNoBoard: null, estadosNoBoard: null, itens: aprovado.itens.map(i => ({ ...i, workItemId: 0 })) });
  renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  const d = await detalhe();
  expect(d.getByText(/Plano aprovado · sem espelho no Azure Boards\./)).toBeInTheDocument();
  expect(d.queryByText(/#81\d/)).not.toBeInTheDocument();
  await userEvent.click(d.getByRole('button', { name: '1 · Espelho configurável' }));
  expect(within(screen.getByRole('dialog')).queryByText('Work item', { selector: 'dt' })).not.toBeInTheDocument();
});

it('a lista e o filtro usam a situação derivada do resumo, preservando o filtro pela situação do contrato', async () => {
  servir(aprovado, null, [
    resumo({ ...aprovado, id: 10, slug: 'em-execucao', nome: 'Em execução pela marca' }, { disparadoEm: '2026-11-27T13:00:00Z' }),
    resumo({ ...aprovado, id: 11, slug: 'antigo', nome: 'Antigo iniciado' }, { disparadoEm: undefined, itensEmExecucao: 1 }),
    resumo({ ...aguardando, id: 12, slug: 'aguardando', nome: 'Aguardando' }),
  ]);
  renderizar('/projetos?situacao=aprovado', tokenDoDev());
  const lista = within(await screen.findByRole('complementary', { name: 'Projetos sincronizados' }));
  expect(lista.getByRole('button', { name: /Projetos em qualquer nível do Boards/ })).toHaveTextContent('Aprovado · aguardando disparo');
  expect(lista.getByRole('button', { name: /Em execução pela marca/ })).toHaveTextContent('Em execução');
  expect(lista.getByRole('button', { name: /Antigo iniciado/ })).toHaveTextContent('Em execução');
  expect(lista.queryByRole('button', { name: /^Aguardando/ })).not.toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Situação do projeto' })).toHaveValue('aprovado');
  expect(within(screen.getByRole('combobox', { name: 'Situação do projeto' })).getByRole('option', { name: 'Aprovado' })).toBeInTheDocument();
});

it('card enxuto da proposta projeto-ondas v4: estado, ···, título, Editar e Acompanhar, na ordem do Tab', async () => {
  servir(aprovado);
  renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  const d = await detalhe();
  const onda1 = await d.findByRole('region', { name: 'Onda 1' });
  // Antes do disparo nenhuma onda está em andamento: a onda 1 não é destacada como a atual.
  expect(onda1).not.toHaveAttribute('aria-current');
  const card = within(onda1).getByRole('heading', { name: '1 · Espelho configurável' }).closest('.projeto-item') as HTMLElement;
  expect(within(card).getByText('Planejado')).toHaveClass('projeto-situacao', 'planejado');
  // Sem a linha do work item, das dependências e dos detalhes (fluxo, modelo, repositórios): eles moram no modal.
  expect(card).not.toHaveTextContent('User Story #813');
  expect(card.querySelector('details')).toBeNull();
  for (const t of ['14 · item', 'codex · gpt-6.1-sol', 'acme/dev.kit.page']) expect(within(card).queryByText(t)).not.toBeInTheDocument();
  // A ordem do Tab é a da tela: o ··· em cima, o título, o Editar e o Acompanhar.
  const mais = within(card).getByRole('button', { name: 'Mais ações do item 1' });
  mais.focus();
  await userEvent.tab();
  expect(within(card).getByRole('button', { name: '1 · Espelho configurável' })).toHaveFocus();
  await userEvent.tab();
  expect(within(card).getByRole('button', { name: 'Editar item 1' })).toHaveFocus();
  await userEvent.tab();
  expect(within(card).getByRole('link', { name: 'Acompanhar item 1' })).toHaveFocus();
  // Sem a barra dos itens (filtro, busca e + Item): o + Novo item mora no ··· do projeto.
  expect(d.queryByRole('group', { name: 'Filtrar itens' })).not.toBeInTheDocument();
  // O seletor mostra o slug, como a proposta; o nome fica no título da página.
  expect(screen.getByRole('combobox', { name: 'Projeto ativo' })).toHaveDisplayValue('boards-estados');
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Projetos em qualquer nível do Boards');
});

it('disparado: a onda atual volta a ser destacada; pausado também, e o aguardando aprovação não', async () => {
  servir({ ...aprovado, disparadoEm: '2026-11-27T19:40:00Z' });
  const { unmount } = renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  let d = await detalhe();
  expect(await d.findByRole('region', { name: 'Onda 1' })).toHaveAttribute('aria-current', 'step');
  expect(d.getByRole('region', { name: 'Onda 2' })).not.toHaveAttribute('aria-current');
  unmount();
  servir({ ...aprovado, situacao: 'pausado', disparadoEm: '2026-11-27T19:40:00Z' });
  renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  d = await detalhe();
  expect(await d.findByRole('region', { name: 'Onda 1' })).toHaveAttribute('aria-current', 'step');
});

it('aguardando aprovação não destaca onda atual', async () => {
  servir(aguardando);
  renderizar('/projetos?slug=boards-estados&visao=ondas', tokenDoDev());
  const d = await detalhe();
  expect(await d.findByRole('region', { name: 'Onda 1' })).not.toHaveAttribute('aria-current');
});
