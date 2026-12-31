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

/**
 * (repo-e-matriz, item 3 · proposta nd-board-novo-projeto v6) O "+ Criar repositório" do Novo projeto do Board: o painel ao lado
 * (nome, dono e visibilidade), o repositório na lista com o selo NOVO, o pedido com `repositoriosNovos` à máquina — que cria ao
 * confirmar o projeto —, a recusa dela de volta ao diálogo sem nada criado e a compatibilidade com a API e o dev.kit anteriores.
 */
const maquina = (): MaquinaRemota => ({
  maquinaId: 'notebook', nome: 'DESKTOP-PAULO', versaoDevKit: '833', origem: 'servico', appAberto: true, estadoDoAgente: 'ativo',
  turnoEmAndamento: false, conectada: true, ultimoHeartbeatEm: new Date().toISOString(), retratoGeradoEm: new Date().toISOString(),
});
const retrato = (): RetratoDaMaquina => ({
  maquina: maquina(), recebidoEm: new Date().toISOString(),
  retrato: { contrato: 1, maquinaId: 'notebook', geradoEm: new Date().toISOString(), pendencias: [], projetos: [], fluxos: [] },
});
const RECURSO = 'repositorio-novo-no-projeto-v1';
const catalogo = (extra: Record<string, unknown> = {}) => ({
  maquinaId: 'notebook', recebidoEm: new Date().toISOString(),
  catalogo: { contrato: 1, maquinaId: 'notebook', geradoEm: new Date().toISOString(), comandoId: null, workItems: [], fluxos: [], projetos: [], designs: [],
    repositorios: [{ nome: 'github.com/acme/portal' }, { nome: 'github.com/acme/api' }], ...extra },
});

type Enviado = { id: string; tipo: string; texto: string };

/**
 * O cenário: a API com os recursos dados em `GET /api/projetos/recursos` (nulo: a API anterior, sem a rota), a máquina com o
 * catálogo dado, e a fila em que o desfecho que o teste escolhe chega pelo SSE da conversa, como a API o publica.
 */
function cenario({ api = [RECURSO], daMaquina = { recursos: [RECURSO], donos: ['paulo-rogerio-oliveira', 'acme'] } as Record<string, unknown>,
  desfecho = (_: Enviado) => ({ estado: 'concluido', texto: "Projeto 'Portal de clientes' criado (portal-de-clientes). Repositório criado: https://github.com/paulo-rogerio-oliveira/portal-clientes." }),
  expiraEm = () => new Date(Date.now() + 900_000).toISOString() }
  : { api?: string[] | null; daMaquina?: Record<string, unknown>; desfecho?: ((c: Enviado) => { estado: string; texto: string }) | null; expiraEm?: () => string } = {}) {
  const enviados: Enviado[] = [];
  const eventos: Array<{ id: number; tipo: string; maquinaId: string; comando: unknown; resposta: unknown; em: string }> = [];
  servidor.use(
    http.get(`${API}/api/remoto/maquinas`, () => HttpResponse.json([maquina()])),
    http.get(`${API}/api/remoto/maquinas/:id/retrato`, () => HttpResponse.json(retrato())),
    http.get(`${API}/api/remoto/maquinas/:id/decisoes`, () => HttpResponse.json([])),
    http.get(`${API}/api/remoto/maquinas/:id/conversa`, () => HttpResponse.json({ comandos: [], respostas: [], ultimoEvento: 0 })),
    http.get(`${API}/api/remoto/maquinas/:id/catalogo`, () => HttpResponse.json(catalogo(daMaquina))),
    http.get(`${API}/api/remoto/conversa/eventos`, ({ request }) => {
      const desde = Number(request.headers.get('Last-Event-ID') ?? 0);
      const corpo = eventos.filter(e => e.id > desde).map(e => `id: ${e.id}\nevent: ${e.tipo}\ndata: ${JSON.stringify(e)}\n\n`).join('');
      return new HttpResponse(corpo, { headers: { 'Content-Type': 'text/event-stream' } });
    }),
    http.post(`${API}/api/remoto/comandos`, async ({ request }) => {
      const pedido = await request.json() as Enviado;
      const base = { ...pedido, maquinaId: 'notebook', dispositivo: 'navegador', criadoEm: new Date().toISOString(),
        expiraEm: pedido.tipo === 'catalogo' ? new Date(Date.now() + 900_000).toISOString() : expiraEm(), entregueEm: null, concluidoEm: null, erro: '' };
      if (pedido.tipo === 'catalogo') return HttpResponse.json({ ...base, estado: 'na-fila' }, { status: 202 });
      enviados.push(pedido);
      // Sem desfecho: a máquina ainda não respondeu (o pedido fica na fila).
      if (!desfecho) return HttpResponse.json({ ...base, estado: 'na-fila' }, { status: 202 });
      const fim = desfecho(pedido);
      const em = new Date().toISOString();
      eventos.push({ id: eventos.length + 1, tipo: 'resposta', maquinaId: 'notebook', comando: null, em, resposta: { id: `r-${pedido.id}`, maquinaId: 'notebook',
        comandoId: pedido.id, tipo: fim.estado === 'concluido' ? 'concluido' : 'recusado', texto: fim.texto, geradaEm: em, recebidaEm: em } });
      eventos.push({ id: eventos.length + 1, tipo: 'comando', maquinaId: 'notebook', resposta: null, em, comando: { ...base, estado: fim.estado, concluidoEm: em } });
      return HttpResponse.json({ ...base, estado: 'na-fila' }, { status: 202 });
    }),
  );
  if (api) servidor.use(http.get(`${API}/api/projetos/recursos`, () => HttpResponse.json({ recursos: ['ciclo-humano-item-v1', ...api] })));
  return enviados;
}

async function abrirNovoProjeto() {
  renderizar('/board', tokenDoDev());
  const painel = within(await screen.findByRole('complementary', { name: 'Board' }));
  await userEvent.click(await painel.findByRole('button', { name: '+ Novo projeto' }));
  const dialogo = within(screen.getByRole('dialog', { name: 'Novo projeto no dev.kit' }));
  await userEvent.type(dialogo.getByLabelText('Nome'), 'Portal de clientes');
  return { painel, dialogo, criar: dialogo.getByRole('button', { name: 'Criar no dev.kit' }) };
}

async function incluir(nome: string, opcoes: { dono?: string; publico?: boolean } = {}) {
  await userEvent.click(await screen.findByRole('button', { name: '+ Criar repositório' }));
  const lateral = within(screen.getByRole('group', { name: 'Criar repositório' }));
  await userEvent.type(lateral.getByLabelText('Nome'), nome);
  if (opcoes.dono) await userEvent.selectOptions(lateral.getByLabelText('Dono'), opcoes.dono);
  if (opcoes.publico) await userEvent.click(lateral.getByRole('radio', { name: 'Público' }));
  await userEvent.click(lateral.getByRole('button', { name: 'Incluir no projeto' }));
}

const unico = <T,>(lista: T[]) => { expect(lista).toHaveLength(1); return lista[0]; };

describe('Board · Criar repositório no Novo projeto (repo-e-matriz, item 3)', () => {
  it('inclui o repositório com o selo NOVO, sem criar nada, e o pedido leva-o à máquina, que cria ao confirmar; o diálogo fecha no concluído', async () => {
    const enviados = cenario();
    const { painel, dialogo, criar } = await abrirNovoProjeto();
    expect(criar).toBeDisabled();

    const link = await dialogo.findByRole('button', { name: '+ Criar repositório' });
    expect(link).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(link);
    const lateral = within(screen.getByRole('group', { name: 'Criar repositório' }));
    expect(link).toHaveAttribute('aria-expanded', 'true');
    expect(lateral.getByText('DESKTOP-PAULO cria no GitHub com a conta dela (gh) quando o projeto for criado, clona e cadastra no catálogo.')).toBeInTheDocument();
    // O foco vai ao nome; os donos são os do gh da máquina, a conta primeiro; o padrão é privado.
    expect(lateral.getByLabelText('Nome')).toHaveFocus();
    expect(within(lateral.getByLabelText('Dono')).getAllByRole('option').map(o => o.textContent)).toEqual(['paulo-rogerio-oliveira', 'acme']);
    expect(lateral.getByRole('radio', { name: 'Privado' })).toBeChecked();
    expect(lateral.getByRole('button', { name: 'Incluir no projeto' })).toBeDisabled();
    await userEvent.type(lateral.getByLabelText('Nome'), 'portal-clientes');
    await userEvent.click(lateral.getByRole('button', { name: 'Incluir no projeto' }));

    // Incluir NÃO cria nada: nenhum pedido saiu; o painel fecha e o repositório entra marcado, com o selo e o "ao confirmar".
    expect(enviados).toHaveLength(0);
    expect(screen.queryByRole('group', { name: 'Criar repositório' })).not.toBeInTheDocument();
    expect(link).toHaveFocus();
    const novo = dialogo.getByRole('checkbox', { name: 'portal-clientes · novo em paulo-rogerio-oliveira, privado, criado pela máquina ao confirmar' });
    expect(novo).toBeChecked();
    expect(dialogo.getByText('NOVO')).toBeInTheDocument();
    expect(dialogo.getByText('· privado · criado pela máquina ao confirmar')).toBeInTheDocument();
    // O repositório novo ocupa o lugar da dica do catálogo (como a v6).
    expect(dialogo.queryByText(/Atualizar no chat traz os repositórios novos/)).not.toBeInTheDocument();
    expect(criar).toBeEnabled();

    await userEvent.click(criar);
    const pedido = unico(enviados);
    expect(pedido.tipo).toBe('projeto');
    expect(JSON.parse(pedido.texto)).toEqual({
      nome: 'Portal de clientes', repositorios: [], nivel: 'usuario',
      repositoriosNovos: [{ dono: 'paulo-rogerio-oliveira', nome: 'portal-clientes', publico: false }],
    });
    // O diálogo espera a máquina (sem reenviar) e fecha quando ela confirma; o desfecho fica no painel.
    expect(screen.getByRole('dialog', { name: 'Novo projeto no dev.kit' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 6000 });
    const desfecho = await painel.findByRole('status', { name: 'Desfecho da criação' }, { timeout: 6000 });
    await waitFor(() => expect(desfecho).toHaveTextContent('Repositório criado: https://github.com/paulo-rogerio-oliveira/portal-clientes'), { timeout: 6000 });
    expect(enviados).toHaveLength(1);
  }, 20_000);

  it('a recusa da máquina volta ao diálogo com o motivo, nada criado, e o mesmo formulário pode ser corrigido e reenviado', async () => {
    let tentativa = 0;
    const enviados = cenario({ desfecho: () => (++tentativa === 1
      ? { estado: 'recusado', texto: "O projeto 'Portal de clientes' não foi criado. paulo-rogerio-oliveira/portal-clientes: Já existe um repositório com esse nome. Nenhum repositório foi criado" }
      : { estado: 'concluido', texto: "Projeto 'Portal de clientes' criado (portal-de-clientes)." }) });
    const { dialogo, criar } = await abrirNovoProjeto();
    await incluir('portal-clientes');
    await userEvent.click(criar);

    expect(await dialogo.findByText(/^Recusado pela máquina: O projeto 'Portal de clientes' não foi criado\. .*Já existe um repositório com esse nome/, {}, { timeout: 6000 }))
      .toHaveAttribute('role', 'alert');
    // O diálogo ficou aberto e com o que o dev preencheu: o nome, o repositório novo marcado; o botão volta a valer.
    expect(screen.getByRole('dialog', { name: 'Novo projeto no dev.kit' })).toBeInTheDocument();
    expect(dialogo.getByLabelText('Nome')).toHaveValue('Portal de clientes');
    expect(dialogo.getByRole('checkbox', { name: /^portal-clientes · novo/ })).toBeChecked();
    expect(criar).toBeEnabled();
    expect(enviados).toHaveLength(1);

    // Corrigido (o repetido desmarcado e outro nome), o reenvio é um pedido novo, e o concluído fecha.
    await userEvent.click(dialogo.getByRole('checkbox', { name: /^portal-clientes · novo/ }));
    await incluir('portal-clientes-2', { dono: 'acme', publico: true });
    expect(dialogo.getByText('· público · criado pela máquina ao confirmar')).toBeInTheDocument();
    await userEvent.click(criar);
    expect(enviados).toHaveLength(2);
    expect(enviados[1].id).not.toBe(enviados[0].id);
    expect(JSON.parse(enviados[1].texto).repositoriosNovos).toEqual([{ dono: 'acme', nome: 'portal-clientes-2', publico: true }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 6000 });
  }, 20_000);

  it('o prazo vencido antes de a máquina receber volta ao diálogo como recusa, sem nada criado, e o pedido pode ir de novo', async () => {
    const enviados = cenario({ desfecho: null, expiraEm: () => new Date(Date.now() - 1000).toISOString() });
    const { dialogo, criar } = await abrirNovoProjeto();
    await incluir('portal-clientes');
    await userEvent.click(criar);

    expect(await dialogo.findByText(/^Recusado pela máquina: O prazo venceu antes de o dev\.kit receber o pedido: a máquina pode estar desligada\. Nada foi criado\./,
      {}, { timeout: 6000 })).toHaveAttribute('role', 'alert');
    expect(screen.getByRole('dialog', { name: 'Novo projeto no dev.kit' })).toBeInTheDocument();
    expect(dialogo.getByRole('checkbox', { name: /^portal-clientes · novo/ })).toBeChecked();
    expect(criar).toBeEnabled();
    expect(enviados).toHaveLength(1);
  }, 20_000);

  it('com o pedido na fila, o Fechar fecha o diálogo sem cancelar nada, e o desfecho fica no painel aguardando a máquina', async () => {
    const enviados = cenario({ desfecho: null });
    const { painel, dialogo, criar } = await abrirNovoProjeto();
    await incluir('portal-clientes');
    await userEvent.click(criar);

    // A espera: o aviso, o botão desligado e o Cancelar que vira Fechar (o pedido já está na fila e não se desfaz daqui).
    expect(await dialogo.findByText('A máquina está criando: o diálogo fecha quando ela confirmar, e a recusa volta aqui sem nada criado.')).toBeInTheDocument();
    expect(dialogo.getByRole('button', { name: 'Criando na máquina…' })).toBeDisabled();
    expect(dialogo.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
    await userEvent.click(dialogo.getByRole('button', { name: 'Fechar' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(enviados).toHaveLength(1);   // nenhum pedido de cancelamento nem reenvio
    const desfecho = await painel.findByRole('status', { name: 'Desfecho da criação' });
    expect(desfecho).toHaveTextContent(/Novo projeto · .* · aguardando o dev\.kit/);
    // O + Novo projeto espera a criação anterior terminar.
    expect(painel.getByRole('button', { name: '+ Novo projeto' })).toBeDisabled();
  }, 20_000);

  it('o painel recusa o nome fora da regra do GitHub e o repetido, e o Escape fecha só o painel', async () => {
    const enviados = cenario();
    const { dialogo } = await abrirNovoProjeto();
    await userEvent.click(await dialogo.findByRole('button', { name: '+ Criar repositório' }));
    const lateral = within(screen.getByRole('group', { name: 'Criar repositório' }));
    const incluirNoProjeto = lateral.getByRole('button', { name: 'Incluir no projeto' });

    for (const [nome, motivo] of [['meu app', /letras, números, ponto, hífen e sublinhado/], ['app.git', /sem \.git/], ['..', /letras, números/]] as const) {
      await userEvent.clear(lateral.getByLabelText('Nome'));
      await userEvent.type(lateral.getByLabelText('Nome'), nome);
      expect(lateral.getByRole('alert')).toHaveTextContent(motivo);
      expect(incluirNoProjeto).toBeDisabled();
    }
    // O que já está no catálogo da máquina (github.com/acme/api) é repetido.
    await userEvent.clear(lateral.getByLabelText('Nome'));
    await userEvent.type(lateral.getByLabelText('Nome'), 'api');
    await userEvent.selectOptions(lateral.getByLabelText('Dono'), 'acme');
    expect(lateral.getByRole('alert')).toHaveTextContent('acme/api já está na lista de repositórios.');
    expect(incluirNoProjeto).toBeDisabled();

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: 'Criar repositório' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Novo projeto no dev.kit' })).toBeInTheDocument();
    expect(dialogo.queryByText('NOVO')).not.toBeInTheDocument();
    expect(enviados).toHaveLength(0);
  }, 20_000);

  it('sem os donos do gh no catálogo, o dono é digitado; desmarcado, o novo não vai no pedido', async () => {
    const enviados = cenario({ daMaquina: { recursos: [RECURSO] } });
    const { dialogo, criar } = await abrirNovoProjeto();
    await userEvent.click(await dialogo.findByRole('button', { name: '+ Criar repositório' }));
    const lateral = within(screen.getByRole('group', { name: 'Criar repositório' }));
    const dono = lateral.getByRole('textbox', { name: 'Dono' });
    expect(dono).toHaveAccessibleDescription('A máquina não enviou os donos do gh: digite o usuário ou a organização do GitHub.');
    await userEvent.type(lateral.getByLabelText('Nome'), 'portal');
    expect(lateral.getByRole('button', { name: 'Incluir no projeto' })).toBeDisabled();
    await userEvent.type(dono, '-acme');
    expect(lateral.getByRole('alert')).toHaveTextContent('O dono é um usuário ou organização do GitHub');
    await userEvent.clear(dono);
    await userEvent.type(dono, 'nova-org{Enter}');
    expect(screen.queryByRole('group', { name: 'Criar repositório' })).not.toBeInTheDocument();

    const novo = dialogo.getByRole('checkbox', { name: /^portal · novo em nova-org/ });
    await userEvent.click(novo);
    expect(criar).toBeDisabled();   // sem nenhum repositório marcado
    await userEvent.click(dialogo.getByRole('checkbox', { name: 'github.com/acme/api' }));
    await userEvent.click(criar);
    expect(JSON.parse(unico(enviados).texto)).toEqual({ nome: 'Portal de clientes', repositorios: ['github.com/acme/api'], nivel: 'usuario' });
  }, 20_000);

  it('a máquina com o dev.kit anterior (sem o recurso no catálogo) não tem o link, e a explicação diz por quê', async () => {
    const enviados = cenario({ daMaquina: { donos: ['paulo-rogerio-oliveira'] } });
    const { dialogo, criar } = await abrirNovoProjeto();
    expect(await dialogo.findByRole('note')).toHaveTextContent('O dev.kit desta máquina ainda não cria repositório pelo site: atualize-o na máquina (ou crie pelo devcli repositorios --criar) e use Atualizar no chat.');
    expect(dialogo.queryByRole('button', { name: '+ Criar repositório' })).not.toBeInTheDocument();
    await userEvent.click(dialogo.getByRole('checkbox', { name: 'github.com/acme/api' }));
    await userEvent.click(criar);
    expect(JSON.parse(unico(enviados).texto)).not.toHaveProperty('repositoriosNovos');
    // Sem esperar a máquina: o formulário fecha no aceite da fila, como antes.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }, 20_000);

  it.each([['sem a rota', null], ['sem a capacidade', []]])('a API anterior (%s) deixa o formulário de antes: sem link e sem explicação', async (_, api) => {
    cenario({ api });
    const { dialogo, criar } = await abrirNovoProjeto();
    await userEvent.click(await dialogo.findByRole('checkbox', { name: 'github.com/acme/api' }));
    await waitFor(() => expect(criar).toBeEnabled());
    expect(dialogo.queryByRole('button', { name: '+ Criar repositório' })).not.toBeInTheDocument();
    expect(dialogo.queryByRole('note')).not.toBeInTheDocument();
    expect(dialogo.getByText(/Atualizar no chat traz os repositórios novos/)).toBeInTheDocument();
  }, 20_000);
});
