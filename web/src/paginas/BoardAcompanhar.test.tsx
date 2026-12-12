import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { transferableAbortController } from 'node:util';
import { renderizar } from '../testes/renderizar';
import { API, servidor, tokenDoDev } from '../testes/servidor';
import type { MaquinaRemota, RetratoDaMaquina } from '../api/remoto';

// O fetch do Node exige o AbortSignal do próprio Node, em vez do construtor do jsdom.
beforeAll(() => vi.stubGlobal('AbortController', transferableAbortController().constructor));
afterAll(() => vi.unstubAllGlobals());

const maquina = (): MaquinaRemota => ({
  maquinaId: 'notebook', nome: 'Notebook', versaoDevKit: '8', origem: 'servico', appAberto: true, estadoDoAgente: 'ativo',
  turnoEmAndamento: false, conectada: true, ultimoHeartbeatEm: new Date().toISOString(), retratoGeradoEm: new Date().toISOString(),
});

/** O retrato das propostas: o controle-remoto v2 com os itens 3 e 4 rodando, o deploy-azure v2 sem execução e uma task avulsa. */
const retrato = (): RetratoDaMaquina => ({
  maquina: maquina(), recebidoEm: new Date().toISOString(),
  retrato: { contrato: 1, maquinaId: 'notebook', geradoEm: new Date().toISOString(), pendencias: [],
    projetos: [
      { slug: 'controle-remoto-v2', nome: 'controle-remoto v2', situacao: 'aprovado', ondaAtual: 2, itens: [
        { numero: 3, titulo: 'Tela de comandos remotos', situacao: 'pergunta', onda: 2 },
        { numero: 4, titulo: 'Contrato do comando remoto no serviço', situacao: 'rodando', onda: 2 },
      ] },
      { slug: 'deploy-azure-v2', nome: 'deploy-azure v2', situacao: 'aprovado', ondaAtual: 3, itens: [
        { numero: 1, titulo: 'Etapa de publicação 1', situacao: 'integrado', onda: 1 },
      ] },
    ],
    fluxos: [
      { id: 'exec-3', nome: 'Item 3 · Tela de comandos remotos', etapa: 'Implementação', situacao: 'decidir', projeto: 'controle-remoto-v2', item: 3, agente: 'claude' },
      { id: 'exec-4', nome: 'Item 4 · Contrato do comando remoto no serviço', etapa: 'Implementação', situacao: 'executando', projeto: 'controle-remoto-v2', item: 4, agente: 'claude' },
      { id: 'exec-avulsa', nome: 'Exportar relatório de horas', etapa: 'Implementação', situacao: 'executando' },
    ],
  },
});

beforeEach(() => servidor.use(
  http.get(`${API}/api/remoto/maquinas`, () => HttpResponse.json([maquina()])),
  http.get(`${API}/api/remoto/maquinas/:id/retrato`, () => HttpResponse.json(retrato())),
  http.get(`${API}/api/remoto/maquinas/:id/decisoes`, () => HttpResponse.json([])),
  http.get(`${API}/api/remoto/maquinas/:id/conversa`, () => HttpResponse.json({ comandos: [], respostas: [], ultimoEvento: 0 })),
  http.get(`${API}/api/remoto/conversa/eventos`, () => new HttpResponse('', { headers: { 'Content-Type': 'text/event-stream' } })),
));

const painel = () => within(screen.getByRole('complementary', { name: 'Board' }));
const faixa = () => painel().queryByText(/o Acompanhar escolheu o projeto aqui e trouxe a lista à vista/);

describe('Board remoto · Acompanhar o projeto (visual · item 4)', () => {
  it('o Acompanhar do cartão escolhe o projeto no Executando, à vista, com a faixa — e o Todos os projetos desfaz', async () => {
    renderizar('/board', tokenDoDev());
    const acompanhar = await painel().findByRole('button', { name: 'Acompanhar controle-remoto v2' });
    expect(painel().getByText('Exportar relatório de horas')).toBeInTheDocument();
    expect(faixa()).not.toBeInTheDocument();

    await userEvent.click(acompanhar);

    expect(painel().getByRole('combobox', { name: 'Projetos em execução' })).toHaveValue('controle-remoto-v2');
    expect(faixa()).toHaveTextContent('Acompanhando controle-remoto v2: o Acompanhar escolheu o projeto aqui e trouxe a lista à vista. Todos os projetos');
    expect(painel().getByText('Item 3 · Tela de comandos remotos')).toBeInTheDocument();
    expect(painel().getByText('Item 4 · Contrato do comando remoto no serviço')).toBeInTheDocument();
    expect(painel().queryByText('Exportar relatório de horas')).not.toBeInTheDocument();
    // O foco vai ao Executando filtrado, e o cartão acompanhado fica marcado.
    await waitFor(() => expect(painel().getByRole('heading', { name: /^Executando · 2/ })).toHaveFocus());
    expect(acompanhar).toHaveAttribute('aria-pressed', 'true');
    expect(acompanhar.closest('.br-proj-card')).toHaveClass('br-foco');

    await userEvent.click(painel().getByRole('button', { name: 'Todos os projetos' }));

    expect(painel().getByRole('combobox', { name: 'Projetos em execução' })).toHaveValue('');
    expect(faixa()).not.toBeInTheDocument();
    expect(painel().getByText('Exportar relatório de horas')).toBeInTheDocument();
    expect(painel().getByRole('button', { name: 'Acompanhar controle-remoto v2' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('/board?projeto=<slug> abre igual, também para o projeto sem execução (o vazio próprio)', async () => {
    renderizar('/board?projeto=deploy-azure-v2', tokenDoDev());
    const select = await painel().findByRole('combobox', { name: 'Projetos em execução' });

    await waitFor(() => expect(select).toHaveValue('deploy-azure-v2'));
    expect(within(select).getByRole('option', { name: 'deploy-azure v2 · 0' })).toBeInTheDocument();
    expect(faixa()).toHaveTextContent('Acompanhando deploy-azure v2');
    expect(painel().getByText('Nenhuma execução de deploy-azure v2 no período.')).toBeInTheDocument();
    expect(painel().queryByText('Item 3 · Tela de comandos remotos')).not.toBeInTheDocument();
    await waitFor(() => expect(painel().getByRole('heading', { name: /^Executando · 0/ })).toHaveFocus());
  });

  it('a escolha à mão no select encerra o acompanhamento e filtra como sempre', async () => {
    renderizar('/board?projeto=controle-remoto-v2', tokenDoDev());
    const select = await painel().findByRole('combobox', { name: 'Projetos em execução' });
    await waitFor(() => expect(faixa()).toBeInTheDocument());

    await userEvent.selectOptions(select, '-');

    expect(select).toHaveValue('-');
    expect(faixa()).not.toBeInTheDocument();
    expect(painel().getByText('Exportar relatório de horas')).toBeInTheDocument();
    expect(painel().queryByText('Item 3 · Tela de comandos remotos')).not.toBeInTheDocument();
  });

  it('o projeto do endereço que não está no retrato não filtra e diz por quê', async () => {
    renderizar('/board?projeto=nao-existe', tokenDoDev());

    expect(await painel().findByText('O projeto nao-existe não está no retrato desta máquina: o Executando mostra todos os projetos.')).toBeInTheDocument();
    expect(painel().getByRole('combobox', { name: 'Projetos em execução' })).toHaveValue('');
    expect(painel().getByText('Exportar relatório de horas')).toBeInTheDocument();
    expect(faixa()).not.toBeInTheDocument();
  });

  it('o Abrir projeto do cartão leva à página do projeto, como o cartão', async () => {
    renderizar('/board', tokenDoDev());

    const abrir = await painel().findByRole('link', { name: 'Abrir o projeto controle-remoto v2' });
    expect(abrir).toHaveAttribute('href', '/projetos?slug=controle-remoto-v2&retorno=%2Fboard');
    expect(painel().getByRole('link', { name: 'Abrir controle-remoto v2' })).toHaveAttribute('href', abrir.getAttribute('href'));
  });
});
