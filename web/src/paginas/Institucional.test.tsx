import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TERMOS } from '../conteudo/institucional';
import { renderizar } from '../testes/renderizar';
import { requisicoes, tokenDoDev, tokenDoGestor, tokenValido } from '../testes/servidor';

const rolarPara = vi.fn();
const rolarAte = vi.fn<(this: Element) => void>();

beforeEach(() => {
  rolarPara.mockReset();
  rolarAte.mockReset();
  vi.stubGlobal('scrollTo', rolarPara);
  Element.prototype.scrollIntoView = function (this: Element) { rolarAte.call(this); };
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

const rodape = () => screen.getByRole('navigation', { name: 'Rodapé' });
const indice = () => screen.getByRole('navigation', { name: 'Nesta página' });

describe('Páginas institucionais (termos, item 3)', { timeout: 30_000 }, () => {
  it.each([
    ['sem login', undefined], ['o usuário', tokenDoDev()], ['o gestor', tokenDoGestor()], ['o admin', tokenValido()],
  ])('os termos e o sobre abrem: %s', (_quem, sessao) => {
    for (const [rota, titulo] of [['/termos', 'Termos de uso'], ['/sobre', 'Sobre nós']]) {
      const { unmount } = renderizar(rota, sessao);
      expect(screen.getByRole('heading', { level: 1, name: titulo })).toBeInTheDocument();
      if (sessao) expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument();
      else expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
      unmount();
    }
    // São só texto: nenhuma delas chama a API.
    expect(requisicoes).toEqual([]);
  });

  it('os termos: a data da versão, o índice com as nove seções e os títulos em ordem', () => {
    const { container } = renderizar('/termos');

    expect(screen.getByText(`As regras para usar o dev.kit e o site, em linguagem direta. Versão de ${TERMOS.versao}.`)).toBeInTheDocument();
    const links = within(indice()).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual([...container.querySelectorAll('h2')].map((h) => h.textContent));
    for (const link of links) expect(container.querySelector(`h2${link.getAttribute('href')!.replace('/termos', '')}`)).toHaveTextContent(link.textContent!);
    expect([...container.querySelectorAll('h1, h2, h3')].map((h) => h.tagName)).toEqual(['H1', ...links.map(() => 'H2')]);
    expect(links[0]).toHaveAttribute('aria-current', 'location');
  });

  it('/termos#privacidade chega na seção Privacidade, com o foco nela e o índice marcado', () => {
    renderizar('/termos#privacidade');

    const privacidade = screen.getByRole('heading', { name: '6. Privacidade' });
    expect(rolarAte.mock.contexts).toEqual([privacidade]);
    expect(privacidade).toHaveFocus();
    expect(within(indice()).getByRole('link', { name: '6. Privacidade' })).toHaveAttribute('aria-current', 'location');
    expect(rolarPara).not.toHaveBeenCalled();
  });

  it('o índice leva à seção pelo teclado, e escolher a mesma de novo volta a ela', async () => {
    renderizar('/termos');
    const link = within(indice()).getByRole('link', { name: '3. Planos e pagamento' });
    link.focus();
    await userEvent.keyboard('{Enter}');

    expect(screen.getByRole('heading', { name: '3. Planos e pagamento' })).toHaveFocus();
    expect(link).toHaveAttribute('aria-current', 'location');
    await userEvent.click(link);
    expect(rolarAte).toHaveBeenCalledTimes(2);
  });

  it('ao rolar, o índice marca a seção que está sendo lida; no fim, a última', () => {
    const { container } = renderizar('/termos');
    const titulos = [...container.querySelectorAll('h2')];
    const rolar = (y: number) => act(() => {
      vi.stubGlobal('scrollY', y);
      titulos.forEach((h, i) => { h.getBoundingClientRect = () => ({ top: 300 + i * 200 - y }) as DOMRect; });
      fireEvent.scroll(window);
    });
    vi.stubGlobal('innerHeight', 700);
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 2200 });
    const marcada = () => within(indice()).getAllByRole('link').filter((l) => l.hasAttribute('aria-current')).map((l) => l.textContent);

    rolar(0);
    expect(marcada()).toEqual(['1. O serviço']);
    rolar(600);
    expect(marcada()).toEqual(['3. Planos e pagamento']);
    rolar(1500);
    expect(marcada()).toEqual(['9. Contato']);
    Reflect.deleteProperty(document.documentElement, 'scrollHeight');
  });

  it('o sobre: a pessoa, a experiência, os números, os argumentos e as duas formas de falar', () => {
    const { container } = renderizar('/sobre');

    expect(within(screen.getByRole('region', { name: 'Paulo Rogério Oliveira da Silva' })).getByText('Criador e desenvolvedor do dev.kit')).toBeInTheDocument();
    const experiencia = screen.getByRole('region', { name: 'Experiência' });
    expect(experiencia).toHaveTextContent('Senior Software Architect · Senior Sistemas');
    expect(experiencia).toHaveTextContent(/Mais de 12 anos em software/);
    const confianca = screen.getByRole('region', { name: 'Por que confiar no dev.kit' });
    expect(within(confianca).getAllByRole('listitem').map((i) => i.textContent)).toEqual([
      '8 versões publicadas desde outubro de 2026', '+11 mil testes automatizados no app e na API', '+1.800 commits no app desde junho de 2026',
      'Feito com o próprio dev.kit. Os projetos do produto são planejados, implementados e avaliados nele.',
      'A decisão é sua. Você aprova o plano e faz o merge.', 'Seu código continua seu. Ele fica na sua máquina e nos seus repositórios.',
    ]);
    const contato = screen.getByRole('region', { name: 'Fale com quem desenvolve' });
    expect(within(contato).getByRole('link', { name: 'Enviar um relato' })).toHaveAttribute('href', '/conta?aba=relatos');
    expect(within(contato).getByRole('link', { name: 'Fale com a gente' })).toHaveAttribute('href', '/#contato');
    expect([...container.querySelectorAll('h1, h2, h3')].map((h) => h.tagName)).toEqual(['H1', 'H2', 'H2', 'H2', 'H2', 'H2']);
  });

  it('o LinkedIn abre em nova aba, no endereço informado, e avisa isso', () => {
    renderizar('/sobre');
    const link = screen.getByRole('link', { name: 'Ver perfil no LinkedIn (abre em nova aba)' });
    expect(link).toHaveAttribute('href', 'https://www.linkedin.com/in/paulo-rogério-oliveira-da-silva-109409355');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('os links do rodapé funcionam nas páginas novas e na landing, e a página nova abre no começo', async () => {
    renderizar('/');
    const abrir = (nome: string) => userEvent.click(within(rodape()).getByRole('link', { name: nome }));

    await abrir('Sobre nós');
    expect(screen.getByRole('heading', { level: 1, name: 'Sobre nós' })).toHaveFocus();
    expect(rolarPara).toHaveBeenLastCalledWith({ top: 0, behavior: 'instant' });
    expect(within(rodape()).getAllByRole('link').map((l) => l.textContent)).toEqual(['Início', 'Novidades', 'Sobre nós', 'Termos de uso']);
    expect(screen.getByRole('contentinfo')).toHaveTextContent('dev.kit · desenvolvido por Paulo Rogério');
    await abrir('Termos de uso');
    expect(screen.getByRole('heading', { level: 1, name: 'Termos de uso' })).toHaveFocus();
    await abrir('Início');
    expect(screen.getByRole('heading', { level: 1, name: /Autonomia de agente/ })).toHaveFocus();
    // Já na landing, o Início do rodapé volta ao começo dela.
    const antes = rolarPara.mock.calls.length;
    await abrir('Início');
    expect(rolarPara).toHaveBeenCalledTimes(antes + 1);
    expect(screen.getByRole('heading', { level: 1, name: /Autonomia de agente/ })).toHaveFocus();
  });

  it('o Fale com a gente dos termos e do sobre chega ao formulário da landing', async () => {
    for (const rota of ['/termos', '/sobre']) {
      const { container, unmount } = renderizar(rota);
      await userEvent.click(screen.getByRole('link', { name: 'Fale com a gente' }));
      expect(screen.getByRole('form', { name: 'Pedido de demonstração' })).toBeInTheDocument();
      expect(rolarAte.mock.contexts.at(-1)).toBe(container.querySelector('#contato'));
      unmount();
    }
  });
});
