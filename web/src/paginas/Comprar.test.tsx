import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { renderizar } from '../testes/renderizar';
import { API, escritas, servidor } from '../testes/servidor';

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
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/pagamentos/checkout', corpo: { email: 'rui@solo.com', nome: 'Rui', plano: 'pro', periodicidade: 'anual' } }]);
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
    expect(await screen.findByText('O valor do plano aparece no pagamento.')).toBeInTheDocument();
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Básico mensal', 'Básico anual', 'Pro mensal', 'Pro anual']);
    expect(screen.getByLabelText('Plano').closest('form')).not.toHaveTextContent(/R\$/);
  });

  it('(projeto sync) o link antigo ?plano=individual-anual continua: é o Básico anual', async () => {
    renderizar('/comprar?plano=individual-anual');
    expect(screen.getByLabelText('Plano')).toHaveValue('basico-anual');
  });

  it('a compra concluída explica o e-mail do link e oferece o "não recebi"', () => {
    renderizar('/compra-concluida');

    expect(screen.getByText(/enviamos ao seu e-mail o link para definir a senha/)).toBeInTheDocument();
    expect(screen.queryByText(/Checkout simulado/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Não recebi o e-mail' })).toHaveAttribute('href', '/definir-senha');
  });
});
