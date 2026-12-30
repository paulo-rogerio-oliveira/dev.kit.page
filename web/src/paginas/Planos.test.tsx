import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import { renderizar } from '../testes/renderizar';
import { API, escritas, servidor, tokenDoDev, tokenDoGestor, tokenValido, usuariosDosPlanos, vendaDoSite } from '../testes/servidor';
import { lerPreco } from './Planos';

const cartao = (plano: string) => screen.getByRole('region', { name: plano });
const tabela = () => within(screen.getByRole('region', { name: 'Planos dos usuários' }));

describe('Aba Planos do admin (projeto sync, item 2; proposta admin-planos v003)', { timeout: 30_000 }, () => {
  it('fica no grupo Administração e mostra os cartões com a contagem, os preços gravados e a tabela com o seletor', async () => {
    renderizar('/planos', tokenValido());

    expect(within(screen.getByRole('group', { name: 'Administração' })).getByRole('link', { name: 'Planos' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByText('3 usuários · 1 no Básico, 1 no Pro, 1 admin')).toBeInTheDocument();
    expect(within(cartao('Básico')).getByLabelText('1 no Básico')).toHaveTextContent('1');
    expect(within(cartao('Pro')).getByLabelText('1 no Pro')).toHaveTextContent('1');
    expect(within(cartao('Admin')).getByText(/Acessa todas as rotas; o plano não se aplica/)).toBeInTheDocument();
    expect(await within(cartao('Pro')).findByDisplayValue('R$ 79,00')).toHaveAccessibleName('Preço mensal do Pro');
    expect(within(cartao('Pro')).getByLabelText('Preço anual do Pro')).toHaveValue('R$ 790,00');
    expect(within(cartao('Básico')).getByLabelText('Preço mensal do Básico')).toHaveValue('R$ 39,00');

    const bia = tabela().getByRole('group', { name: 'Plano de bia.demo' });
    expect(within(bia).getByRole('button', { name: 'Básico' })).toHaveAttribute('aria-pressed', 'true');
    expect(tabela().getByText('padrão · na criação')).toBeInTheDocument();
    // A linha fixa do admin vem por último (proposta admin-planos v003).
    expect(tabela().getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Plano de bia.demo', 'Plano de gestor.a', 'Plano de admin']);
    expect(tabela().getByText(/· admin$/)).toBeInTheDocument();
  });

  it('a linha do admin fica fixa: o seletor desabilitado, com "admin acessa tudo"', async () => {
    renderizar('/planos', tokenValido());

    const admin = await tabela().findByRole('group', { name: 'Plano de admin' });
    for (const botao of within(admin).getAllByRole('button')) expect(botao).toBeDisabled();
    expect(tabela().getByText('admin acessa tudo')).toBeInTheDocument();
  });

  it('troca o plano de um usuário pelo seletor, com o aviso e quem alterou', async () => {
    renderizar('/planos', tokenValido());

    const bia = await tabela().findByRole('group', { name: 'Plano de bia.demo' });
    await userEvent.click(within(bia).getByRole('button', { name: 'Pro' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Plano de bia.demo alterado para Pro.');
    expect(within(tabela().getByRole('group', { name: 'Plano de bia.demo' })).getByRole('button', { name: 'Pro' })).toHaveAttribute('aria-pressed', 'true');
    expect(escritas).toEqual([{ metodo: 'PUT', caminho: '/api/usuarios/2/plano', corpo: { plano: 'pro' } }]);
  });

  describe('o Pro de quem o comprou (assinaturas-e-leads, item 12)', () => {
    const PERGUNTA = 'Dar o Pro sem prazo a gestor.a? O Pro pago vale até 23/01/2027 e passa a não vencer. '
      + 'Voltar ao período pago não é automático. Se houver assinatura, ela continua, e a cobrança também.';
    const comProComprado = () => servidor.use(http.get(`${API}/api/planos`, () => HttpResponse.json(usuariosDosPlanos()
      .map((u) => (u.login === 'gestor.a' ? { ...u, alteradoPor: 'pagamento', proPagoAte: '2027-01-23T23:59:59+00:00' } : u)))));
    const doGestor = async (plano: string) => within(await tabela().findByRole('group', { name: 'Plano de gestor.a' })).getByRole('button', { name: plano });
    afterEach(() => vi.restoreAllMocks());

    it('confirmar envia o PUT e avisa que ficou sem prazo; clicar de novo não faz mais nada', async () => {
      const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
      comProComprado();
      renderizar('/planos', tokenValido());

      await userEvent.click(await doGestor('Pro'));

      expect(confirmar).toHaveBeenCalledExactlyOnceWith(PERGUNTA);
      expect(await screen.findByRole('status')).toHaveTextContent('O Pro de gestor.a ficou sem prazo. A assinatura, se houver, continua sendo cobrada.');
      const enviado = [{ metodo: 'PUT', caminho: '/api/usuarios/3/plano', corpo: { plano: 'pro' } }];
      expect(escritas).toEqual(enviado);
      expect(await doGestor('Pro')).toHaveAttribute('aria-pressed', 'true');

      // Agora é o Pro do admin, sem prazo: o mesmo clique não pergunta nem envia.
      await userEvent.click(await doGestor('Pro'));
      expect(confirmar).toHaveBeenCalledTimes(1);
      expect(escritas).toEqual(enviado);
    });

    it('NEGATIVO: cancelar não envia nem avisa', async () => {
      const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
      comProComprado();
      renderizar('/planos', tokenValido());

      await userEvent.click(await doGestor('Pro'));

      expect(confirmar).toHaveBeenCalledTimes(1);
      expect(escritas).toEqual([]);
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('passar o Pro comprado ao Básico continua sem pergunta', async () => {
      const confirmar = vi.spyOn(window, 'confirm');
      comProComprado();
      renderizar('/planos', tokenValido());

      await userEvent.click(await doGestor('Básico'));

      expect(await screen.findByRole('status')).toHaveTextContent('Plano de gestor.a alterado para Básico.');
      expect(confirmar).not.toHaveBeenCalled();
      expect(escritas).toEqual([{ metodo: 'PUT', caminho: '/api/usuarios/3/plano', corpo: { plano: 'basico' } }]);
    });

    it('o Pro comprado antes de o fim ser gravado (item 8) é mantido com confirmação; cancelar não envia', async () => {
      const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
      servidor.use(http.get(`${API}/api/planos`, () => HttpResponse.json(usuariosDosPlanos()
        .map((u) => (u.login === 'gestor.a' ? { ...u, alteradoPor: 'pagamento', proPagoAte: null } : u)))));
      renderizar('/planos', tokenValido());

      await userEvent.click(await doGestor('Pro'));
      expect(confirmar).toHaveBeenCalledExactlyOnceWith('Manter o Pro de gestor.a sem prazo? O fim do período pago não foi gravado, e o Pro só termina quando você mudar o plano.');
      expect(escritas).toEqual([]);

      confirmar.mockReturnValue(true);
      await userEvent.click(await doGestor('Pro'));
      expect(await screen.findByRole('status')).toHaveTextContent('O Pro de gestor.a foi mantido, sem prazo.');
      expect(escritas).toEqual([{ metodo: 'PUT', caminho: '/api/usuarios/3/plano', corpo: { plano: 'pro' } }]);

      // Decidido: o mesmo clique não pergunta de novo.
      await userEvent.click(await doGestor('Pro'));
      expect(confirmar).toHaveBeenCalledTimes(2);
    });

    it('NEGATIVO: sem Pro comprado, clicar no plano que já vale não pergunta nem envia', async () => {
      const confirmar = vi.spyOn(window, 'confirm');
      renderizar('/planos', tokenValido());

      await userEvent.click(await doGestor('Pro'));
      await userEvent.click(within(tabela().getByRole('group', { name: 'Plano de bia.demo' })).getByRole('button', { name: 'Básico' }));

      expect(confirmar).not.toHaveBeenCalled();
      expect(escritas).toEqual([]);
    });
  });

  it('grava os preços de um plano (mensal e anual) e mostra o aviso', async () => {
    renderizar('/planos', tokenValido());

    const pro = within(cartao('Pro'));
    const mensal = await pro.findByLabelText('Preço mensal do Pro');
    await userEvent.clear(mensal);
    await userEvent.type(mensal, '89,90');
    await userEvent.click(pro.getByRole('button', { name: 'Gravar os preços do Pro' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Preços do Pro gravados: R$ 89,90 mensal e R$ 790,00 anual.');
    expect(escritas).toEqual([{ metodo: 'PUT', caminho: '/api/planos/precos', corpo: { precos: [
      { plano: 'pro', periodicidade: 'mensal', valor: 89.9 }, { plano: 'pro', periodicidade: 'anual', valor: 790 },
    ] } }]);
  });

  it('NEGATIVO: valor zero, negativo ou que não é número não vai à API', async () => {
    renderizar('/planos', tokenValido());

    const basico = within(cartao('Básico'));
    const anual = await basico.findByLabelText('Preço anual do Básico');
    for (const valor of ['0', '-10', 'abc']) {
      await userEvent.clear(anual);
      await userEvent.type(anual, valor);
      await userEvent.click(basico.getByRole('button', { name: 'Gravar os preços do Básico' }));
      expect(screen.getByRole('alert')).toHaveTextContent('O preço do Básico é um valor positivo em reais, no mensal e no anual.');
    }
    expect(escritas).toEqual([]);
  });

  it('a recusa da API aparece como erro', async () => {
    servidor.use(http.put(`${API}/api/usuarios/:id/plano`, () => HttpResponse.json({ detail: 'Usuário não encontrado.' }, { status: 404 })));
    renderizar('/planos', tokenValido());

    const bia = await tabela().findByRole('group', { name: 'Plano de bia.demo' });
    await userEvent.click(within(bia).getByRole('button', { name: 'Pro' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Usuário não encontrado.');
  });

  it.each([
    ['o usuário', tokenDoDev(), 'Minha conta'],
    ['o gestor', tokenDoGestor(), 'Uso da empresa'],
  ])('NEGATIVO: %s não abre a aba Planos (rota do admin) e volta ao início com o aviso, sem chamar /api/planos', async (_quem, sessao, inicio) => {
    const pedidos: string[] = [];
    const ouvir = ({ request }: { request: Request }) => { pedidos.push(new URL(request.url).pathname); };
    servidor.events.on('request:start', ouvir);
    try {
      renderizar('/planos', sessao);
      expect(await screen.findByText(/Acesso negado à seção solicitada/)).toBeInTheDocument();
      expect(within(screen.getByRole('navigation', { name: 'Localização' })).getByText(inicio)).toHaveAttribute('aria-current', 'page');
      expect(screen.queryByRole('heading', { level: 1, name: 'Planos' })).not.toBeInTheDocument();
      expect(pedidos).not.toContain('/api/planos');
      expect(pedidos).not.toContain('/api/planos/venda');
    } finally {
      servidor.events.removeListener('request:start', ouvir);
    }
  });

  describe('a Venda no site (bugs-v9, item 3; proposta admin-planos v005)', () => {
    const venda = () => within(screen.getByRole('region', { name: 'Venda no site' }));
    const chave = async (nome: string) => venda().findByRole('switch', { name: nome });

    it('mostra as chaves Básico, Pro, Pix e Cartão de crédito ligadas, com o Gravar e a nota', async () => {
      renderizar('/planos', tokenValido());

      expect(await chave('Básico')).toHaveAttribute('aria-checked', 'true');
      for (const nome of ['Pro', 'Pix', 'Cartão de crédito']) expect(venda().getByRole('switch', { name: nome })).toHaveAttribute('aria-checked', 'true');
      expect(within(venda().getByRole('group', { name: 'Planos' })).getAllByRole('switch').map((s) => s.getAttribute('aria-label'))).toEqual(['Básico', 'Pro']);
      expect(within(venda().getByRole('group', { name: 'Pagamento' })).getAllByRole('switch').map((s) => s.getAttribute('aria-label'))).toEqual(['Pix', 'Cartão de crédito']);
      expect(venda().getByText('Desligado some da landing e do /comprar, e a compra nova é recusada; quem já assina continua renovando.')).toBeInTheDocument();
      expect(venda().getByRole('button', { name: 'Gravar a venda no site' })).toBeEnabled();
      expect(venda().queryByText('fora da venda')).not.toBeInTheDocument();
    });

    it('desligar o Pro mostra "fora da venda", e o Gravar envia só os ligados e avisa', async () => {
      renderizar('/planos', tokenValido());

      await userEvent.click(await chave('Pro'));
      expect(venda().getByRole('switch', { name: 'Pro' })).toHaveAttribute('aria-checked', 'false');
      expect(venda().getByRole('switch', { name: 'Pro' })).toHaveAccessibleDescription('fora da venda');
      await userEvent.click(venda().getByRole('button', { name: 'Gravar a venda no site' }));

      expect(await screen.findByRole('status')).toHaveTextContent('Venda no site gravada: Básico, Pix e Cartão de crédito à venda; Pro fora da venda.');
      expect(escritas).toEqual([{ metodo: 'PUT', caminho: '/api/planos/venda', corpo: { planos: ['basico'], formas: ['pix', 'cartao'] } }]);
      expect(venda().getByText('fora da venda')).toBeInTheDocument();
    });

    it('NEGATIVO: sem nenhum plano ou sem nenhuma forma à venda, nada vai à API e o erro diz o porquê', async () => {
      renderizar('/planos', tokenValido());

      await userEvent.click(await chave('Básico'));
      await userEvent.click(venda().getByRole('switch', { name: 'Pro' }));
      await userEvent.click(venda().getByRole('button', { name: 'Gravar a venda no site' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Deixe ao menos um plano à venda: sem nenhum, o site não teria o que vender.');

      await userEvent.click(venda().getByRole('switch', { name: 'Pro' }));
      await userEvent.click(venda().getByRole('switch', { name: 'Pix' }));
      await userEvent.click(venda().getByRole('switch', { name: 'Cartão de crédito' }));
      await userEvent.click(venda().getByRole('button', { name: 'Gravar a venda no site' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Deixe ao menos uma forma de pagamento à venda: sem nenhuma, ninguém conseguiria pagar.');
      expect(escritas).toEqual([]);
    });

    it('a forma fora da configuração fica desligada e travada, e não vai no Gravar', async () => {
      // A API devolve o teto também na resposta da gravação: o cartão continua não permitido.
      servidor.use(
        http.get(`${API}/api/planos/venda`, () => HttpResponse.json(vendaDoSite(['basico', 'pro'], ['pix', 'cartao'], ['pix']))),
        http.put(`${API}/api/planos/venda`, async ({ request }) => {
          const corpo = (await request.json()) as { planos: ('basico' | 'pro')[]; formas: ('pix' | 'cartao')[] };
          escritas.push({ metodo: 'PUT', caminho: '/api/planos/venda', corpo });
          return HttpResponse.json(vendaDoSite(corpo.planos, corpo.formas, ['pix']));
        }),
      );
      renderizar('/planos', tokenValido());

      const cartaoDeCredito = await chave('Cartão de crédito');
      expect(cartaoDeCredito).toBeDisabled();
      expect(cartaoDeCredito).toHaveAttribute('aria-checked', 'false');
      expect(cartaoDeCredito).toHaveAccessibleDescription('fora da configuração');
      await userEvent.click(venda().getByRole('button', { name: 'Gravar a venda no site' }));

      expect(await screen.findByRole('status')).toHaveTextContent('Venda no site gravada: Básico, Pro e Pix à venda.');
      expect(escritas).toEqual([{ metodo: 'PUT', caminho: '/api/planos/venda', corpo: { planos: ['basico', 'pro'], formas: ['pix'] } }]);
    });

    it('a chave desligada antes aparece fora da venda ao abrir, e a recusa da API aparece como erro', async () => {
      servidor.use(
        http.get(`${API}/api/planos/venda`, () => HttpResponse.json(vendaDoSite(['basico'], ['pix', 'cartao']))),
        http.put(`${API}/api/planos/venda`, () => HttpResponse.json({ detail: 'O Cartão de crédito não está habilitado na configuração do gateway.' }, { status: 400 })),
      );
      renderizar('/planos', tokenValido());

      expect(await chave('Pro')).toHaveAttribute('aria-checked', 'false');
      expect(venda().getByText('fora da venda')).toBeInTheDocument();
      await userEvent.click(venda().getByRole('switch', { name: 'Pro' }));
      await userEvent.click(venda().getByRole('button', { name: 'Gravar a venda no site' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('O Cartão de crédito não está habilitado na configuração do gateway.');
    });
  });

  it('lê o preço digitado em reais', () => {
    expect(lerPreco('R$ 79,00')).toBe(79);
    expect(lerPreco('79,9')).toBe(79.9);
    expect(lerPreco('1.234,56')).toBe(1234.56);
    expect(lerPreco('79.90')).toBe(79.9);
    expect(lerPreco('1.000')).toBe(1000);
    expect(lerPreco('abc')).toBeNull();
    expect(lerPreco('-1')).toBeNull();
    expect(lerPreco('')).toBeNull();
  });
});
