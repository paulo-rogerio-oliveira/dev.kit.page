import { api, ErroDaApi, mensagemDaFalha } from '../../api/cliente';
import type { GestoDoDesenho, RevisaoMatrix, ResultadoDoGesto } from '../../api/matrix';
import type { CartaoDoDesenho } from './desenho';
import type { EdicaoDaMatrix } from './useEdicaoMatrix';

/** O que um gesto devolveu: os dois documentos do rascunho (já postos na edição) e o que o gesto decidiu ou traçou; ou a recusa, com o motivo. */
export type DesfechoDoGesto = { resultado: ResultadoDoGesto } | { erro: string };

/**
 * O cartão que não tem de onde derivar a célula (nenhuma avaliação ativa e nenhuma célula com dono): ligar uma layer nele pede a decisão
 * do dev — o dono e a frase da célula mínima — em vez de tomá-los de outro cartão. É a mesma pergunta que a API faz ao aplicar o gesto
 * (GestosDoDesenhoMatrix.PedeCelulaMinima); aqui só decide se o popover abre antes.
 */
export const pedeCelulaMinima = (c: Pick<CartaoDoDesenho, 'avaliacoes' | 'responsaveis'>) => !c.avaliacoes.length && !c.responsaveis.length;

/**
 * (projeto visual · item 9) Os gestos do desenho pela API (matrix-gesto-v1): cada gesto parte dos documentos em edição — o mapa do rascunho,
 * ou a revisão atual do journal — e devolve os dois; a edição guarda o resultado e o Salvar mapa e matriz o grava. As regras são as da API
 * (as mesmas do desktop e do devcli): aqui só a chamada, a recusa e o rascunho.
 */
export function useGestosDoDesenho({ token, edicao: e, mapas, aplicacao }: { token: string; edicao: EdicaoDaMatrix; mapas: RevisaoMatrix[]; aplicacao: string }) {
  const mapaAtual = mapas[mapas.length - 1];
  async function aplicar(gesto: Omit<GestoDoDesenho, 'mapa' | 'matriz'>): Promise<DesfechoDoGesto> {
    if (!mapaAtual || !e.documento.matriz) return { erro: 'O mapa da aplicação não foi carregado.' };
    const mapa = e.mapa?.documento ?? mapaAtual.documento;
    try {
      const r = await api.gestoDoDesenho(token, { aplicacao, id: e.documento.id }, { ...gesto, mapa, matriz: e.documento });
      // O mapa igual ao do journal não vira rascunho: a matriz o lê de lá, e o gesto composto grava só a matriz.
      e.mudarDupla(JSON.stringify(r.mapa) === JSON.stringify(mapaAtual.documento) ? null
        : { versaoEsperada: e.mapa?.versaoEsperada ?? mapaAtual.versao, documento: r.mapa }, r.matriz);
      return { resultado: r };
    } catch (falha) {
      const status = falha instanceof ErroDaApi ? falha.status : 0;
      return { erro: status === 0 ? 'Sem conexão: o gesto não foi aplicado. Reconecte e repita.' : status === 401 ? 'Sessão expirada: entre de novo para planejar pelo desenho.'
        : status === 403 ? 'Aplicar o gesto exige editor ou dono da matriz.'
          : status === 404 ? `Este servidor não serve os gestos do desenho (recurso matrix-gesto-v1) ou a matriz não existe mais: ${mensagemDaFalha(falha)}` : mensagemDaFalha(falha) };
    }
  }
  return { aplicar };
}
export type GestosDoDesenho = ReturnType<typeof useGestosDoDesenho>;
