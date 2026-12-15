import { webcrypto } from 'node:crypto';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { identidadeDoDesign, PropostasDoPlano, resolverProposta, resolverPropostas } from './PropostasDoPlano';
import type { ItemDoProjeto, ReferenciaDeProposta } from '../api/projetos';
import type { ProjetoDeDesign, VersaoDeDesign } from '../api/tipos';
import { navegador, observadores } from '../testes/navegador';
import { API, identidadeDoCache, propostasDoDesign, servidor } from '../testes/servidor';

let digests = 0;
beforeEach(() => {
  digests = 0;
  vi.stubGlobal('crypto', {
    getRandomValues: webcrypto.getRandomValues.bind(webcrypto),
    subtle: { digest: (algoritmo: string, dados: BufferSource) => { digests++; return webcrypto.subtle.digest(algoritmo, dados); } },
  });
});
afterEach(() => vi.unstubAllGlobals());
const identidade = 'github-com-paulo-rogerio-oliveira-git-kit-55a8ebea5417f232';
const referencia = { projeto: identidade, tela: 'plano', versao: 6, hash: 'a'.repeat(64) };
const versao: VersaoDeDesign = { numero: 6, tipo: 'proposta', base: 1, tema: 'dark', largura: 1440, altura: 900,
  origem: 'proposta', alvo: '', branch: 'feature/dev/projeto', commit: 'abc123', descricao: '', autor: 'Demo',
  autorTipo: 'agente', runner: 'codex', criadaEm: '2026-11-18T10:00:00Z', sha256: referencia.hash, bytes: 1,
  link: '/api/design/42/plano/v6', podeApagar: false };
const projeto: ProjetoDeDesign = { id: 42, repositorio: 'https://github.com/paulo-rogerio-oliveira/git.kit',
  chave: 'github.com/paulo-rogerio-oliveira/git.kit', nivel: 'usuario', time: '', dono: 'Demo', atualizadoEm: '',
  telas: [{ id: 'plano', nome: 'Plano', estado: 'proposto', versoes: [versao, { ...versao, numero: 7, sha256: 'b'.repeat(64) }] }] };

const INDISPONIVEL = 'Proposta fixada indisponível, sem acesso ou com hash divergente. Sincronize o Design; a referência será preservada.';
const AMBIGUA = 'A proposta fixada está ambígua entre escopos de Design. Confira o vínculo do planejamento.';

describe('Propostas fixadas no planejamento', () => {
  it('usa a identidade portátil do desktop e preserva a versão anterior à mais recente', async () => {
    expect(await identidadeDoDesign(projeto.chave)).toBe(identidade);
    const resolvida = await resolverProposta(referencia, [projeto]);
    expect(resolvida.projeto).toBe(42);
    expect(resolvida.versao?.numero).toBe(6);
    expect(resolvida.erro).toBeUndefined();
  });
  it('mantém a referência e apresenta pendência para ausência, hash divergente e escopo ambíguo', async () => {
    expect((await resolverProposta(referencia, [])).erro).toContain('indisponível');
    const divergente = await resolverProposta({ ...referencia, hash: 'b'.repeat(64) }, [projeto]);
    expect(divergente.versao).toBeUndefined();
    expect(divergente.erro).toContain('hash divergente');
    expect((await resolverProposta(referencia, [projeto, { ...projeto, id: 43 }])).erro).toContain('ambígua');
    expect(referencia.versao).toBe(6);
  });
  it('a identidade do Board é a mesma da API e do dev.kit', async () => {
    for (const chave of ['github.com/paulo-rogerio-oliveira/git.kit', 'github.com/paulo-rogerio-oliveira/dev.kit.page', '///'])
      expect(await identidadeDoDesign(chave)).toBe(identidadeDoCache(chave));
    expect(await identidadeDoDesign('github.com/paulo-rogerio-oliveira/dev.kit.page')).toBe('github-com-paulo-rogerio-oliveira-dev-kit-page-1ac8edc17aa0853b');
  });
});

/** Um projeto de design com uma chave só deste teste: a identidade dele ainda não foi calculada na página. */
function projetoNovo(nome: string, id: number, versoes: VersaoDeDesign[] = [versao]) {
  const chave = `github.com/teste/${nome}`;
  const p: ProjetoDeDesign = { ...projeto, id, chave, repositorio: `https://${chave}`,
    telas: [{ id: 'plano', nome: 'Plano', estado: '', versoes: versoes.map(v => ({ ...v, link: `/api/design/${id}/plano/v${v.numero}` })) }] };
  return { projeto: p, ref: (v = versao): ReferenciaDeProposta => ({ projeto: identidadeDoCache(chave), tela: 'plano', versao: v.numero, hash: v.sha256 }) };
}

describe('Propostas visuais: só as referências do plano, identidade uma vez por projeto (projeto visual · item 5)', () => {
  it('calcula a identidade de cada projeto uma vez, por mais referências que ele tenha', async () => {
    const a = projetoNovo('identidade-a', 1, [versao, { ...versao, numero: 8, sha256: 'c'.repeat(64) }]);
    const b = projetoNovo('identidade-b', 2);
    const referencias = [a.ref(), a.ref({ ...versao, numero: 8, sha256: 'c'.repeat(64) }), b.ref()];

    const resolvidas = await resolverPropostas(referencias, [a.projeto, b.projeto]);
    expect(resolvidas.map(r => [r.projeto, r.versao?.numero, r.erro])).toEqual([[1, 6, undefined], [1, 8, undefined], [2, 6, undefined]]);
    expect(digests).toBe(2);
    await resolverPropostas(referencias, [a.projeto, b.projeto]);
    expect(digests).toBe(2);   // as identidades ficaram guardadas
  });

  it('a mesma conferência: ausente, captura, hash divergente e ambígua viram a pendência de sempre', async () => {
    const a = projetoNovo('conferencia', 3, [versao, { ...versao, numero: 7, tipo: 'captura', sha256: 'd'.repeat(64) }]);
    const [ausente, captura, divergente, ambigua] = await resolverPropostas([
      { ...a.ref(), versao: 99 }, a.ref({ ...versao, numero: 7, tipo: 'captura', sha256: 'd'.repeat(64) }),
      { ...a.ref(), hash: 'e'.repeat(64) }, a.ref(),
    ], [a.projeto, { ...a.projeto, id: 4 }]);
    expect([ausente.erro, captura.erro, divergente.erro, ambigua.erro]).toEqual([INDISPONIVEL, INDISPONIVEL, INDISPONIVEL, AMBIGUA]);
    expect([ausente, captura, divergente, ambigua].every(r => r.versao === undefined)).toBe(true);
  });
});

const item = (numero: number, propostas: ReferenciaDeProposta[]): ItemDoProjeto => ({
  numero, titulo: `Item ${numero}`, descricao: '', fluxo: '', repositorios: [], componentes: [], dependencias: [], onda: 1,
  workItemId: 0, situacao: 'planejado', tipo: 'requisito', prioridade: 0, horas: 0, branch: '',
  design: { alteraTela: true, revisao: 1, propostas },
});

function aba(token: string, itens: ItemDoProjeto[]) {
  const tratar = vi.fn();
  return render(<MemoryRouter><PropostasDoPlano token={token} itens={itens} tratar={tratar} /></MemoryRouter>);
}

const conferida = () => waitFor(() => expect(screen.queryByText('Conferindo as propostas fixadas…')).not.toBeInTheDocument());

/** A API com os projetos dados: a rota leve (o que ela devolve) e a lista inteira, contando quantas vezes cada uma foi pedida. */
function api(projetos: () => ProjetoDeDesign[], rotaLeve: (pedido: number) => Response | null = () => null) {
  const pedidos = { propostas: 0, lista: 0, referencias: [] as ReferenciaDeProposta[][] };
  servidor.use(
    http.post(`${API}/api/design/propostas`, async ({ request }) => {
      const { referencias } = (await request.json()) as { referencias: ReferenciaDeProposta[] };
      pedidos.propostas++;
      pedidos.referencias.push(referencias);
      return rotaLeve(pedidos.propostas) ?? HttpResponse.json(propostasDoDesign(projetos(), referencias));
    }),
    http.get(`${API}/api/design/projetos`, () => { pedidos.lista++; return HttpResponse.json(projetos()); }),
  );
  return pedidos;
}

/** (projeto visual · item 11) As linhas do painel: um botão por proposta fixada, com o selo da conferência no nome acessível; o cabeçalho de cada item é um botão com aria-expanded. */
const linhas = () => screen.queryAllByRole('button', { name: /conferida/ });
const doItem = (numero: number) => within(screen.getByRole('region', { name: `Propostas do item ${numero}` }));
const linha = (numero: number, tela: string, versao: number, selo: '✓ conferida' | '✗ não conferida') =>
  doItem(numero).getByRole('button', { name: new RegExp(`^${tela} v${versao} .*${selo}`) });
const cabecalho = (numero: number) => screen.getByRole('button', { name: new RegExp(`^${numero} · Item ${numero} `) });
const clicar = (elemento: HTMLElement) => userEvent.click(elemento);
const painel = () => screen.getByRole('region', { name: 'Itens com propostas fixadas' });

describe('A aba Propostas visuais do Board (projeto visual · item 5)', () => {
  it('pede só as referências do plano, sem baixar a lista inteira, e a segunda abertura não pede de novo', async () => {
    const a = projetoNovo('segunda-abertura', 5);
    const pedidos = api(() => [a.projeto]);
    const itens = [item(1, [a.ref()]), item(2, [a.ref()])];   // a mesma proposta fixada em dois itens

    const primeira = aba('token-segunda-abertura', itens);
    await conferida();
    expect(cabecalho(1)).toBeInTheDocument();
    expect(cabecalho(2)).toBeInTheDocument();   // os dois itens com a mesma proposta
    expect(screen.queryByRole('link', { name: /Ver proposta fixada/ })).not.toBeInTheDocument();
    primeira.unmount();
    aba('token-segunda-abertura', itens);
    await conferida();

    expect(linha(1, 'plano', 6, '✓ conferida')).toBeInTheDocument();
    await clicar(cabecalho(2));
    expect(linha(2, 'plano', 6, '✓ conferida')).toBeInTheDocument();
    expect(pedidos).toEqual({ propostas: 1, lista: 0, referencias: [[a.ref()]] });   // a repetida foi uma vez só
    expect(digests).toBe(1);
  });

  it('a referência que não resolve com o guardado pede de novo, uma vez', async () => {
    const a = projetoNovo('guardado-velho', 6);
    let comAVersao = false;   // a sincronização do desktop ainda não enviou a proposta
    const pedidos = api(() => [comAVersao ? a.projeto : { ...a.projeto, telas: [] }]);
    const itens = [item(1, [a.ref()])];

    const primeira = aba('token-guardado-velho', itens);
    await conferida();
    expect(screen.getByRole('alert')).toHaveTextContent(INDISPONIVEL);
    primeira.unmount();

    comAVersao = true;
    const segunda = aba('token-guardado-velho', itens);
    await conferida();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(linha(1, 'plano', 6, '✓ conferida')).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'v006 proposta (1440x900)' })).toHaveAttribute('src', 'blob:teste');
    expect(pedidos.propostas).toBe(2);
    segunda.unmount();

    aba('token-guardado-velho', itens);   // resolvida com o guardado: não pede de novo
    await conferida();
    expect(pedidos.propostas).toBe(2);
    expect(pedidos.lista).toBe(0);
  });

  it('hash divergente e escopo ambíguo mostram os textos de sempre, sem imagem', async () => {
    const a = projetoNovo('textos', 7);
    const b = projetoNovo('textos-ambiguo', 8);
    api(() => [a.projeto, b.projeto, { ...b.projeto, id: 9 }]);
    aba('token-textos', [item(1, [{ ...a.ref(), hash: 'f'.repeat(64) }]), item(2, [b.ref()])]);
    await conferida();

    // A primeira linha (a divergente) vem selecionada: o aviso no lugar da imagem; o selo da linha diz que não foi conferida.
    expect(linha(1, 'plano', 6, '✗ não conferida')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent(INDISPONIVEL);
    expect(screen.queryByRole('img', { name: /proposta \(/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Ver proposta fixada/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole('heading', { level: 3 })).queryByRole('link')).not.toBeInTheDocument();   // sem o hash conferido, sem link para o Design
    await clicar(cabecalho(2));
    await clicar(linha(2, 'plano', 6, '✗ não conferida'));
    expect(screen.getByRole('alert')).toHaveTextContent(AMBIGUA);
    expect(screen.queryByRole('img', { name: /proposta \(/ })).not.toBeInTheDocument();
  });

  it.each([404, 405, 400])('a API que responde %i na rota leve cai na lista inteira, com a mesma conferência', async (status) => {
    const a = projetoNovo(`sem-rota-${status}`, 12);
    const b = projetoNovo(`sem-rota-ambiguo-${status}`, 13);
    const pedidos = api(() => [a.projeto, b.projeto, { ...b.projeto, id: 14 }],
      () => HttpResponse.json({ detail: 'Not Found' }, { status }));
    aba(`token-sem-rota-${status}`, [item(1, [a.ref()]), item(2, [{ ...a.ref(), hash: 'f'.repeat(64) }]), item(3, [b.ref()])]);
    await conferida();

    expect(pedidos).toMatchObject({ propostas: 1, lista: 1 });
    expect(linha(1, 'plano', 6, '✓ conferida')).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'v006 proposta (1440x900)' })).toBeInTheDocument();
    await clicar(cabecalho(2));
    await clicar(linha(2, 'plano', 6, '✗ não conferida'));
    expect(screen.getByRole('alert')).toHaveTextContent(INDISPONIVEL);
    await clicar(cabecalho(3));
    await clicar(linha(3, 'plano', 6, '✗ não conferida'));
    expect(screen.getByRole('alert')).toHaveTextContent(AMBIGUA);
  });

  it('a imagem do container é baixada na hora e as miniaturas só quando chegam à tela', async () => {
    const a = projetoNovo('sob-demanda', 10, [versao, { ...versao, numero: 8, sha256: 'c'.repeat(64) }]);
    const oito = a.ref({ ...versao, numero: 8, sha256: 'c'.repeat(64) });
    const imagens: string[] = [];
    api(() => [a.projeto]);
    servidor.use(http.get(`${API}/api/design/:projeto/:tela/:versao`, ({ params }) => {
      imagens.push(`${params.projeto}/${params.tela}/${params.versao}`);
      return new HttpResponse(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } });
    }));
    navegador.visivelNaHora = false;
    aba('token-sob-demanda', [item(1, [a.ref(), oito])]);
    await conferida();

    expect(within(painel()).getAllByRole('img', { name: /carregando/ })).toHaveLength(2);   // as duas miniaturas, fora da tela
    expect(await screen.findByRole('img', { name: 'v006 proposta (1440x900)' })).toHaveAttribute('src', 'blob:teste');
    expect(imagens).toEqual(['10/plano/v6']);
    await act(async () => observadores[0].entrar());   // a primeira miniatura rolou para a tela
    expect(imagens).toEqual(['10/plano/v6', '10/plano/v6']);
    await act(async () => observadores[1].entrar());
    expect(imagens).toEqual(['10/plano/v6', '10/plano/v6', '10/plano/v8']);
  });

  it('a falha não fica guardada: a próxima abertura pede de novo', async () => {
    const a = projetoNovo('falha', 11);
    const pedidos = api(() => [a.projeto], (pedido) => pedido === 1 ? HttpResponse.json({ detail: 'indisponível' }, { status: 503 }) : null);
    const itens = [item(1, [a.ref()])];

    const primeira = aba('token-falha', itens);
    await conferida();
    expect(screen.getByRole('alert')).toHaveTextContent(/^Não foi possível conferir o Design\./);
    primeira.unmount();
    aba('token-falha', itens);
    await conferida();

    expect(linha(1, 'plano', 6, '✓ conferida')).toBeInTheDocument();
    expect(pedidos).toMatchObject({ propostas: 2, lista: 0 });
  });
});

describe('A aba Propostas visuais em painel e imagem (projeto visual · item 11, proposta projetos-abas-propostas v5)', () => {
  it('a primeira proposta vem selecionada com o item dela aberto, e clicar noutra linha troca a imagem do container', async () => {
    const a = projetoNovo('painel', 15, [versao, { ...versao, numero: 8, sha256: 'c'.repeat(64) }]);
    const oito = a.ref({ ...versao, numero: 8, sha256: 'c'.repeat(64) });
    const b = projetoNovo('painel-outro', 16);
    const imagens: string[] = [];
    api(() => [a.projeto, b.projeto]);
    servidor.use(http.get(`${API}/api/design/:projeto/:tela/:versao`, ({ params }) => {
      imagens.push(`${params.projeto}/${params.tela}/${params.versao}`);
      return new HttpResponse(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } });
    }));
    aba('token-painel', [item(1, [a.ref(), oito]), item(2, []), item(3, [b.ref()])]);
    await conferida();

    // O painel: só os itens com propostas (o 2 não entra), o cabeçalho com a contagem, e o item da selecionada aberto — os demais, fechados.
    expect(screen.getAllByRole('button', { expanded: true }).map(c => c.textContent)).toEqual(['▸1 · Item 12 propostas']);
    expect(screen.getAllByRole('button', { expanded: false }).map(c => c.textContent)).toEqual(['▸3 · Item 31 proposta']);
    expect(screen.queryByRole('region', { name: 'Propostas do item 2' })).not.toBeInTheDocument();
    expect(linhas()).toHaveLength(2);   // só as do item 1: o item 3 está fechado
    expect(linha(1, 'plano', 6, '✓ conferida')).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByRole('img', { name: 'plano v6' })).toBeInTheDocument();   // a miniatura da conferida
    expect(screen.getByText('v6 · painel')).toBeInTheDocument();   // a versão e o repositório do projeto de design
    // A legenda do container, como a proposta: a tela e a versão em negrito, o item em cinza.
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('plano · v6 Item 1 · Item 1');
    expect(within(screen.getByRole('heading', { level: 3 })).getByText('plano · v6').tagName).toBe('STRONG');
    // Conferida, a tela e a versão da legenda levam à versão no Design, com o hash fixado e a volta para a aba.
    expect(within(screen.getByRole('heading', { level: 3 })).getByRole('link', { name: 'plano · v6' }))
      .toHaveAttribute('href', `/design/15/plano/v6?hash=${versao.sha256}&retorno=%2F`);
    expect(await screen.findByRole('img', { name: 'v006 proposta (1440x900)' })).toHaveAttribute('src', 'blob:teste');
    expect(imagens).toContain('15/plano/v6');

    await clicar(linha(1, 'plano', 8, '✓ conferida'));   // a segunda linha do item 1 (v8): a imagem troca
    expect(linha(1, 'plano', 8, '✓ conferida')).toHaveAttribute('aria-pressed', 'true');
    expect(linha(1, 'plano', 6, '✓ conferida')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('plano · v8 Item 1 · Item 1');
    expect(await screen.findByRole('img', { name: 'v008 proposta (1440x900)' })).toHaveAttribute('src', 'blob:teste');

    await clicar(cabecalho(3));   // abre o item 3
    await clicar(linha(3, 'plano', 6, '✓ conferida'));
    expect(linha(3, 'plano', 6, '✓ conferida')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('plano · v6 Item 3 · Item 3');
    await waitFor(() => expect(imagens).toContain('16/plano/v6'));
    await clicar(cabecalho(1));   // fecha o item 1
    expect(cabecalho(1)).toHaveAttribute('aria-expanded', 'false');
    expect(linhas()).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('plano · v6 Item 3 · Item 3');   // a seleção não muda ao fechar
  });

  it('sem propostas fixadas, o painel some e o container diz isso', async () => {
    aba('token-vazio', [item(1, []), item(2, [])]);
    await conferida();
    expect(screen.getByText('Nenhuma proposta fixada no planejamento.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Itens com propostas fixadas' })).not.toBeInTheDocument();
    expect(linhas()).toHaveLength(0);
    // Sem o painel, o container ocupa a aba (a grade de uma coluna), como o desktop.
    expect(screen.getByText('Nenhuma proposta fixada no planejamento.').closest('.propostas-corpo')).toHaveClass('sem-painel');
  });

  it('na primeira conferência nada está selecionado: o painel e o container dizem que a lista é conferida, sem legenda nem imagem', async () => {
    const a = projetoNovo('primeira-conferencia', 21);
    let liberar: () => void = () => {};
    const segura = new Promise<void>(pronto => { liberar = () => pronto(); });
    servidor.use(http.post(`${API}/api/design/propostas`, async ({ request }) => {
      const { referencias } = (await request.json()) as { referencias: ReferenciaDeProposta[] };
      await segura;   // a conferência ainda não chegou
      return HttpResponse.json(propostasDoDesign([a.projeto], referencias));
    }));
    aba('token-primeira-conferencia', [item(1, [a.ref()])]);
    const container = screen.getByRole('region', { name: 'Proposta selecionada' });

    expect(within(painel()).getByRole('status')).toHaveTextContent('Conferindo as propostas fixadas…');
    expect(within(container).getByText('Conferindo as propostas fixadas…')).toBeInTheDocument();
    expect(container).toHaveAttribute('aria-busy', 'true');
    expect(within(container).queryByRole('heading')).not.toBeInTheDocument();   // sem legenda: nada selecionado ainda
    expect(within(container).queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { pressed: true })).not.toBeInTheDocument();

    liberar();
    await conferida();
    expect(within(container).getByRole('heading', { level: 3 })).toHaveTextContent('plano · v6 Item 1 · Item 1');
    expect(linha(1, 'plano', 6, '✓ conferida')).toHaveAttribute('aria-pressed', 'true');
  });

  it('a proposta que dois itens fixaram aparece nos dois, e a seleção é a da linha clicada', async () => {
    const a = projetoNovo('repetida', 17);
    api(() => [a.projeto]);
    aba('token-repetida', [item(1, [a.ref()]), item(2, [a.ref()])]);
    await conferida();

    expect(linha(1, 'plano', 6, '✓ conferida')).toHaveAttribute('aria-pressed', 'true');
    await clicar(cabecalho(2));
    expect(linha(2, 'plano', 6, '✓ conferida')).toHaveAttribute('aria-pressed', 'false');   // a mesma proposta no outro item não vem marcada
    await clicar(linha(2, 'plano', 6, '✓ conferida'));
    expect(linha(2, 'plano', 6, '✓ conferida')).toHaveAttribute('aria-pressed', 'true');
    expect(linha(1, 'plano', 6, '✓ conferida')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('plano · v6 Item 2 · Item 2');   // a legenda diz o item da linha
  });

  it('a miniatura da tela inteira cobre a caixa a partir do canto, e o recorte pequeno aparece inteiro', async () => {
    const modal: VersaoDeDesign = { ...versao, numero: 9, largura: 600, altura: 480, sha256: '9'.repeat(64) };
    const a = projetoNovo('miniaturas', 18, [versao, modal]);
    api(() => [a.projeto]);
    aba('token-miniaturas', [item(1, [a.ref(), a.ref(modal)])]);
    await conferida();

    expect(await screen.findByRole('img', { name: 'plano v6' })).toHaveClass('propostas-miniatura-imagem', 'cobre');   // 1440 px: a página inteira
    expect(await screen.findByRole('img', { name: 'plano v9' })).not.toHaveClass('cobre');   // 600 px: o modal recortado
  });
});
