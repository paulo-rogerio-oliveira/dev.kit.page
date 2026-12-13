import { webcrypto } from 'node:crypto';
import { act, render, screen, waitFor } from '@testing-library/react';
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

describe('A aba Propostas visuais do Board (projeto visual · item 5)', () => {
  it('pede só as referências do plano, sem baixar a lista inteira, e a segunda abertura não pede de novo', async () => {
    const a = projetoNovo('segunda-abertura', 5);
    const pedidos = api(() => [a.projeto]);
    const itens = [item(1, [a.ref()]), item(2, [a.ref()])];   // a mesma proposta fixada em dois itens

    const primeira = aba('token-segunda-abertura', itens);
    await conferida();
    expect(screen.getAllByRole('link', { name: 'Ver proposta fixada · v6' })).toHaveLength(2);
    primeira.unmount();
    aba('token-segunda-abertura', itens);
    await conferida();

    expect(screen.getAllByRole('link', { name: 'Ver proposta fixada · v6' })).toHaveLength(2);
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
    expect(screen.getByRole('link', { name: 'Ver proposta fixada · v6' })).toBeInTheDocument();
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

    expect(screen.getAllByRole('alert').map(alerta => alerta.textContent)).toEqual([INDISPONIVEL, AMBIGUA]);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Ver proposta fixada/ })).not.toBeInTheDocument();
  });

  it.each([404, 405, 400])('a API que responde %i na rota leve cai na lista inteira, com a mesma conferência', async (status) => {
    const a = projetoNovo(`sem-rota-${status}`, 12);
    const b = projetoNovo(`sem-rota-ambiguo-${status}`, 13);
    const pedidos = api(() => [a.projeto, b.projeto, { ...b.projeto, id: 14 }],
      () => HttpResponse.json({ detail: 'Not Found' }, { status }));
    aba(`token-sem-rota-${status}`, [item(1, [a.ref()]), item(2, [{ ...a.ref(), hash: 'f'.repeat(64) }]), item(3, [b.ref()])]);
    await conferida();

    expect(pedidos).toMatchObject({ propostas: 1, lista: 1 });
    expect(screen.getByRole('link', { name: 'Ver proposta fixada · v6' })).toBeInTheDocument();
    expect(screen.getAllByRole('alert').map(alerta => alerta.textContent)).toEqual([INDISPONIVEL, AMBIGUA]);
  });

  it('a imagem só é baixada quando a proposta chega à tela', async () => {
    const a = projetoNovo('sob-demanda', 10, [versao, { ...versao, numero: 8, sha256: 'c'.repeat(64) }]);
    const imagens: string[] = [];
    api(() => [a.projeto]);
    servidor.use(http.get(`${API}/api/design/:projeto/:tela/:versao`, ({ params }) => {
      imagens.push(`${params.projeto}/${params.tela}/${params.versao}`);
      return new HttpResponse(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } });
    }));
    navegador.visivelNaHora = false;
    aba('token-sob-demanda', [item(1, [a.ref()]), item(2, [a.ref({ ...versao, numero: 8, sha256: 'c'.repeat(64) })])]);
    await conferida();

    expect(screen.getAllByRole('img', { name: /carregando/ })).toHaveLength(2);
    await act(() => new Promise(pronto => setTimeout(pronto, 50)));
    expect(imagens).toEqual([]);
    await act(async () => observadores[0].entrar());   // a primeira proposta rolou para a tela
    expect(await screen.findByRole('img', { name: 'v006 proposta (1440x900)' })).toHaveAttribute('src', 'blob:teste');
    expect(imagens).toEqual(['10/plano/v6']);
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

    expect(screen.getByRole('link', { name: 'Ver proposta fixada · v6' })).toBeInTheDocument();
    expect(pedidos).toMatchObject({ propostas: 2, lista: 0 });
  });
});
