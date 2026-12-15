import type { CelulaMatrix, DocumentoMatrix, RegistroMatrix, RevisaoMatrix } from '../../api/matrix';
import {
  adicionarAvaliacao, ajustar, AVALIACOES_PADRAO, caminhoDaSeta, chipsDeEvidencia, colunas, definirEvidencia, definirResponsavel,
  desligarLayerNova, documentoDoDesenho, editarImpacto, espalharRotulos, evidenciasDoCartao, impactosAlterados, impactosComCadastroAlterado, LARGURA_DO_CARTAO, layersSemDecisao,
  lerDesenho, lerDesenhoDoRecorte, linhaDoCartao, linhasDosChips, mapaDaRevisao, MARCA_MAXIMA, marcaDoAutor, nomeDoArtefato, ordemDoOrganizar, organizar, pendenciasDoDesenho,
  posicoesEfetivas, previaDoGesto, removerAvaliacaoNova, responsaveisDoCartao, rotuloDaAvaliacao, rotuloSemDecisao, ROTULO_DA_SETA, semDecisaoDoCartao, textoDaEvidencia, alturaEstimada,
} from './desenho';
import { cenarioDoDesenho, documentoDeTeste, documentoDeTesteV2 } from './fixtures';
import { celulasAlteradas, obrigacoesAlteradas, obrigacoesDa, registroVigente } from './modelo';

const revisao = (documento: DocumentoMatrix, versao = 1): RevisaoMatrix => ({ documento, versao, autor: 'demonstracao', em: '2026-12-09T10:00:00Z' });
const registro = (r: Partial<RegistroMatrix>): RevisaoMatrix => revisao({ contrato: 2, aplicacao: 'devkit', tipo: 'registro', id: 'chat-recursos', projeto: 'chat-recursos',
  registro: { celula: 'chat-da-task-servico', revisaoDaDefinicao: 1, responsavel: 'item-1', tipo: 'avaliacao', resultado: 'atendido', justificativa: 'Conferido',
    evidencias: ['ChatDaTaskTests.trx'], shas: { 'demo/git.kit': 'a'.repeat(40) }, evento: 'gatilho:1', obrigacao: 'chat-da-task-servico.1', ...r } }, r.revisaoDaDefinicao ?? 1);
function ler(documento = cenarioDoDesenho().matriz(1), opcoes: { registros?: RevisaoMatrix[]; historico?: RevisaoMatrix[]; desenho?: boolean } = {}) {
  const c = cenarioDoDesenho();
  return lerDesenho({ documento, versao: 1, mapa: c.mapa.mapa, desenho: opcoes.desenho ? { versao: 1, autor: '1', em: '2026-12-09T10:00:00Z', desenho: c.desenho } : null,
    registros: opcoes.registros ?? [], historico: opcoes.historico ?? [revisao(documento)] });
}

describe('desenho da matriz: a leitura sobre o contrato, igual à do git.kit', () => {
  it('cartão por componente da matriz; layer ligada é célula aplicável, não se aplica traz o motivo e sem célula é "sem decisão"', () => {
    const d = ler();
    expect(d.cartoes.map(c => c.componente)).toEqual(['chat-da-task', 'contratos', 'campos', 'mensagens']);
    const [chat, contratos] = d.cartoes;
    expect(chat.layers.map(l => [l.nome, l.estado])).toEqual([['Serviço', 'ligada'], ['Desktop', 'ligada'], ['Board', 'ligada'], ['devcli', 'ligada'], ['Catálogo', 'nao-se-aplica']]);
    expect(chat.layers[4]).toMatchObject({ celula: 'chat-da-task-catalogo', motivo: 'sem skill nova neste impacto' });
    expect(layersSemDecisao(contratos).map(rotuloSemDecisao)).toEqual(['devcli · sem decisão']);
    expect(d.cartoes.flatMap(layersSemDecisao)).toHaveLength(1);
    expect(chat).toMatchObject({ rotulo: 'recebe work item como recurso', descricao: 'Conversa da task no desktop e no Board', x: null, y: null });
  });

  it('a avaliação agrupa as obrigações iguais pelas layers em que valem, com o pior estado, e a evidência junta a esperada às entregues', () => {
    const so = ler(undefined, { registros: [registro({})] });
    const chat = so.cartoes[0];
    expect(chat.avaliacoes.map(a => rotuloDaAvaliacao(a, chat.layers))).toEqual(['Avaliação de código · Serviço, devcli', 'Avaliação visual · Desktop, Board']);
    // Serviço conferido e devcli sem resultado: vale o pior (nada registrado), como no git.kit.
    expect(chat.avaliacoes[0]).toMatchObject({ obrigacoes: ['chat-da-task-servico.1', 'chat-da-task-devcli.1'], estado: '', evidencias: ['ChatDaTaskTests.trx'] });
    expect(evidenciasDoCartao(chat)).toEqual(['ChatDaTaskTests · log de testes', 'ChatDaTaskTests.trx', 'Recaptura claro e escuro · PNG']);
    // O chip do cartão leva o nome do artefato; o texto inteiro (com o tipo) vai na dica e no diálogo.
    expect(chipsDeEvidencia(chat)).toEqual([{ nome: 'ChatDaTaskTests', texto: 'ChatDaTaskTests · log de testes' },
      { nome: 'ChatDaTaskTests.trx', texto: 'ChatDaTaskTests.trx' }, { nome: 'Recaptura claro e escuro', texto: 'Recaptura claro e escuro · PNG' }]);
    const ambas = ler(undefined, { registros: [registro({}), registro({ celula: 'chat-da-task-devcli', obrigacao: 'chat-da-task-devcli.1', evidencias: ['devcli.log'] })] });
    expect(ambas.cartoes[0].avaliacoes[0]).toMatchObject({ estado: 'Comprovado', evidencias: ['ChatDaTaskTests.trx', 'devcli.log'] });
    const parcial = ler(undefined, { registros: [registro({ resultado: 'parcial' }), registro({ celula: 'chat-da-task-devcli', obrigacao: 'chat-da-task-devcli.1' })] });
    expect(parcial.cartoes[0].avaliacoes[0].estado).toBe('Parcial');
  });

  it('só a relação do mapa fixado entre dois componentes da matriz vira seta', () => {
    const d = ler();
    expect(d.setas.map(s => `${s.origem} → ${s.destino}`)).toEqual(['chat-da-task → contratos', 'chat-da-task → campos', 'contratos → mensagens']);
    const c = cenarioDoDesenho(), r2 = structuredClone(c.mapa);
    r2.mapa!.relacoes.push({ ...r2.mapa!.relacoes[0], id: 'campos-mensagens', origem: 'campos', destino: 'mensagens' });
    const mapas = [revisao(c.mapa, 1), revisao(r2, 2)];
    expect(mapaDaRevisao(mapas, 1)?.relacoes).toHaveLength(4);
    expect(mapaDaRevisao(mapas, 2)?.relacoes).toHaveLength(5);
    expect(mapaDaRevisao(mapas, 9)?.relacoes).toHaveLength(5);
  });

  it('o autor, o rótulo e quem responde aparecem como no desktop', () => {
    const [chat, , campos, mensagens] = ler().cartoes;
    expect(marcaDoAutor(chat.autor, 'demonstracao')).toBe('agente');
    expect(marcaDoAutor(mensagens.autor, 'demonstracao')).toBe('você');
    expect(marcaDoAutor(mensagens.autor, 'outra-pessoa')).toBe('demonstrac…');
    expect(marcaDoAutor(campos.autor, 'demonstracao')).toBe('mapa');
    // O login longo de outro usuário (o leitor vê o do dono) não pode espremer o título: a marca é curta, com reticências.
    expect(marcaDoAutor({ tipo: 'usuario', nome: 'demonstracao-matrix-1796873942943', em: '2026-12-09T10:00:00Z' }, 'leitor-desenho')).toBe('demonstrac…');
    expect(marcaDoAutor({ tipo: 'usuario', nome: 'bia@acme.com', em: '2026-12-09T10:00:00Z' }, 'leitor-desenho')).toBe('bia');
    expect(marcaDoAutor({ tipo: 'usuario', nome: 'paulo.rogerio', em: '2026-12-09T10:00:00Z' }, 'leitor-desenho')).toBe('paulo');
    // O nome completo (o devcli grava o login do dev.kit ou o usuário do Windows) vira o primeiro nome.
    expect(marcaDoAutor({ tipo: 'usuario', nome: 'Paulo Rogério Oliveira da Silva', em: '2026-12-09T10:00:00Z' }, 'leitor-desenho')).toBe('Paulo');
    expect(marcaDoAutor({ tipo: 'usuario', nome: 'demonstracao-matrix-1796873942943', em: '2026-12-09T10:00:00Z' }, 'leitor-desenho').length).toBeLessThanOrEqual(MARCA_MAXIMA + 1);
    expect(nomeDoArtefato('ChatDaTaskTests · log de testes')).toBe('ChatDaTaskTests');
    expect(nomeDoArtefato('Log da entrega')).toBe('Log da entrega');
    expect(textoDaEvidencia('Recaptura claro e escuro', 'PNG')).toBe('Recaptura claro e escuro · PNG');
    expect(textoDaEvidencia('Diff', ' ')).toBe('Diff');
    expect(linhaDoCartao(chat)).toBe('Conversa da task no desktop e no Board · item 1');
    expect(responsaveisDoCartao({ responsaveis: [{ id: 'item-2', item: 2 }, { id: 'item-1', item: 1 }, { id: 'apoio', item: null }] })).toBe('itens 1 e 2, apoio');
  });

  it('documentos v1 e v2 abrem iguais no desenho, sem mudar um byte', () => {
    const v1 = documentoDeTeste(), v2 = documentoDeTesteV2(), antes = JSON.stringify(v1);
    const a = lerDesenho({ documento: v1, versao: 1, mapa: null, desenho: null, registros: [], historico: [revisao(v1)] });
    const b = lerDesenho({ documento: v2, versao: 1, mapa: null, desenho: null, registros: [], historico: [revisao(v2)] });
    expect(JSON.stringify(v1)).toBe(antes);
    expect(a.cartoes.map(c => c.layers.map(l => l.estado))).toEqual(b.cartoes.map(c => c.layers.map(l => l.estado)));
    expect(a.cartoes[0].avaliacoes.map(x => rotuloDaAvaliacao(x, a.cartoes[0].layers))).toEqual(['Editar no celular · Page', 'Preservar contrato · API']);
    expect(b.cartoes[0].avaliacoes.map(x => rotuloDaAvaliacao(x, b.cartoes[0].layers))).toEqual(['Editar no celular · Page', 'Mostrar resultado por célula · Page',
      'Conferir o resultado com usuário real · Page', 'Preservar contrato · API']);
    expect(a.setas).toEqual([]);
  });
});

describe('posições, Organizar, Ajustar e setas', () => {
  it('a posição do rascunho vence a do documento de desenho, e o cartão sem posição vai para a do Organizar', () => {
    const d = ler(undefined, { desenho: true });
    expect(d.cartoes[0]).toMatchObject({ x: 16, y: 150 });
    const p = posicoesEfetivas(d, { contratos: { x: 400, y: 10 } });
    expect(p.contratos).toEqual({ x: 400, y: 10 });
    expect(p['chat-da-task']).toEqual({ x: 16, y: 150 });
    const sem = ler();
    expect(posicoesEfetivas(sem, {})).toEqual(organizar(sem.cartoes, sem.setas));
  });

  it('Organizar põe a origem na primeira coluna, os impactos dela na seguinte e não sobrepõe cartões da mesma coluna', () => {
    const c = cenarioDoDesenho(), doc = c.matriz(1);
    doc.matriz!.componentes.reverse();
    const d = ler(doc);
    expect(Object.fromEntries(colunas(d.cartoes, d.setas))).toEqual({ mensagens: 2, campos: 1, contratos: 1, 'chat-da-task': 0 });
    expect(ordemDoOrganizar(d.cartoes, d.setas).map(x => x.componente)).toEqual(['chat-da-task', 'campos', 'contratos', 'mensagens']);
    const p = organizar(d.cartoes, d.setas);
    expect([p['chat-da-task'].x, p.campos.x, p.mensagens.x]).toEqual([16, 16 + LARGURA_DO_CARTAO + 40, 16 + 2 * (LARGURA_DO_CARTAO + 40)]);
    expect(p.contratos.y).toBeGreaterThanOrEqual(p.campos.y + alturaEstimada(d.cartoes.find(x => x.componente === 'campos')!) + 40);
    // Um ciclo de impactos não alonga as colunas sem fim.
    expect([...colunas([{ componente: 'a' }, { componente: 'b' }], [{ relacao: 'r1', origem: 'a', destino: 'b', layers: [], celulas: [] },
      { relacao: 'r2', origem: 'b', destino: 'a', layers: [], celulas: [] }]).values()].every(n => n < 2)).toBe(true);
  });

  it('o documento de desenho leva só os componentes da revisão atual, com a posição arredondada', () => {
    expect(documentoDoDesenho('devkit', 'chat-recursos', ['chat-da-task', 'contratos'], { 'chat-da-task': { x: 10.6, y: 20.2 }, removido: { x: 1, y: 1 } }))
      .toEqual({ aplicacao: 'devkit', matriz: 'chat-recursos', cartoes: [{ componente: 'chat-da-task', x: 11, y: 20 }] });
  });

  it('a seta sai da direita da origem, chega à esquerda do destino e leva o rótulo no meio da curva', () => {
    const s = caminhoDaSeta({ x: 0, y: 0, altura: 100 }, { x: 300, y: 200, altura: 100 });
    expect(s.inicio).toEqual({ x: LARGURA_DO_CARTAO, y: 50 });
    expect(s.fim).toEqual({ x: 300, y: 250 });
    expect(s.d).toBe('M 250 50 C 290 50 260 250 300 250');
    expect(s.rotulo).toEqual({ x: 275, y: 150 });
    expect(caminhoDaSeta({ x: 0, y: 0, altura: 90 }, { x: 300, y: 0, altura: 90 }, { indice: 1, total: 2 }).inicio.y).toBe(60);
  });

  it('os rótulos "impacta" de setas que saem do mesmo cartão para destinos empilhados se deslizam pela curva até não se cobrir', () => {
    // Duas setas da mesma origem para dois cartões quase à frente (pouco espaço horizontal): os meios das curvas caem no mesmo ponto.
    const a = caminhoDaSeta({ x: 0, y: 0, altura: 100 }, { x: 300, y: 300, altura: 100 }, { indice: 0, total: 2 }, { indice: 0, total: 1 });
    const b = caminhoDaSeta({ x: 0, y: 0, altura: 100 }, { x: 300, y: 266, altura: 100 }, { indice: 1, total: 2 }, { indice: 0, total: 1 });
    const cobre = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.abs(p.x - q.x) < ROTULO_DA_SETA.largura + 6 && Math.abs(p.y - q.y) < ROTULO_DA_SETA.altura + 2;
    expect(cobre(a.rotulo, b.rotulo)).toBe(true);
    const [ra, rb] = espalharRotulos([a, b]);
    expect(cobre(ra, rb)).toBe(false);
    // Sozinha, a seta conserva o rótulo no meio; e o rótulo deslizado continua sobre a própria curva (entre as duas pontas).
    expect(espalharRotulos([a])).toEqual([a.rotulo]);
    expect(ra.x).toBeGreaterThanOrEqual(LARGURA_DO_CARTAO); expect(ra.x).toBeLessThanOrEqual(300);
    expect(rb.x).toBeGreaterThanOrEqual(LARGURA_DO_CARTAO); expect(rb.x).toBeLessThanOrEqual(300);
    // A seta que volta para a esquerda passa por cima dos cartões: o rótulo desvia deles e continua sobre a curva.
    const volta = caminhoDaSeta({ x: 400, y: 100, altura: 100 }, { x: 100, y: 100, altura: 100 });
    const cartoes = [{ x: 400, y: 100, altura: 100 }, { x: 100, y: 100, altura: 100 }];
    const dentroDe = (p: { x: number; y: number }) => cartoes.some(c => p.x + 35 > c.x && p.x - 35 < c.x + LARGURA_DO_CARTAO && p.y + 11 > c.y && p.y - 11 < c.y + c.altura);
    expect(dentroDe(volta.rotulo)).toBe(true);
    const [rv] = espalharRotulos([volta], cartoes);
    expect(dentroDe(rv)).toBe(false);
    expect(rv.x).toBeGreaterThan(LARGURA_DO_CARTAO + 400);
  });

  it('a altura estimada conta as linhas que os chips ocupam de verdade: rótulos longos ficam um ou dois por linha, não três', () => {
    expect(linhasDosChips(['Serviço', 'Desktop', 'Board'])).toBe(1);
    expect(linhasDosChips(['Resultado por célula · Desktop', 'Vincular versão · Page', 'Entregar recorte · Serviço'])).toBe(3);
    const chat = ler().cartoes.find(c => c.componente === 'chat-da-task')!;
    const curto = { ...chat, avaliacoes: chat.avaliacoes.map((a, i) => ({ ...a, texto: i === 0 ? 'Código' : 'Visual', layers: [] })) };
    const longo = { ...chat, avaliacoes: chat.avaliacoes.map(a => ({ ...a, texto: 'Resultado por célula da matriz de impacto na largura inteira do cartão', layers: [] })) };
    // Dois chips curtos cabem na mesma linha; dois longos, um por linha: o cartão fica mais alto.
    expect(alturaEstimada(longo) - alturaEstimada(curto)).toBe(24);
    expect(alturaEstimada(chat)).toBeGreaterThan(96);
  });

  it('Ajustar cabe os cartões na área entre 50% e 150%', () => {
    expect(ajustar({ a: { x: 0, y: 0 }, b: { x: 2000, y: 0 } }, { a: 200, b: 200 }, 800, 600).zoom).toBe(0.5);
    expect(ajustar({ a: { x: 16, y: 16 } }, { a: 100 }, 1200, 900).zoom).toBe(1.5);
    expect(ajustar({}, {}, 800, 600)).toEqual({ zoom: 1, x: 0, y: 0 });
  });
});

// (projeto visual · item 9) Os gestos que mexem nos DOIS documentos — criar cartão, cadastrar eixo, ligar layer, marcar não se aplica, a
// decisão única e traçar seta — são da API (as mesmas regras do desktop e do devcli, provadas em MatrixGestoTests); o Board não os
// duplica em TS. Ficam aqui o que é só do rascunho da matriz (as avaliações, a evidência, o responsável, as pendências) e as leituras.
describe('o rascunho da matriz depois dos gestos da API', () => {
  /** A célula como a API a devolve ao ligar a layer sem frase informada: a frase na justificativa, o dono e o pedido do item; sem obrigações próprias. */
  const celulaDoGesto = (componente: string, layer: string, frase: string, dono: { id: string; item: number | null }): CelulaMatrix => ({
    id: `${componente}-${layer}`, componente, layer, obrigacao: 'alterar', aplicavel: true, justificativa: frase, origem: 'célula mínima do planejamento pelo desenho',
    responsaveis: [dono], criterio: `Os critérios de verificação do pedido do item${dono.item ? ` ${dono.item}` : ''}.`,
    evidenciaEsperada: `As evidências esperadas do pedido do item${dono.item ? ` ${dono.item}` : ''}.`,
  });
  function comCelula(base: DocumentoMatrix, ...celulas: CelulaMatrix[]) {
    const d = structuredClone(base);
    d.matriz!.celulas.push(...celulas);
    return d;
  }

  it('a célula que a API cria ao ligar a layer é aceita pela prontidão (dono, obrigação ativa, critério e evidência) e a avaliação da porta de baixo vira obrigação própria dela', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1);
    // Sem frase informada, a API faz a célula valer para a avaliação do cartão: a primeira é a ".1", com o critério e a evidência dela.
    const ligado = comCelula(base, { ...celulaDoGesto('contratos', 'devcli', 'Avaliação de código', { id: 'item-1', item: 1 }),
      criterio: 'Código e testes do impacto conferidos pelo avaliador de código.', evidenciaEsperada: 'Ida e volta preserva o anexo' });
    const cartao = ler(ligado).cartoes[1];
    expect(cartao.layers.find(l => l.layer === 'devcli')).toMatchObject({ estado: 'ligada', celula: 'contratos-devcli' });
    expect(cartao.avaliacoes.map(a => rotuloDaAvaliacao(a, cartao.layers))).toEqual(['Avaliação de código · Serviço, Board, devcli']);
    expect(pendenciasDoDesenho(ligado)).toEqual([]);
    const avaliado = adicionarAvaliacao(ligado, base, 'contratos', AVALIACOES_PADRAO[2], ['devcli'], '2026-12-09');
    expect(obrigacoesDa(avaliado.matriz!.celulas.find(x => x.id === 'contratos-devcli')!).map(o => [o.id, o.texto, o.criterio])).toEqual([
      ['contratos-devcli.1', 'Avaliação de código', 'Código e testes do impacto conferidos pelo avaliador de código.'],
      ['contratos-devcli.2', 'Regressão', AVALIACOES_PADRAO[2].criterio]]);
    expect(pendenciasDoDesenho(avaliado)).toEqual([]);
    // Com a frase da célula mínima, o critério e a evidência são os do pedido do item do dono, e a avaliação nova também entra.
    const minima = adicionarAvaliacao(comCelula(base, celulaDoGesto('contratos', 'devcli', 'devcli impactada: “transporta o work item anexado”.', { id: 'item-2', item: 2 })),
      base, 'contratos', AVALIACOES_PADRAO[2], ['devcli'], '2026-12-09');
    expect(obrigacoesDa(minima.matriz!.celulas.find(x => x.id === 'contratos-devcli')!).map(o => [o.texto, o.criterio])).toEqual([
      ['devcli impactada: “transporta o work item anexado”.', 'Os critérios de verificação do pedido do item 2.'], ['Regressão', AVALIACOES_PADRAO[2].criterio]]);
  });

  it('a célula já avaliada ganha a obrigação nova sem repetir a que tem; a nova ainda não salva pode sair, a salva não', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1);
    const com = adicionarAvaliacao(base, base, 'chat-da-task', AVALIACOES_PADRAO[2], ['servico'], '2026-12-09');
    const servico = com.matriz!.celulas.find(x => x.id === 'chat-da-task-servico')!;
    expect(servico.obrigacoes!.map(o => [o.id, o.texto])).toEqual([['chat-da-task-servico.1', 'Avaliação de código'], ['chat-da-task-servico.2', 'Regressão']]);
    expect(adicionarAvaliacao(com, base, 'chat-da-task', AVALIACOES_PADRAO[2], ['servico'])).toEqual(com);
    const sem = removerAvaliacaoNova(com, base, ['chat-da-task-servico.2', 'chat-da-task-servico.1']);
    expect(sem.matriz!.celulas.find(x => x.id === 'chat-da-task-servico')).toEqual(base.matriz!.celulas.find(x => x.id === 'chat-da-task-servico'));
    expect(() => adicionarAvaliacao(base, base, 'chat-da-task', { texto: 'Sem critério', criterio: '', evidenciaEsperada: 'x' }, ['servico'])).toThrow(/como validar/);
  });

  it('a layer ligada no gesto e ainda não salva volta a "sem decisão" ao desfazer; a salva não sai do rascunho', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1);
    const ligado = comCelula(base, celulaDoGesto('contratos', 'devcli', 'devcli impactada pela alteração do componente.', { id: 'item-1', item: 1 }));
    expect(ler(ligado).cartoes[1].layers.find(l => l.layer === 'devcli')).toMatchObject({ estado: 'ligada', celula: 'contratos-devcli' });
    expect(desligarLayerNova(ligado, base, 'contratos', 'devcli')).toEqual(base);
    expect(desligarLayerNova(base, base, 'chat-da-task', 'servico')).toBe(base);
  });

  it('a layer ligada sem dono pede o responsável, que vale também para a decisão "não se aplica"; a não aplicação já salva sem dono não trava outra edição', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1);
    const semDono = structuredClone(base);
    semDono.matriz!.celulas.find(x => x.id === 'chat-da-task-servico')!.responsaveis = [];
    expect(pendenciasDoDesenho(semDono, base)).toEqual(['Chat da task × Serviço: falta o responsável da layer ligada — defina no impacto.']);
    const comDono = definirResponsavel(semDono, 'chat-da-task', { id: 'item-3', item: 3 });
    expect(comDono.matriz!.celulas.find(x => x.id === 'chat-da-task-servico')!.responsaveis).toEqual([{ id: 'item-3', item: 3 }]);
    expect(pendenciasDoDesenho(comDono, base)).toEqual([]);
    // A decisão "não se aplica" do gesto sem dono (a API a recusa; a legada pode existir) continua cobrada pela prontidão: nada de pendência escondida.
    const prontidao = c.mapa.mapa!.componentes.find(x => x.id === 'prontidao')!;
    const decidido = structuredClone(base);
    decidido.matriz!.componentes.push(prontidao);
    decidido.matriz!.celulas.push({ id: 'prontidao-catalogo', componente: 'prontidao', layer: 'catalogo', obrigacao: 'verificar', aplicavel: false,
      justificativa: 'sem skill nova neste impacto', origem: 'célula mínima do planejamento pelo desenho', responsaveis: [],
      criterio: 'Não se aplica nesta demanda.', evidenciaEsperada: 'Motivo registrado na célula.' });
    expect(pendenciasDoDesenho(decidido, base)).toEqual(['Prontidão da matriz e disparo × Catálogo: falta o responsável da decisão “não se aplica” — defina no impacto.']);
    const donoDaDecisao = definirResponsavel(decidido, 'prontidao', { id: 'item-2', item: 2 });
    expect(donoDaDecisao.matriz!.celulas.find(x => x.id === 'prontidao-catalogo')!.responsaveis).toEqual([{ id: 'item-2', item: 2 }]);
    expect(pendenciasDoDesenho(donoDaDecisao, base)).toEqual([]);
    // A não aplicação salva sem dono (a API a aceita) não trava a edição de outro impacto; sem a base, toda ela é cobrada.
    const legado = structuredClone(base);
    legado.matriz!.celulas.find(x => x.id === 'chat-da-task-catalogo')!.responsaveis = [];
    const rotulado = editarImpacto(legado, 'campos', { rotulo: 'lê o anexo' });
    expect(pendenciasDoDesenho(rotulado, legado)).toEqual([]);
    expect(pendenciasDoDesenho(rotulado)).toEqual(['Chat da task × Catálogo: falta o responsável da decisão “não se aplica” — defina no impacto.']);
  });

  it('a evidência da avaliação vale para as obrigações do grupo e só derruba o resultado delas', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1);
    const depois = definirEvidencia(base, ['chat-da-task-servico.1', 'chat-da-task-devcli.1'], 'ChatDaTaskTests · log de testes e cobertura');
    expect([...obrigacoesAlteradas(base, depois)].map(x => x.replace('\u0000', ' '))).toEqual(['chat-da-task-servico chat-da-task-servico.1', 'chat-da-task-devcli chat-da-task-devcli.1']);
    expect(() => definirEvidencia(base, ['chat-da-task-servico.1'], '')).toThrow();
  });

  it('"3 layers sem decisão: Board, devcli e Catálogo": o texto da decisão única do cartão novo; sem pendência, fica vazio', () => {
    const [chat, contratos] = ler().cartoes;
    expect(semDecisaoDoCartao(contratos)).toBe('1 layer sem decisão: devcli');
    expect(semDecisaoDoCartao(chat)).toBe('');
    const novo = { ...chat, layers: chat.layers.map(l => ({ ...l, estado: 'sem-decisao' as const })) };
    expect(semDecisaoDoCartao(novo)).toBe('5 layers sem decisão: Serviço, Desktop, Board, devcli e Catálogo');
    expect(semDecisaoDoCartao({ ...novo, layers: novo.layers.slice(0, 2) })).toBe('2 layers sem decisão: Serviço e Desktop');
  });

  it('a prévia do gesto composto: o que o Salvar mapa e matriz grava em cada revisão; com o mapa intacto, só a matriz entra', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1);
    const mapaNovo = structuredClone(c.mapa);
    mapaNovo.mapa!.componentes.push({ id: 'anexos', nome: 'Anexos do item', orientacao: '' });
    const matrizNova = structuredClone(base);
    matrizNova.matriz!.componentes.push(c.mapa.mapa!.componentes[4]);
    matrizNova.matriz!.celulas.push(celulaDoGesto('contratos', 'devcli', 'devcli impactada.', { id: 'item-1', item: 1 }));
    expect(previaDoGesto(base, matrizNova, 1, c.mapa, 1, mapaNovo)).toBe('mapa r1 → r2 · +1 componente; matriz r1 → r2 · +1 célula com dono · +1 eixo');
    expect(previaDoGesto(base, matrizNova, 1, c.mapa, 1, c.mapa)).toBe('matriz r1 → r2 · +1 célula com dono · +1 eixo');
    expect(previaDoGesto(base, base, 3, c.mapa, 2, mapaNovo)).toBe('mapa r2 → r3 · +1 componente');
    expect(previaDoGesto(base, base, 1, c.mapa, 1, c.mapa)).toBe('');
    expect(previaDoGesto(null, base, 0, null, 0, null)).toBe('');
  });

  it('o desenho do recorte da task: "suas" são as células do recorte, os vizinhos entram por uma seta e o resto fica fora', () => {
    const d = ler();
    const r = lerDesenhoDoRecorte(d, ['chat-da-task-servico', 'chat-da-task-devcli', 'campos-devcli'])!;
    // Chat da task e Campos são da task; Contratos entra como vizinho (item 1, de quem respondem as células dele); Mensagens fica fora.
    expect(r.cartoes.map(c => [c.componente, c.sua, c.item, [...c.layersSua]])).
      toEqual([['chat-da-task', true, null, ['servico', 'devcli']], ['contratos', false, 1, []], ['campos', true, null, ['devcli']]]);
    expect(r.setas.map(s => s.relacao)).toEqual(['chat-da-task-contratos', 'chat-da-task-campos']);
    expect(lerDesenhoDoRecorte(d, [])).toBeNull();
    expect(lerDesenhoDoRecorte(d, ['celula-que-nao-existe'])!.cartoes).toEqual([]);
    const deMensagens = lerDesenhoDoRecorte(d, ['mensagens-servico'])!;
    expect(deMensagens.cartoes.map(c => [c.componente, c.sua, c.item])).toEqual([['contratos', false, 1], ['mensagens', true, null]]);
  });
});

describe('o cadastro e o rótulo não derrubam avaliações (comparação só por id, nome e orientação)', () => {
  it('editar descrição, rótulo ou referência visual conserva o resultado; renomear o componente derruba as células dele', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1);
    const r = registro({}).documento.registro!;
    const editado = editarImpacto(base, 'chat-da-task', { rotulo: 'recebe o anexo do work item', descricao: 'Chat do desktop e do Board',
      referenciaVisual: { projeto: 'github.com-demo-dev.kit.page', tela: 'chat-da-task', versao: 3 } });
    expect(obrigacoesAlteradas(base, editado).size).toBe(0);
    expect(celulasAlteradas(base.matriz, editado.matriz)).toEqual([]);
    expect(registroVigente(r, [revisao(base, 1), revisao(editado, 2)])).toBe(true);
    expect(impactosComCadastroAlterado(base, editado)).toEqual(['Chat da task']);
    expect(impactosAlterados(base, editado)).toEqual(['chat-da-task']);
    const renomeado = structuredClone(base);
    renomeado.matriz!.componentes[0].nome = 'Conversa da task';
    expect(registroVigente(r, [revisao(base, 1), revisao(renomeado, 2)])).toBe(false);
    expect(celulasAlteradas(base.matriz, renomeado.matriz)).toContain('chat-da-task-servico');
  });

  it('campo vazio do cadastro some do documento e o eixo que ganha cadastro ganha o papel', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1);
    const sem = editarImpacto(base, 'chat-da-task', { descricao: '  ', rotulo: '' });
    expect(sem.matriz!.componentes[0]).not.toHaveProperty('descricao');
    expect(sem.matriz!.componentes[0]).not.toHaveProperty('rotulo');
    const v1 = documentoDeTeste();
    const rotulado = editarImpacto(v1, 'editor', { rotulo: 'ganha o editor no celular' });
    expect(rotulado.matriz!.componentes[0]).toEqual({ id: 'editor', nome: 'Editor', orientacao: 'Interface', rotulo: 'ganha o editor no celular', papel: 'componente' });
    expect(rotulado.contrato).toBe(1);
  });
});
