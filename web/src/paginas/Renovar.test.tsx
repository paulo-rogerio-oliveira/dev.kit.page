import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { RenovacaoDoPlano, SituacaoDaCompra } from '../api/tipos';
import { renderizar } from '../testes/renderizar';
import { API, compraNoAsaas, PIX_COPIA_E_COLA, recusa, renovacaoAberta, servidor, tokenDoDev } from '../testes/servidor';

vi.mock('../pagamentos', async (original) => ({ ...(await original<typeof import('../pagamentos')>()), INTERVALO_DO_POLLING_MS: 30 }));

/** O link aberto: as respostas do abrir, na ordem, e a situação da cobrança. */
function renovacao(respostas: RenovacaoDoPlano[], situacao: SituacaoDaCompra = 'pendente') {
  const tokens: string[] = [];
  servidor.use(
    http.post(`${API}/api/pagamentos/renovacao/abrir`, async ({ request }) => {
      tokens.push(((await request.json()) as { token: string }).token);
      return HttpResponse.json(respostas[Math.min(tokens.length, respostas.length) - 1]);
    }),
    http.get(`${API}/api/pagamentos/compras/:codigo`, ({ params }) =>
      HttpResponse.json(compraNoAsaas(String(params.codigo), 'pix', params.codigo === 'd'.repeat(32) ? situacao : 'pendente'))),
  );
  return tokens;
}

describe('A renovação pelo Pix, pelo link do e-mail (/renovar, assinaturas-e-leads, item 6)', () => {
  it('aguardando: o plano, o valor, as datas, o QR Code e o copia e cola — sem nome, e-mail ou documento', async () => {
    const tokens = renovacao([renovacaoAberta()]);
    renderizar('/renovar?token=abc');

    expect(await screen.findByRole('heading', { level: 1, name: 'Renove o seu Pro com Pix' })).toBeInTheDocument();
    expect(screen.getByText('Pro mensal · R$ 79,00. O acesso passa de 23/01/2027 para 23/02/2027.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Aguardando o pagamento · a tela avança sozinha quando ele for confirmado.');
    expect(screen.getByRole('img', { name: 'QR Code do Pix' })).toBeInTheDocument();
    expect(screen.getByText(PIX_COPIA_E_COLA)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copiar o código Pix' })).toHaveTextContent('Copiar');
    expect(screen.getByRole('link', { name: 'Entre e troque para o cartão' })).toHaveAttribute('href', '/conta');
    expect(screen.getByRole('main')).not.toHaveTextContent(/@|CPF|CNPJ/);
    expect(tokens).toEqual(['abc']);
  });

  it('sem a imagem do QR Code, o copia e cola ainda paga', async () => {
    renovacao([renovacaoAberta({ pix: { qrCodeBase64: '', copiaECola: PIX_COPIA_E_COLA, expiraEm: null } })]);
    renderizar('/renovar?token=abc');

    expect(await screen.findByText('A imagem do QR Code não veio agora. Pague pelo copia e cola.')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'QR Code do Pix' })).toBeNull();
    expect(screen.getByText(PIX_COPIA_E_COLA)).toBeInTheDocument();
  });

  it('paga com a página aberta: a tela avança sozinha e diz até quando vai o acesso', async () => {
    renovacao([renovacaoAberta()], 'paga');
    renderizar('/renovar?token=abc');

    expect(await screen.findByRole('heading', { level: 1, name: 'O seu Pro está renovado' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Pagamento confirmado.');
    expect(screen.getByText('Pro mensal · R$ 79,00. O acesso vai até 23/02/2027.')).toBeInTheDocument();
    expect(screen.queryByText(PIX_COPIA_E_COLA)).toBeNull();
  });

  it('o período do link já pago: diz isso, sem cobrança', async () => {
    renovacao([renovacaoAberta({ situacao: 'paga', acessoAte: '2027-02-23', novoAcessoAte: null, compra: null, vencimento: null, pix: null })]);
    renderizar('/renovar?token=abc');

    expect(await screen.findByRole('heading', { level: 1, name: 'O seu Pro está renovado' })).toBeInTheDocument();
    expect(screen.getByText('Pro mensal · R$ 79,00. O acesso vai até 23/02/2027.')).toBeInTheDocument();
  });

  it('vencida: explica e gera outra cobrança pelo mesmo link', async () => {
    const tokens = renovacao([renovacaoAberta(), renovacaoAberta({ compra: 'e'.repeat(32) })], 'vencida');
    renderizar('/renovar?token=abc');

    expect(await screen.findByRole('alert')).toHaveTextContent('Esta cobrança não vale mais.');
    expect(screen.queryByText(PIX_COPIA_E_COLA)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Gerar outra cobrança' }));

    expect(await screen.findByText(PIX_COPIA_E_COLA)).toBeInTheDocument();
    expect(tokens).toEqual(['abc', 'abc']);
  });

  it.each([
    [404, 'link-invalido', 'Este link não é válido'],
    [410, 'link-vencido', 'Este link venceu'],
    [410, 'link-cancelado', 'Este link não vale mais'],
  ])('%i %s: o motivo da API e o caminho pela conta, sem o Pix', async (status, codigo, titulo) => {
    servidor.use(http.post(`${API}/api/pagamentos/renovacao/abrir`, () => recusa(status, codigo, 'O motivo da API.')));
    renderizar('/renovar?token=abc');

    expect(await screen.findByRole('heading', { level: 1, name: titulo })).toBeInTheDocument();
    expect(screen.getByText('O motivo da API.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Entrar na minha conta' })).toHaveAttribute('href', '/conta');
    expect(screen.queryByText('Pix copia e cola')).toBeNull();
  });

  it('o Asaas fora do ar (502): a mensagem e o tentar de novo', async () => {
    renovacao([renovacaoAberta()]);
    servidor.use(http.post(`${API}/api/pagamentos/renovacao/abrir`, () => recusa(502, 'gateway-indisponivel', 'Não foi possível gerar o Pix agora.'), { once: true }));
    renderizar('/renovar?token=abc');

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível gerar o Pix agora.');
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText(PIX_COPIA_E_COLA)).toBeInTheDocument();
  });
});

describe('O "Renovar agora com Pix" da Minha conta (/renovar sem o link, assinaturas-e-leads, item 7)', () => {
  it('com a sessão, abre a cobrança da própria assinatura e volta para a conta', async () => {
    const tokens: (string | null)[] = [];
    servidor.use(http.post(`${API}/api/conta/assinatura/renovar`, ({ request }) => {
      tokens.push(request.headers.get('authorization'));
      return HttpResponse.json({ ...renovacaoAberta(), situacao: 'paga', acessoAte: '2027-02-23', compra: null, pix: null });
    }));
    renderizar('/renovar', tokenDoDev());

    expect(await screen.findByRole('heading', { level: 1, name: 'O seu Pro está renovado' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar para a minha conta' })).toHaveAttribute('href', '/conta');
    expect(tokens).toEqual([`Bearer ${tokenDoDev().token}`]);
  });

  it('o link do e-mail vale mais que a sessão aberta: a cobrança é a do link', async () => {
    const tokens = renovacao([renovacaoAberta()]);
    renderizar('/renovar?token=abc', tokenDoDev());

    expect(await screen.findByText(PIX_COPIA_E_COLA)).toBeInTheDocument();
    expect(tokens).toEqual(['abc']);
  });

  it('quem renova no cartão vê o motivo; a sessão vencida vai ao login', async () => {
    servidor.use(http.post(`${API}/api/conta/assinatura/renovar`, () => recusa(409, 'renova-no-cartao', 'O motivo da API.'), { once: true }));
    const { unmount } = renderizar('/renovar', tokenDoDev());
    expect(await screen.findByRole('heading', { level: 1, name: 'A sua assinatura renova no cartão' })).toBeInTheDocument();
    unmount();

    servidor.use(http.post(`${API}/api/conta/assinatura/renovar`, () => new HttpResponse(null, { status: 401 })));
    renderizar('/renovar', tokenDoDev());
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.getByText('Sua sessão expirou. Entre de novo.')).toBeInTheDocument();
  });

  it('NEGATIVO: sem o link e sem a sessão, o link não é válido', async () => {
    servidor.use(http.post(`${API}/api/pagamentos/renovacao/abrir`, () => recusa(404, 'link-invalido', 'O motivo da API.')));
    renderizar('/renovar');
    expect(await screen.findByRole('heading', { level: 1, name: 'Este link não é válido' })).toBeInTheDocument();
  });
});
