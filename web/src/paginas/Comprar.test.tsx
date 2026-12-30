import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { FormaDePagamento, SituacaoDaCompra } from '../api/tipos';
import { acessoAte } from '../pagamentos';
import { renderizar } from '../testes/renderizar';
import { API, checkoutDoAsaas, compraNoAsaas, escritas, PIX_COPIA_E_COLA, precosDosPlanos, servidor } from '../testes/servidor';

// O polling da situação a cada 30 ms nos testes (4 s na tela): o mesmo laço, sem esperar o relógio de verdade.
vi.mock('../pagamentos', async (original) => ({ ...(await original<typeof import('../pagamentos')>()), INTERVALO_DO_POLLING_MS: 30 }));

// As consultas por papel no jsdom, com o painel da marca e o topo na tela (a tela dividida da versão 5), passam do
// padrão de 5 s quando a suíte inteira roda junto — como em Relatos.test.tsx.
describe('Compra individual (US #425)', { timeout: 30_000 }, () => {
  it('o plano, a periodicidade, o e-mail e o nome vão ao checkout — sem preço; o simulado leva à compra concluída', async () => {
    renderizar('/comprar');

    await screen.findByRole('option', { name: 'Pro anual · R$ 790,00/ano' });
    await userEvent.selectOptions(screen.getByLabelText('Plano'), 'pro-anual');
    await userEvent.type(screen.getByLabelText('E-mail'), 'rui@solo.com');
    await userEvent.type(screen.getByLabelText('Nome'), 'Rui');
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('heading', { name: 'Compra concluída' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Checkout simulado: nenhum pagamento foi cobrado.');
    // NEGATIVO: o site não envia preço — o valor cobrado é o que o admin gravou.
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/pagamentos/checkout', corpo: { email: 'rui@solo.com', nome: 'Rui', plano: 'pro', periodicidade: 'anual', origem: {} } }]);
  });

  it('(projeto sync) o seletor mostra os quatro preços de /api/planos/precos, sem valor fixo no código', async () => {
    renderizar('/comprar');

    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual([
      'Básico mensal', 'Básico anual', 'Pro mensal', 'Pro anual',
    ].map((nome, i) => `${nome} · ${['R$ 39,00/mês', 'R$ 390,00/ano', 'R$ 79,00/mês', 'R$ 790,00/ano'][i]}`));
  });

  it('(projeto sync) NEGATIVO: sem resposta da API de preços, os planos aparecem sem o valor, e a compra segue', async () => {
    let pediu = false;
    servidor.use(http.get(`${API}/api/planos/precos`, () => { pediu = true; return HttpResponse.error(); }));
    renderizar('/comprar');

    await vi.waitFor(() => expect(pediu).toBe(true));
    expect(await screen.findByText(/O valor do plano aparece no pagamento\./)).toHaveTextContent(/^Acesso até \d{2}\/\d{2}\/\d{4}\./);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Básico mensal', 'Básico anual', 'Pro mensal', 'Pro anual']);
    expect(screen.getByLabelText('Plano').closest('form')).not.toHaveTextContent(/R\$/);
  });

  it('(termos, item 3) cita os Termos de uso, em outra aba, sem perder o formulário', async () => {
    renderizar('/comprar');
    await userEvent.type(screen.getByLabelText('Nome'), 'Rui');
    await userEvent.type(screen.getByLabelText('E-mail'), 'rui@solo.com');

    const link = screen.getByRole('link', { name: 'Termos de uso (abre em nova aba)' });
    expect(link.closest('p')).toHaveTextContent('Ao continuar, você aceita os Termos de uso (abre em nova aba). Pagamento seguro pelo Asaas.');
    expect(link).toHaveAttribute('href', '/termos');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await userEvent.click(link);
    expect(screen.getByLabelText('Nome')).toHaveValue('Rui');
    expect(screen.getByLabelText('E-mail')).toHaveValue('rui@solo.com');
    expect(escritas).toEqual([]);
  });

  it('(projeto sync) o link antigo ?plano=individual-anual continua: é o Básico anual', async () => {
    renderizar('/comprar?plano=individual-anual');
    expect(screen.getByLabelText('Plano')).toHaveValue('basico-anual');
  });
});

/**
 * (bugs-v9, item 3) O que o admin tirou da venda não aparece no /comprar: o plano some do seletor e do painel (aVenda de
 * /api/planos/precos), a forma some das opções e do painel (as formas de /api/pagamentos/configuracao).
 */
describe('Compra só do que está à venda (bugs-v9, item 3)', { timeout: 30_000 }, () => {
  const comVenda = (aVenda: string[], formas: FormaDePagamento[] = ['pix', 'cartao']) => servidor.use(
    http.get(`${API}/api/planos/precos`, () => HttpResponse.json({ precos: precosDosPlanos, aVenda })),
    http.get(`${API}/api/pagamentos/configuracao`, () => HttpResponse.json({ simulado: true, formas, exigeDocumento: false })),
  );
  const painel = () => within(screen.getByRole('region', { name: 'dev.kit' }));

  it('o Pro desligado sai do seletor e do painel, e o link do Pro cai no Básico', async () => {
    comVenda(['basico']);
    renderizar('/comprar?plano=pro-anual');

    await vi.waitFor(() => expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Básico mensal · R$ 39,00/mês', 'Básico anual · R$ 390,00/ano']));
    expect(screen.getByLabelText('Plano')).toHaveValue('basico-mensal');
    expect(painel().getAllByRole('listitem').map((i) => i.textContent)).toEqual(['Básico: o dev.kit na sua máquina', 'Pix ou cartão de crédito']);
    expect(painel().queryByText(/^Pro:/)).not.toBeInTheDocument();
  });

  it('o cartão desligado sai das formas e do painel; o envio leva o Básico, nunca o Pro desligado', async () => {
    comVenda(['basico'], ['pix']);
    renderizar('/comprar?plano=pro-mensal');

    await vi.waitFor(() => expect(within(screen.getByRole('group', { name: 'Forma de pagamento' })).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['pix']));
    expect(await painel().findByText('Pagamento por Pix')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Cartão de crédito/);
    // NEGATIVO: o texto do painel não fala do cartão fora da venda.
    expect(painel().getByText('Para uma pessoa: no Pix, enviamos a cobrança por e-mail. Cancele quando quiser.')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'dev.kit' })).queryByText(/cartão/i)).not.toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2));
    await userEvent.type(screen.getByLabelText('E-mail'), 'rui@solo.com');
    await userEvent.type(screen.getByLabelText('Nome'), 'Rui');
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('heading', { name: 'Compra concluída' })).toBeInTheDocument();
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/pagamentos/checkout', corpo: { email: 'rui@solo.com', nome: 'Rui', plano: 'basico', periodicidade: 'mensal', origem: {} } }]);
  });

  it('NEGATIVO: a API anterior, sem o aVenda, mostra os dois planos — a API confere na compra', async () => {
    servidor.use(http.get(`${API}/api/planos/precos`, () => HttpResponse.json({ precos: precosDosPlanos })));
    renderizar('/comprar');

    await vi.waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(4));
    expect(painel().getByText('Pro: Projetos e Design sincronizados e o Remote control')).toBeInTheDocument();
  });
});

/**
 * (pagamento-asaas, item 2) O checkout com o gateway Asaas configurado: os dados de cobrança, as duas formas, o polling da
 * situação e a cobrança nova depois de vencida — contra o Asaas falso do servidor de testes (o contrato de docs/pagamentos-asaas.md).
 */
describe('Checkout pelo Asaas (pagamento-asaas, item 2)', { timeout: 30_000 }, () => {
  /** O gateway configurado: a configuração, o checkout na forma pedida e a situação de cada consulta, na ordem. */
  function asaas({ situacoes = ['pendente'], exigeDocumento = true, formas = ['pix', 'cartao'] }: {
    situacoes?: SituacaoDaCompra[]; exigeDocumento?: boolean; formas?: FormaDePagamento[];
  } = {}) {
    const consultas: string[] = [];
    let checkouts = 0;
    servidor.use(
      http.get(`${API}/api/pagamentos/configuracao`, () => HttpResponse.json({ simulado: false, formas, exigeDocumento })),
      http.post(`${API}/api/pagamentos/checkout`, async ({ request }) => {
        const corpo = (await request.json()) as { forma: FormaDePagamento };
        escritas.push({ metodo: 'POST', caminho: '/api/pagamentos/checkout', corpo });
        checkouts += 1;
        return HttpResponse.json(checkoutDoAsaas(corpo.forma, String(checkouts).repeat(32)));
      }),
      http.get(`${API}/api/pagamentos/compras/:codigo`, ({ params }) => {
        const codigo = String(params.codigo);
        consultas.push(codigo);
        const situacao = situacoes[Math.min(consultas.length - 1, situacoes.length - 1)];
        return HttpResponse.json(compraNoAsaas(codigo, 'pix', situacao));
      }),
    );
    return { consultas, checkouts: () => checkouts };
  }

  /** Os dados do formulário; no cartão, também o CEP e o número do endereço de cobrança (bugs-v9), salvo quando vêm vazios. */
  async function preencher({ documento = '52998224725', telefone = '11987654321', forma, cep = '01310100', numero = '1000' }: {
    documento?: string; telefone?: string; forma?: string; cep?: string; numero?: string;
  } = {}) {
    await userEvent.selectOptions(await screen.findByLabelText('Plano'), 'pro-anual');
    await userEvent.type(screen.getByLabelText('Nome'), 'Rui Solo');
    await userEvent.type(screen.getByLabelText('E-mail'), 'rui@solo.com');
    const campo = await screen.findByLabelText(/^CPF ou CNPJ/);
    if (documento) await userEvent.type(campo, documento);
    if (telefone) await userEvent.type(screen.getByLabelText('Telefone (opcional)'), telefone);
    if (forma) await userEvent.click(screen.getByRole('radio', { name: new RegExp(`^${forma}`) }));
    if (forma?.startsWith('Cartão')) {
      if (cep) await userEvent.type(screen.getByLabelText('CEP'), cep);
      if (numero) await userEvent.type(screen.getByLabelText('Número'), numero);
    }
  }

  it('pede nome, e-mail, CPF/CNPJ com máscara, telefone opcional e a forma — só Pix e cartão, mesmo com o boleto na configuração', async () => {
    asaas({ formas: ['pix', 'boleto', 'cartao'] });
    renderizar('/comprar');

    const formas = await screen.findByRole('group', { name: 'Forma de pagamento' });
    expect(within(formas).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['pix', 'cartao']);
    expect(document.body).not.toHaveTextContent(/boleto/i);
    expect(await screen.findByLabelText('CPF ou CNPJ')).toBeRequired();
    await userEvent.type(screen.getByLabelText('CPF ou CNPJ'), '52998224725');
    expect(screen.getByLabelText('CPF ou CNPJ')).toHaveValue('529.982.247-25');
    await userEvent.type(screen.getByLabelText('Telefone (opcional)'), '11987654321');
    expect(screen.getByLabelText('Telefone (opcional)')).toHaveValue('(11) 98765-4321');
    expect(screen.getByLabelText('Telefone (opcional)')).not.toBeRequired();
  });

  it('mostra só as formas habilitadas na API', async () => {
    asaas({ formas: ['boleto', 'cartao'] });
    renderizar('/comprar');

    const formas = await screen.findByRole('group', { name: 'Forma de pagamento' });
    await vi.waitFor(() => expect(within(formas).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['cartao']));
    expect(within(formas).getByRole('radio', { name: /^Cartão/ })).toBeChecked();
  });

  it('Pix: o QR Code, o copia-e-cola com o botão copiar e a expiração; o polling leva à compra concluída quando paga', async () => {
    const { consultas } = asaas({ situacoes: ['pendente', 'paga'] });
    renderizar('/comprar');
    await preencher({ forma: 'Pix' });
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('heading', { name: 'Pague com Pix' })).toBeInTheDocument();
    expect(screen.getByText('Pro anual · R$ 790,00')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'QR Code do Pix' }).getAttribute('src')).toMatch(/^data:image\/png;base64,iVBOR/);
    expect(screen.getByText(PIX_COPIA_E_COLA)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copiar o código Pix' })).toBeInTheDocument();
    expect(screen.getByText('O QR Code expira em 21/12/2026 às 23:59.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Aguardando o pagamento');
    // O site manda os dados de cobrança e a forma — e nunca o preço (o valor é o gravado pelo admin).
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/pagamentos/checkout', corpo: {
      email: 'rui@solo.com', nome: 'Rui Solo', plano: 'pro', periodicidade: 'anual', documento: '529.982.247-25', telefone: '(11) 98765-4321', forma: 'pix', origem: {},
    } }]);

    // A compra concluída lê a situação pelo código, e não do endereço: a terceira consulta é a dela.
    expect(await screen.findByRole('heading', { name: 'O seu Pro está ativo' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Pagamento confirmado.');
    expect(screen.queryByText(/Checkout simulado/)).not.toBeInTheDocument();
    expect(consultas).toEqual(Array(3).fill('1'.repeat(32)));
  });

  it('Pix: o botão copiar põe o copia-e-cola na área de transferência', async () => {
    asaas();
    const copiar = vi.fn().mockResolvedValue(undefined);
    const antes = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copiar } });
    try {
      renderizar('/comprar');
      await preencher({ forma: 'Pix' });
      await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Copiar o código Pix' }));
      expect(copiar).toHaveBeenCalledWith(PIX_COPIA_E_COLA);
      expect(await screen.findByText('Copiado')).toBeInTheDocument();
    } finally {
      if (antes) Object.defineProperty(navigator, 'clipboard', antes);
      else delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it('vencida, explica e gera uma cobrança nova com os mesmos dados', async () => {
    const { checkouts } = asaas({ situacoes: ['pendente', 'vencida', 'pendente'] });
    renderizar('/comprar');
    await preencher({ forma: 'Pix' });
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('A cobrança venceu sem pagamento.');
    expect(screen.queryByText(PIX_COPIA_E_COLA)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Gerar nova cobrança' }));

    expect(await screen.findByText(PIX_COPIA_E_COLA)).toBeInTheDocument();
    expect(checkouts()).toBe(2);
    expect(escritas[1]).toEqual(escritas[0]);
    expect(screen.getByRole('status')).toHaveTextContent('Aguardando o pagamento');
  });

  it('antes de pagar, o resumo diz o valor, até quando vai o acesso e como renova — e muda com a forma e com o plano', async () => {
    asaas();
    renderizar('/comprar?plano=pro-mensal');
    const resumo = () => document.getElementById('resumo-da-compra')!;

    await screen.findByRole('option', { name: 'Pro mensal · R$ 79,00/mês' });
    expect(resumo()).toHaveTextContent(`R$ 79,00 hoje, com acesso até ${acessoAte('mensal')}. Cinco dias antes, enviamos o Pix do próximo mês por e-mail. Nada é debitado sozinho.`);

    // (bugs-v9) O resumo do cartão é o da proposta comprar v3.
    await userEvent.click(screen.getByRole('radio', { name: /^Cartão de crédito/ }));
    expect(resumo()).toHaveTextContent(`R$ 79,00 hoje no cartão, com acesso até ${acessoAte('mensal')}. A renovação é automática no mesmo cartão; cancele quando quiser.`);
    expect(resumo()).not.toHaveTextContent(/Pix|Nada é debitado/);

    await userEvent.selectOptions(screen.getByLabelText('Plano'), 'pro-anual');
    expect(resumo()).toHaveTextContent(`R$ 790,00 hoje no cartão, com acesso até ${acessoAte('anual')}.`);
    expect(screen.getByRole('button', { name: 'Ir para o pagamento' })).toHaveAccessibleDescription(/automática no mesmo cartão; cancele quando quiser/);

    await userEvent.click(screen.getByRole('radio', { name: /^Pix/ }));
    expect(resumo()).toHaveTextContent(`R$ 790,00 hoje, com acesso até ${acessoAte('anual')}. Cinco dias antes`);
  });

  it('(bugs-v9) o CEP com máscara e o Número aparecem só com o cartão escolhido, obrigatórios, com a nota do endereço', async () => {
    asaas();
    renderizar('/comprar');

    await screen.findByRole('group', { name: 'Forma de pagamento' });
    // NEGATIVO: no Pix não há endereço.
    expect(screen.queryByLabelText('CEP')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Número')).not.toBeInTheDocument();
    expect(screen.queryByText('Endereço de cobrança do titular, pedido pelo Asaas no cartão.')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: /^Cartão de crédito/ }));
    const cep = screen.getByLabelText('CEP');
    expect(cep).toBeRequired();
    expect(cep).toHaveAttribute('placeholder', '00000-000');
    expect(screen.getByLabelText('Número')).toBeRequired();
    expect(screen.getByLabelText('Número')).toHaveAttribute('placeholder', 'Nº do endereço de cobrança');
    expect(cep).toHaveAccessibleDescription('Endereço de cobrança do titular, pedido pelo Asaas no cartão.');
    await userEvent.type(cep, '01310100');
    expect(cep).toHaveValue('01310-100');
    await userEvent.type(cep, '99');
    expect(cep).toHaveValue('01310-100'); // não passa dos 8 dígitos

    // De volta ao Pix, os campos saem; no cartão de novo, o que foi digitado continua.
    await userEvent.click(screen.getByRole('radio', { name: /^Pix/ }));
    expect(screen.queryByLabelText('CEP')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /^Cartão de crédito/ }));
    expect(screen.getByLabelText('CEP')).toHaveValue('01310-100');
  });

  it('(bugs-v9; rótulo da comprar v4) no cartão o telefone perde o "(opcional)" e é obrigatório; no Pix volta a ser opcional', async () => {
    asaas();
    renderizar('/comprar');

    await screen.findByRole('group', { name: 'Forma de pagamento' });
    expect(screen.getByLabelText('Telefone (opcional)')).not.toBeRequired();
    await userEvent.click(screen.getByRole('radio', { name: /^Cartão de crédito/ }));
    expect(screen.queryByLabelText('Telefone (opcional)')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Telefone')).toBeRequired();
    await userEvent.click(screen.getByRole('radio', { name: /^Pix/ }));
    expect(screen.getByLabelText('Telefone (opcional)')).not.toBeRequired();
  });

  it('(bugs-v9) NEGATIVO: cartão sem o celular não chega à API', async () => {
    asaas();
    renderizar('/comprar');
    await preencher({ forma: 'Cartão de crédito', telefone: '' });
    const formulario = screen.getByRole('button', { name: 'Ir para o pagamento' }).closest('form')!;
    formulario.noValidate = true;
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Informe o celular com DDD: o Asaas o exige no cartão.');
    expect(escritas).toEqual([]);
  });

  it('(bugs-v9) cartão: o CEP e o número do endereço vão à API com a forma', async () => {
    asaas();
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null);
    try {
      renderizar('/comprar');
      await preencher({ forma: 'Cartão de crédito', cep: '01310100', numero: 'S/N' });
      await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

      await screen.findByRole('heading', { name: 'Pague com cartão' });
      expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/pagamentos/checkout', corpo: {
        email: 'rui@solo.com', nome: 'Rui Solo', plano: 'pro', periodicidade: 'anual', documento: '529.982.247-25', telefone: '(11) 98765-4321', forma: 'cartao',
        cep: '01310-100', numeroDoEndereco: 'S/N', origem: {},
      } }]);
    } finally {
      abrir.mockRestore();
    }
  });

  it('(bugs-v9) NEGATIVO: o Pix segue sem o telefone, que continua opcional nele', async () => {
    asaas();
    renderizar('/comprar');
    await preencher({ forma: 'Pix', telefone: '' });
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    await screen.findByRole('heading', { name: 'Pague com Pix' });
    expect(Object.keys(escritas[0].corpo as object)).not.toContain('telefone');
  });

  it('(bugs-v9) NEGATIVO: o Pix não manda o endereço, nem o que foi digitado antes no cartão', async () => {
    asaas();
    renderizar('/comprar');
    await preencher({ forma: 'Cartão de crédito' });
    await userEvent.click(screen.getByRole('radio', { name: /^Pix/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    await screen.findByRole('heading', { name: 'Pague com Pix' });
    expect(escritas[0].corpo).toMatchObject({ forma: 'pix' });
    expect(Object.keys(escritas[0].corpo as object)).not.toContain('cep');
    expect(Object.keys(escritas[0].corpo as object)).not.toContain('numeroDoEndereco');
  });

  it.each([
    ['sem o CEP', { cep: '' }],
    ['com o CEP incompleto', { cep: '0131010' }],
    ['sem o número', { numero: '' }],
    ['com o número só de espaços', { numero: '   ' }],
  ])('(bugs-v9) NEGATIVO: cartão %s não chega à API', async (_caso, endereco) => {
    asaas();
    renderizar('/comprar');
    await preencher({ forma: 'Cartão de crédito', ...endereco });
    const formulario = screen.getByRole('button', { name: 'Ir para o pagamento' }).closest('form')!;
    formulario.noValidate = true;
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Informe o CEP e o número do endereço de cobrança.');
    expect(escritas).toEqual([]);
  });

  it('(bugs-v9) a recusa do endereço pela API (400 endereco-invalido): a mensagem dela', async () => {
    asaas();
    servidor.use(http.post(`${API}/api/pagamentos/checkout`, () => HttpResponse.json(
      { detail: 'Informe o CEP e o número do endereço de cobrança.', codigo: 'endereco-invalido' }, { status: 400 })));
    renderizar('/comprar');
    await preencher({ forma: 'Cartão de crédito' });
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Informe o CEP e o número do endereço de cobrança.');
  });

  it('cartão: abre a página hospedada do Asaas numa aba nova e acompanha a situação até paga', async () => {
    asaas({ situacoes: ['pendente', 'pendente', 'paga'] });
    const aba = { opener: {} as unknown };
    const abrir = vi.spyOn(window, 'open').mockReturnValue(aba as Window);
    try {
      renderizar('/comprar');
      await preencher({ forma: 'Cartão de crédito' });
      await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

      expect(await screen.findByRole('heading', { name: 'Pague com cartão' })).toBeInTheDocument();
      expect(abrir).toHaveBeenCalledWith('https://sandbox.asaas.com/i/pay_cartao', '_blank');
      // A aba do Asaas não controla esta (sem window.opener).
      expect(aba.opener).toBeNull();
      expect(screen.getByText(/Abrimos a página segura do Asaas numa aba nova/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Abrir de novo a página do cartão' })).toHaveAttribute('href', 'https://sandbox.asaas.com/i/pay_cartao');
      // NEGATIVO: nenhum campo de cartão no site — os dados do cartão não passam pelo dev.kit.
      expect(screen.queryByLabelText(/número do cartão|cvv|validade/i)).not.toBeInTheDocument();
      expect(escritas[0].corpo).toMatchObject({ forma: 'cartao' });
      expect(Object.keys(escritas[0].corpo as object)).not.toEqual(expect.arrayContaining(['cartao', 'numero', 'cvv']));
      expect(await screen.findByRole('heading', { name: 'O seu Pro está ativo' })).toBeInTheDocument();
    } finally {
      abrir.mockRestore();
    }
  });

  it('cartão com a aba bloqueada pelo navegador: o botão abre a página do Asaas', async () => {
    asaas();
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null);
    try {
      renderizar('/comprar');
      await preencher({ forma: 'Cartão de crédito' });
      await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

      const link = await screen.findByRole('link', { name: 'Pagar com cartão no Asaas' });
      expect(link).toHaveAttribute('href', 'https://sandbox.asaas.com/i/pay_cartao');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    } finally {
      abrir.mockRestore();
    }
  });

  it('Pix sem o QR (o Asaas não devolveu): a fatura hospedada do Asaas', async () => {
    asaas();
    servidor.use(http.post(`${API}/api/pagamentos/checkout`, () => HttpResponse.json({ ...checkoutDoAsaas('pix'), pix: null })));
    renderizar('/comprar');
    await preencher({ forma: 'Pix' });
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('link', { name: 'Abrir a fatura no Asaas' })).toHaveAttribute('href', 'https://sandbox.asaas.com/i/pay_pix');
    expect(screen.queryByRole('img', { name: 'QR Code do Pix' })).not.toBeInTheDocument();
  });

  it('cancelada: a mensagem e a cobrança nova; "Mudar a forma" volta ao formulário preenchido', async () => {
    asaas({ situacoes: ['cancelada'] });
    renderizar('/comprar');
    await preencher({ forma: 'Pix' });
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('A cobrança foi cancelada.');
    expect(screen.getByRole('button', { name: 'Gerar nova cobrança' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mudar a forma de pagamento' }));
    expect(await screen.findByLabelText('CPF ou CNPJ')).toHaveValue('529.982.247-25');
    expect(screen.getByLabelText('E-mail')).toHaveValue('rui@solo.com');
  });

  it('recusada pelo gateway (502): a mensagem da API e o formulário para tentar de novo', async () => {
    asaas();
    servidor.use(http.post(`${API}/api/pagamentos/checkout`, () => HttpResponse.json(
      { detail: 'O Asaas não respondeu. Tente de novo em instantes.', codigo: 'gateway-indisponivel' }, { status: 502 })));
    renderizar('/comprar');
    await preencher({ forma: 'Cartão de crédito' });
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('O Asaas não respondeu. Tente de novo em instantes.');
    expect(screen.getByRole('button', { name: 'Ir para o pagamento' })).toBeEnabled();
  });

  it('documento recusado pela API (400 documento-invalido): a mensagem dela', async () => {
    asaas({ exigeDocumento: false });
    servidor.use(http.post(`${API}/api/pagamentos/checkout`, () => HttpResponse.json(
      { detail: 'O CPF ou CNPJ é inválido.', codigo: 'documento-invalido' }, { status: 400 })));
    renderizar('/comprar');
    await preencher({ documento: '', forma: 'Pix' });
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('O CPF ou CNPJ é inválido.');
  });

  it.each([
    ['o CPF com dígito errado', { documento: '52998224724' }, 'O CPF ou o CNPJ não confere: revise os dígitos.'],
    ['sem o CPF/CNPJ, que o Asaas exige', { documento: '' }, 'Informe o CPF ou o CNPJ de quem paga.'],
    ['o telefone incompleto', { telefone: '119876' }, 'O telefone tem o DDD e 8 ou 9 dígitos, ou fica em branco.'],
  ])('NEGATIVO: %s não chega à API', async (_caso, dados, mensagem) => {
    asaas();
    renderizar('/comprar');
    await preencher({ ...dados, forma: 'Pix' });
    // O submit pelo envio do formulário: a conferência da tela é a que vale aqui (o "required" do navegador fica de fora).
    const formulario = screen.getByRole('button', { name: 'Ir para o pagamento' }).closest('form')!;
    formulario.noValidate = true;
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(mensagem);
    expect(escritas).toEqual([]);
  });

  it('NEGATIVO: no simulado (sem gateway), a forma não vai à API e o documento é opcional; a compra concluída é a simulada', async () => {
    renderizar('/comprar');
    expect(await screen.findByText('Ambiente de demonstração: o pagamento é simulado e nada é cobrado.')).toBeInTheDocument();
    expect(screen.getByLabelText('CPF ou CNPJ (opcional)')).not.toBeRequired();
    await userEvent.type(screen.getByLabelText('E-mail'), 'rui@solo.com');
    await userEvent.type(screen.getByLabelText('CPF ou CNPJ (opcional)'), '52998224725');
    await userEvent.click(screen.getByRole('radio', { name: /^Cartão/ }));
    // (bugs-v9) No simulado o endereço aparece com o cartão, mas não é exigido nem vai à API.
    expect(screen.getByLabelText('CEP')).not.toBeRequired();
    expect(screen.getByLabelText('Telefone (opcional)')).not.toBeRequired();
    await userEvent.click(screen.getByRole('button', { name: 'Ir para o pagamento' }));

    expect(await screen.findByRole('heading', { name: 'Compra concluída' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Checkout simulado: nenhum pagamento foi cobrado.');
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/pagamentos/checkout', corpo: {
      email: 'rui@solo.com', nome: '', plano: 'basico', periodicidade: 'mensal', documento: '529.982.247-25', origem: {},
    } }]);
  });

  it('NEGATIVO: sem resposta da configuração, a tela do simulado continua (o documento opcional, as duas formas)', async () => {
    let pediu = false;
    servidor.use(http.get(`${API}/api/pagamentos/configuracao`, () => { pediu = true; return HttpResponse.error(); }));
    renderizar('/comprar');

    await vi.waitFor(() => expect(pediu).toBe(true));
    expect(screen.getByLabelText('CPF ou CNPJ (opcional)')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Forma de pagamento' })).getAllByRole('radio')).toHaveLength(2);
  });
});
