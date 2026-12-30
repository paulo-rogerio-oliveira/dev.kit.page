import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { AssinaturaDaConta, Conta, TrocaDaForma } from '../api/tipos';
import { abrirPaginaDoCartao, restanteDoTeste, seloDaAssinatura } from '../assinatura';
import { CHAVE_DA_SESSAO } from '../sessao';
import { renderizar } from '../testes/renderizar';
import {
  API, assinaturaNoCartao, assinaturaNoPix, compraNoAsaas, conta, contaAssinante, recusa, servidor, tokenDoDev, tokenDoDevBasico, tokenValido, trocaAberta,
} from '../testes/servidor';

vi.mock('../pagamentos', async (original) => ({ ...(await original<typeof import('../pagamentos')>()), INTERVALO_DO_POLLING_MS: 30 }));
vi.mock('../assinatura', async (original) => ({ ...(await original<typeof import('../assinatura')>()), abrirPaginaDoCartao: vi.fn() }));

const AGORA = '2026-12-24T12:30:00Z';
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(AGORA) });
  vi.mocked(abrirPaginaDoCartao).mockClear();
});
afterEach(() => vi.useRealTimers());

/** O servidor de mentira da assinatura: a conta de agora, a última troca e o que foi pedido. */
function api(inicial: Conta) {
  const estado = { conta: inicial, troca: null as TrocaDaForma | null, pedidos: [] as { caminho: string; corpo: unknown }[] };
  const pedido = async (request: Request) => {
    const texto = await request.text();
    estado.pedidos.push({ caminho: new URL(request.url).pathname, corpo: texto ? JSON.parse(texto) : null });
  };
  const assinar = (assinatura: AssinaturaDaConta) => { estado.conta = { ...estado.conta, assinatura }; return HttpResponse.json(assinatura); };
  servidor.use(
    http.get(`${API}/api/conta`, () => HttpResponse.json(estado.conta)),
    http.get(`${API}/api/conta/assinatura/troca`, () => (estado.troca ? HttpResponse.json(estado.troca) : recusa(404, 'sem-troca', 'Nunca houve uma troca.'))),
    http.post(`${API}/api/conta/assinatura/cancelar`, async ({ request }) => {
      await pedido(request);
      return assinar({ ...estado.conta.assinatura!, situacao: 'cancelada', proximaCobranca: null, canceladaEm: AGORA, troca: null });
    }),
    http.post(`${API}/api/conta/assinatura/troca`, async ({ request }) => {
      await pedido(request.clone());
      const { forma } = (await request.json()) as { forma: string };
      if (forma === 'pix') return assinar(assinaturaNoPix());
      estado.troca = trocaAberta({ de: estado.conta.assinatura!.forma });
      return assinar({ ...estado.conta.assinatura!, troca: estado.troca });
    }),
    http.post(`${API}/api/conta/assinatura/troca/desistir`, async ({ request }) => {
      await pedido(request);
      estado.troca = { ...estado.troca!, situacao: 'desistida', url: null };
      return assinar({ ...estado.conta.assinatura!, troca: null });
    }),
  );
  return estado;
}

const cartao = () => screen.findByRole('region', { name: 'Assinatura' });
const botao = (nome: string) => screen.getByRole('button', { name: nome });
/** Os rótulos e os dias do cartão, na ordem. */
const datas = (secao: HTMLElement) => [...secao.querySelectorAll('.assinatura-datas > div')].map((d) => `${d.children[0].textContent}: ${d.children[1].textContent}`);

describe('O cartão Assinatura da Minha conta (assinaturas-e-leads, item 7)', () => {
  it('no cartão, em dia: o plano, o valor, a próxima cobrança, o fim do acesso e a forma', async () => {
    api(contaAssinante());
    renderizar('/conta', tokenDoDev());

    const secao = await cartao();
    expect(within(secao).getByText('Ativa')).toBeInTheDocument();
    expect(secao).toHaveTextContent('Pro mensal · R$ 79,00 por mês');
    expect(datas(secao)).toEqual(['Próxima cobrança: 23/01/2027', 'Acesso garantido até: 23/01/2027']);
    expect(within(secao).getByText('Cartão de crédito · final 8829')).toBeInTheDocument();
    expect(within(secao).queryByRole('link', { name: 'Renovar agora com Pix' })).toBeNull();
    // Os cartões e os campos de antes continuam, abaixo da assinatura.
    const licenca = screen.getByRole('region', { name: 'Empresa e licença' });
    expect(licenca).toHaveTextContent('Ana Souza (individual)');
    expect(licenca).toHaveTextContent('Opcional');
    for (const nome of [/^Pro/, 'Meu contexto', 'Empresa e licença'])
      expect(secao.compareDocumentPosition(screen.getByRole('region', { name: nome })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('no Pix, antes do aviso: o dia do próximo e-mail, sem o Renovar agora', async () => {
    api(contaAssinante(assinaturaNoPix()));
    renderizar('/conta', tokenDoDev());

    const secao = await cartao();
    expect(datas(secao)).toEqual(['Acesso até: 23/01/2027', 'Cobrança por e-mail em: 18/01/2027']);
    expect(within(secao).queryByRole('link', { name: 'Renovar agora com Pix' })).toBeNull();
  });

  it('no Pix, a partir do e-mail: quantos dias faltam, quando ele saiu e o Renovar agora', async () => {
    vi.setSystemTime('2027-01-18T15:00:00Z');
    api(contaAssinante(assinaturaNoPix({ cobrancaEnviadaEm: '2027-01-18T12:00:00Z', proximoAvisoEm: '2027-01-23' })));
    renderizar('/conta', tokenDoDev());

    const secao = await cartao();
    expect(within(secao).getByText('Vence em 5 dias')).toBeInTheDocument();
    expect(datas(secao)).toEqual(['Acesso até: 23/01/2027', 'Cobrança enviada por e-mail em: 18/01/2027']);
    expect(within(secao).getByText('Pague até 23/01/2027 para continuar sem interrupção.')).toBeInTheDocument();
    expect(within(secao).getByRole('link', { name: 'Renovar agora com Pix' })).toHaveAttribute('href', '/renovar');
  });

  it('em atraso no cartão: o link da fatura', async () => {
    vi.setSystemTime('2027-01-24T12:00:00Z');
    api(contaAssinante(assinaturaNoCartao({ urlDaFatura: 'https://sandbox.asaas.com/i/abc' })));
    renderizar('/conta', tokenDoDev());

    const secao = await cartao();
    expect(within(secao).getByText('Em atraso')).toBeInTheDocument();
    expect(within(secao).getByRole('link', { name: 'Pagar a fatura' })).toHaveAttribute('href', 'https://sandbox.asaas.com/i/abc');
    expect(datas(secao)).toEqual(['Período pago até: 23/01/2027']);
  });

  it.each([
    ['Vence hoje', assinaturaNoPix({ cobrancaEnviadaEm: '2027-01-18T12:00:00Z' }), '2027-01-23T15:00:00Z'],
    ['Vence amanhã', assinaturaNoPix({ cobrancaEnviadaEm: '2027-01-18T12:00:00Z' }), '2027-01-22T15:00:00Z'],
    ['Em atraso', assinaturaNoPix({ cobrancaEnviadaEm: '2027-01-23T12:00:00Z' }), '2027-01-25T15:00:00Z'],
    ['Vencida', assinaturaNoPix({ situacao: 'vencida', proximaCobranca: null }), '2027-01-28T15:00:00Z'],
    ['Aguardando a cobrança', assinaturaNoCartao(), '2027-01-24T01:00:00Z'],
    // A recusa antes do fim do período já pede a fatura.
    ['Em atraso', assinaturaNoCartao({ urlDaFatura: 'https://sandbox.asaas.com/i/abc' }), '2027-01-23T15:00:00Z'],
    ['Cancelada', assinaturaNoPix({ situacao: 'cancelada' }), '2027-01-20T15:00:00Z'],
  ])('o selo "%s"', (texto, assinatura, agora) => {
    expect(seloDaAssinatura(assinatura, new Date(agora)).texto).toBe(texto);
  });

  it('vencida no Pix: diz que o acesso terminou e deixa pagar', async () => {
    vi.setSystemTime('2027-02-01T12:00:00Z');
    api(contaAssinante(assinaturaNoPix({ situacao: 'vencida', proximaCobranca: null, proximoAvisoEm: null }), { plano: 'basico', recursos: [] }));
    renderizar('/conta', tokenDoDevBasico());

    const secao = await cartao();
    expect(within(secao).getByText('O pagamento não chegou, e o acesso terminou. Pague o Pix para voltar.')).toBeInTheDocument();
    expect(within(secao).getByRole('link', { name: 'Renovar agora com Pix' })).toBeInTheDocument();
  });

  it('cancelada: a data final e o Assinar de novo, sem trocar nem cancelar', async () => {
    api(contaAssinante(assinaturaNoCartao({ situacao: 'cancelada', proximaCobranca: null, canceladaEm: AGORA })));
    renderizar('/conta', tokenDoDev());

    const secao = await cartao();
    expect(datas(secao)).toEqual(['Acesso até: 23/01/2027', 'Cancelada em: 24/12/2026']);
    expect(within(secao).getByRole('link', { name: 'Assinar de novo' })).toHaveAttribute('href', '/comprar?plano=pro-mensal');
    expect(within(secao).queryByRole('button')).toBeNull();
  });

  it('conta de teste: os dias restantes e o Assinar', async () => {
    api({ ...conta, empresa: null, plano: 'basico', recursos: [], testeAte: '2027-01-02T12:00:00Z' });
    renderizar('/conta', tokenDoDevBasico());

    const secao = await cartao();
    expect(within(secao).getByText('9 dias restantes')).toBeInTheDocument();
    expect(datas(secao)).toEqual(['O teste vai até: 02/01/2027']);
    expect(within(secao).getByRole('link', { name: 'Assinar' })).toHaveAttribute('href', '/comprar');
    expect(restanteDoTeste('2026-12-25T01:00:00Z').texto).toBe('1 dia restante');
    expect(restanteDoTeste('2026-12-24T23:00:00Z').texto).toBe('Termina hoje');
    expect(restanteDoTeste('2026-12-24T12:00:00Z')).toEqual({ texto: 'Encerrado', encerrado: true });
  });

  it('compra avulsa: a validade, que não renova sozinha e o Assinar', async () => {
    api(contaAssinante(null, { pagoAte: '2027-12-18T23:59:59Z', proPagoAte: '2027-01-23T23:59:59Z' }));
    renderizar('/conta', tokenDoDev());

    const secao = await cartao();
    expect(datas(secao)).toEqual(['Pro até: 23/01/2027', 'Acesso até: 18/12/2027']);
    expect(within(secao).getByText(/não renova sozinha/)).toBeInTheDocument();
    expect(within(secao).getByRole('link', { name: 'Assinar' })).toBeInTheDocument();
    expect(within(secao).queryByRole('button')).toBeNull();
  });

  it('NEGATIVO: o usuário de empresa e o admin não têm o cartão', async () => {
    api({ ...conta, pagoAte: '2027-01-23T23:59:59Z' });
    const { unmount } = renderizar('/conta', tokenDoDev());
    expect(await screen.findByText('Ana Souza')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Assinatura' })).toBeNull();
    unmount();

    api({ ...contaAssinante(), papel: 'admin' });
    renderizar('/conta', tokenValido());
    expect(await screen.findByText('Ana Souza')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Assinatura' })).toBeNull();
  });
});

describe('Quem está numa empresa e ainda paga uma assinatura própria', () => {
  // A compra de quem já é de uma empresa não ativa nada: a API a devolve sem o período.
  const daEmpresa = () => contaAssinante(assinaturaNoCartao({ acessoAte: null, proximaCobranca: null }),
    { empresa: 'Empresa A', individual: false, pagoAte: null, proPagoAte: null });

  it('o cartão só deixa cancelar: sem a troca, sem data vazia e sem dizer que o acesso depende dela', async () => {
    api(daEmpresa());
    renderizar('/conta', tokenDoDev());

    const secao = await cartao();
    expect(within(secao).getByText('Esta assinatura é sua, e não da empresa. O seu acesso é o da empresa e não depende dela.')).toBeInTheDocument();
    expect(within(secao).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancelar assinatura']);
    expect(datas(secao)).toEqual([]);
    expect(secao).not.toHaveTextContent('—');
  });

  it('cancelar não promete data nem mexe na licença da empresa, e a confirmação fica na tela', async () => {
    const estado = api(daEmpresa());
    renderizar('/conta', tokenDoDev());

    await cartao();
    await userEvent.click(botao('Cancelar assinatura'));
    const dialogo = screen.getByRole('dialog', { name: 'Cancelar a assinatura?' });
    expect(dialogo).toHaveTextContent('Não haverá novas cobranças. O seu acesso pela empresa não muda.');
    expect(within(dialogo).getAllByRole('listitem').map((i) => i.textContent)).toEqual([
      'A licença do dev.kit é a da empresa e continua valendo.', 'Os projetos na sua máquina continuam com você.',
    ]);
    expect(dialogo).not.toHaveTextContent('—');
    await userEvent.click(botao('Cancelar a assinatura'));

    expect(await screen.findByText('Assinatura cancelada. Não haverá novas cobranças, e o seu acesso pela empresa não muda.')).toHaveFocus();
    expect(screen.queryByRole('region', { name: 'Assinatura' })).toBeNull();
    expect(estado.pedidos).toEqual([{ caminho: '/api/conta/assinatura/cancelar', corpo: {} }]);
  });
});

describe('Cancelar a assinatura', () => {
  it('em dois passos: a data final, o que para, o que continua e o motivo opcional; a tela mostra a cancelada', async () => {
    const estado = api(contaAssinante());
    renderizar('/conta', tokenDoDev());

    await cartao();
    await userEvent.click(botao('Cancelar assinatura'));
    const dialogo = screen.getByRole('dialog', { name: 'Cancelar a assinatura?' });
    expect(dialogo).toHaveTextContent('Não haverá novas cobranças. O seu Pro continua até 23/01/2027.');
    expect(within(dialogo).getAllByRole('listitem').map((i) => i.textContent)).toEqual([
      'Depois dessa data, a licença do dev.kit para de renovar.', 'Projetos, Design e Remote control deixam de abrir no site.', 'Os projetos na sua máquina continuam com você.',
    ]);
    // As duas ações com o mesmo destaque.
    expect(botao('Manter a assinatura').className).toBe(botao('Cancelar a assinatura').className);
    await userEvent.type(within(dialogo).getByLabelText('Por que está cancelando? (opcional)'), 'Projeto encerrado');
    await userEvent.click(botao('Cancelar a assinatura'));

    const aviso = await screen.findByText('Assinatura cancelada. O acesso continua até 23/01/2027.');
    expect(aviso).toHaveFocus();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('link', { name: 'Assinar de novo' })).toBeInTheDocument();
    expect(estado.pedidos).toEqual([{ caminho: '/api/conta/assinatura/cancelar', corpo: { motivo: 'Projeto encerrado' } }]);
  });

  it('no Básico, não fala dos recursos do Pro; sem o motivo, o pedido vai vazio', async () => {
    const estado = api(contaAssinante(assinaturaNoPix({ plano: 'basico' }), { plano: 'basico', recursos: [], proPagoAte: null }));
    renderizar('/conta', tokenDoDevBasico());

    await cartao();
    await userEvent.click(botao('Cancelar assinatura'));
    expect(screen.getByRole('dialog')).toHaveTextContent('O seu Básico continua até 23/01/2027.');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Remote control');
    await userEvent.click(botao('Cancelar a assinatura'));
    await waitFor(() => expect(estado.pedidos).toEqual([{ caminho: '/api/conta/assinatura/cancelar', corpo: {} }]));
  });

  it('o Asaas falhou: o motivo no diálogo e, fechado, no cartão — que segue ativo', async () => {
    api(contaAssinante());
    servidor.use(http.post(`${API}/api/conta/assinatura/cancelar`, () => recusa(502, 'gateway-indisponivel', 'A assinatura NÃO foi cancelada: o Asaas não confirmou.')));
    renderizar('/conta', tokenDoDev());

    const secao = await cartao();
    await userEvent.click(botao('Cancelar assinatura'));
    await userEvent.click(botao('Cancelar a assinatura'));
    expect(await screen.findByRole('alert')).toHaveTextContent('A assinatura continua ativa. A assinatura NÃO foi cancelada: o Asaas não confirmou.');

    await userEvent.click(botao('Manter a assinatura'));
    expect(within(secao).getByRole('alert')).toHaveTextContent('o Asaas não confirmou');
    expect(within(secao).getByText('Ativa')).toBeInTheDocument();
    expect(botao('Cancelar assinatura')).toBeInTheDocument();
    expect(screen.queryByText(/Assinatura cancelada/)).toBeNull();
  });

  it('a resposta se perdeu, mas a conta já está cancelada: a tela mostra a cancelada', async () => {
    const estado = api(contaAssinante());
    servidor.use(http.post(`${API}/api/conta/assinatura/cancelar`, () => {
      estado.conta = contaAssinante(assinaturaNoCartao({ situacao: 'cancelada', proximaCobranca: null, canceladaEm: AGORA }));
      return HttpResponse.error();
    }));
    renderizar('/conta', tokenDoDev());

    await cartao();
    await userEvent.click(botao('Cancelar assinatura'));
    await userEvent.click(botao('Cancelar a assinatura'));
    expect(await screen.findByText('Assinatura cancelada. O acesso continua até 23/01/2027.')).toBeInTheDocument();
  });

  it('pelo teclado: o foco entra no Manter, o Tab circula, o Esc fecha e o foco volta ao botão', async () => {
    const estado = api(contaAssinante());
    renderizar('/conta', tokenDoDev());

    await cartao();
    botao('Cancelar assinatura').focus();
    await userEvent.keyboard('{Enter}');
    expect(botao('Manter a assinatura')).toHaveFocus();
    await userEvent.tab();
    expect(botao('Cancelar a assinatura')).toHaveFocus();
    await userEvent.tab();
    expect(botao('Fechar')).toHaveFocus();
    await userEvent.tab();
    expect(within(screen.getByRole('dialog')).getByRole('textbox')).toHaveFocus();
    await userEvent.tab({ shift: true });
    await userEvent.tab({ shift: true });
    expect(botao('Cancelar a assinatura')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(botao('Cancelar assinatura')).toHaveFocus();
    expect(estado.pedidos).toEqual([]);
  });

  it('enquanto o pedido está no ar, o Esc não fecha e um segundo clique não repete', async () => {
    const estado = api(contaAssinante());
    let pedidos = 0;
    let responder = () => {};
    const noAr = new Promise<void>((pronto) => { responder = pronto; });
    servidor.use(http.post(`${API}/api/conta/assinatura/cancelar`, async () => {
      pedidos++;
      await noAr;
      estado.conta = contaAssinante(assinaturaNoCartao({ situacao: 'cancelada', proximaCobranca: null }));
      return HttpResponse.json(estado.conta.assinatura);
    }));
    renderizar('/conta', tokenDoDev());

    await cartao();
    await userEvent.click(botao('Cancelar assinatura'));
    await userEvent.click(botao('Cancelar a assinatura'));
    await userEvent.click(botao('Cancelando…'));
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    responder();
    expect(await screen.findByText(/Assinatura cancelada/)).toBeInTheDocument();
    expect(pedidos).toBe(1);
  });
});

describe('Trocar a forma de pagamento', () => {
  it('do cartão para o Pix: diz antes o que acontece e só depois da API diz que mudou', async () => {
    const estado = api(contaAssinante());
    renderizar('/conta', tokenDoDev());

    await cartao();
    await userEvent.click(botao('Trocar forma de pagamento'));
    const dialogo = screen.getByRole('dialog', { name: 'Trocar forma de pagamento' });
    expect(dialogo).toHaveTextContent('Hoje: cartão de crédito final 8829. O plano e o valor não mudam.');
    expect(within(dialogo).getByRole('radio', { name: /^Pix/ })).toBeChecked();
    expect(within(within(dialogo).getByRole('status')).getAllByRole('listitem').map((i) => i.textContent)).toEqual([
      'Nada é cobrado agora, e o cartão deixa de ser cobrado.', 'O acesso continua até 23/01/2027.',
      'Em 18/01/2027 enviamos o Pix de R$\u00a079,00 por e-mail. Sem o pagamento, a assinatura não renova.',
    ]);
    expect(botao('Manter o cartão')).toBeInTheDocument();
    await userEvent.click(botao('Trocar para o Pix'));

    expect(await screen.findByText('Forma de pagamento trocada: agora é o Pix.')).toBeInTheDocument();
    expect(await cartao()).toHaveTextContent('A cobrança chega por e-mail antes de cada vencimento');
    expect(estado.pedidos).toEqual([{ caminho: '/api/conta/assinatura/troca', corpo: { forma: 'pix' } }]);
    expect(abrirPaginaDoCartao).not.toHaveBeenCalled();
  });

  it('o Asaas não encerrou o cartão: o motivo, e a tela continua no cartão', async () => {
    api(contaAssinante());
    servidor.use(http.post(`${API}/api/conta/assinatura/troca`, () => recusa(502, 'gateway-indisponivel', 'A forma de pagamento NÃO foi trocada: o Asaas não confirmou, e a atual continua valendo.')));
    renderizar('/conta', tokenDoDev());

    const secao = await cartao();
    await userEvent.click(botao('Trocar forma de pagamento'));
    await userEvent.click(botao('Trocar para o Pix'));
    expect(await screen.findByRole('alert')).toHaveTextContent('A forma de pagamento NÃO foi trocada');
    await userEvent.click(botao('Manter o cartão'));
    expect(within(secao).getByText('Cartão de crédito · final 8829')).toBeInTheDocument();
    expect(screen.queryByText(/Forma de pagamento trocada/)).toBeNull();
  });

  it('para outro cartão, pelo teclado: a primeira cobrança no fim do período, e a troca abre a página do Asaas', async () => {
    const estado = api(contaAssinante());
    renderizar('/conta', tokenDoDev());

    const secao = await cartao();
    botao('Trocar forma de pagamento').focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('radio', { name: /^Pix/ })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: /^Outro cartão de crédito/ })).toBeChecked();
    expect(within(screen.getByRole('dialog')).getByRole('status')).toHaveTextContent('Nada é cobrado agora. A primeira cobrança, de R$ 79,00, é em 23/01/2027.');
    // Quem está no cartão não veio do Pix.
    expect(screen.getByRole('dialog')).toHaveTextContent('Você pode trocar de novo quando quiser.');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('voltar ao Pix');
    await userEvent.tab();
    await userEvent.tab();
    expect(botao('Informar o cartão no Asaas')).toHaveFocus();
    await userEvent.keyboard('{Enter}');

    await waitFor(() => expect(abrirPaginaDoCartao).toHaveBeenCalledWith('https://sandbox.asaas.com/checkoutSession/show?id=abc'));
    expect(estado.pedidos).toEqual([{ caminho: '/api/conta/assinatura/troca', corpo: { forma: 'cartao' } }]);
    // Quem volta sem informar o cartão ainda vê a forma atual.
    expect(await within(secao).findByText('Aguardando o cartão')).toBeInTheDocument();
    expect(within(secao).getByText('Cartão de crédito · final 8829')).toBeInTheDocument();
    expect(screen.queryByText(/Forma de pagamento trocada/)).toBeNull();
  });

  it('com o período acabado, o cartão novo é cobrado hoje, e o diálogo diz isso antes', async () => {
    vi.setSystemTime('2027-01-25T15:00:00Z');
    api(contaAssinante(assinaturaNoPix({ cobrancaEnviadaEm: '2027-01-23T12:00:00Z' })));
    renderizar('/conta', tokenDoDev());

    await cartao();
    await userEvent.click(botao('Trocar forma de pagamento'));
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('dialog')).toHaveTextContent('O período pago acabou: o cartão novo é cobrado hoje, em R$ 79,00.');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Nada é cobrado agora');
  });

  it('no último dia do período, o cartão novo é cobrado hoje porque o período termina hoje, e não porque acabou', async () => {
    vi.setSystemTime('2027-01-23T15:00:00Z');
    api(contaAssinante(assinaturaNoPix({ cobrancaEnviadaEm: '2027-01-18T12:00:00Z' })));
    renderizar('/conta', tokenDoDev());

    expect(within(await cartao()).getByText('Vence hoje')).toBeInTheDocument();
    await userEvent.click(botao('Trocar forma de pagamento'));
    expect(screen.getByRole('radio')).toHaveAccessibleName(/O período pago termina hoje: a primeira cobrança no cartão é hoje\./);
    expect(screen.getByRole('dialog')).toHaveTextContent('O período pago termina hoje: o cartão novo é cobrado hoje, em R$ 79,00.');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('acabou');
  });
});

describe('A troca para o cartão em andamento', () => {
  const aberta = (mudancas: Partial<TrocaDaForma> = {}) => {
    const troca = trocaAberta(mudancas);
    const estado = api(contaAssinante(assinaturaNoPix({ troca })));
    estado.troca = troca;
    return estado;
  };

  it('aguardando: a forma atual vale, com o Continuar no Asaas; confirmada, a tela muda sozinha', async () => {
    const estado = aberta();
    renderizar('/conta', tokenDoDev());

    const secao = await cartao();
    expect(within(secao).getByText('Aguardando o cartão')).toBeInTheDocument();
    expect(within(secao).getByText(/o Pix continua valendo/)).toBeInTheDocument();
    expect(within(secao).getByRole('link', { name: 'Continuar no Asaas' })).toHaveAttribute('href', 'https://sandbox.asaas.com/checkoutSession/show?id=abc');
    expect(screen.queryByRole('button', { name: 'Trocar forma de pagamento' })).toBeNull();

    estado.conta = contaAssinante(assinaturaNoCartao({ finalDoCartao: '4242' }));
    estado.troca = trocaAberta({ situacao: 'concluida', url: null });
    expect(await screen.findByText('Forma de pagamento trocada: agora é o cartão de crédito final 4242. A próxima cobrança é em 23/01/2027.')).toBeInTheDocument();
    expect(within(secao).getByText('Cartão de crédito · final 4242')).toBeInTheDocument();
    expect(screen.queryByText('Aguardando o cartão')).toBeNull();
  });

  it('a volta "confirmando" não é concluída: espera o Asaas, sem oferecer a página de novo', async () => {
    aberta();
    renderizar('/conta?troca=confirmando', tokenDoDev());

    const secao = await cartao();
    expect(within(secao).getByText('Aguardando a confirmação do cartão')).toBeInTheDocument();
    expect(within(secao).getByText('Pix')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Continuar no Asaas' })).toBeNull();
    expect(screen.queryByText(/Forma de pagamento trocada/)).toBeNull();
  });

  it('confirmada antes de a pessoa voltar: diz que mudou', async () => {
    const estado = api(contaAssinante(assinaturaNoCartao({ finalDoCartao: '4242' })));
    estado.troca = trocaAberta({ situacao: 'concluida', url: null });
    renderizar('/conta?troca=confirmando', tokenDoDev());
    expect(await screen.findByText(/^Forma de pagamento trocada: agora é o cartão de crédito final 4242/)).toBeInTheDocument();
  });

  it.each([
    ['expirada', 'A página do cartão expirou, e nada mudou: o Pix continua valendo.'],
    ['recusada', 'O cartão novo não passou: o Pix continua valendo.'],
    ['falhou', 'A troca não foi feita: o Pix continua valendo.'],
  ] as const)('%s: a forma atual continua, e dá para trocar de novo', async (situacao, texto) => {
    const estado = aberta();
    renderizar('/conta', tokenDoDev());
    await screen.findByText('Aguardando o cartão');

    estado.conta = contaAssinante(assinaturaNoPix());
    estado.troca = trocaAberta({ situacao, url: null });
    expect(await screen.findByText(texto)).toBeInTheDocument();
    expect(botao('Trocar forma de pagamento')).toBeInTheDocument();
    expect(screen.queryByText(/Forma de pagamento trocada/)).toBeNull();
  });

  it('a volta "expirada" antes do aviso do Asaas: não oferece a página morta', async () => {
    aberta();
    renderizar('/conta?troca=expirada', tokenDoDev());
    expect(await screen.findByText('A página do cartão expirou')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Continuar no Asaas' })).toBeNull();
    expect(botao('Trocar forma de pagamento')).toBeInTheDocument();
  });

  it('desistir: a forma atual continua', async () => {
    const estado = aberta();
    renderizar('/conta?troca=cancelada', tokenDoDev());
    await userEvent.click(await screen.findByRole('button', { name: 'Desistir da troca' }));
    expect(await screen.findByText('Você desistiu da troca: o Pix continua valendo.')).toBeInTheDocument();
    expect(estado.pedidos).toEqual([{ caminho: '/api/conta/assinatura/troca/desistir', corpo: null }]);
  });

  it('o cartão já está em processamento: a recusa de desistir aparece, e a troca continua aberta', async () => {
    aberta();
    servidor.use(http.post(`${API}/api/conta/assinatura/troca/desistir`, () => recusa(409, 'cobranca-em-processamento', 'O cartão novo está sendo confirmado.')));
    renderizar('/conta', tokenDoDev());
    await userEvent.click(await screen.findByRole('button', { name: 'Desistir da troca' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('O cartão novo está sendo confirmado.');
    expect(screen.queryByText(/Você desistiu/)).toBeNull();
  });
});

describe('O plano da sessão depois da compra', () => {
  const planoGravado = () => (JSON.parse(sessionStorage.getItem(CHAVE_DA_SESSAO)!) as { plano: string }).plano;

  it('a compra paga atualiza a sessão aberta, sem novo login', async () => {
    api(contaAssinante());
    servidor.use(http.get(`${API}/api/pagamentos/compras/:codigo`, ({ params }) => HttpResponse.json(compraNoAsaas(String(params.codigo), 'pix', 'paga'))));
    renderizar(`/compra-concluida?compra=${'c'.repeat(32)}`, tokenDoDevBasico());
    expect(await screen.findByRole('heading', { level: 1, name: 'O seu Pro está ativo' })).toBeInTheDocument();
    await waitFor(() => expect(planoGravado()).toBe('pro'));
  });

  it('a compra feita em outra aba vale quando a Minha conta volta a ficar visível', async () => {
    const estado = api({ ...conta, empresa: null, plano: 'basico', recursos: [], testeAte: '2027-01-02T12:00:00Z' });
    renderizar('/conta', tokenDoDevBasico());
    await screen.findByText('Teste grátis');

    estado.conta = contaAssinante();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(await screen.findByText('Cartão de crédito · final 8829')).toBeInTheDocument();
    await waitFor(() => expect(planoGravado()).toBe('pro'));
  });
});
