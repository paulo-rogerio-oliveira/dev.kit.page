import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { AmbienteDoGateway, AssinaturaDoAdmin, ChavePix, CompraDoAdmin, CompradorSemPeriodo } from '../api/tipos';
import { renderizar } from '../testes/renderizar';
import {
  ambienteSandbox, API, chavesPixDoAsaas, comprasDoAdminNoAsaas, escritas, servidor, tokenDoDev, tokenDoGestor, tokenValido, usuarios, usuariosDosPlanos,
} from '../testes/servidor';

const cartao = (nome: string) => within(screen.getByRole('region', { name: nome }));

/** O Asaas falso do admin: o ambiente, as chaves Pix (a criação acrescenta a EVP) e as compras (a simulação as marca pagas). */
function gateway(ambiente: AmbienteDoGateway & { [extra: string]: unknown } = { ...ambienteSandbox }) {
  const chaves: ChavePix[] = chavesPixDoAsaas();
  let compras: CompraDoAdmin[] = comprasDoAdminNoAsaas();
  servidor.use(
    http.get(`${API}/api/admin/pagamentos`, () => HttpResponse.json(ambiente)),
    http.get(`${API}/api/admin/pagamentos/chaves-pix`, () => HttpResponse.json({ chaves })),
    http.post(`${API}/api/admin/pagamentos/chaves-pix`, () => {
      escritas.push({ metodo: 'POST', caminho: '/api/admin/pagamentos/chaves-pix', corpo: null });
      const nova: ChavePix = { id: 'chave-2', chave: 'f0e1d2c3-0000-4000-8000-000000000002', tipo: 'EVP', situacao: 'AWAITING_ACTIVATION', criadaEm: '2026-12-18T13:00:00Z' };
      chaves.unshift(nova);
      return HttpResponse.json(nova);
    }),
    http.get(`${API}/api/admin/pagamentos/compras`, () => HttpResponse.json(compras)),
    http.post(`${API}/api/admin/pagamentos/compras/:codigo/simular`, ({ params }) => {
      escritas.push({ metodo: 'POST', caminho: `/api/admin/pagamentos/compras/${params.codigo}/simular`, corpo: null });
      compras = compras.map((c) => (c.codigo === params.codigo ? { ...c, situacao: 'paga', pagaEm: '2026-12-18T13:01:00Z' } : c));
      return HttpResponse.json({ compra: params.codigo, cobranca: 'pay_pix_1', situacaoNoGateway: 'RECEIVED' });
    }),
  );
}

describe('Admin > Pagamentos (pagamento-asaas, item 2)', { timeout: 30_000 }, () => {
  it('fica no grupo Administração e mostra o ambiente: o modo, a URL em uso e se a chave e o token estão configurados', async () => {
    gateway();
    renderizar('/pagamentos', tokenValido());

    expect(within(screen.getByRole('group', { name: 'Administração' })).getByRole('link', { name: 'Pagamentos' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByText('https://api-sandbox.asaas.com/v3')).toBeInTheDocument();
    const ambiente = cartao('Ambiente do gateway');
    expect(ambiente.getByText('Sandbox')).toBeInTheDocument();
    expect(ambiente.getByText('configurada')).toBeInTheDocument();
    expect(ambiente.getByText('configurado')).toBeInTheDocument();
    expect(ambiente.getByText('/api/pagamentos/asaas/webhook')).toBeInTheDocument();
    expect(ambiente.getByText('Pix, Boleto, Cartão de crédito')).toBeInTheDocument();
    expect(ambiente.getByText('3 dias após a compra')).toBeInTheDocument();
  });

  it('NEGATIVO: a chave de API e o token nunca aparecem, nem se a resposta os trouxesse', async () => {
    gateway({ ...ambienteSandbox, apiKey: '$aact_hmlg_SEGREDO_DE_TESTE', tokenDoWebhook: 'token-secreto-do-webhook-32-caracteres' });
    renderizar('/pagamentos', tokenValido());

    expect(await screen.findByText('https://api-sandbox.asaas.com/v3')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('$aact_hmlg_SEGREDO_DE_TESTE');
    expect(document.body).not.toHaveTextContent('token-secreto-do-webhook');
  });

  it('lista as chaves Pix e cria a aleatória (EVP)', async () => {
    gateway();
    renderizar('/pagamentos', tokenValido());

    const chaves = await screen.findByRole('list', { name: 'Chaves Pix da conta' });
    expect(within(chaves).getByText('b1c2d3e4-0000-4000-8000-000000000001')).toBeInTheDocument();
    expect(within(chaves).getByText('Ativa')).toBeInTheDocument();
    await userEvent.click(cartao('Chaves Pix').getByRole('button', { name: 'Criar chave aleatória' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Chave Pix aleatória criada (Aguardando ativação).');
    expect(within(chaves).getAllByRole('listitem')).toHaveLength(2);
    expect(within(chaves).getByText('f0e1d2c3-0000-4000-8000-000000000002')).toBeInTheDocument();
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/admin/pagamentos/chaves-pix', corpo: null }]);
  });

  it('a recusa do Asaas na criação da chave (502) aparece no cartão', async () => {
    gateway();
    servidor.use(http.post(`${API}/api/admin/pagamentos/chaves-pix`, () => HttpResponse.json(
      { detail: 'O Asaas recusou: aguarde 1 minuto entre as criações de chave.', codigo: 'gateway-indisponivel' }, { status: 502 })));
    renderizar('/pagamentos', tokenValido());

    await userEvent.click(await cartao('Chaves Pix').findByRole('button', { name: 'Criar chave aleatória' }));
    expect(await cartao('Chaves Pix').findByRole('alert')).toHaveTextContent('aguarde 1 minuto entre as criações de chave');
  });

  it('no sandbox: as cobranças recentes, e o "Simular pagamento" só na pendente; a simulação atualiza a lista', async () => {
    gateway();
    renderizar('/pagamentos', tokenValido());

    const compras = cartao('Cobranças recentes');
    expect(await compras.findByText('rui@solo.com')).toBeInTheDocument();
    expect(compras.getByText('pay_pix_1')).toBeInTheDocument();
    expect(compras.getAllByRole('button', { name: /Simular pagamento/ })).toHaveLength(1);
    await userEvent.click(compras.getByRole('button', { name: 'Simular pagamento da compra de rui@solo.com' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Pagamento simulado no sandbox: a cobrança pay_pix_1 está RECEIVED no Asaas.');
    expect(escritas).toEqual([{ metodo: 'POST', caminho: `/api/admin/pagamentos/compras/${'a'.repeat(32)}/simular`, corpo: null }]);
    await vi.waitFor(() => expect(compras.queryAllByRole('button', { name: /Simular pagamento/ })).toHaveLength(0));
    expect(compras.getAllByText('Paga')).toHaveLength(2);
  });

  it('NEGATIVO: em produção, nenhuma simulação (o pagamento é real)', async () => {
    gateway({ ...ambienteSandbox, modo: 'producao', baseUrl: 'https://api.asaas.com/v3' });
    renderizar('/pagamentos', tokenValido());

    const compras = cartao('Cobranças recentes');
    expect(await compras.findByText('rui@solo.com')).toBeInTheDocument();
    expect(await screen.findByText('https://api.asaas.com/v3')).toBeInTheDocument();
    expect(compras.getByText('Em produção o pagamento é real: não há simulação.')).toBeInTheDocument();
    expect(compras.queryByRole('button', { name: /Simular pagamento/ })).not.toBeInTheDocument();
  });

  it('NEGATIVO: sem a chave (simulado), não pede as chaves Pix e não deixa criar', async () => {
    const pedidos: string[] = [];
    const ouvir = ({ request }: { request: Request }) => { pedidos.push(`${request.method} ${new URL(request.url).pathname}`); };
    servidor.events.on('request:start', ouvir);
    try {
      renderizar('/pagamentos', tokenValido());

      expect(await cartao('Ambiente do gateway').findByText('Simulado')).toBeInTheDocument();
      expect(cartao('Ambiente do gateway').getByText('não configurada')).toBeInTheDocument();
      expect(cartao('Chaves Pix').getByText('Configure a chave de API do Asaas para listar e criar as chaves Pix.')).toBeInTheDocument();
      expect(cartao('Chaves Pix').getByRole('button', { name: 'Criar chave aleatória' })).toBeDisabled();
      expect(await cartao('Cobranças recentes').findByText('Nenhuma compra pelo Asaas ainda.')).toBeInTheDocument();
      expect(pedidos).not.toContain('GET /api/admin/pagamentos/chaves-pix');
    } finally {
      servidor.events.removeListener('request:start', ouvir);
    }
  });

  // ----- assinaturas-e-leads, item 8 -----

  it('destaca a compra paga sem ativação, e só ela', async () => {
    const [pendente, paga] = comprasDoAdminNoAsaas();
    servidor.use(http.get(`${API}/api/admin/pagamentos/compras`, () => HttpResponse.json([
      { ...pendente, ativacao: null }, { ...paga, ativacao: 'ativada' }, { ...paga, codigo: 'c'.repeat(32), email: 'gestor@example.com', ativacao: 'sem-ativacao' },
      { ...paga, codigo: 'd'.repeat(32), email: 'antiga@example.com', ativacao: null },
    ])));
    renderizar('/pagamentos', tokenValido());

    const compras = cartao('Cobranças recentes');
    expect(await compras.findByText('1 compra paga não ativou a conta.')).toBeInTheDocument();
    expect(compras.getAllByText('Sem ativação')).toHaveLength(1);
    const linha = compras.getByText('gestor@example.com').closest('tr')!;
    expect(linha).toHaveClass('compra-sem-ativacao');
    expect(within(linha).getByText('Sem ativação')).toHaveClass('insignia-marca');
  });

  it('lista as assinaturas em atraso e as canceladas, com quem cancelou', async () => {
    const assinatura = (mudanca: Partial<AssinaturaDoAdmin>): AssinaturaDoAdmin => ({
      usuarioId: 1, email: 'x@example.com', nome: 'X', situacao: 'ativa', plano: 'pro', periodicidade: 'mensal', valor: 99.9, forma: 'pix',
      acessoAte: '2026-12-22T00:00:00Z', canceladaEm: null, canceladaPor: null, ...mudanca,
    });
    servidor.use(http.get(`${API}/api/admin/pagamentos/assinaturas`, () => HttpResponse.json([
      assinatura({ email: 'tolerancia@example.com' }),
      assinatura({ usuarioId: 2, email: 'parada@example.com', situacao: 'vencida', forma: 'cartao' }),
      assinatura({ usuarioId: 3, email: 'saiu@example.com', situacao: 'cancelada', canceladaEm: '2026-12-20T15:00:00Z', canceladaPor: 'saiu@example.com' }),
    ])));
    renderizar('/pagamentos', tokenValido());

    const assinaturas = cartao('Assinaturas em atraso ou canceladas');
    const linha = async (email: string) => within((await assinaturas.findByText(email, { selector: '.nome-e-login small' })).closest('tr')!);
    expect((await linha('tolerancia@example.com')).getByText('Em atraso, na tolerância')).toHaveClass('insignia-aviso');
    expect((await linha('parada@example.com')).getByText('Em atraso, sem acesso')).toHaveClass('insignia-marca');
    expect((await linha('parada@example.com')).getByText('22/12/2026')).toBeInTheDocument();
    expect((await linha('saiu@example.com')).getByText('Cancelada')).toBeInTheDocument();
    expect((await linha('saiu@example.com')).getByText('em 20/12/2026, por saiu@example.com')).toBeInTheDocument();
  });

  it('a compra anterior sem validade leva o admin à licença do comprador, com o voltar para Pagamentos', async () => {
    const [, bia, gestor] = usuariosDosPlanos();
    const compradores: CompradorSemPeriodo[] = [
      { usuario: bia, compras: [comprasDoAdminNoAsaas()[1]], periodoEstimadoAte: '2027-01-17T00:00:00Z' },
      { usuario: gestor, compras: [], periodoEstimadoAte: null },
    ];
    servidor.use(http.get(`${API}/api/planos/sem-periodo`, () => HttpResponse.json(compradores)));
    renderizar('/pagamentos', tokenValido());

    const anteriores = cartao('Compras anteriores, sem validade definida');
    const linha = within((await anteriores.findByText('Bia Demonstração')).closest('tr')!);
    expect(linha.getByText('paga em 17/12/2026')).toBeInTheDocument();
    expect(linha.getByText('17/01/2027')).toBeInTheDocument();
    expect(anteriores.getByText('sem registro no Asaas')).toBeInTheDocument();
    expect(linha.getByRole('link', { name: 'Mudar o plano de bia.demo' })).toHaveAttribute('href', '/planos?retorno=%2Fpagamentos');
    expect(linha.getByRole('link', { name: 'Definir a validade de bia.demo' })).toHaveAttribute('href', '/usuarios?licenca=2&retorno=%2Fpagamentos');
  });

  describe('o que falta decidir na compra anterior sem validade', () => {
    const [, bia, gestor] = usuariosDosPlanos();
    const comprador = (mudanca: Partial<CompradorSemPeriodo['usuario']>): CompradorSemPeriodo =>
      ({ usuario: { ...gestor, alteradoPor: 'pagamento', ...mudanca }, compras: [], periodoEstimadoAte: null });
    const usuario = (id: number, definidaPeloAdmin: boolean) => ({ ...usuarios[1], id, licenca: { ...usuarios[1].licenca!, definidaPeloAdmin } });
    const anteriores = () => cartao('Compras anteriores, sem validade definida');
    const linha = async (login: string) => within((await anteriores().findByText(login, { selector: '.nome-e-login small' })).closest('tr')!);

    it('no Pro são a validade e o plano, e cada linha diz o que ainda falta', async () => {
      servidor.use(
        http.get(`${API}/api/planos/sem-periodo`, () => HttpResponse.json([
          comprador({ id: 11, login: 'pro.nada' }),
          comprador({ id: 12, login: 'pro.com.validade' }),
          comprador({ id: 13, login: 'pro.do.admin', alteradoPor: 'admin' }),
          { ...comprador({}), usuario: { ...bia, id: 14, login: 'basico.nada' } },
        ])),
        http.get(`${API}/api/usuarios`, () => HttpResponse.json([usuario(11, false), usuario(12, true), usuario(13, false), usuario(14, false)])),
      );
      renderizar('/pagamentos', tokenValido());

      expect((await linha('pro.nada')).getByText('Faltam a validade e o plano')).toBeInTheDocument();
      expect((await linha('pro.nada')).getByRole('link', { name: 'Decidir o plano de pro.nada' })).toBeInTheDocument();
      expect((await linha('pro.com.validade')).getByText('Falta o plano')).toBeInTheDocument();
      expect((await linha('pro.do.admin')).getByText('Falta a validade')).toBeInTheDocument();
      expect((await linha('basico.nada')).getByText('Falta a validade')).toBeInTheDocument();
      expect(anteriores().getByText(/No Básico, decida a validade; no Pro, a validade e o plano\./)).toBeInTheDocument();
    });

    it('sem a lista de usuários, não afirma se a validade do Pro já foi definida', async () => {
      servidor.use(
        http.get(`${API}/api/planos/sem-periodo`, () => HttpResponse.json([comprador({ id: 11, login: 'pro.nada' })])),
        http.get(`${API}/api/usuarios`, () => HttpResponse.json({ detail: 'O banco não respondeu.' }, { status: 500 })),
      );
      renderizar('/pagamentos', tokenValido());
      expect((await linha('pro.nada')).getByText('Falta o plano; confira também a validade')).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('O banco não respondeu.');
    });
  });

  it('sem nada parado, as duas listas dizem que não há o que fazer', async () => {
    renderizar('/pagamentos', tokenValido());
    expect(await cartao('Assinaturas em atraso ou canceladas').findByText('Nenhuma assinatura em atraso ou cancelada.')).toBeInTheDocument();
    expect(await cartao('Compras anteriores, sem validade definida').findByText('Nenhuma compra anterior espera a sua decisão.')).toBeInTheDocument();
  });

  it.each([
    ['o usuário', tokenDoDev(), 'Minha conta'],
    ['o gestor', tokenDoGestor(), 'Uso da empresa'],
  ])('NEGATIVO: %s não abre a aba Pagamentos (rota do admin), sem chamar /api/admin/pagamentos', async (_quem, sessao, inicio) => {
    const pedidos: string[] = [];
    const ouvir = ({ request }: { request: Request }) => { pedidos.push(new URL(request.url).pathname); };
    servidor.events.on('request:start', ouvir);
    try {
      renderizar('/pagamentos', sessao);
      expect(await screen.findByText(/Acesso negado à seção solicitada/)).toBeInTheDocument();
      expect(within(screen.getByRole('navigation', { name: 'Localização' })).getByText(inicio)).toHaveAttribute('aria-current', 'page');
      expect(screen.queryByRole('heading', { level: 1, name: 'Pagamentos' })).not.toBeInTheDocument();
      expect(pedidos.filter((p) => p.startsWith('/api/admin/pagamentos'))).toEqual([]);
    } finally {
      servidor.events.removeListener('request:start', ouvir);
    }
  });
});
