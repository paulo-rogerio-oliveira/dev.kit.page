import { render as renderizarNaTela, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { BaixarDevKit, useDownloadDoDevKit, useUltimaVersao } from './BaixarDevKit';
import { SessaoProvider } from '../sessao';
import { API, servidor, versao } from '../testes/servidor';

/** A página que consulta a última versão UMA vez e reparte o estado com o download (como a Landing faz). */
function Pagina() {
  const estado = useUltimaVersao();
  const download = useDownloadDoDevKit();
  return <>{download.dialogo}<BaixarDevKit estado={estado} texto="Testar grátis" download={download} /></>;
}

/** O download com login (new-direction, item 8) lê a sessão e navega: a página roda dentro da sessão e do roteador. */
const render = (pagina: ReactElement) => renderizarNaTela(<MemoryRouter><SessaoProvider>{pagina}</SessaoProvider></MemoryRouter>);

/** O download do dev.kit com a versão maior.menor (projeto versoes-e-novidades, item 2). */
describe('BaixarDevKit — versão completa', () => {
  const grupo = () => screen.getByRole('group', { name: 'Download do dev.kit: Testar grátis' });

  it('mostra a versão completa (9.1) na nota, e não o inteiro', async () => {
    servidor.use(http.get(`${API}/api/versoes/ultima`, () =>
      HttpResponse.json({ ...versao, versao: 9, tag: 'v9.1', versaoCompleta: '9.1', urlDownload: '/api/versoes/9.1/download' })));

    render(<Pagina />);

    expect(await screen.findByRole('button', { name: 'Testar grátis' })).toBeInTheDocument();
    expect(grupo()).toHaveTextContent('versão 9.1 · 09/10/2026 · 50,0 MB');
    expect(grupo()).not.toHaveTextContent('versão 9 ·');
  });

  it('com a versão sem menor, mostra o inteiro como sempre', async () => {
    render(<Pagina />);

    await screen.findByRole('button', { name: 'Testar grátis' });
    expect(grupo()).toHaveTextContent('versão 136 ·');
  });

  it('com uma API anterior ao maior.menor (sem versaoCompleta), cai no inteiro', async () => {
    const antiga: Partial<typeof versao> = { ...versao };
    delete antiga.versaoCompleta;
    servidor.use(http.get(`${API}/api/versoes/ultima`, () => HttpResponse.json(antiga)));

    render(<Pagina />);

    await screen.findByRole('button', { name: 'Testar grátis' });
    expect(grupo()).toHaveTextContent('versão 136 ·');
  });
});
