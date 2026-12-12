import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ItemEditavel } from '../../api/tipos';
import { renderizar } from '../../testes/renderizar';
import {
  API, catalogoBasico, catalogoUau, escritas, fluxoDeExemplo, itensDoCatalogo, relatorioDePublicacao, requisicoes, servidor, tokenValido,
} from '../../testes/servidor';

/** Os testes que digitam o formulário inteiro: o userEvent digita tecla a tecla, e o editor remonta a cada uma. */
const DIGITACAO_LONGA = 20_000;

/** Abre o detalhe do catálogo Equipe UAU na aba Catálogos. */
async function abrirUau() {
  renderizar('/catalogo?aba=catalogos', tokenValido());
  await userEvent.click(await screen.findByRole('button', { name: 'Abrir Equipe UAU' }));
  return screen.findByRole('region', { name: 'Itens' });
}

describe('Aba Catálogos do admin (US #461)', () => {
  it('lista os catálogos — o básico primeiro — com a versão, as pendências e as empresas', async () => {
    renderizar('/catalogo?aba=catalogos', tokenValido());

    const lista = await screen.findByRole('region', { name: 'Catálogos cadastrados' });
    const linhas = within(lista).getAllByRole('row').slice(1);
    expect(linhas[0]).toHaveTextContent(/Catálogo básico.*basico · básico.*2.*Todas/);
    expect(linhas[1]).toHaveTextContent(/Equipe UAU.*equipe-uau.*—.*2 a publicar.*Empresa A/);
    expect(screen.getByRole('tab', { name: 'Catálogos' })).toHaveAttribute('aria-selected', 'true');
  });

  it('cria o catálogo pelo painel lateral e abre o detalhe dele', async () => {
    renderizar('/catalogo?aba=catalogos', tokenValido());
    const formulario = await screen.findByRole('form', { name: 'Novo catálogo' });

    await userEvent.type(within(formulario).getByLabelText('Slug'), 'Equipe-Nova');
    await userEvent.type(within(formulario).getByLabelText('Nome'), 'Equipe Nova');
    await userEvent.type(within(formulario).getByLabelText('Descrição'), 'O catálogo novo.');
    await userEvent.click(within(formulario).getByRole('button', { name: 'Criar catálogo' }));

    await waitFor(() => expect(escritas).toEqual([
      { metodo: 'POST', caminho: '/api/catalogos', corpo: { slug: 'equipe-nova', nome: 'Equipe Nova', descricao: 'O catálogo novo.' } },
    ]));
  });

  it('recusa o slug inválido antes da API, e mostra o detail do 409 da API', async () => {
    servidor.use(http.post(`${API}/api/catalogos`, () => HttpResponse.json({ title: 'Conflito', detail: 'Já existe um catálogo com o slug "equipe-uau".' }, { status: 409 })));
    renderizar('/catalogo?aba=catalogos', tokenValido());
    const formulario = await screen.findByRole('form', { name: 'Novo catálogo' });
    await userEvent.type(within(formulario).getByLabelText('Nome'), 'X');

    await userEvent.type(within(formulario).getByLabelText('Slug'), 'a');
    await userEvent.click(within(formulario).getByRole('button', { name: 'Criar catálogo' }));
    expect(await within(formulario).findByRole('alert')).toHaveTextContent('de 2 a 40 caracteres');
    expect(escritas).toEqual([]);

    await userEvent.clear(within(formulario).getByLabelText('Slug'));
    await userEvent.type(within(formulario).getByLabelText('Slug'), 'equipe-uau');
    await userEvent.click(within(formulario).getByRole('button', { name: 'Criar catálogo' }));
    await waitFor(() => expect(within(formulario).getByRole('alert')).toHaveTextContent('Já existe um catálogo com o slug "equipe-uau".'));
  });

  it('o detalhe do básico vale para todas as empresas e, vazio, oferece a importação do GitHub', async () => {
    renderizar('/catalogo?aba=catalogos&catalogo=basico', tokenValido());

    expect(await screen.findByText(/Vale para todas as empresas/)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Relacionar empresa' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument();

    await userEvent.click(await screen.findByRole('button', { name: 'Importar do GitHub' }));

    expect(await screen.findByText('Catálogo básico importado da catalogo-v2: 58 itens.')).toBeInTheDocument();
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/catalogos/basico/importar', corpo: null }]);
  });

  it('relaciona uma empresa e mostra a colisão que a API recusa (409)', async () => {
    await abrirUau();
    const empresas = screen.getByRole('region', { name: 'Empresas' });
    expect(within(empresas).getByText('Empresa A')).toBeInTheDocument();
    // A Empresa A já está relacionada: só a B sobra no seletor.
    await within(empresas).findByRole('option', { name: 'Empresa B' });
    expect(within(empresas).queryByRole('option', { name: 'Empresa A' })).not.toBeInTheDocument();

    servidor.use(http.post(`${API}/api/catalogos/:slug/empresas`, () => HttpResponse.json(
      { title: 'Colisão', detail: 'A Empresa B já recebe skill:compilar-uau pelo catálogo Equipe Outra.' }, { status: 409 })));
    await userEvent.selectOptions(within(empresas).getByLabelText('Empresa a relacionar'), '5');
    await userEvent.click(within(empresas).getByRole('button', { name: 'Relacionar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('A Empresa B já recebe skill:compilar-uau pelo catálogo Equipe Outra.');
  });

  it('desrelaciona a empresa com confirmação', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await abrirUau();

    await userEvent.click(screen.getByRole('button', { name: 'Desrelacionar Empresa A' }));

    await waitFor(() => expect(escritas).toEqual([{ metodo: 'DELETE', caminho: '/api/catalogos/equipe-uau/empresas/4', corpo: null }]));
    confirmar.mockRestore();
  });

  it('lista os itens com o tipo, a categoria e a situação, e filtra pelos chips', async () => {
    const itens = await abrirUau();

    const linhas = await waitFor(() => {
      const r = within(itens).getAllByRole('row').slice(1);
      expect(r).toHaveLength(2);
      return r;
    });
    expect(linhas[0]).toHaveTextContent(/Skill.*compilar-uau.*UAU.*—.*Novo/);
    expect(within(itens).getByText('2 pendente(s)')).toBeInTheDocument();

    await userEvent.click(within(itens).getByRole('button', { name: 'Fluxos 1' }));
    expect(within(itens).getAllByRole('row')).toHaveLength(2);
    expect(within(itens).getByText('entrega-uau')).toBeInTheDocument();
  });

  it('cria a skill pelo formulário e manda o JSON do dev.kit, na ordem dos campos', { timeout: DIGITACAO_LONGA }, async () => {
    await abrirUau();

    await userEvent.click(screen.getByRole('button', { name: 'Nova skill' }));
    const editor = screen.getByRole('form', { name: 'Nova skill' });
    await userEvent.type(within(editor).getByLabelText('Nome'), 'testar-uau');
    await userEvent.type(within(editor).getByLabelText('Descrição'), 'Roda os testes do UAU');
    await userEvent.type(within(editor).getByLabelText('Categoria'), 'UAU');
    await userEvent.type(within(editor).getByLabelText('Conteúdo'), '# Testar');
    await userEvent.type(within(editor).getByLabelText('Argumentos (um por linha)'), 'filtro');
    await userEvent.click(within(editor).getByLabelText('Somente comando (executada pelo dev.kit)'));
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(escritas).toHaveLength(1));
    const { caminho, corpo } = escritas[0] as { caminho: string; corpo: { tipo: string; conteudo: string; categoria: string } };
    expect(caminho).toBe('/api/catalogos/equipe-uau/itens');
    expect(corpo.tipo).toBe('skill');
    expect(corpo.categoria).toBe('UAU');
    expect(corpo.conteudo).toBe(JSON.stringify({
      name: 'testar-uau', description: 'Roda os testes do UAU', content: '# Testar', arguments: ['filtro'], repositories: [],
      isCommand: true, isBackground: false, isPinned: false,
    }, null, 2));
    expect(await screen.findByText(/Skill testar-uau criado como rascunho/)).toBeInTheDocument();
  });

  it('não manda a skill sem nome nem conteúdo: mostra os erros do app', async () => {
    await abrirUau();

    await userEvent.click(screen.getByRole('button', { name: 'Nova skill' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    expect(screen.getByRole('alert')).toHaveTextContent('A skill está sem nome (campo "name").');
    expect(escritas).toEqual([]);
  });

  it('edita a skill: o formulário vem do conteúdo guardado e volta pelo PUT', { timeout: DIGITACAO_LONGA }, async () => {
    await abrirUau();

    await userEvent.click(await screen.findByRole('button', { name: 'Editar compilar-uau' }));
    const editor = await screen.findByRole('form', { name: 'Editar skill compilar-uau' });
    expect(within(editor).getByLabelText('Nome')).toHaveValue('compilar-uau');
    expect(within(editor).getByLabelText('Conteúdo')).toHaveValue('# Compilar\nRode o build do UAU.');
    expect(within(editor).getByLabelText('Argumentos (um por linha)')).toHaveValue('branch');
    expect(within(editor).getByLabelText('Somente comando (executada pelo dev.kit)')).toBeChecked();
    expect(within(editor).getByLabelText('Usar para compilação dos repositórios')).not.toBeChecked();

    await userEvent.type(within(editor).getByLabelText('Descrição'), ' (release)');
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(escritas.map((e) => e.caminho)).toEqual(['/api/catalogos/equipe-uau/itens/21']));
    const salvo = JSON.parse((escritas[0].corpo as { conteudo: string }).conteudo) as Record<string, unknown>;
    expect(salvo.description).toBe('Compila o UAU (release)');
    // (US #878) A skill guardada sem a marcação volta sem ela: a edição não declara nada, e a API preserva a do item.
    expect(salvo).not.toHaveProperty('isCompilation');
  });

  it('o editor do fluxo confere o JSON e mostra a prévia dos passos', async () => {
    await abrirUau();

    await userEvent.click(screen.getByRole('button', { name: 'Novo fluxo' }));
    const editor = screen.getByRole('form', { name: 'Novo fluxo' });
    expect(within(editor).getByText(/devcli fluxos --exportar/)).toBeInTheDocument();
    const json = within(editor).getByLabelText('JSON do fluxo');

    fireEvent.change(json, { target: { value: '{ "formato": "outro" }' } });
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));
    expect(within(editor).getByRole('alert')).toHaveTextContent('o campo "formato" tem de ser "devkit-fluxo"');
    expect(escritas).toEqual([]);

    fireEvent.change(json, { target: { value: JSON.stringify(fluxoDeExemplo, null, 2) } });
    const previa = within(editor).getByRole('list', { name: 'Prévia dos passos' });
    expect(within(previa).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['task → Task', 'e1 → Step → compilar-uau']);

    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));
    await waitFor(() => expect(escritas).toHaveLength(1));
    expect(escritas[0].corpo).toEqual({ tipo: 'fluxo', conteudo: JSON.stringify(fluxoDeExemplo, null, 2) });
  });

  it('o 409 da API ao salvar (nome do básico) aparece no editor', { timeout: DIGITACAO_LONGA }, async () => {
    servidor.use(http.post(`${API}/api/catalogos/:slug/itens`, () => HttpResponse.json(
      { title: 'Colisão', detail: 'Já existe a skill "commitar-e-enviar" no catálogo básico.' }, { status: 409 })));
    await abrirUau();

    await userEvent.click(screen.getByRole('button', { name: 'Nova skill' }));
    const editor = screen.getByRole('form', { name: 'Nova skill' });
    await userEvent.type(within(editor).getByLabelText('Nome'), 'commitar-e-enviar');
    await userEvent.type(within(editor).getByLabelText('Conteúdo'), 'x');
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    expect(await within(editor).findByRole('alert')).toHaveTextContent('Já existe a skill "commitar-e-enviar" no catálogo básico.');
  });

  it('retira o item com confirmação', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await abrirUau();

    await userEvent.click(await screen.findByRole('button', { name: 'Retirar compilar-uau' }));

    await waitFor(() => expect(escritas).toEqual([{ metodo: 'DELETE', caminho: '/api/catalogos/equipe-uau/itens/21', corpo: null }]));
    expect(confirmar.mock.calls[0][0]).toMatch(/nunca foi publicado/);
    confirmar.mockRestore();
  });

  it('Publicar mostra o relatório; o 409 lista a dependência que falta e não sai da conferência', async () => {
    servidor.use(http.post(`${API}/api/catalogos/:slug/publicar`, () => HttpResponse.json({
      ...relatorioDePublicacao, podePublicar: false,
      problemas: ['fluxo:entrega-uau usa skill:deploy-uau, que não está neste catálogo nem no básico.'],
    }, { status: 409 })));
    await abrirUau();

    await userEvent.click(screen.getByRole('button', { name: 'Publicar' }));
    const publicacao = await screen.findByRole('region', { name: 'Publicar Equipe UAU' });
    const mudancas = await within(publicacao).findByRole('list', { name: 'Mudanças' });
    expect(within(mudancas).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['+ skill:compilar-uau v1', '+ fluxo:entrega-uau v1']);
    expect(within(publicacao).getByLabelText('dev.kit mínimo')).toHaveValue(136);

    await userEvent.click(within(publicacao).getByRole('button', { name: 'Confirmar publicação' }));

    const problemas = await within(publicacao).findByRole('list', { name: 'Problemas' });
    expect(problemas).toHaveTextContent('fluxo:entrega-uau usa skill:deploy-uau, que não está neste catálogo nem no básico.');
    expect(within(publicacao).getByRole('button', { name: 'Confirmar publicação' })).toBeDisabled();
    expect(screen.getByRole('tab', { name: 'Catálogos' })).toHaveAttribute('aria-selected', 'true');
  });

  it('o dev.kit mínimo informado vai na conferência e na publicação', async () => {
    await abrirUau();
    await userEvent.click(screen.getByRole('button', { name: 'Publicar' }));
    const publicacao = await screen.findByRole('region', { name: 'Publicar Equipe UAU' });
    const minimo = await within(publicacao).findByLabelText('dev.kit mínimo');

    await userEvent.clear(minimo);
    await userEvent.type(minimo, '140');
    await userEvent.click(within(publicacao).getByRole('button', { name: 'Conferir de novo' }));

    await waitFor(() => expect(requisicoes.map((r) => r.searchParams.get('minDevKit'))).toEqual([null, '140']));
    await userEvent.click(within(publicacao).getByRole('button', { name: 'Confirmar publicação' }));
    await waitFor(() => expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/catalogos/equipe-uau/publicar', corpo: { minDevKit: 140 } }]));
  });

  it('publicado, vai para a aba Releases do catálogo, com a release nova', async () => {
    await abrirUau();

    await userEvent.click(screen.getByRole('button', { name: 'Publicar' }));
    const publicacao = await screen.findByRole('region', { name: 'Publicar Equipe UAU' });
    await within(publicacao).findByRole('list', { name: 'Mudanças' });
    await userEvent.click(within(publicacao).getByRole('button', { name: 'Confirmar publicação' }));

    expect(await screen.findByRole('article', { name: 'Release atual equipe-uau-v1' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Releases' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Catálogo')).toHaveValue('equipe-uau');
  });

  it('sem pendências, o Publicar fica desabilitado', async () => {
    servidor.use(http.get(`${API}/api/catalogos`, () => HttpResponse.json([catalogoBasico, { ...catalogoUau, pendentes: 0 }])));
    await abrirUau();

    expect(screen.getByRole('button', { name: 'Publicar' })).toBeDisabled();
    expect(screen.getByText('Nenhuma pendência: as máquinas têm o que está aqui.')).toBeInTheDocument();
  });
});

/**
 * (US #878, projeto skill-compilacao · item 4) A marcação "Usar para compilação dos repositórios" no editor da skill, como
 * a proposta skill-editor-board v2: só habilita na skill somente comando, vai no fim do JSON com as opções e os
 * repositórios, sai declarada ao desmarcar (inclusive ao tirar o somente comando) e não aparece quando não veio. O site só
 * CONFIGURA o catálogo: nenhum botão de compilar e nenhuma chamada além da gravação do item (o MSW recusa qualquer outra).
 */
describe('Marcação de compilação no editor da skill (US #878)', () => {
  /** A skill compilar-uau guardada MARCADA, com as opções e o repositório (o conteúdo canônico que a API devolve). */
  function guardarMarcada() {
    servidor.use(http.get(`${API}/api/catalogos/:slug/itens/:id`, () => HttpResponse.json({
      ...itensDoCatalogo[0],
      conteudo: JSON.stringify({
        name: 'compilar-uau', description: 'Compila o UAU', content: '"{COMPILADOR}" {ARGUMENTO} {PROJETOS}', arguments: ['Debug', 'Release'],
        repositories: ['aplicacao-exemplo'], isCommand: true, isBackground: false, isPinned: false, isCompilation: true,
      }, null, 2),
    })));
  }

  it('cria a skill de compilação: a caixa só habilita no somente comando e a marcação fecha o JSON', async () => {
    await abrirUau();
    await userEvent.click(screen.getByRole('button', { name: 'Nova skill' }));
    const editor = screen.getByRole('form', { name: 'Nova skill' });
    const compilacao = within(editor).getByLabelText('Usar para compilação dos repositórios');
    expect(compilacao).toBeDisabled();
    // (projeto visual, item 1) O "disponível somente para skills de comando" subiu para o título do bloco Uso pelo dev.kit.
    expect(compilacao).toHaveAccessibleDescription('O devcli aciona esta skill com os projetos ou soluções solicitados.');
    expect(within(editor).getByRole('group', { name: 'Uso pelo dev.kit' })).toHaveTextContent('disponível somente para skills de comando, uma marcação por skill');

    fireEvent.change(within(editor).getByLabelText('Nome'), { target: { value: 'compilar-cliente' } });
    fireEvent.change(within(editor).getByLabelText('Descrição'), { target: { value: 'Compila os projetos ou soluções solicitados.' } });
    fireEvent.change(within(editor).getByLabelText('Conteúdo'), { target: { value: '"{COMPILADOR}" {ARGUMENTO} {PROJETOS}' } });
    fireEvent.change(within(editor).getByLabelText('Argumentos (um por linha)'), { target: { value: 'Debug\nRelease' } });
    fireEvent.change(within(editor).getByLabelText('Repositórios (um por linha)'), { target: { value: 'aplicacao-exemplo' } });
    await userEvent.click(within(editor).getByLabelText('Somente comando (executada pelo dev.kit)'));
    expect(compilacao).toBeEnabled();
    expect(within(editor).queryByText(/recebe a lista de alvos/)).not.toBeInTheDocument();

    await userEvent.click(compilacao);
    expect(within(editor).getByText(/recebe a lista de alvos/)).toHaveTextContent('{PROJETOS} recebe a lista de alvos; {ARGUMENTO} mantém a opção escolhida.');
    expect(within(editor).queryByRole('button', { name: /compil/i })).not.toBeInTheDocument();
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(escritas).toHaveLength(1));
    expect(escritas[0]).toMatchObject({ metodo: 'POST', caminho: '/api/catalogos/equipe-uau/itens' });
    expect((escritas[0].corpo as { conteudo: string }).conteudo).toBe(JSON.stringify({
      name: 'compilar-cliente', description: 'Compila os projetos ou soluções solicitados.', content: '"{COMPILADOR}" {ARGUMENTO} {PROJETOS}',
      arguments: ['Debug', 'Release'], repositories: ['aplicacao-exemplo'], isCommand: true, isBackground: false, isPinned: false, isCompilation: true,
    }, null, 2));
  });

  it('a skill de instruções não marca: a caixa fica desabilitada e nada da marcação vai à API', async () => {
    await abrirUau();
    await userEvent.click(screen.getByRole('button', { name: 'Nova skill' }));
    const editor = screen.getByRole('form', { name: 'Nova skill' });
    fireEvent.change(within(editor).getByLabelText('Nome'), { target: { value: 'revisar-uau' } });
    fireEvent.change(within(editor).getByLabelText('Conteúdo'), { target: { value: '# Revisar' } });

    await userEvent.click(within(editor).getByLabelText('Usar para compilação dos repositórios'));
    expect(within(editor).getByLabelText('Usar para compilação dos repositórios')).not.toBeChecked();
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(escritas).toHaveLength(1));
    expect(JSON.parse((escritas[0].corpo as { conteudo: string }).conteudo)).not.toHaveProperty('isCompilation');
  });

  it('reabre a marcada com a caixa marcada, e editar outro campo a conserva no fim do JSON', async () => {
    guardarMarcada();
    await abrirUau();

    await userEvent.click(await screen.findByRole('button', { name: 'Editar compilar-uau' }));
    const editor = await screen.findByRole('form', { name: 'Editar skill compilar-uau' });
    expect(within(editor).getByLabelText('Usar para compilação dos repositórios')).toBeChecked();
    expect(within(editor).getByLabelText('Argumentos (um por linha)')).toHaveValue('Debug\nRelease');
    expect(within(editor).getByLabelText('Repositórios (um por linha)')).toHaveValue('aplicacao-exemplo');

    fireEvent.change(within(editor).getByLabelText('Descrição'), { target: { value: 'Compila o UAU (release)' } });
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(escritas.map((e) => e.caminho)).toEqual(['/api/catalogos/equipe-uau/itens/21']));
    const salvo = JSON.parse((escritas[0].corpo as { conteudo: string }).conteudo) as Record<string, unknown>;
    expect(salvo).toMatchObject({ description: 'Compila o UAU (release)', arguments: ['Debug', 'Release'], repositories: ['aplicacao-exemplo'], isCommand: true, isCompilation: true });
    expect(Object.keys(salvo).at(-1)).toBe('isCompilation');
  });

  it('desmarcar a caixa declara o false, e as opções e os repositórios vão iguais', async () => {
    guardarMarcada();
    await abrirUau();

    await userEvent.click(await screen.findByRole('button', { name: 'Editar compilar-uau' }));
    const editor = await screen.findByRole('form', { name: 'Editar skill compilar-uau' });
    await userEvent.click(within(editor).getByLabelText('Usar para compilação dos repositórios'));
    expect(within(editor).queryByText(/recebe a lista de alvos/)).not.toBeInTheDocument();
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(escritas).toHaveLength(1));
    expect(JSON.parse((escritas[0].corpo as { conteudo: string }).conteudo)).toMatchObject({
      arguments: ['Debug', 'Release'], repositories: ['aplicacao-exemplo'], isCommand: true, isCompilation: false,
    });
  });

  it('tirar o somente comando da marcada desabilita e desmarca: a skill comum não leva marca inválida', async () => {
    guardarMarcada();
    await abrirUau();

    await userEvent.click(await screen.findByRole('button', { name: 'Editar compilar-uau' }));
    const editor = await screen.findByRole('form', { name: 'Editar skill compilar-uau' });
    const compilacao = within(editor).getByLabelText('Usar para compilação dos repositórios');
    await userEvent.click(within(editor).getByLabelText('Somente comando (executada pelo dev.kit)'));
    expect(compilacao).toBeDisabled();
    expect(compilacao).not.toBeChecked();

    await userEvent.click(within(editor).getByLabelText('Somente comando (executada pelo dev.kit)'));
    expect(compilacao).toBeEnabled();
    expect(compilacao).not.toBeChecked();   // voltar ao comando não remarca sozinho
    await userEvent.click(within(editor).getByLabelText('Somente comando (executada pelo dev.kit)'));
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(escritas).toHaveLength(1));
    expect(JSON.parse((escritas[0].corpo as { conteudo: string }).conteudo)).toMatchObject({ isCommand: false, isCompilation: false });
  });
});

/**
 * (projeto visual, item 1, proposta skill-editor-board v9) A marcação "Usar para pacote dos repositórios", em paridade com o
 * desktop: só na skill somente comando, EXCLUSIVA com a de compilação (recusada com o porquê), a resolução no repositório
 * contra as outras skills de pacote do catálogo e a disputa no mesmo nível RECUSADA ao salvar. O site só configura o catálogo.
 */
describe('Marcação de pacote no editor da skill (projeto visual, item 1)', () => {
  const global: ItemEditavel = { ...itensDoCatalogo[0], id: 31, nome: 'empacotar-padrao', repositoriosDoPacote: [] };
  const especifica: ItemEditavel = { ...itensDoCatalogo[0], id: 32, nome: 'empacotar-exemplo', repositoriosDoPacote: ['aplicacao-exemplo'] };
  const comando = 'dotnet publish "{REPO_PACOTE}\\src\\App\\App.csproj" -c {ARGUMENTO} -o "{SAIDA_DO_PACOTE}"';

  /** A lista do catálogo com as skills de pacote dadas (a API diz os repositórios de cada uma). */
  function listarComPacote(...extras: ItemEditavel[]) {
    servidor.use(http.get(`${API}/api/catalogos/:slug/itens`, ({ params }) => HttpResponse.json(params.slug === 'basico' ? [] : [...itensDoCatalogo, ...extras])));
  }
  /** A skill compilar-uau guardada com o conteúdo dado (o canônico que a API devolve). */
  function guardar(campos: Record<string, unknown>) {
    servidor.use(http.get(`${API}/api/catalogos/:slug/itens/:id`, () => HttpResponse.json({
      ...itensDoCatalogo[0],
      conteudo: JSON.stringify({ name: 'compilar-uau', description: 'Empacota o UAU', content: comando, arguments: ['Debug', 'Release'],
        repositories: ['aplicacao-exemplo'], isCommand: true, isBackground: false, isPinned: false, ...campos }, null, 2),
    })));
  }
  async function novaSkillDeComando(repositorios: string) {
    await userEvent.click(screen.getByRole('button', { name: 'Nova skill' }));
    const editor = screen.getByRole('form', { name: 'Nova skill' });
    fireEvent.change(within(editor).getByLabelText('Nome'), { target: { value: 'empacotar-cliente' } });
    fireEvent.change(within(editor).getByLabelText('Descrição'), { target: { value: 'Gera o pacote .NET do repositório para instalar e testar.' } });
    fireEvent.change(within(editor).getByLabelText('Conteúdo'), { target: { value: comando } });
    fireEvent.change(within(editor).getByLabelText('Argumentos (um por linha)'), { target: { value: 'Debug\nRelease' } });
    fireEvent.change(within(editor).getByLabelText('Repositórios (um por linha)'), { target: { value: repositorios } });
    return editor;
  }

  it('cria a skill de pacote: só no somente comando, com a resolução no repositório, e a marcação fecha o JSON', async () => {
    listarComPacote(global);
    const confirmar = vi.spyOn(window, 'confirm');
    await abrirUau();
    const editor = await novaSkillDeComando('aplicacao-exemplo');
    const pacote = within(editor).getByLabelText('Usar para pacote dos repositórios');
    expect(pacote).toBeDisabled();
    expect(pacote).toHaveAccessibleDescription('O Gerar pacote do projeto aciona esta skill em cada repositório da lista acima, no lugar da skill escolhida no projeto.');
    await userEvent.click(within(editor).getByLabelText('Somente comando (executada pelo dev.kit)'));
    expect(pacote).toBeEnabled();
    expect(within(editor).queryByRole('note', { name: 'Resolução no repositório' })).not.toBeInTheDocument();

    await userEvent.click(pacote);
    const resolucao = within(editor).getByRole('note', { name: 'Resolução no repositório' });
    // O texto exato da proposta fixada (skill-editor-board v9).
    expect(resolucao).toHaveTextContent('Resolução em aplicacao-exemplo: esta skill (específica do repositório) · substitui empacotar-padrao (global). '
      + 'Duas específicas no mesmo repositório são recusadas ao salvar.');
    expect([...resolucao.querySelectorAll('code')].map((c) => c.textContent)).toEqual(['aplicacao-exemplo', 'empacotar-padrao']);
    expect(within(editor).queryByRole('button', { name: /pacote/i })).not.toBeInTheDocument();
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(escritas).toHaveLength(1));
    expect(confirmar).not.toHaveBeenCalled();
    expect((escritas[0].corpo as { conteudo: string }).conteudo).toBe(JSON.stringify({
      name: 'empacotar-cliente', description: 'Gera o pacote .NET do repositório para instalar e testar.', content: comando,
      arguments: ['Debug', 'Release'], repositories: ['aplicacao-exemplo'], isCommand: true, isBackground: false, isPinned: false, isPackage: true,
    }, null, 2));
    confirmar.mockRestore();
  });

  it('a global sem repositórios diz que vale onde não há específica e que a prévia do front segue nativa', async () => {
    listarComPacote(especifica);
    await abrirUau();
    const editor = await novaSkillDeComando('');
    await userEvent.click(within(editor).getByLabelText('Somente comando (executada pelo dev.kit)'));
    await userEvent.click(within(editor).getByLabelText('Usar para pacote dos repositórios'));
    expect(within(editor).getByRole('note', { name: 'Resolução no repositório' })).toHaveTextContent(
      'Resolução: esta skill (global) vale em todo repositório sem skill específica marcada — a prévia de um front segue nativa. '
      + 'Duas globais são recusadas ao salvar.');
  });

  it('a skill de instruções não marca o pacote: a caixa fica desabilitada e nada da marcação vai à API', async () => {
    await abrirUau();
    const editor = await novaSkillDeComando('aplicacao-exemplo');
    await userEvent.click(within(editor).getByLabelText('Usar para pacote dos repositórios'));
    expect(within(editor).getByLabelText('Usar para pacote dos repositórios')).not.toBeChecked();
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(escritas).toHaveLength(1));
    expect(JSON.parse((escritas[0].corpo as { conteudo: string }).conteudo)).not.toHaveProperty('isPackage');
  });

  it('marcar o pacote na de compilação é recusado com o porquê; desmarcada a compilação, o pacote marca', async () => {
    guardar({ isCompilation: true });
    await abrirUau();
    await userEvent.click(await screen.findByRole('button', { name: 'Editar compilar-uau' }));
    const editor = await screen.findByRole('form', { name: 'Editar skill compilar-uau' });
    const pacote = within(editor).getByLabelText('Usar para pacote dos repositórios');

    await userEvent.click(pacote);
    expect(pacote).not.toBeChecked();
    expect(within(editor).getByRole('status')).toHaveTextContent(
      'A skill "compilar-uau" já está marcada para a compilação: uma marcação por skill — desmarque a compilação antes de marcá-la para o pacote.');
    await userEvent.click(within(editor).getByLabelText('Usar para compilação dos repositórios'));
    await userEvent.click(pacote);
    expect(pacote).toBeChecked();
    expect(within(editor).queryByRole('status')).not.toBeInTheDocument();
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(escritas).toHaveLength(1));
    const salvo = JSON.parse((escritas[0].corpo as { conteudo: string }).conteudo) as Record<string, unknown>;
    expect(salvo).toMatchObject({ isCompilation: false, isPackage: true });
    expect(Object.keys(salvo).at(-1)).toBe('isPackage');
  });

  it('marcar a compilação na de pacote é recusado no outro sentido; reabre marcada e conserva a marcação no fim do JSON', async () => {
    guardar({ isPackage: true });
    await abrirUau();
    await userEvent.click(await screen.findByRole('button', { name: 'Editar compilar-uau' }));
    const editor = await screen.findByRole('form', { name: 'Editar skill compilar-uau' });
    expect(within(editor).getByLabelText('Usar para pacote dos repositórios')).toBeChecked();

    await userEvent.click(within(editor).getByLabelText('Usar para compilação dos repositórios'));
    expect(within(editor).getByLabelText('Usar para compilação dos repositórios')).not.toBeChecked();
    expect(within(editor).getByRole('status')).toHaveTextContent(
      'A skill "compilar-uau" já está marcada para o pacote: uma marcação por skill — desmarque o pacote antes de marcá-la para a compilação.');
    fireEvent.change(within(editor).getByLabelText('Descrição'), { target: { value: 'Empacota o UAU (release)' } });
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    await waitFor(() => expect(escritas).toHaveLength(1));
    const salvo = JSON.parse((escritas[0].corpo as { conteudo: string }).conteudo) as Record<string, unknown>;
    expect(salvo).toMatchObject({ description: 'Empacota o UAU (release)', isPackage: true });
    expect(salvo).not.toHaveProperty('isCompilation');
    expect(Object.keys(salvo).at(-1)).toBe('isPackage');
  });

  it('duas específicas no mesmo repositório são recusadas ao salvar: sem pergunta, nada vai à API', async () => {
    listarComPacote(especifica);
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await abrirUau();
    const editor = await novaSkillDeComando('aplicacao-exemplo');
    await userEvent.click(within(editor).getByLabelText('Somente comando (executada pelo dev.kit)'));
    await userEvent.click(within(editor).getByLabelText('Usar para pacote dos repositórios'));
    expect(within(editor).getByRole('note', { name: 'Resolução no repositório' })).toHaveTextContent(
      '· disputa com empacotar-exemplo. Duas específicas no mesmo repositório são recusadas ao salvar.');

    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));
    expect(confirmar).not.toHaveBeenCalled();
    expect(within(editor).getByRole('alert')).toHaveTextContent('A skill "empacotar-cliente" não pode ficar marcada para o pacote: '
      + '"empacotar-exemplo" também está marcada para o pacote de um repositório dela. Duas específicas no mesmo repositório são '
      + 'recusadas ao salvar. Desmarque uma das duas.');
    expect(escritas).toEqual([]);

    // Desmarcado o pacote, a skill salva — sem a marcação.
    await userEvent.click(within(editor).getByLabelText('Usar para pacote dos repositórios'));
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));
    await waitFor(() => expect(escritas).toHaveLength(1));
    expect(JSON.parse((escritas[0].corpo as { conteudo: string }).conteudo)).toMatchObject({ isPackage: false });
    confirmar.mockRestore();
  });

  it('a skill guardada que já disputa o repositório também é recusada ao salvar, até sair da disputa', async () => {
    listarComPacote(especifica);
    guardar({ isPackage: true });
    await abrirUau();
    await userEvent.click(await screen.findByRole('button', { name: 'Editar compilar-uau' }));
    const editor = await screen.findByRole('form', { name: 'Editar skill compilar-uau' });
    expect(within(editor).getByRole('note', { name: 'Resolução no repositório' })).toHaveTextContent('· disputa com empacotar-exemplo.');
    fireEvent.change(within(editor).getByLabelText('Descrição'), { target: { value: 'Empacota o UAU (release)' } });
    await userEvent.click(within(editor).getByRole('button', { name: 'Salvar rascunho' }));

    expect(within(editor).getByRole('alert')).toHaveTextContent('Duas específicas no mesmo repositório são recusadas ao salvar.');
    expect(escritas).toEqual([]);
  });
});
