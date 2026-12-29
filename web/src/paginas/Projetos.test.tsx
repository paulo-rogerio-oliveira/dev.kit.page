import { screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { renderizar } from '../testes/renderizar';
import { API, servidor, tokenDoDev } from '../testes/servidor';
import type { Projeto } from '../api/projetos';
import type { AcessosDoProjeto } from '../api/tipos';

const acessoInicial: AcessosDoProjeto = {
  recurso: 'projeto', projeto: 7, nome: 'Portal', papel: 'dono',
  dono: { id: 1, login: 'ana', nome: 'Ana' }, acessos: [],
  candidatos: [{ id: 2, login: 'bia', nome: 'Bia' }],
};

beforeEach(() => {
  // Fixtures completas antigas alimentam as duas rotas novas apenas no servidor de teste.
  servidor.use(
    http.get(`${API}/api/projetos/resumos`, async () => {
      const resposta = await fetch(`${API}/api/projetos`);
      if (!resposta.ok) return resposta;
      const lista = await resposta.json() as Projeto[];
      return HttpResponse.json(lista.map(p => { const itens = p.itensDoGrafo ? p.itens.filter(i => p.itensDoGrafo!.includes(i.numero)) : p.itens;
        return { ...p, itens: undefined, totalDeItens: itens.length, itensConcluidos: itens.filter(i => i.situacao === 'integrado').length }; }));
    }),
    http.get(`${API}/api/projetos/:id`, async ({ params }) => {
      const resposta = await fetch(`${API}/api/projetos`);
      const lista = await resposta.json() as Projeto[];
      return HttpResponse.json(lista.find(p => p.id === Number(params.id)));
    }),
    http.get(`${API}/api/projetos/:id/prontidao-disparo`, () => HttpResponse.json({ pendencia: 'Projeto sem matriz definida.' })),
  );
  servidor.use(http.get(`${API}/api/projetos/:id/acessos`, ({ params }) =>
    HttpResponse.json({ ...acessoInicial, projeto: Number(params.id) })));
});
afterEach(() => vi.restoreAllMocks());

const projeto: Projeto = {
  id: 7, slug: 'portal', nome: 'Portal', nivel: 'usuario', time: '', repositorios: ['https://github.com/acme/portal'],
  branch: 'feature/dev/projeto-portal', semanaConvertida: false, definicao: 'Plano', anexos: [], autonomia: true,
  paralelismo: 2, destinoDaPr: 'main', situacao: 'aprovado', versao: 1, autor: 'Dev', atualizadoEm: '2026-10-28T12:00:00Z',
  podeApagar: true, papel: 'dono', featureId: 700, epicId: 600, iteracao: 'DevKit/Sprint 3', board: 'vincular', itens: [
    { numero: 1, titulo: 'Contratos', descricao: '', fluxo: '6', repositorios: ['https://github.com/acme/portal'], componentes: [],
      dependencias: [], onda: 1, workItemId: 747, situacao: 'integrado', tipo: '', prioridade: 1, horas: 4, branch: 'feature/dev/projeto-portal-item-1' },
    { numero: 2, titulo: 'Cliente', descricao: '', fluxo: '6', repositorios: ['https://github.com/acme/portal'], componentes: [],
      dependencias: [1], onda: 2, workItemId: 748, situacao: 'rodando', tipo: '', prioridade: 1, horas: 8, branch: 'feature/dev/projeto-portal-item-2' },
  ],
};

describe('CI dos repositórios na página do projeto (funcionamento-workflow, item 7)', () => {
  const abrir = async (extra: Partial<Projeto>) => {
    servidor.use(http.get(`${API}/api/projetos`, () => HttpResponse.json([{ ...projeto, ...extra }])));
    renderizar('/projetos?projeto=7&nivel=usuario', tokenDoDev());
    await screen.findByRole('heading', { name: 'Resumo disponível' });
  };
  const repositorios = ['https://github.com/acme/portal', 'git@github.com:Acme/API.git', 'https://github.com/acme/docs', 'https://github.com/acme/novo'];
  const ciDosRepositorios: Projeto['ciDosRepositorios'] = [
    { repositorio: 'github.com/acme/portal', origem: 'automatico', workflows: ['Testes do portal', 'Build'], lidaEm: '2026-12-25T19:40:00Z',
      mudancas: [{ tipo: 'renomeado', workflow: 'Testes do portal', anterior: 'Testes' }] },
    { repositorio: 'github.com/acme/api', origem: 'arquivo', workflows: ['ci-completo'], regressaoCompleta: 'regressao', lidaEm: '2026-12-24T12:05:00Z' },
    { repositorio: 'github.com/acme/docs', origem: 'sem-ci', workflows: [], lidaEm: '2026-12-25T19:40:00Z' },
  ];

  it.each(['dono', 'editor', 'leitor'] as const)('%s vê o CI, a hora da leitura e o que mudou, sem nenhuma ação', async papel => {
    await abrir({ repositorios, ciDosRepositorios, papel });
    const cartao = screen.getByRole('region', { name: 'CI dos repositórios' });
    expect(cartao).toHaveTextContent(/O que o dev\.kit cobra ao encerrar, lido do GitHub em 25\/12.* às \d\d:40\./);
    const [portal, api, docs, novo] = within(cartao).getAllByRole('listitem');
    expect(portal).toHaveTextContent(/^portalTestes do portal, BuildTestes virou Testes do portal em 25\/12.*; a suíte inteira também roda na máquina\.Automático$/);
    // O repositório por ssh casa com a chave da API; lido em outra hora, diz a dele.
    expect(api).toHaveTextContent(/^APIci-completo · job regressaoLido em 24\/12.* às \d\d:05\.Arquivo do repositório$/);
    expect(docs).toHaveTextContent(/^docsSem CIA suíte roda na máquina de quem encerra\.Automático$/);
    // Sem leitura nunca aparece como sem CI.
    expect(novo).toHaveTextContent(/^novoAinda sem leituraO dev\.kit ainda não leu o CI deste repositório\./);
    expect(novo).not.toHaveTextContent('Sem CI');
    for (const papelDaAcao of ['button', 'link', 'textbox', 'combobox', 'checkbox'] as const)
      expect(within(cartao).queryByRole(papelDaAcao)).not.toBeInTheDocument();
  });

  it('nenhum repositório lido: o cartão diz que falta a leitura, e não que falta CI', async () => {
    await abrir({ ciDosRepositorios: [{ repositorio: 'github.com/acme/portal', origem: 'sem-leitura' }] });
    const cartao = screen.getByRole('region', { name: 'CI dos repositórios' });
    expect(cartao).toHaveTextContent('Nenhum repositório foi lido ainda.');
    expect(cartao).toHaveTextContent('Ainda sem leitura');
    expect(cartao).not.toHaveTextContent('Sem CI');
  });

  it.each([['a API anterior, sem o campo', undefined], ['nulo', null], ['vazio', []]])('%s: a página fica como antes, sem o cartão', async (_, cis) => {
    await abrir({ ciDosRepositorios: cis });
    expect(screen.queryByText('CI dos repositórios')).not.toBeInTheDocument();
  });
});

describe('Projetos sincronizados', () => {
  it('foco acompanha abertura e troca de projeto sem interferir em filtros ou abas', async () => {
    servidor.use(http.get(`${API}/api/projetos`, () => HttpResponse.json([projeto, { ...projeto, id: 8, slug: 'outro', nome: 'Outro' }])));
    renderizar('/projetos?nivel=usuario', tokenDoDev());
    const link = await screen.findByRole('link', { name: 'Abrir projeto Portal' });
    link.focus();
    await userEvent.keyboard('{Enter}');
    const detalhe = within(screen.getByRole('article', { name: 'Detalhe do projeto' }));
    await waitFor(() => expect(detalhe.getByRole('heading', { name: 'Portal' })).toHaveFocus());
    await userEvent.click(screen.getByRole('button', { name: /^Outro/ }));
    await waitFor(() => expect(within(screen.getByRole('article', { name: 'Detalhe do projeto' })).getByRole('heading', { name: 'Outro' })).toHaveFocus());
    const aba = screen.getByRole('button', { name: 'Propostas visuais' });
    await userEvent.click(aba);
    expect(aba).toHaveFocus();
    const filtro = screen.getByRole('combobox', { name: 'Situação do projeto' });
    await userEvent.selectOptions(filtro, 'aguardando');
    expect(filtro).toHaveFocus();
  });
  it('o link do detalhe conserva filtros, aba e parâmetros adicionais', async () => {
    servidor.use(http.get(`${API}/api/projetos`, () => HttpResponse.json([projeto])));
    renderizar('/projetos?nivel=usuario&situacao=aprovado&visao=propostas&extra=1', tokenDoDev());
    const link = await screen.findByRole('link', { name: 'Abrir projeto Portal' });
    expect(link).toHaveAttribute('href', '/projetos?nivel=usuario&situacao=aprovado&visao=propostas&extra=1&projeto=7');
    await userEvent.click(link);
    expect(screen.getByRole('link', { name: '← Projetos' })).toHaveAttribute('href', '/projetos?nivel=usuario&situacao=aprovado&extra=1');
  });
  it('leitor consulta snapshot portátil sem reenviar e preserva a referência ao navegar', async () => {
    const referencia = { projeto: 'repo-fixado', tela: 'plano', versao: 6, hash: 'a'.repeat(64) };
    const snapshot: Projeto = { ...projeto, board: 'nao', papel: 'leitor', baseDoBranch: 'develop',
      fluxoPadrao: '1', agente: 'codex', modelo: 'gpt-6.1-sol',
      modelos: [{ agente: 'codex', modelo: 'gpt-6.1-sol' }, { agente: 'claude', modelo: 'opus' }],
      itens: [{ ...projeto.itens[0], agente: 'codex', modelo: 'gpt-6.1-sol',
        design: { alteraTela: true, revisao: 2, propostas: [referencia] } }, projeto.itens[1]],
    };
    let envios = 0;
    servidor.use(
      http.get(`${API}/api/projetos`, () => HttpResponse.json([snapshot])),
      http.get(`${API}/api/projetos/7/acessos`, () => HttpResponse.json({ ...acessoInicial, papel: 'leitor', candidatos: [] })),
      http.get(`${API}/api/design/projetos`, () => HttpResponse.json([])),
      http.put(`${API}/api/projetos`, () => { envios++; return HttpResponse.json(snapshot); }),
      http.put(`${API}/api/projetos/7`, () => { envios++; return HttpResponse.json(snapshot); }),
    );
    renderizar('/projetos?slug=portal&visao=ondas', tokenDoDev());
    const detalhe = within(await screen.findByRole('article', { name: 'Detalhe do projeto' }));
    expect(detalhe.getByText('Integrado')).toBeInTheDocument();
    expect(detalhe.queryByRole('button', { name: 'Editar item 1' })).not.toBeInTheDocument();
    // (repo-e-matriz · item 9) O leitor abre o card só para leitura: a dependência e o detalhamento ficam no modal.
    await userEvent.click(detalhe.getByRole('button', { name: '2 · Cliente' }));
    const modal = within(screen.getByRole('dialog', { name: 'Item 2' }));
    expect(modal.getByText('Depende de', { selector: 'dt' }).nextElementSibling).toHaveTextContent('1');
    expect(modal.queryByRole('button', { name: 'Salvar item' })).not.toBeInTheDocument();
    await userEvent.click(modal.getByRole('button', { name: 'Fechar' }));
    await userEvent.click(screen.getByRole('button', { name: /^Plano$/ }));
    const acesso = within(await screen.findByRole('region', { name: 'Acesso' }));
    expect(await acesso.findByText(/Seu papel:/)).toHaveTextContent('Leitor');
    expect(acesso.queryByRole('button', { name: 'Dar acesso' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Propostas visuais' }));
    expect(await screen.findByText('repo-fixado/plano/v6')).toBeInTheDocument();
    expect(screen.getByText(`SHA-256: ${referencia.hash}`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Ondas$/ }));
    expect(await screen.findByRole('button', { name: '2 · Cliente' })).toBeInTheDocument();
    expect(envios).toBe(0);
  });

  it('transporta a referência para o detalhe sem selecionar outra versão quando o Design está ausente', async () => {
    const ref = { projeto: 'repo-congelado', tela: 'plano', versao: 6, hash: 'a'.repeat(64) };
    servidor.use(
      http.get(`${API}/api/projetos`, () => HttpResponse.json([{ ...projeto, itens: [
        { ...projeto.itens[0], design: { alteraTela: true, revisao: 2, propostas: [ref] } },
      ] }])),
      http.get(`${API}/api/design/projetos`, () => HttpResponse.json([])),
    );
    renderizar('/projetos?visao=propostas', tokenDoDev());
    expect(await screen.findByText('repo-congelado/plano/v6')).toBeInTheDocument();
    expect(screen.getByText(`SHA-256: ${ref.hash}`)).toBeInTheDocument();
    expect(screen.getByText('Revisão 2 · Altera tela')).toBeInTheDocument();
    expect(await screen.findByText(/Proposta fixada indisponível/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Ver proposta fixada/ })).not.toBeInTheDocument();
  });

  it('onda e andamento usam o grafo formal e preservam a fonte histórica recebida', async () => {
    const finalizado = { ...projeto, itensDoGrafo: [1] };
    servidor.use(http.get(`${API}/api/projetos`, () => HttpResponse.json([finalizado])));
    renderizar('/projetos', tokenDoDev());
    const detalhe = await screen.findByRole('article', { name: 'Detalhe do projeto' });
    expect(within(detalhe).getByText('Todas as ondas integradas')).toBeInTheDocument();
    expect(screen.getByText('1 de 1 itens integrados')).toBeInTheDocument();
    expect(within(detalhe).queryByText('2 · Cliente')).not.toBeInTheDocument();
    expect(finalizado.itens).toHaveLength(2);
    expect(finalizado.itens[1].situacao).toBe('rodando');
  });

  it('mostra dados, branches, ondas, andamento e conserva os filtros ao escolher outro projeto', async () => {
    servidor.use(http.get(`${API}/api/projetos`, () => HttpResponse.json([projeto, { ...projeto, id: 8, nome: 'Outro' }])));
    renderizar('/projetos?nivel=usuario&situacao=aprovado', tokenDoDev());
    const detalhe = await screen.findByRole('article', { name: 'Detalhe do projeto' });
    // (repo-e-matriz · item 9) O branch do projeto saiu de baixo do título e fica no cartão Repositórios e execução do Plano.
    expect(within(detalhe).getByText('feature/dev/projeto-portal')).toBeInTheDocument();
    expect(document.querySelector('.cabecalho-da-pagina .subtitulo')).toBeNull();
    expect(within(detalhe).getByText('Onda 2 de 2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ondas' }));
    expect(within(detalhe).getByText('Integrado')).toBeInTheDocument();
    // O branch e a dependência do item moram no modal que o card abre.
    await userEvent.click(within(detalhe).getByRole('button', { name: '2 · Cliente' }));
    const modal = within(screen.getByRole('dialog', { name: 'Item 2' }));
    expect(modal.getByText('Sessão e execução', { selector: 'dt' }).nextElementSibling).toHaveTextContent('Branch: feature/dev/projeto-portal-item-2.');
    expect(modal.getByText('Depende de', { selector: 'dt' }).nextElementSibling).toHaveTextContent('1');
    await userEvent.click(modal.getByRole('button', { name: 'Fechar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Plano' }));
    await userEvent.click(screen.getByRole('button', { name: /^Outro/ }));
    expect(await within(await screen.findByRole('article', { name: 'Detalhe do projeto' })).findByRole('heading', { name: 'Outro' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nível de compartilhamento')).toHaveValue('usuario');
    expect(screen.getByLabelText('Situação do projeto')).toHaveValue('aprovado');
  });

  it('o Board remoto abre o projeto pelo slug e avisa quando ele ainda não chegou ao site', async () => {
    servidor.use(http.get(`${API}/api/projetos`, () => HttpResponse.json([projeto, { ...projeto, id: 8, slug: 'outro', nome: 'Outro' }])));
    renderizar('/projetos?slug=outro', tokenDoDev());
    const detalhe = await screen.findByRole('article', { name: 'Detalhe do projeto' });
    expect(within(detalhe).getByRole('heading', { name: 'Outro' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Outro/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('o slug que o site ainda não tem cai no primeiro projeto com o aviso de sincronizar', async () => {
    servidor.use(http.get(`${API}/api/projetos`, () => HttpResponse.json([projeto])));
    renderizar('/projetos?slug=criado-agora', tokenDoDev());
    expect(await screen.findByText(/O projeto criado-agora ainda não chegou ao site/)).toBeInTheDocument();
    expect(within(await screen.findByRole('article', { name: 'Detalhe do projeto' })).getByRole('heading', { name: 'Portal' })).toBeInTheDocument();
  });

  it('mostra estado vazio e permite repetir uma consulta que falhou', async () => {
    servidor.use(http.get(`${API}/api/projetos`, () => HttpResponse.json({ detail: 'Sem conexão' }, { status: 503 })));
    renderizar('/projetos', tokenDoDev());
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar os projetos');
    servidor.use(http.get(`${API}/api/projetos`, () => HttpResponse.json([])));
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText(/Nenhum projeto sincronizado/)).toBeInTheDocument();
  });

  it('exige login para consultar os projetos', async () => {
    renderizar('/projetos');
    expect(await screen.findByRole('heading', { name: /Entrar/i })).toBeInTheDocument();
  });

  it('o dono concede, altera o papel e remove com confirmação pelo painel Acesso', async () => {
    let acesso = structuredClone(acessoInicial);
    const concedidos: unknown[] = [];
    const alterados: unknown[] = [];
    let removidos = 0;
    servidor.use(
      http.get(`${API}/api/projetos`, () => HttpResponse.json([projeto])),
      http.get(`${API}/api/projetos/7/acessos`, () => HttpResponse.json(acesso)),
      http.post(`${API}/api/projetos/7/acessos`, async ({ request }) => {
        concedidos.push(await request.json());
        acesso = { ...acesso, candidatos: [], acessos: [{ usuario: acessoInicial.candidatos[0], papel: 'leitor', concedidoEm: '2026-11-05T12:00:00Z' }] };
        return HttpResponse.json(acesso);
      }),
      http.put(`${API}/api/projetos/7/acessos/2`, async ({ request }) => {
        alterados.push(await request.json());
        acesso = { ...acesso, acessos: [{ ...acesso.acessos[0], papel: 'editor' }] };
        return HttpResponse.json(acesso);
      }),
      http.delete(`${API}/api/projetos/7/acessos/2`, () => {
        removidos++;
        acesso = structuredClone(acessoInicial);
        return HttpResponse.json(acesso);
      }),
    );
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderizar('/projetos', tokenDoDev());
    const painel = within(await screen.findByRole('region', { name: 'Acesso' }));
    expect(await painel.findByText(/Seu papel:/)).toHaveTextContent('Dono');
    expect(painel.getByText('Ana (ana)')).toBeInTheDocument();
    await userEvent.selectOptions(painel.getByLabelText('Usuário da empresa'), 'bia');
    await userEvent.click(painel.getByRole('button', { name: 'Dar acesso' }));
    await waitFor(() => expect(concedidos).toEqual([{ usuario: 'bia', papel: 'leitor' }]));
    await userEvent.selectOptions(await painel.findByLabelText('Papel de bia'), 'editor');
    await waitFor(() => expect(alterados).toEqual([{ papel: 'editor' }]));
    await userEvent.click(painel.getByRole('button', { name: 'Remover bia' }));
    expect(removidos).toBe(0);
    expect(confirmar).toHaveBeenLastCalledWith(expect.stringContaining('ao projeto Portal?'));
    await userEvent.click(painel.getByRole('button', { name: 'Remover bia' }));
    await waitFor(() => expect(removidos).toBe(1));
    expect(await painel.findByText('Ninguém além do dono tem acesso a este projeto.')).toBeInTheDocument();
  });

  it.each(['leitor', 'editor'] as const)('%s vê dono e papel, sem controles de gestão', async papel => {
    servidor.use(
      http.get(`${API}/api/projetos`, () => HttpResponse.json([projeto])),
      http.get(`${API}/api/projetos/7/acessos`, () => HttpResponse.json({ ...acessoInicial, papel, candidatos: [] })),
    );
    renderizar('/projetos', tokenDoDev());
    const painel = within(await screen.findByRole('region', { name: 'Acesso' }));
    expect(await painel.findByText(/Seu papel:/)).toHaveTextContent(papel === 'leitor'
      ? 'Leitor — vê o projeto, os itens e o andamento' : 'Editor — vê o projeto, altera, aprova e dispara');
    expect(painel.queryByRole('form', { name: 'Dar acesso' })).not.toBeInTheDocument();
    expect(painel.queryByRole('button', { name: /Remover/ })).not.toBeInTheDocument();
  });

  it('a recusa da API aparece sem esconder o projeto', async () => {
    servidor.use(
      http.get(`${API}/api/projetos`, () => HttpResponse.json([projeto])),
      http.post(`${API}/api/projetos/7/acessos`, () => HttpResponse.json({ detail: 'Só o dono concede acesso.' }, { status: 403 })),
    );
    renderizar('/projetos', tokenDoDev());
    const painel = within(await screen.findByRole('region', { name: 'Acesso' }));
    await userEvent.selectOptions(await painel.findByLabelText('Usuário da empresa'), 'bia');
    await userEvent.click(painel.getByRole('button', { name: 'Dar acesso' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Só o dono concede acesso.');
    expect(screen.getByRole('article', { name: 'Detalhe do projeto' })).toBeInTheDocument();
  });
});
