import type { CelulaMatrix, DesenhoMatrix, DocumentoMatrix, EixoMatrix, RegistroMatrix, RevisaoMatrix } from '../../api/matrix';

export const documentoDeTeste = (): DocumentoMatrix => ({
  contrato: 1, aplicacao: 'demo', tipo: 'matriz', id: 'matrix', projeto: 'matrix',
  matriz: { revisaoDoMapa: 1, componentes: [{ id: 'editor', nome: 'Editor', orientacao: 'Interface' }],
    layers: [{ id: 'page', nome: 'Page', orientacao: '' }, { id: 'api', nome: 'API', orientacao: '' }],
    celulas: [
      { id: 'imp-page', componente: 'editor', layer: 'page', obrigacao: 'alterar', aplicavel: true,
        justificativa: 'Editar no celular', origem: 'mapa r1', responsaveis: [{ id: 'item-4', item: 4 }], criterio: 'Validar em 390 px', evidenciaEsperada: 'Captura real' },
      { id: 'imp-api', componente: 'editor', layer: 'api', obrigacao: 'preservar', aplicavel: true,
        justificativa: 'Preservar contrato', origem: 'mapa r1', responsaveis: [{ id: 'item-2', item: 2 }], criterio: 'API compatível', evidenciaEsperada: 'Teste da API' },
    ] },
});
/** A mesma matriz no contrato 2, como a API devolve com o cabeçalho matrix-v2: a original é a ".1" e a célula do Page tem mais duas obrigações. */
export const documentoDeTesteV2 = (): DocumentoMatrix => ({
  contrato: 2, aplicacao: 'demo', tipo: 'matriz', id: 'matrix', projeto: 'matrix',
  matriz: { revisaoDoMapa: 1, componentes: [{ id: 'editor', nome: 'Editor', orientacao: 'Interface' }],
    layers: [{ id: 'page', nome: 'Page', orientacao: '' }, { id: 'api', nome: 'API', orientacao: '' }],
    celulas: [
      { id: 'imp-page', componente: 'editor', layer: 'page', obrigacao: 'alterar', aplicavel: true,
        justificativa: 'Editar no celular', origem: 'mapa r1', responsaveis: [{ id: 'item-4', item: 4 }], obrigacoes: [
          { id: 'imp-page.1', texto: 'Editar no celular', origem: 'mapa r1', criterio: 'Validar em 390 px', evidenciaEsperada: 'Captura real' },
          { id: 'imp-page.2', texto: 'Mostrar resultado por célula', origem: 'mapa r1', criterio: 'Cartão por obrigação', evidenciaEsperada: 'Teste da avaliação' },
          { id: 'imp-page.3', texto: 'Conferir o resultado com usuário real', origem: 'acrescentada no Page em 2026-12-07', criterio: 'Rodar com usuário real', evidenciaEsperada: 'Registro da sessão' },
        ] },
      { id: 'imp-api', componente: 'editor', layer: 'api', obrigacao: 'preservar', aplicavel: true,
        justificativa: 'Preservar contrato', origem: 'mapa r1', responsaveis: [{ id: 'item-2', item: 2 }],
        obrigacoes: [{ id: 'imp-api.1', texto: 'Preservar contrato', origem: 'mapa r1', criterio: 'API compatível', evidenciaEsperada: 'Teste da API' }] },
    ] },
});
export const revisaoDeTeste = (documento = documentoDeTeste(), versao = 1): RevisaoMatrix => ({
  documento, versao, autor: 'demonstracao', em: '2026-11-10T10:00:00Z',
  });
/** Um registro do stream (avaliação, comprovação ou aceite) da célula imp-page; a obrigação em branco vale para a ".1". */
export const registroDeTeste = (r: Partial<RegistroMatrix> = {}): DocumentoMatrix => ({
  contrato: r.tipo === 'aceite' ? 2 : 1, aplicacao: 'demo', tipo: 'registro', id: 'matrix', projeto: 'matrix',
  registro: { celula: 'imp-page', revisaoDaDefinicao: 1, responsavel: 'item-4', tipo: 'avaliacao', resultado: 'atendido',
    justificativa: 'Pedido e cenário conferidos', evidencias: ['log do cenário'], shas: { repo: 'a'.repeat(40) },
    evento: 'gatilho:123', sessaoAvaliada: 'task-demo', avaliador: 7, revisaoEfetiva: 1, revisaoDoContexto: 1, revisaoDaEntrega: 'manifesto imutável', ...r },
});
export const revisaoDoRegistro = (r: Partial<RegistroMatrix> = {}, versao = 1) => revisaoDeTeste(registroDeTeste(r), versao);

/**
 * O cenário ilustrativo das propostas do desenho (dados fictícios): a matriz de "Chat com work item como recurso" no contrato 2,
 * com o cadastro dos componentes (autor agente, você e do mapa), o rótulo de cada impacto, uma layer sem decisão (Contratos × devcli),
 * as layers não aplicáveis com motivo e as setas do mapa entre os impactos. Serve aos testes e à recaptura com a API real.
 */
export function cenarioDoDesenho(login = 'demonstracao', em = '2026-12-09T10:00:00Z') {
  const repositorios = ['https://example.test/demo/git.kit', 'https://example.test/demo/dev.kit.page'];
  const componentes: EixoMatrix[] = [
    { id: 'chat-da-task', nome: 'Chat da task', orientacao: 'Conversa da task', papel: 'componente', descricao: 'Conversa da task no desktop e no Board',
      autor: { tipo: 'agente', nome: 'Claude Code (planejamento)', em }, referenciaVisual: { projeto: 'github.com-paulo-rogerio-oliveira-git.kit', tela: 'agente-chat-seletor', versao: 3 } },
    { id: 'contratos', nome: 'Contratos e sincronização de projetos', orientacao: 'Contrato do host com a API', papel: 'componente', descricao: 'Ida e volta entre o host e a API' },
    { id: 'campos', nome: 'Campos e transição do work item', orientacao: 'Azure Boards', papel: 'componente', descricao: 'Leitura do item no Azure Boards' },
    { id: 'mensagens', nome: 'Mensagens do Orquestrador às tasks', orientacao: 'Fila da task', papel: 'componente', descricao: 'Fila de mensagens da task',
      autor: { tipo: 'usuario', nome: login, em } },
    { id: 'prontidao', nome: 'Prontidão da matriz e disparo', orientacao: 'Portões do projeto', papel: 'componente', descricao: 'Prontidão antes do disparo' },
  ];
  const layers: EixoMatrix[] = [['servico', 'Serviço'], ['desktop', 'Desktop'], ['board', 'Board'], ['devcli', 'devcli'], ['catalogo', 'Catálogo']]
    .map(([id, nome]) => ({ id, nome, orientacao: '' }));
  const rotulos: Record<string, string> = { 'chat-da-task': 'recebe work item como recurso', contratos: 'transporta o work item anexado',
    campos: 'lê o anexo sem mudar o estado', mensagens: 'entrega o work item ao agente', prontidao: 'libera o disparo' };
  const codigo = { texto: 'Avaliação de código', criterio: 'Código e testes do impacto conferidos pelo avaliador de código.' };
  const visual = { texto: 'Avaliação visual', criterio: 'Tela conferida com a proposta, nos temas e larguras afetados.' };
  const ligada = (componente: string, layer: string, item: number, avaliacao: { texto: string; criterio: string }, evidenciaEsperada: string): CelulaMatrix => ({
    id: `${componente}-${layer}`, componente, layer, obrigacao: 'alterar', aplicavel: true, justificativa: rotulos[componente], origem: 'planejamento do projeto',
    responsaveis: [{ id: `item-${item}`, item }], obrigacoes: [{ id: `${componente}-${layer}.1`, ...avaliacao, origem: 'planejamento do projeto', evidenciaEsperada }] });
  const naoSeAplica = (componente: string, layer: string, item: number, motivo: string): CelulaMatrix => ({
    id: `${componente}-${layer}`, componente, layer, obrigacao: 'verificar', aplicavel: false, justificativa: motivo, origem: 'planejamento do projeto',
    responsaveis: [{ id: `item-${item}`, item }], obrigacoes: [{ id: `${componente}-${layer}.1`, texto: motivo, origem: 'planejamento do projeto',
      criterio: 'Não se aplica nesta demanda.', evidenciaEsperada: 'Motivo registrado na célula.' }] });
  const celulas: CelulaMatrix[] = [
    ligada('chat-da-task', 'servico', 1, codigo, 'ChatDaTaskTests · log de testes'), ligada('chat-da-task', 'desktop', 1, visual, 'Recaptura claro e escuro · PNG'),
    ligada('chat-da-task', 'board', 1, visual, 'Recaptura claro e escuro · PNG'), ligada('chat-da-task', 'devcli', 1, codigo, 'ChatDaTaskTests · log de testes'),
    naoSeAplica('chat-da-task', 'catalogo', 1, 'sem skill nova neste impacto'),
    ligada('contratos', 'servico', 1, codigo, 'Ida e volta preserva o anexo'), ligada('contratos', 'board', 1, codigo, 'Ida e volta preserva o anexo'),
    naoSeAplica('contratos', 'desktop', 1, 'o desktop só lê pelo host'), naoSeAplica('contratos', 'catalogo', 1, 'sem skill nova neste impacto'),
    ligada('mensagens', 'servico', 2, codigo, 'Log da entrega'), ligada('mensagens', 'desktop', 2, codigo, 'Log da entrega'),
    naoSeAplica('mensagens', 'board', 2, 'o Board não envia a fila'), naoSeAplica('mensagens', 'devcli', 2, 'sem comando novo'), naoSeAplica('mensagens', 'catalogo', 2, 'sem skill nova neste impacto'),
    ligada('campos', 'servico', 2, codigo, 'CamposDoWorkItemTests'), ligada('campos', 'devcli', 2, codigo, 'CamposDoWorkItemTests'),
    naoSeAplica('campos', 'desktop', 2, 'sem tela nova'), naoSeAplica('campos', 'board', 2, 'sem tela nova'), naoSeAplica('campos', 'catalogo', 2, 'sem skill nova neste impacto'),
  ];
  const relacao = (origem: string, destino: string, layersDaRelacao: string[]) => ({ id: `${origem}-${destino}`, origem, destino, layers: layersDaRelacao,
    gatilho: rotulos[origem], motivo: `${rotulos[origem]} exige que ${destino} ${rotulos[destino]}`, propagacao: rotulos[destino], verificacao: 'Conferir o impacto no item responsável.' });
  const mapa: DocumentoMatrix = { contrato: 2, aplicacao: 'devkit', tipo: 'mapa', id: 'devkit', projeto: 'chat-recursos', mapa: {
    nome: 'dev.kit', repositorios, componentes, layers, relacoes: [
      relacao('chat-da-task', 'contratos', ['servico', 'board']), relacao('chat-da-task', 'campos', ['servico', 'devcli']),
      relacao('contratos', 'mensagens', ['servico', 'desktop']), relacao('prontidao', 'chat-da-task', ['servico']),
    ] } };
  const daMatriz = componentes.filter(c => c.id !== 'prontidao').map(c => ({ ...c, rotulo: rotulos[c.id] }));
  const matriz = (revisaoDoMapa: number): DocumentoMatrix => ({ contrato: 2, aplicacao: 'devkit', tipo: 'matriz', id: 'chat-recursos', projeto: 'chat-recursos',
    matriz: { revisaoDoMapa, componentes: daMatriz, layers, celulas } });
  // As posições da proposta: a origem à esquerda, os dois impactos dela na segunda coluna e o seguinte na terceira.
  const desenho: DesenhoMatrix = { aplicacao: 'devkit', matriz: 'chat-recursos', cartoes: [
    { componente: 'chat-da-task', x: 16, y: 150 }, { componente: 'contratos', x: 301, y: 30 }, { componente: 'campos', x: 301, y: 430 }, { componente: 'mensagens', x: 590, y: 300 },
  ] };
  return { mapa, matriz, desenho, repositorios };
}
