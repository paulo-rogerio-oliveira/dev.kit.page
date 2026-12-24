import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { Compra } from '../api/tipos';
import { renderizar } from '../testes/renderizar';
import { API, compraNoAsaas, escritas, REENVIO_DA_COMPRA, servidor } from '../testes/servidor';

vi.mock('../pagamentos', async (original) => ({ ...(await original<typeof import('../pagamentos')>()), INTERVALO_DO_POLLING_MS: 30 }));

const CODIGO = 'a'.repeat(32);

/** As respostas da compra, na ordem das consultas (a última se repete); nula é a falha de rede. */
function compras(...respostas: (Compra | null)[]) {
  let consultas = 0;
  servidor.use(http.get(`${API}/api/pagamentos/compras/:codigo`, () => {
    const resposta = respostas[Math.min(consultas, respostas.length - 1)];
    consultas += 1;
    return resposta ? HttpResponse.json(resposta) : HttpResponse.error();
  }));
}

/** O ícone e o título de cada passo, na ordem. */
const passos = () => screen.getAllByRole('listitem').map((li) => `${li.children[0].textContent}${li.children[1].textContent}`);

describe('A compra concluída (assinaturas-e-leads, item 6)', () => {
  it('ativada no Pix: diz a validade, como renova, o que falta e que o e-mail saiu, sem o endereço nem se a conta existia', async () => {
    compras({ ...compraNoAsaas(CODIGO, 'pix', 'paga'), periodicidade: 'mensal', acessoAte: '2027-01-23' });
    renderizar(`/compra-concluida?compra=${CODIGO}`);

    expect(await screen.findByRole('heading', { level: 1, name: 'O seu Pro está ativo' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Pagamento confirmado.');
    expect(screen.getByText('Pro mensal, com acesso até 23/01/2027. Cinco dias antes, enviamos o Pix da renovação por e-mail.')).toBeInTheDocument();
    expect(passos()).toEqual(['✓Plano Pro liberado', '…Remote control em preparação', '✓E-mail enviado']);
    // Os dois caminhos, sempre: a página não sabe, nem diz, se a conta já existia.
    expect(screen.getByRole('link', { name: 'Entrar na minha conta' })).toHaveAttribute('href', '/conta');
    expect(screen.getByText('Primeiro acesso? O e-mail traz o link para definir a senha, que vale 24 horas.')).toBeInTheDocument();
    expect(screen.getByRole('main')).not.toHaveTextContent('@');
  });

  it('ativada no cartão, no Básico: a renovação é cobrada sozinha, e não há Remote control', async () => {
    compras({ ...compraNoAsaas(CODIGO, 'cartao', 'paga'), plano: 'basico' });
    renderizar(`/compra-concluida?compra=${CODIGO}`);

    expect(await screen.findByRole('heading', { level: 1, name: 'O seu Básico está ativo' })).toBeInTheDocument();
    expect(screen.getByText('Básico anual, com acesso até 18/12/2027. A renovação é cobrada sozinha no cartão, até você cancelar.')).toBeInTheDocument();
    expect(screen.getByRole('main')).not.toHaveTextContent(/Remote control|Pix/);
  });

  it('sem ativação: o pagamento foi recebido e o suporte trata, sem afirmar o plano ativo nem explicar a conta', async () => {
    compras({ ...compraNoAsaas(CODIGO, 'pix', 'paga'), ativacao: 'sem-ativacao', acessoAte: null });
    renderizar(`/compra-concluida?compra=${CODIGO}`);

    expect(await screen.findByRole('heading', { level: 1, name: 'Recebemos o seu pagamento' })).toBeInTheDocument();
    expect(passos()).toEqual(['…Ativação com o suporte', '✓E-mail enviado']);
    expect(screen.getByRole('button', { name: 'Reenviar o e-mail' })).toBeEnabled();
    expect(screen.getByRole('main')).not.toHaveTextContent(/ativo|liberado|acesso até|empresa|definir a senha/i);
  });

  it('NEGATIVO: a resposta sem os campos novos não vira afirmação de plano ativo, validade nem envio', async () => {
    compras({ ...compraNoAsaas(CODIGO, 'pix', 'paga'), acessoAte: undefined, ativacao: undefined, email: undefined });
    renderizar(`/compra-concluida?compra=${CODIGO}`);

    expect(await screen.findByRole('heading', { level: 1, name: 'O seu Pro está pago' })).toBeInTheDocument();
    expect(passos()).toEqual(['…Plano e validade em Minha conta', '…O e-mail da compra']);
    expect(screen.getByRole('main')).not.toHaveTextContent(/está ativo|liberado|com acesso até|e-mail enviado/i);
  });

  it('o e-mail em nova tentativa: diz que não saiu, passa por uma falha de rede e atualiza quando ele sai', async () => {
    const paga = compraNoAsaas(CODIGO, 'pix', 'paga');
    compras({ ...paga, email: 'tentando' }, null, { ...paga, email: 'tentando' }, paga);
    renderizar(`/compra-concluida?compra=${CODIGO}`);

    expect(await screen.findByText('O e-mail ainda não saiu')).toBeInTheDocument();
    expect(screen.getByText('Estamos tentando de novo. Você também pode reenviar agora.')).toBeInTheDocument();
    expect(await screen.findByText('E-mail enviado')).toBeInTheDocument();
    expect(screen.queryByText('O e-mail ainda não saiu')).toBeNull();
    // A tentativa acabou de acontecer: a API ignoraria outro pedido agora.
    expect(await screen.findByRole('button', { name: /^Reenviar em (1:00|0:5\d)/ })).toBeDisabled();
  });

  it.each([
    ['paga agora, com o e-mail enviado', 'enviado', 0, /^Reenviar em (1:00|0:5\d)/, false],
    ['paga agora, com o e-mail que falhou', 'falhou', 0, /^Reenviar em (1:00|0:5\d)/, false],
    ['paga há 70 segundos', 'falhou', 70, /^Reenviar em 0:(20|1\d)/, false],
    ['paga há dois minutos', 'falhou', 120, 'Reenviar o e-mail', true],
    ['paga agora, com o e-mail na fila', 'tentando', 0, 'Reenviar o e-mail', true],
  ] as const)('%s: o reenvio só abre quando a API o aceita', async (_caso, email, segundos, nome, aberto) => {
    compras({ ...compraNoAsaas(CODIGO, 'pix', 'paga'), email, pagaEm: new Date(Date.now() - segundos * 1000).toISOString() });
    renderizar(`/compra-concluida?compra=${CODIGO}`);

    const botao = await screen.findByRole('button', { name: nome });
    if (aberto) expect(botao).toBeEnabled();
    else expect(botao).toBeDisabled();
    expect(escritas).toEqual([]);
  });

  it('acima do limite de reenvios, a API não manda: a tela traz as condições e continua dizendo que o e-mail não saiu', async () => {
    compras({ ...compraNoAsaas(CODIGO, 'pix', 'paga'), email: 'falhou' });
    renderizar(`/compra-concluida?compra=${CODIGO}`);

    await userEvent.click(await screen.findByRole('button', { name: 'Reenviar o e-mail' }));

    expect(await screen.findByText(/Se ainda der para reenviar.*até 5 reenvios.*fale com o suporte/)).toBeInTheDocument();
    expect(screen.getByText('O e-mail não saiu')).toBeInTheDocument();
    expect(screen.getByRole('main')).not.toHaveTextContent(/e-mail enviado|sai de novo/i);
  });

  it('a volta da página do cartão antes da confirmação: espera, passa por uma falha de rede e avança sozinha', async () => {
    compras(compraNoAsaas(CODIGO, 'cartao', 'pendente'), null, compraNoAsaas(CODIGO, 'cartao', 'paga'));
    renderizar(`/compra-concluida?compra=${CODIGO}`);

    expect(screen.getByRole('heading', { level: 1, name: 'Estamos conferindo o pagamento' })).toBeInTheDocument();
    expect(screen.queryByText(/Pagamento confirmado/)).toBeNull();
    expect(await screen.findByRole('heading', { level: 1, name: 'O seu Pro está ativo' })).toBeInTheDocument();
  });

  it('o e-mail que falhou: reenvia pelo código, repete a resposta da API, espera um minuto e mostra a situação nova', async () => {
    const paga = compraNoAsaas(CODIGO, 'pix', 'paga');
    compras({ ...paga, email: 'falhou' }, paga);
    renderizar(`/compra-concluida?compra=${CODIGO}`);

    expect(await screen.findByText('O e-mail não saiu')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reenviar o e-mail' }));

    expect(await screen.findByText(REENVIO_DA_COMPRA)).toBeInTheDocument();
    expect(escritas).toEqual([{ metodo: 'POST', caminho: `/api/pagamentos/compras/${CODIGO}/reenviar-email`, corpo: null }]);
    expect(await screen.findByText('E-mail enviado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Reenviar em (1:00|0:5\d)/ })).toBeDisabled();
  });

  it.each([
    ['o limite de pedidos', () => HttpResponse.json({ detail: 'Muitos pedidos deste endereço. Tente de novo em um minuto.' }, { status: 429 }), 'Muitos pedidos deste endereço. Tente de novo em um minuto.'],
    ['a API fora do ar', () => HttpResponse.error(), 'Não foi possível falar com a API. Tente de novo.'],
  ])('o reenvio recusado (%s): diz o motivo, não afirma o pedido e deixa tentar de novo', async (_caso, resposta, mensagem) => {
    compras({ ...compraNoAsaas(CODIGO, 'pix', 'paga'), email: 'falhou' });
    servidor.use(http.post(`${API}/api/pagamentos/compras/:codigo/reenviar-email`, resposta));
    renderizar(`/compra-concluida?compra=${CODIGO}`);

    await userEvent.click(await screen.findByRole('button', { name: 'Reenviar o e-mail' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(mensagem);
    expect(screen.queryByText(/Pedido recebido/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Reenviar o e-mail' })).toBeEnabled();
  });

  it.each([
    ['vencida', 'A compra não foi paga', /A cobrança venceu\./],
    ['cancelada', 'A compra não foi paga', /A cobrança foi cancelada\./],
    ['estornada', 'O pagamento foi estornado', /A compra não vale mais\./],
  ] as const)('%s: explica e oferece comprar de novo o mesmo plano', async (situacao, titulo, texto) => {
    compras(compraNoAsaas(CODIGO, 'pix', situacao));
    renderizar(`/compra-concluida?compra=${CODIGO}`);

    expect(await screen.findByRole('heading', { level: 1, name: titulo })).toBeInTheDocument();
    expect(screen.getByText(texto)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Comprar de novo' })).toHaveAttribute('href', '/comprar?plano=pro-anual');
    expect(screen.queryByText(/Pagamento confirmado/)).toBeNull();
  });

  it.each([['sem o código (o ?pago=1 antigo)', '/compra-concluida?pago=1'], ['com um código desconhecido', `/compra-concluida?compra=${CODIGO}`]])(
    'NEGATIVO: %s, não afirma pagamento', async (_caso, rota) => {
      renderizar(rota);
      expect(await screen.findByRole('heading', { level: 1, name: 'Não encontramos esta compra' })).toBeInTheDocument();
      expect(screen.queryByText(/Pagamento confirmado/)).toBeNull();
    });
});
