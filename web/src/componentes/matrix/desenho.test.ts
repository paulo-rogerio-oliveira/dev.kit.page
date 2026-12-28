import type { DocumentoMatrix, RegistroMatrix, RevisaoMatrix } from '../../api/matrix';
import {
  adicionarAvaliacao, adicionarComponente, ajustar, AVALIACOES_PADRAO, cadastrarNoMapa, caminhoDaSeta, chipsDeEvidencia, colunas, definirEvidencia, definirResponsavel,
  desligarLayerNova, documentoDoDesenho, editarImpacto, evidenciasDoCartao, impactosAlterados, impactosComCadastroAlterado, LARGURA_DO_CARTAO, layersSemDecisao,
  lerDesenho, levarEixoDoMapa, ligarLayer, linhaDoCartao, mapaDaRevisao, MARCA_MAXIMA, marcaDoAutor, naoSeAplica, nomeDoArtefato, ordemDoOrganizar, organizar, pendenciasDoDesenho,
  posicoesEfetivas, relacionar, removerAvaliacaoNova, responsaveisDoCartao, rotuloDaAvaliacao, rotuloSemDecisao, textoDaAvaliacao, textoDaEvidencia, alturaEstimada,
  acumularRoda, ALTURA_DA_CONFIRMACAO, caminhoDaLigacao, jaImpacta, LARGURA_DA_CONFIRMACAO, posicaoDaConfirmacao, proximoZoom, relacaoDoGesto, rolagemDoArraste, zoomNoPonteiro,
} from './desenho';
import { cenarioDoDesenho, documentoDeTeste, documentoDeTesteV2 } from './fixtures';
import { celulasAlteradas, obrigacoesAlteradas, registroVigente, validarCelula } from './modelo';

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

  it('Ajustar cabe os cartões na área entre 50% e 150%', () => {
    expect(ajustar({ a: { x: 0, y: 0 }, b: { x: 2000, y: 0 } }, { a: 200, b: 200 }, 800, 600).zoom).toBe(0.5);
    expect(ajustar({ a: { x: 16, y: 16 } }, { a: 100 }, 1200, 900).zoom).toBe(1.5);
    expect(ajustar({}, {}, 800, 600)).toEqual({ zoom: 1, x: 0, y: 0 });
  });
});

describe('operações do desenho, as mesmas do devcli', () => {
  it('ligar a layer sem decisão cria a célula com o id da coordenada, os donos do cartão e a avaliação a definir; a avaliação na porta de baixo a completa', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1);
    const ligado = ligarLayer(base, [revisao(base)], 'contratos', 'devcli', '2026-12-09');
    const celula = ligado.matriz!.celulas.find(x => x.id === 'contratos-devcli')!;
    expect(celula).toMatchObject({ componente: 'contratos', layer: 'devcli', aplicavel: true, obrigacao: 'alterar', justificativa: 'transporta o work item anexado',
      origem: 'desenho do projeto no Page em 2026-12-09', responsaveis: [{ id: 'item-1', item: 1 }] });
    const cartao = ler(ligado).cartoes[1];
    expect(cartao.avaliacoes.map(textoDaAvaliacao)).toContain('Avaliação a definir');
    expect(pendenciasDoDesenho(ligado)).toEqual(['Contratos e sincronização de projetos × devcli: falta a avaliação — solte uma avaliação na porta de baixo ou use + Avaliação no impacto.']);
    const avaliado = adicionarAvaliacao(ligado, base, 'contratos', AVALIACOES_PADRAO[0], ['devcli'], '2026-12-09');
    expect(avaliado.matriz!.celulas.find(x => x.id === 'contratos-devcli')!.obrigacoes).toEqual([{ id: 'contratos-devcli.1', texto: 'Avaliação de código',
      origem: 'desenho do projeto no Page em 2026-12-09', criterio: AVALIACOES_PADRAO[0].criterio, evidenciaEsperada: 'Log de testes' }]);
    expect(pendenciasDoDesenho(avaliado)).toEqual([]);
    expect(avaliado.matriz!.celulas.map(validarCelula).filter(Boolean)).toEqual([]);
    expect(rotuloDaAvaliacao(ler(avaliado).cartoes[1].avaliacoes[1], ler(avaliado).cartoes[1].layers)).toBe('Avaliação de código · devcli');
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

  it('não se aplica exige o motivo; a layer ligada e não salva volta a "sem decisão"; reativar conserva o id', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1), h = [revisao(base)];
    expect(() => naoSeAplica(base, h, 'contratos', 'devcli', ' ')).toThrow(/motivo/);
    const decidido = naoSeAplica(base, h, 'contratos', 'devcli', 'sem comando novo', '2026-12-09');
    expect(decidido.matriz!.celulas.find(x => x.id === 'contratos-devcli')).toMatchObject({ aplicavel: false, justificativa: 'sem comando novo',
      obrigacoes: [{ id: 'contratos-devcli.1', texto: 'sem comando novo', criterio: 'Não se aplica nesta demanda.', evidenciaEsperada: 'Motivo registrado na célula.' }] });
    expect(ler(decidido).cartoes[1].layers.find(l => l.layer === 'devcli')).toMatchObject({ estado: 'nao-se-aplica', motivo: 'sem comando novo' });
    const ligado = ligarLayer(base, h, 'contratos', 'devcli');
    expect(desligarLayerNova(ligado, base, 'contratos', 'devcli')).toEqual(base);
    expect(desligarLayerNova(base, base, 'chat-da-task', 'servico')).toBe(base);
    const reativado = ligarLayer(base, h, 'chat-da-task', 'catalogo');
    expect(reativado.matriz!.celulas.find(x => x.componente === 'chat-da-task' && x.layer === 'catalogo')).toMatchObject({ id: 'chat-da-task-catalogo', aplicavel: true,
      justificativa: 'recebe work item como recurso' });
    const antiga = structuredClone(base);
    antiga.matriz!.celulas.push({ ...antiga.matriz!.celulas[0], id: 'imp-antigo', componente: 'contratos', layer: 'devcli' });
    expect(ligarLayer(base, [revisao(antiga), revisao(base, 2)], 'contratos', 'devcli').matriz!.celulas.at(-1)!.id).toBe('imp-antigo');
  });

  it('o componente arrastado entra sem células nem rótulo; a layer ligada a ele pede o responsável', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1), prontidao = c.mapa.mapa!.componentes.find(x => x.id === 'prontidao')!;
    const com = adicionarComponente(base, { ...prontidao, rotulo: 'não vem do mapa' });
    expect(com.matriz!.componentes.at(-1)).toEqual(prontidao);
    expect(adicionarComponente(com, prontidao)).toBe(com);
    const ligado = adicionarAvaliacao(ligarLayer(com, [revisao(base)], 'prontidao', 'servico'), base, 'prontidao', AVALIACOES_PADRAO[0], ['servico']);
    expect(pendenciasDoDesenho(ligado)).toEqual(['Prontidão da matriz e disparo × Serviço: falta o responsável da layer ligada — defina no impacto.']);
    expect(pendenciasDoDesenho(definirResponsavel(ligado, 'prontidao', { id: 'item-3', item: 3 }))).toEqual([]);
  });

  it('não se aplica num cartão novo pede o dono, como a prontidão do disparo; a não aplicação já salva sem dono não trava outra edição', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1), h = [revisao(base)];
    const prontidao = c.mapa.mapa!.componentes.find(x => x.id === 'prontidao')!;
    // O cartão recém-arrastado não tem dono em nenhuma célula: a decisão "não se aplica" nasce sem responsável.
    const decidido = naoSeAplica(adicionarComponente(base, prontidao), h, 'prontidao', 'catalogo', 'sem skill nova neste impacto', '2026-12-09');
    expect(decidido.matriz!.celulas.find(x => x.id === 'prontidao-catalogo')).toMatchObject({ aplicavel: false, responsaveis: [] });
    expect(pendenciasDoDesenho(decidido, base)).toEqual(['Prontidão da matriz e disparo × Catálogo: falta o responsável da decisão “não se aplica” — defina no impacto.']);
    // O responsável escolhido no impacto vale também para a não aplicação (RegrasProntidaoMatrix: "inclusive na não aplicação").
    const comDono = definirResponsavel(decidido, 'prontidao', { id: 'item-2', item: 2 });
    expect(comDono.matriz!.celulas.find(x => x.id === 'prontidao-catalogo')!.responsaveis).toEqual([{ id: 'item-2', item: 2 }]);
    expect(pendenciasDoDesenho(comDono, base)).toEqual([]);
    // A não aplicação salva sem dono (a API a aceita) não trava a edição de outro impacto; sem a base, toda ela é cobrada.
    const legado = structuredClone(base);
    legado.matriz!.celulas.find(x => x.id === 'chat-da-task-catalogo')!.responsaveis = [];
    const rotulado = editarImpacto(legado, 'campos', { rotulo: 'lê o anexo' });
    expect(pendenciasDoDesenho(rotulado, legado)).toEqual([]);
    expect(pendenciasDoDesenho(rotulado)).toEqual(['Chat da task × Catálogo: falta o responsável da decisão “não se aplica” — defina no impacto.']);
  });

  it('o eixo de um mapa mais novo leva a matriz a essa revisão do mapa, no arraste e no "+ Layer"; o que a matriz já tem não muda', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1);
    const r2 = cadastrarNoMapa(c.mapa, 'layer', { id: 'api', nome: 'API' }, 'demonstracao', '2026-12-09T10:00:00Z');
    const mapas = [revisao(c.mapa, 1), revisao(r2, 2)];
    const api = r2.mapa!.layers.find(x => x.id === 'api')!;
    const comApi = levarEixoDoMapa(base, api, 'layers', mapas);
    expect(base.matriz!.revisaoDoMapa).toBe(1);
    expect(comApi.matriz!.revisaoDoMapa).toBe(2);
    expect(comApi.matriz!.layers.at(-1)).toMatchObject({ id: 'api', nome: 'API', papel: 'layer' });
    // Ligada, a layer nova não deixa a matriz apontar para um mapa sem ela (a prontidão recusaria "Eixo da matriz ausente na revisão do mapa").
    const ligada = ligarLayer(comApi, [revisao(base)], 'campos', 'api');
    const fixado = mapaDaRevisao(mapas, ligada.matriz!.revisaoDoMapa)!;
    expect(ligada.matriz!.layers.every(l => fixado.layers.some(x => x.id === l.id))).toBe(true);
    // O eixo que já está no mapa fixado não muda a referência; o que a matriz já tem não muda nada.
    const prontidao = c.mapa.mapa!.componentes.find(x => x.id === 'prontidao')!;
    expect(levarEixoDoMapa(base, prontidao, 'componentes', mapas).matriz!.revisaoDoMapa).toBe(1);
    expect(levarEixoDoMapa(base, base.matriz!.layers[0], 'layers', mapas)).toBe(base);
  });

  it('a evidência da avaliação vale para as obrigações do grupo e só derruba o resultado delas', () => {
    const c = cenarioDoDesenho(), base = c.matriz(1);
    const depois = definirEvidencia(base, ['chat-da-task-servico.1', 'chat-da-task-devcli.1'], 'ChatDaTaskTests · log de testes e cobertura');
    expect([...obrigacoesAlteradas(base, depois)].map(x => x.replace('\u0000', ' '))).toEqual(['chat-da-task-servico chat-da-task-servico.1', 'chat-da-task-devcli chat-da-task-devcli.1']);
    expect(() => definirEvidencia(base, ['chat-da-task-servico.1'], '')).toThrow();
  });

  it('a relação nova liga dois componentes do mapa com todos os campos; o id é origem-destino e não se repete', () => {
    const c = cenarioDoDesenho();
    const r = { origem: 'campos', destino: 'mensagens', layers: ['servico'], gatilho: 'lê o anexo', motivo: 'a fila leva o anexo', propagacao: 'entrega ao agente', verificacao: 'Log da entrega' };
    const um = relacionar(c.mapa, r);
    expect(um.relacao.id).toBe('campos-mensagens');
    expect(relacionar(um.documento, r).relacao.id).toBe('campos-mensagens-2');
    expect(() => relacionar(c.mapa, { ...r, verificacao: '' })).toThrow(/verificação/);
    expect(() => relacionar(c.mapa, { ...r, destino: 'campos' })).toThrow(/diferentes/);
  });

  it('o componente novo do mapa tem o usuário como autor e o papel da lista; o id não se repete', () => {
    const c = cenarioDoDesenho();
    const novo = cadastrarNoMapa(c.mapa, 'componente', { id: 'anexos', nome: 'Anexos do item', descricao: 'Upload e leitura' }, 'demonstracao', '2026-12-09T11:00:00Z');
    expect(novo.mapa!.componentes.at(-1)).toEqual({ id: 'anexos', nome: 'Anexos do item', orientacao: '', descricao: 'Upload e leitura', papel: 'componente',
      autor: { tipo: 'usuario', nome: 'demonstracao', em: '2026-12-09T11:00:00Z' } });
    const layer = cadastrarNoMapa(c.mapa, 'layer', { id: 'api', nome: 'API' }, 'demonstracao');
    expect(layer.mapa!.layers.at(-1)).toMatchObject({ id: 'api', papel: 'layer', autor: { tipo: 'usuario' } });
    expect(layer.mapa!.layers.at(-1)).not.toHaveProperty('descricao');
    expect(() => cadastrarNoMapa(c.mapa, 'layer', { id: 'servico', nome: 'Outro' }, 'demonstracao')).toThrow(/já existe/);
    expect(() => cadastrarNoMapa(c.mapa, 'componente', { id: 'com espaço', nome: 'X' }, 'demonstracao')).toThrow(/identificador/);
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

describe('navegação com o mouse (repo-e-matriz · item 5): as contas do desktop', () => {
  it('a roda amplia no ponteiro: o ponto do desenho sob ele fica no mesmo lugar da área visível', () => {
    // O ponteiro em (200, 100) da área, sem rolagem, a 100%: o ponto do desenho (200, 100) fica sob ele a 110%.
    expect(zoomNoPonteiro(1, 1.1, { x: 200, y: 100 }, { x: 0, y: 0 })).toEqual({ zoom: 1.1, rolagem: { x: 20, y: 10 } });
    // Com a área rolada: o ponto (500, 260) do desenho a 120% está em (300, 120) da área; a 80%, continua ali.
    const r = zoomNoPonteiro(1.2, 0.8, { x: 300, y: 120 }, { x: 300, y: 192 });
    expect(r.zoom).toBe(0.8);
    expect({ x: (r.rolagem.x + 300) / 0.8, y: (r.rolagem.y + 120) / 0.8 }).toEqual({ x: 500, y: 260 });
    // A rolagem nunca fica negativa (o ponto perto da origem reduzindo).
    expect(zoomNoPonteiro(1, 0.5, { x: 400, y: 300 }, { x: 0, y: 0 }).rolagem).toEqual({ x: 0, y: 0 });
  });

  it('no limite do zoom (50% e 150%) a roda não muda a escala nem a rolagem', () => {
    expect(zoomNoPonteiro(1.5, 1.6, { x: 200, y: 100 }, { x: 33, y: 44 })).toEqual({ zoom: 1.5, rolagem: { x: 33, y: 44 } });
    expect(zoomNoPonteiro(0.5, 0.4, { x: 200, y: 100 }, { x: 33, y: 44 })).toEqual({ zoom: 0.5, rolagem: { x: 33, y: 44 } });
  });

  it('a roda: um clique do mouse é um passo (para cima amplia); o trackpad acumula até o limiar; trocar de sentido recomeça', () => {
    expect(acumularRoda(0, -100)).toEqual({ passo: 1, acumulado: 0 });
    expect(acumularRoda(0, 120)).toEqual({ passo: -1, acumulado: 0 });
    expect(acumularRoda(0, 0)).toEqual({ passo: 0, acumulado: 0 });
    // Trackpad: eventos de 4 px não mudam o zoom um a um; passam a um passo só ao somar 50 px.
    let a = { passo: 0, acumulado: 0 };
    const passos: number[] = [];
    for (let i = 0; i < 13; i++) { a = acumularRoda(a.acumulado, -4); passos.push(a.passo); }
    expect(passos.filter(Boolean)).toEqual([1]);
    expect(passos.indexOf(1)).toBe(12);
    // A soma de um sentido não vale para o outro; linhas (deltaMode 1) contam 40 px.
    expect(acumularRoda(-40, 30)).toEqual({ passo: 0, acumulado: 30 });
    expect(acumularRoda(0, 2, 1)).toEqual({ passo: -1, acumulado: 0 });
  });

  it('o zoom anda na grade de 10%: depois do Ajustar (103%), + vai a 110% e − a 100%; sempre entre 50% e 150%', () => {
    expect([proximoZoom(1.03, 1), proximoZoom(1.03, -1)]).toEqual([1.1, 1]);
    expect([proximoZoom(1, 1), proximoZoom(1, -1), proximoZoom(1.1, 1), proximoZoom(0.7, -1)]).toEqual([1.1, 0.9, 1.2, 0.6]);
    expect([proximoZoom(1.5, 1), proximoZoom(0.5, -1), proximoZoom(0.53, -1)]).toEqual([1.5, 0.5, 0.5]);
  });

  it('arrastar o fundo: a área acompanha o ponteiro e a rolagem nunca fica negativa', () => {
    expect(rolagemDoArraste({ x: 100, y: 80 }, { x: 500, y: 400 }, { x: 420, y: 340 })).toEqual({ x: 180, y: 140 });
    expect(rolagemDoArraste({ x: 10, y: 5 }, { x: 500, y: 400 }, { x: 600, y: 480 })).toEqual({ x: 0, y: 0 });
  });
});

describe('o vínculo visual pela porta de impacto (repo-e-matriz · item 5): a regra do desktop (TracarSeta)', () => {
  const mapa = () => cenarioDoDesenho().mapa.mapa!;

  it('a relação do gesto: as layers ligadas da origem, o gatilho pelo rótulo dela, a orientação pelo do destino e a verificação', () => {
    expect(relacaoDoGesto(ler(), mapa(), 'campos', 'mensagens', '  a fila leva o anexo lido ')).toEqual({ origem: 'campos', destino: 'mensagens', layers: ['servico', 'devcli'],
      gatilho: 'lê o anexo sem mudar o estado', motivo: 'a fila leva o anexo lido', propagacao: 'entrega o work item ao agente',
      verificacao: 'Conferir Mensagens do Orquestrador às tasks quando Campos e transição do work item muda.' });
  });

  it('sem motivo, o motivo é a frase da seta; sem rótulo, o gatilho e a orientação vêm do nome e do motivo', () => {
    const doc = editarImpacto(editarImpacto(cenarioDoDesenho().matriz(1), 'campos', { rotulo: '' }), 'mensagens', { rotulo: '' });
    const r = relacaoDoGesto(ler(doc), mapa(), 'campos', 'mensagens', '   ');
    expect(r.motivo).toBe('Campos e transição do work item impacta Mensagens do Orquestrador às tasks.');
    expect(r.gatilho).toBe('alteração em Campos e transição do work item');
    expect(r.propagacao).toBe(r.motivo);
    // A relação passa pelas regras do Relacionar (todos os campos preenchidos).
    expect(relacionar(cenarioDoDesenho().mapa, r).relacao.id).toBe('campos-mensagens');
  });

  it('recusa a origem sem layer ligada, o mesmo cartão e o cartão fora do desenho', () => {
    const doc = cenarioDoDesenho().matriz(1);
    const semLayer = { ...doc, matriz: { ...doc.matriz!, celulas: doc.matriz!.celulas.filter(c => c.componente !== 'campos' || !c.aplicavel) } };
    expect(() => relacaoDoGesto(ler(semLayer), mapa(), 'campos', 'mensagens', ''))
      .toThrow('Ligue uma layer em Campos e transição do work item antes de relacioná-lo: a relação vale nas layers ligadas da origem.');
    expect(() => relacaoDoGesto(ler(), mapa(), 'campos', 'campos', '')).toThrow('A relação liga dois componentes diferentes.');
    expect(() => relacaoDoGesto(ler(), mapa(), 'campos', 'prontidao', '')).toThrow('Ligue dois impactos do desenho.');
  });

  it('o desenho já impacta: a seta do mapa fixado entre os dois, na direção dela', () => {
    expect(jaImpacta(ler(), 'chat-da-task', 'contratos')).toBe(true);
    expect(jaImpacta(ler(), 'contratos', 'chat-da-task')).toBe(false);
    expect(jaImpacta(ler(), 'campos', 'mensagens')).toBe(false);
  });

  it('a seta tracejada sai do meio da lateral direita da origem e segue o ponteiro; sobre o alvo, chega no meio da lateral esquerda dele', () => {
    const origem = { x: 301, y: 430, altura: 200 }, alvo = { x: 590, y: 300, altura: 180 };
    const solta = caminhoDaLigacao(origem, { x: 700, y: 520 });
    expect(solta.inicio).toEqual({ x: 301 + LARGURA_DO_CARTAO, y: 530 });
    expect(solta.fim).toEqual({ x: 700, y: 520 });
    const noAlvo = caminhoDaLigacao(origem, { x: 700, y: 520 }, alvo);
    expect(noAlvo.fim).toEqual({ x: 590, y: 390 });
    expect(noAlvo.d.startsWith('M 551 530 C ')).toBe(true);
    expect(noAlvo.d.endsWith(' 590 390')).toBe(true);
  });

  it('a confirmação abre à direita do alvo; sem lugar, à esquerda, acima ou abaixo, sem cobrir o alvo nem a origem da seta', () => {
    const alvo = { x: 590, y: 300, altura: 180 }, campos = { x: 301, y: 430, altura: 200 }, chat = { x: 16, y: 150, altura: 200 };
    const area = (largura: number, altura = 696) => ({ x: 0, y: 0, largura, altura });
    expect(posicaoDaConfirmacao(alvo, campos, 1, area(1400))).toEqual({ x: 590 + 250 + 18, y: 300 });
    // Sem lugar à direita e a origem longe: à esquerda do alvo.
    expect(posicaoDaConfirmacao(alvo, chat, 1, area(900))).toEqual({ x: 590 - 18 - LARGURA_DA_CONFIRMACAO, y: 300 });
    // A esquerda cobriria a origem (Campos, embaixo à esquerda): acima do alvo, trazida para dentro da parte visível.
    const acima = posicaoDaConfirmacao(alvo, campos, 1, area(880));
    expect(acima).toEqual({ x: 880 - LARGURA_DA_CONFIRMACAO, y: 300 - 18 - ALTURA_DA_CONFIRMACAO });
    // Sem lugar acima (o alvo no topo): embaixo dele.
    expect(posicaoDaConfirmacao({ x: 590, y: 30, altura: 180 }, { x: 301, y: 30, altura: 200 }, 1, area(880))).toEqual({ x: 580, y: 228 });
    // Com zoom, a posição acompanha a escala do desenho; sem a medida da área (antes do layout), à direita.
    expect(posicaoDaConfirmacao(alvo, campos, 0.5, area(1400))).toEqual({ x: 420 + 18, y: 150 });
    expect(posicaoDaConfirmacao(alvo, campos, 1, area(0, 0))).toEqual({ x: 858, y: 300 });
  });
});
