import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { BaixarDevKit } from './BaixarDevKit';
import { API, servidor, versao } from '../testes/servidor';

/** O "Baixar o dev.kit" com a versão maior.menor (projeto versoes-e-novidades, item 2). */
describe('BaixarDevKit — versão completa', () => {
  const grupo = () => screen.getByRole('group', { name: 'Download do dev.kit' });

  it('mostra a versão completa (9.1) no link e na nota, e não o inteiro', async () => {
    servidor.use(http.get(`${API}/api/versoes/ultima`, () =>
      HttpResponse.json({ ...versao, versao: 9, tag: 'v9.1', versaoCompleta: '9.1', urlDownload: '/api/versoes/9.1/download' })));

    render(<BaixarDevKit />);

    expect(await screen.findByRole('link', { name: 'Baixar o dev.kit versão 9.1' })).toBeInTheDocument();
    expect(grupo()).toHaveTextContent('versão 9.1 · 09/10/2026 · 50,0 MB');
  });

  it('com a versão sem menor, mostra o inteiro como sempre', async () => {
    render(<BaixarDevKit />);

    expect(await screen.findByRole('link', { name: 'Baixar o dev.kit versão 136' })).toBeInTheDocument();
    expect(grupo()).toHaveTextContent('versão 136 ·');
  });

  it('com uma API anterior ao maior.menor (sem versaoCompleta), cai no inteiro', async () => {
    const antiga: Partial<typeof versao> = { ...versao };
    delete antiga.versaoCompleta;
    servidor.use(http.get(`${API}/api/versoes/ultima`, () => HttpResponse.json(antiga)));

    render(<BaixarDevKit />);

    expect(await screen.findByRole('link', { name: 'Baixar o dev.kit versão 136' })).toBeInTheDocument();
  });
});
