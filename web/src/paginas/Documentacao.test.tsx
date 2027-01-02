import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ConteudoDaDocumentacao, IndiceDaDocumentacao, TopicoDaDocumentacao } from '../api/documentacao';
import { blocosDoMarkdown } from '../componentes/Markdown';
import { renderizar } from '../testes/renderizar';
import { API, servidor, tokenDoDev, tokenDoDevBasico, tokenDoGestor } from '../testes/servidor';
import { casaComABusca, destinoDoLink } from './Documentacao';

const REVISAO = '358a2ae4d7a8d9ba3616ad930b86e4f6c90508ed';
const topicos: TopicoDaDocumentacao[] = [
  { id: 'projetos-e-ondas', titulo: 'Projetos e ondas', descricao: 'Como um pedido vira projeto.', categoria: 'recurso', grupo: 'recursos', identidade: null },
  { id: 'automacao', titulo: 'Automação', descricao: 'Gatilhos e agendamentos.', categoria: 'recurso', grupo: 'recursos', identidade: null },
  // (ajuste-fluxos, item 3) Os fluxos do chat com os nomes de hoje, na ordem do índice; os ids e as identidades não mudaram.
  { id: 'fluxo-simples', titulo: 'Tarefa simples', descricao: 'Executa com autonomia. (antes Fluxo simples)', categoria: 'fluxo', grupo: 'fluxos', identidade: 'basico:fluxo-simples' },
  { id: 'fluxo-dev', titulo: 'Tarefa conduzida', descricao: 'Você conduz: cada comando passa por você. (antes Dev)', categoria: 'fluxo', grupo: 'fluxos', identidade: 'basico:dev' },
  { id: 'fluxo-tarefa-avaliada', titulo: 'Tarefa avaliada', descricao: 'Implementa, avalia e fecha.', categoria: 'fluxo', grupo: 'fluxos', identidade: 'basico:tarefa-avulsa' },
  { id: 'fluxo-design', titulo: 'Tela com aprovação', descricao: 'Propõe a tela e espera a sua aprovação. (antes design)', categoria: 'fluxo', grupo: 'fluxos', identidade: 'basico:design' },
  { id: 'fluxo-tela', titulo: 'Tela avaliada', descricao: 'Propõe a tela e avalia a proposta. (antes Tela)', categoria: 'fluxo', grupo: 'fluxos', identidade: 'basico:tela' },
  { id: 'fluxo-implementar-item-de-projeto', titulo: 'implementar item de projeto', descricao: 'Só em projeto: implementa e integra.', categoria: 'fluxo', grupo: 'fluxos-de-projeto', identidade: 'basico:implementar-item-de-projeto' },
];
const indice: IndiceDaDocumentacao = { versao: 1, revisao: REVISAO, atualizadoEm: '2026-12-21T15:49:40Z', topicos };

const MARKDOWN_DA_AVALIADA = [
  '# Tarefa avaliada', '', 'Tópico `fluxo-tarefa-avaliada` · categoria fluxo.', '', '## Como funciona', '',
  '1. O agente **implementa** e envia.', '2. O avaliador dá a *nota*.', '', '## Quando usar', '',
  '- Uma entrega completa. Veja [projetos](../recursos/projetos-e-ondas.md) e a [Tarefa simples](fluxo-simples.md).',
  '- Nada de <script>alert(1)</script> nem [link perigoso](javascript:alert(1)).',
  '', '```text', 'task ─entrega→ [logs]', '```',
].join('\n');

/** Os tópicos lidos pela tela (o id de cada GET /api/docs/{topico}) e o token de cada pedido. */
let lidos: { topico: string; autorizacao: string | null }[] = [];

function servirDocumentacao({ status = 200 }: { status?: number } = {}) {
  lidos = [];
  servidor.use(
    http.get(`${API}/api/docs/indice`, ({ request }) => {
      if (status !== 200) return new HttpResponse(null, { status });
      lidos.push({ topico: 'indice', autorizacao: request.headers.get('Authorization') });
      return HttpResponse.json(indice);
    }),
    http.get(`${API}/api/docs/:topico`, ({ params, request }) => {
      const id = String(params.topico);
      lidos.push({ topico: id, autorizacao: request.headers.get('Authorization') });
      const topico = topicos.find(t => t.id === id);
      if (!topico) return HttpResponse.json({ title: 'Not Found', detail: 'Tópico da documentação não encontrado.' }, { status: 404 });
      const markdown = id === 'fluxo-tarefa-avaliada' ? MARKDOWN_DA_AVALIADA : `# ${topico.titulo}\n\nConteúdo de ${topico.titulo}.`;
      return HttpResponse.json({ topico, markdown, revisao: REVISAO, atualizadoEm: indice.atualizadoEm } satisfies ConteudoDaDocumentacao);
    }),
  );
}

const indiceNaTela = () => within(screen.getByRole('navigation', { name: 'Índice da documentação' }));

describe('Documentação (new-direction, item 6)', { timeout: 30_000 }, () => {
  it('a aba Documentação está no menu do usuário, do Básico e do gestor', async () => {
    for (const sessao of [tokenDoDev(), tokenDoDevBasico(), tokenDoGestor()]) {
      servirDocumentacao();
      const { unmount } = renderizar('/documentacao', sessao);
      const menu = within(screen.getByRole('navigation', { name: 'Navegação principal' }));
      expect(menu.getByRole('link', { name: 'Documentação' })).toHaveAttribute('aria-current', 'page');
      // Sem a marca PRO: a documentação é de todo plano.
      expect(menu.getByRole('link', { name: 'Documentação' })).not.toHaveClass('navegacao-link-pro');
      await screen.findByRole('heading', { level: 2, name: 'Projetos e ondas' });
      unmount();
    }
  });

  it('NEGATIVO: sem login a rota volta ao login e a API não é chamada', async () => {
    servirDocumentacao();
    renderizar('/documentacao');
    expect(await screen.findByRole('heading', { name: /entrar/i })).toBeInTheDocument();
    expect(lidos).toEqual([]);
  });

  it('mostra o índice em grupos à esquerda e o primeiro tópico à direita, com o token do usuário', async () => {
    servirDocumentacao();
    renderizar('/documentacao', tokenDoDev());

    await screen.findByRole('heading', { level: 2, name: 'Projetos e ondas' });
    const grupos = indiceNaTela().getAllByRole('group').map(g => [g.getAttribute('aria-labelledby'), within(g).getAllByRole('link').map(l => l.textContent)]);
    expect(grupos).toEqual([
      ['documentacao-grupo-recursos', ['Projetos e ondas', 'Automação']],
      ['documentacao-grupo-fluxos', ['Tarefa simples', 'Tarefa conduzida', 'Tarefa avaliada', 'Tela com aprovação', 'Tela avaliada']],
      ['documentacao-grupo-fluxos-de-projeto', ['implementar item de projeto']],
    ]);
    expect(indiceNaTela().getByText('Recursos do dev.kit')).toBeInTheDocument();
    expect(indiceNaTela().getByText('Fluxos de projeto')).toBeInTheDocument();
    expect(indiceNaTela().getByRole('link', { name: 'Projetos e ondas' })).toHaveAttribute('aria-current', 'page');
    // O título vem do índice: a leitura do tópico pode ainda não ter chegado ao servidor.
    await waitFor(() => expect(lidos).toEqual([
      { topico: 'indice', autorizacao: `Bearer ${tokenDoDev().token}` },
      { topico: 'projetos-e-ondas', autorizacao: `Bearer ${tokenDoDev().token}` },
    ]));
  });

  it('abre o tópico escolhido com a origem, as etiquetas e o markdown renderizado, sem HTML cru', async () => {
    servirDocumentacao();
    renderizar('/documentacao', tokenDoDev());
    await screen.findByRole('navigation', { name: 'Índice da documentação' });
    await userEvent.click(indiceNaTela().getByRole('link', { name: 'Tarefa avaliada' }));

    const topico = await screen.findByRole('article');
    expect(await within(topico).findByRole('heading', { level: 3, name: 'Como funciona' })).toBeInTheDocument();
    expect(within(topico).getByRole('heading', { level: 2, name: 'Tarefa avaliada' })).toBeInTheDocument();
    // O "# Tarefa avaliada" do markdown não se repete: o título é o da página do tópico.
    expect(within(topico).getAllByText('Tarefa avaliada')).toHaveLength(1);
    expect(within(topico).getByText(/Fluxos · atualizado em 21\/12\/2026 · dev\.kit\.docs 358a2ae/)).toBeInTheDocument();
    expect(within(topico).getByText('Implementa, avalia e fecha.')).toHaveClass('documentacao-resumo');
    expect(within(within(topico).getByRole('list', { name: 'Etiquetas do tópico' })).getAllByRole('listitem').map(l => l.textContent))
      .toEqual(['fluxo', 'fluxo-tarefa-avaliada', 'basico:tarefa-avulsa']);
    expect(within(topico).getByText('implementa').tagName).toBe('STRONG');
    expect(within(topico).getByText('nota').tagName).toBe('EM');
    expect(topico.querySelector('pre code')?.textContent).toBe('task ─entrega→ [logs]');
    // Os links para outros tópicos ficam na aba; o javascript: e o <script> viram só texto.
    expect(within(topico).getByRole('link', { name: 'projetos' })).toHaveAttribute('href', '/documentacao?topico=projetos-e-ondas');
    expect(within(topico).getByRole('link', { name: 'Tarefa simples' })).toHaveAttribute('href', '/documentacao?topico=fluxo-simples');
    expect(within(topico).queryByRole('link', { name: 'link perigoso' })).not.toBeInTheDocument();
    expect(topico.querySelector('script')).toBeNull();
    expect(within(topico).getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
    expect(indiceNaTela().getByRole('link', { name: 'Tarefa avaliada' })).toHaveClass('ativo');
  });

  it('a busca filtra o índice sem acento e avisa quando nada casa', async () => {
    servirDocumentacao();
    renderizar('/documentacao', tokenDoDev());
    const busca = await screen.findByRole('searchbox', { name: 'Procurar na documentação' });

    await userEvent.type(busca, 'automacao');
    expect(indiceNaTela().getAllByRole('link').map(l => l.textContent)).toEqual(['Automação']);
    await userEvent.clear(busca);
    await userEvent.type(busca, 'nada disso');
    expect(indiceNaTela().queryAllByRole('link')).toHaveLength(0);
    expect(indiceNaTela().getByRole('status')).toHaveTextContent('Nenhum tópico com “nada disso”.');
  });

  it('o tópico fora do índice mostra a mensagem do 404', async () => {
    servirDocumentacao();
    renderizar('/documentacao?topico=nao-existe', tokenDoDev());
    expect(await screen.findByRole('alert')).toHaveTextContent('Este tópico não está na documentação.');
  });

  it('o 401 da API (sessão vencida) volta ao login', async () => {
    servirDocumentacao({ status: 401 });
    renderizar('/documentacao', tokenDoDev());
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Índice da documentação' })).not.toBeInTheDocument());
    expect(await screen.findByRole('heading', { name: /entrar/i })).toBeInTheDocument();
  });
});

describe('regras da aba Documentação', () => {
  it('resolve o link de tópico pelo índice e recusa o resto', () => {
    const avaliada = topicos.find(t => t.id === 'fluxo-tarefa-avaliada')!;
    expect(destinoDoLink('../recursos/projetos-e-ondas.md', avaliada, topicos)).toEqual({ interno: 'projetos-e-ondas' });
    expect(destinoDoLink('fluxo-simples.md', avaliada, topicos)).toEqual({ interno: 'fluxo-simples' });
    expect(destinoDoLink('implementar-item-de-projeto.md', avaliada, topicos)).toEqual({ interno: 'fluxo-implementar-item-de-projeto' });
    expect(destinoDoLink('automacao.md', topicos[0], topicos)).toEqual({ interno: 'automacao' });
    expect(destinoDoLink('https://dev.kit.page', avaliada, topicos)).toEqual({ externo: 'https://dev.kit.page' });
    expect(destinoDoLink('javascript:alert(1)', avaliada, topicos)).toBeNull();
    expect(destinoDoLink('../../segredo.md', avaliada, topicos)).toBeNull();
    expect(destinoDoLink('inexistente.md', avaliada, topicos)).toBeNull();
  });

  it('a busca casa título, descrição e id, sem acento', () => {
    expect(casaComABusca(topicos[1], 'AUTOMAÇÃO')).toBe(true);
    expect(casaComABusca(topicos[1], 'agendamentos gatilhos')).toBe(true);
    expect(casaComABusca(topicos[1], 'horas')).toBe(false);
  });

  it('lê os blocos do markdown: títulos, listas, código e tabela', () => {
    expect(blocosDoMarkdown('# T\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- a\n  continua\n- b').map(b => b.tipo))
      .toEqual(['titulo', 'tabela', 'lista']);
    expect(blocosDoMarkdown('- a\n  continua\n- b')).toEqual([{ tipo: 'lista', ordenada: false, itens: ['a continua', 'b'] }]);
    expect(blocosDoMarkdown('```\nx\n```')).toEqual([{ tipo: 'codigo', texto: 'x' }]);
  });
});
