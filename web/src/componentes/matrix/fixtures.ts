import type { DocumentoMatrix, RegistroMatrix, RevisaoMatrix } from '../../api/matrix';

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
