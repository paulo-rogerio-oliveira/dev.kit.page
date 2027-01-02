import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { Novidade } from '../api/tipos';
import { comOCampoDaTela, porVersao } from '../novidades';
import { renderizar } from '../testes/renderizar';
import { API, escritas, novidadesDoAdmin, servidor, tokenDoDev, tokenDoGestor, tokenValido } from '../testes/servidor';

const ROTA = '/novidades/gerenciar';
const lista = () => within(screen.getByRole('region', { name: 'Versões' }));
const linhas = () => lista().getAllByRole('row').slice(1);
const formulario = (nome: string) => within(screen.getByRole('form', { name: nome }));
const abrir = async (nome: string) => userEvent.click(await screen.findByRole('button', { name: `Abrir a versão ${nome}` }));

describe('Admin > Novidades (termos, item 4)', { timeout: 30_000 }, () => {
  it('fica no menu Administração e lista as versões com a situação, o site e o cadastro da primeira ao lado', async () => {
    renderizar(ROTA, tokenValido());
    await screen.findByRole('button', { name: 'Abrir a versão 9, Mais perto de quem usa' });

    expect(within(screen.getByRole('group', { name: 'Administração' })).getByRole('link', { name: 'Novidades' })).toHaveAttribute('aria-current', 'page');
    expect(linhas().map((l) => within(l).getAllByRole('cell').slice(0, 4).map((c) => c.textContent))).toEqual([
      ['9', 'Mais perto de quem usa3 itens', 'Vai sair', 'Rascunho'],
      ['8', 'Projetos em mais de uma máquina2 itens', 'Em produção', 'Visível'],
      ['7', 'Finalização única1 item', 'Já saiu', 'Visível'],
    ]);
    expect(linhas()[0]).toHaveClass('linha-selecionada');
    const f = formulario('Versão 9');
    expect(f.getByLabelText('Título')).toHaveValue('Mais perto de quem usa');
    expect(f.getByLabelText('Previsão (opcional)')).toHaveValue('janeiro de 2027');
    expect(f.getByText('A situação muda sozinha para Em produção quando a versão 9 for publicada.')).toBeInTheDocument();
    expect(f.getByLabelText('Tipo do item 3')).toHaveValue('correcao');
    expect(f.getByLabelText('Mostrar no site')).not.toBeChecked();
    expect(screen.getByRole('link', { name: 'Ver no site' })).toHaveAttribute('href', '/novidades');
  });

  it('altera e mostra no site com a revisão lida; a versão que saiu não troca de número', async () => {
    renderizar(ROTA, tokenValido());
    await screen.findByRole('button', { name: /^Abrir a versão 9,/ });
    const f = formulario('Versão 9');
    await userEvent.click(f.getByRole('button', { name: 'Tirar o item 2' }));
    await userEvent.click(f.getByLabelText('Mostrar no site'));
    await userEvent.click(f.getByRole('button', { name: 'Gravar' }));

    expect(await screen.findByText('Versão 9 gravada: aparece no site.')).toBeInTheDocument();
    expect(escritas.at(-1)).toEqual({ metodo: 'PUT', caminho: '/api/admin/novidades/9', corpo: {
      versao: '9', titulo: 'Mais perto de quem usa', previsao: 'janeiro de 2027', noSite: true, revisao: 3,
      itens: [{ tipo: 'novo', texto: 'Relatos na sua conta.' }, { tipo: 'correcao', texto: 'A digitação não trava mais.' }] } });
    expect(within(linhas()[0]).getByText('Visível')).toBeInTheDocument();

    await abrir('8, Projetos em mais de uma máquina');
    expect(formulario('Versão 8').getByLabelText('Versão')).toHaveAttribute('readonly');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Versão 8' })).toHaveFocus());
  });

  it('cria a versão nova com os itens, na ordem do número', async () => {
    renderizar(ROTA, tokenValido());
    await screen.findByRole('button', { name: /^Abrir a versão 9,/ });
    await userEvent.click(screen.getByRole('button', { name: '+ Nova versão' }));
    const f = formulario('Nova versão');
    await userEvent.type(f.getByLabelText('Versão'), '7.10');
    await userEvent.type(f.getByLabelText('Título'), 'Ajustes');
    await userEvent.type(f.getByLabelText('Texto do item 1'), 'Primeiro');
    await userEvent.click(f.getByRole('button', { name: '+ Item' }));
    expect(f.getByLabelText('Texto do item 2')).toHaveFocus();
    await userEvent.type(f.getByLabelText('Texto do item 2'), 'Segundo');
    await userEvent.selectOptions(f.getByLabelText('Tipo do item 2'), 'Correção');
    await userEvent.click(f.getByRole('button', { name: 'Gravar' }));

    expect(await screen.findByText('Versão 7.10 gravada: é um rascunho, fora do site.')).toBeInTheDocument();
    expect(escritas.at(-1)).toEqual({ metodo: 'POST', caminho: '/api/admin/novidades', corpo: {
      versao: '7.10', titulo: 'Ajustes', previsao: '', noSite: false, itens: [{ tipo: 'novo', texto: 'Primeiro' }, { tipo: 'correcao', texto: 'Segundo' }] } });
    expect(linhas().map((l) => within(l).getAllByRole('cell')[0].textContent)).toEqual(['9', '8', '7.10', '7']);
  });

  it('excluir pede confirmação; cancelar não apaga', async () => {
    renderizar(ROTA, tokenValido());
    await abrir('7, Finalização única');
    await userEvent.click(screen.getByRole('button', { name: 'Excluir versão' }));
    let dialogo = within(await screen.findByRole('dialog', { name: 'Excluir a versão 7?' }));
    expect(dialogo.getByText(/sai do site e do cadastro/)).toBeInTheDocument();
    await userEvent.click(dialogo.getByRole('button', { name: 'Cancelar' }));
    expect(escritas.filter((e) => e.metodo === 'DELETE')).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Excluir versão' }));
    dialogo = within(await screen.findByRole('dialog', { name: 'Excluir a versão 7?' }));
    await userEvent.click(dialogo.getByRole('button', { name: 'Excluir versão' }));
    const aviso = await screen.findByText('Versão 7 excluída.');
    await waitFor(() => expect(aviso).toHaveFocus());
    expect(escritas.at(-1)?.caminho).toBe('/api/admin/novidades/7?revisao=1');
    expect(linhas()).toHaveLength(2);
  });

  it('excluir a versão que outra pessoa alterou avisa e só apaga com a revisão nova', async () => {
    const pedidas: string[] = [];
    servidor.use(http.delete(`${API}/api/admin/novidades/9`, ({ request }) => {
      const revisao = new URL(request.url).searchParams.get('revisao')!;
      pedidas.push(revisao);
      return revisao === '4' ? HttpResponse.json(novidadesDoAdmin()[0])
        : HttpResponse.json({ detail: 'Mudou.', atual: { ...novidadesDoAdmin()[0], revisao: 4, alteradaPor: 'outra' } }, { status: 409 });
    }));
    renderizar(ROTA, tokenValido());
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir versão' }));
    const dialogo = within(await screen.findByRole('dialog'));
    await userEvent.click(dialogo.getByRole('button', { name: 'Excluir versão' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent('outra alterou esta versão agora.');
    await userEvent.click(dialogo.getByRole('button', { name: 'Excluir versão' }));
    expect(await screen.findByText('Versão 9 excluída.')).toBeInTheDocument();
    expect(pedidas).toEqual(['3', '4']);
  });

  it('duas edições ao mesmo tempo: mostra as duas e grava a escolhida sobre a revisão nova', async () => {
    const atual: Novidade = { ...novidadesDoAdmin()[0], titulo: 'O título da outra pessoa', revisao: 4 };
    const enviadas: { titulo: string; revisao: number }[] = [];
    servidor.use(http.put(`${API}/api/admin/novidades/9`, async ({ request }) => {
      const corpo = (await request.json()) as { titulo: string; revisao: number };
      enviadas.push(corpo);
      return corpo.revisao === 4 ? HttpResponse.json({ ...atual, titulo: corpo.titulo, revisao: 5 }) : HttpResponse.json({ detail: 'Mudou.', atual }, { status: 409 });
    }));
    renderizar(ROTA, tokenValido());
    await screen.findByRole('button', { name: /^Abrir a versão 9,/ });
    const titulo = formulario('Versão 9').getByLabelText('Título');
    await userEvent.clear(titulo);
    await userEvent.type(titulo, 'O meu título');
    await userEvent.click(screen.getByRole('button', { name: 'Gravar' }));

    expect(await screen.findByText('A versão 9 mudou em outra sessão')).toBeInTheDocument();
    expect(screen.getByText('O título da outra pessoa')).toBeInTheDocument();
    expect(screen.getByText('O meu título')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /minha/i }));
    expect(await screen.findByText('Versão 9 gravada: é um rascunho, fora do site.')).toBeInTheDocument();
    expect(enviadas.map((e) => [e.titulo, e.revisao])).toEqual([['O meu título', 3], ['O meu título', 4]]);
  });

  it('a versão repetida e a recusa da API aparecem no formulário, sem perder o que foi escrito', async () => {
    servidor.use(http.post(`${API}/api/admin/novidades`, async ({ request }) => ((await request.json()) as { versao: string }).versao === '8'
      ? HttpResponse.json({ detail: 'A versão 8 já tem novidade.', atual: novidadesDoAdmin()[1] }, { status: 409 })
      : HttpResponse.json({ detail: 'itens[1]: escreva o que muda.' }, { status: 400 })));
    renderizar(ROTA, tokenValido());
    await screen.findByRole('button', { name: /^Abrir a versão 9,/ });
    await userEvent.click(screen.getByRole('button', { name: '+ Nova versão' }));
    const versao = formulario('Nova versão').getByLabelText('Versão');
    await userEvent.type(versao, '8');
    await userEvent.click(screen.getByRole('button', { name: 'Gravar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A versão 8 já tem novidade.');
    await userEvent.type(versao, '.1');
    await userEvent.click(screen.getByRole('button', { name: 'Gravar' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Item 1: escreva o que muda.'));
    expect(versao).toHaveValue('8.1');
  });

  it('trocar de versão com alteração não gravada pergunta antes', async () => {
    renderizar(ROTA, tokenValido());
    await screen.findByRole('button', { name: /^Abrir a versão 9,/ });
    await userEvent.type(formulario('Versão 9').getByLabelText('Título'), '!');
    await abrir('8, Projetos em mais de uma máquina');
    expect(await screen.findByRole('dialog')).toHaveTextContent('ainda não foram gravadas');
    expect(screen.getByRole('form', { name: 'Versão 9', hidden: true })).toBeInTheDocument();
  });

  it('sem versões convida a escrever a primeira; com a API fora, mostra a falha e tenta de novo', async () => {
    let vezes = 0;
    servidor.use(http.get(`${API}/api/admin/novidades`, () => (++vezes === 1
      ? HttpResponse.json({ detail: 'As novidades ainda não estão disponíveis neste ambiente.' }, { status: 503 }) : HttpResponse.json([]))));
    renderizar(ROTA, tokenValido());
    expect(await screen.findByRole('alert')).toHaveTextContent('ainda não estão disponíveis');
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText(/Nenhuma versão ainda/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '+ Nova versão' }));
    expect(screen.getByRole('form', { name: 'Nova versão' })).toBeInTheDocument();
  });

  it.each([['usuário', tokenDoDev()], ['gestor', tokenDoGestor()]])('NEGATIVO: o %s não abre a rota, e as Novidades do menu dele são a página do site', async (_, sessao) => {
    let pedidas = 0;
    servidor.use(http.get(`${API}/api/admin/novidades`, () => { pedidas += 1; return HttpResponse.json([]); }));
    renderizar(ROTA, sessao);
    await screen.findByRole('navigation', { name: 'Navegação principal' });
    expect(screen.queryByRole('heading', { name: 'Novidades' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Novidades' })).toHaveAttribute('href', '/novidades');
    expect(pedidas).toBe(0);
  });

  it('ordena a versão como número e dá à recusa o nome do campo na tela', () => {
    expect(['9', '9.10', '10', '9.9', '9.1'].map((versao) => ({ versao })).sort(porVersao).map((n) => n.versao)).toEqual(['10', '9.10', '9.9', '9.1', '9']);
    expect(comOCampoDaTela('titulo: escreva o título.')).toBe('Título: escreva o título.');
    expect(comOCampoDaTela('Sem conexão.')).toBe('Sem conexão.');
  });
});
