import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { entregues } from '../testes/navegador';
import { renderizar } from '../testes/renderizar';
import { API, escritas, recusa, servidor, tokenDoDevBasico } from '../testes/servidor';

const caminhos = () => escritas.map((e) => e.caminho);

describe('O download pelo link do e-mail (/baixar, assinaturas-e-leads, item 6)', () => {
  it('abrir só confere o link: mostra a versão e a validade, e o download começa pelo botão', async () => {
    renderizar('/baixar?token=bom');

    expect(await screen.findByRole('heading', { level: 1, name: 'O seu download está pronto' })).toBeInTheDocument();
    expect(await screen.findByText('dev.kit versão 136')).toBeInTheDocument();
    expect(screen.getByText('Windows · o link vale até 24/12/2026 às 00:36')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Definir a senha' })).toHaveAttribute('href', '/definir-senha');
    expect(caminhos()).toEqual(['/api/versoes/link/abrir']);
    expect(entregues.arquivos).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Baixar o dev.kit' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Download concluído: devkit-136.zip.');
    expect(entregues.arquivos.map((a) => a.nome)).toEqual(['devkit-136.zip']);
    // O token vai no corpo, nunca no endereço da API.
    expect(escritas.at(-1)).toEqual({ metodo: 'POST', caminho: '/api/versoes/link/download', corpo: { token: 'bom' } });
  });

  it('sem a versão (503), a página ainda baixa', async () => {
    servidor.use(http.get(`${API}/api/versoes/ultima`, () => new HttpResponse(null, { status: 503 })));
    renderizar('/baixar?token=bom');
    expect(await screen.findByRole('button', { name: 'Baixar o dev.kit' })).toBeEnabled();
  });

  it.each([
    ['vencido', 'Este link venceu', 'Ele vale por 24 horas. Peça outro para o mesmo e-mail.'],
    ['esgotado', 'Este link já foi usado', 'O limite de downloads dele acabou. Peça outro para o mesmo e-mail.'],
  ])('%s: explica e pede outro para o mesmo e-mail, com a espera — sem afirmar o envio', async (token, titulo, texto) => {
    renderizar(`/baixar?token=${token}`);

    expect(await screen.findByRole('heading', { level: 1, name: titulo })).toBeInTheDocument();
    expect(screen.getByText(texto)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Baixar o dev.kit' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Enviar outro link' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Se o link for do dev.kit, outro chega em instantes ao mesmo e-mail.');
    expect(screen.getByRole('button', { name: /^Reenviar em (1:00|0:5\d)/ })).toBeDisabled();
    expect(escritas.at(-1)).toEqual({ metodo: 'POST', caminho: '/api/versoes/link/reenviar', corpo: { token } });
  });

  it.each([['adulterado', '/baixar?token=xyz'], ['sem o token', '/baixar']])('%s: o link não é válido e leva ao cadastro', async (_caso, rota) => {
    renderizar(rota);

    expect(await screen.findByRole('heading', { level: 1, name: 'Este link não é válido' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar outro link' })).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'Fazer o cadastro' }));
    expect(within(await screen.findByRole('dialog', { name: 'Baixar o dev.kit' })).getByRole('tab', { name: 'Criar cadastro' })).toHaveAttribute('aria-selected', 'true');
  });

  it('o link que acaba com a página aberta vira o estado dele no clique', async () => {
    renderizar('/baixar?token=bom');
    const botao = await screen.findByRole('button', { name: 'Baixar o dev.kit' });
    servidor.use(http.post(`${API}/api/versoes/link/download`, () => recusa(410, 'link-esgotado', 'Acabou.')));

    await userEvent.click(botao);

    expect(await screen.findByRole('heading', { level: 1, name: 'Este link já foi usado' })).toBeInTheDocument();
    expect(entregues.arquivos).toEqual([]);
  });

  it('o pacote indisponível (503) no clique: diz o motivo e mantém o botão', async () => {
    renderizar('/baixar?token=bom');
    const botao = await screen.findByRole('button', { name: 'Baixar o dev.kit' });
    servidor.use(http.post(`${API}/api/versoes/link/download`, () => HttpResponse.json({ detail: 'Download indisponível.' }, { status: 503 })));

    await userEvent.click(botao);

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível baixar o dev.kit: Download indisponível.');
    expect(botao).toBeEnabled();
  });

  it('a falha de rede ao abrir oferece tentar de novo', async () => {
    servidor.use(http.post(`${API}/api/versoes/link/abrir`, () => HttpResponse.error(), { once: true }));
    renderizar('/baixar?token=bom');

    await userEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'O seu download está pronto' })).toBeInTheDocument();
  });

  it('a conta de teste logada abre o link do mesmo jeito', async () => {
    renderizar('/baixar?token=bom', tokenDoDevBasico());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Baixar o dev.kit' })).toBeEnabled());
  });
});
