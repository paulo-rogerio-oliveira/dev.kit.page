import type { CelulaMatrix, EixoMatrix, GestoDoDesenho, RevisaoMatrix, ResponsavelMatrix, ResultadoDoGesto } from '../../api/matrix';
import { obrigacoesAtivasDa } from './modelo';

/**
 * (testes) A API FALSA dos gestos do desenho (matrix-gesto-v1): o bastante do que a API real devolve para o Board pôr o resultado no
 * rascunho dos dois documentos. As regras — as mesmas do desktop e do devcli — são da API e estão provadas nela (MatrixGestoTests): aqui
 * só a forma do resultado de cada gesto, sem gravar nada, como a rota dos gestos.
 */
export function gestosFalsos(historico: RevisaoMatrix[] = [], login = 'demonstracao', em = '2026-12-09T10:00:00Z') {
  return async (_token: string, _alvo: { aplicacao: string; id: string }, g: GestoDoDesenho): Promise<ResultadoDoGesto> => {
    const mapa = structuredClone(g.mapa), matriz = structuredClone(g.matriz), m = matriz.matriz!, mp = mapa.mapa!;
    const autor = { tipo: 'usuario' as const, nome: login, em };
    const ORIGEM_DA_CELULA_MINIMA = 'célula mínima do planejamento pelo desenho';
    const doPedido = (texto: string, d: ResponsavelMatrix) => `${texto} do pedido do item${d.item ? ` ${d.item}` : ''}.`;
    /** O dono: o mais frequente nas células do componente e, sem nenhuma, o da matriz (GestosDoDesenhoMatrix.Dono). */
    const maisFrequente = (celulas: CelulaMatrix[]): ResponsavelMatrix | null => {
      const n = new Map<string, number>();
      for (const c of celulas) for (const r of c.responsaveis) n.set(r.id, (n.get(r.id) ?? 0) + 1);
      const topo = [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      return celulas.flatMap(c => c.responsaveis).find(r => r.id === topo) ?? null;
    };
    const coordenada = (componente: string, layer: string) => m.celulas.find(c => c.componente === componente && c.layer === layer);
    const idDaCelula = (componente: string, layer: string) =>
      [...historico.flatMap(r => r.documento.matriz?.celulas ?? []), ...m.celulas].find(c => c.componente === componente && c.layer === layer)?.id ?? `${componente}-${layer}`;
    const pôr = (celula: CelulaMatrix) => {
      m.celulas = m.celulas.some(c => c.id === celula.id) ? m.celulas.map(c => c.id === celula.id ? celula : c) : [...m.celulas, celula];
    };
    /** A layer na matriz: a que já está fica; a do mapa entra com o cadastro; a que só existe no gesto nasce no mapa (ComLayer). */
    const comLayer = (layer: string, nome?: string | null) => {
      if (m.layers.some(l => l.id === layer)) return;
      if (!mp.layers.some(l => l.id === layer)) mp.layers.push({ id: layer, nome: nome ?? layer, orientacao: '', papel: 'layer', autor });
      m.layers.push(mp.layers.find(l => l.id === layer)!);
    };
    const naoSeAplica = (componente: string, layer: string, motivo: string, dono: ResponsavelMatrix | null) => {
      comLayer(layer, g.nome);
      const existente = coordenada(componente, layer);
      const responsavel = existente?.responsaveis.length ? null : dono
        ?? maisFrequente(m.celulas.filter(c => c.componente === componente)) ?? maisFrequente(m.celulas);
      pôr(existente ? { ...existente, aplicavel: false, justificativa: motivo, responsaveis: responsavel ? [...existente.responsaveis, responsavel] : existente.responsaveis }
        : { id: idDaCelula(componente, layer), componente, layer, obrigacao: 'verificar', aplicavel: false, justificativa: motivo, origem: ORIGEM_DA_CELULA_MINIMA,
          responsaveis: [responsavel!], criterio: 'Não se aplica nesta demanda.', evidenciaEsperada: 'Motivo registrado na célula.' });
    };

    switch (g.tipo) {
      case 'criar-cartao': {
        const eixo = mp.componentes.find(c => c.id === g.componente)!;
        if (!m.componentes.some(c => c.id === eixo.id)) m.componentes.push({ ...eixo, ...(g.rotulo ? { rotulo: g.rotulo } : {}) });
        break;
      }
      case 'cadastrar-eixo': {
        const novo: EixoMatrix = { id: g.componente!, nome: g.nome!, orientacao: '', papel: g.papel === 'layer' ? 'layer' : 'componente', autor };
        if (g.descricao) novo.descricao = g.descricao;
        const lista = g.papel === 'layer' ? mp.layers : mp.componentes;
        const i = lista.findIndex(e => e.id === g.componente);
        if (i < 0) lista.push(novo); else lista[i] = { ...lista[i], ...novo };
        break;
      }
      case 'ligar-layer': {
        comLayer(g.layer!, g.nome);
        const responsavel = g.dono ?? maisFrequente(m.celulas.filter(c => c.componente === g.componente)) ?? maisFrequente(m.celulas);
        if (!responsavel) throw new Error('Sem dono para a layer: atribua o responsável (a célula ligada precisa de dono).');
        const existente = coordenada(g.componente!, g.layer!);
        const nome = m.layers.find(l => l.id === g.layer)!.nome, rotulo = m.componentes.find(c => c.id === g.componente)!.rotulo;
        const frase = g.frase?.trim() || (rotulo ? `${nome} impactada: “${rotulo}”.` : `${nome} impactada pela alteração do componente.`);
        if (existente) { pôr({ ...existente, aplicavel: true, justificativa: frase }); break; }
        const id = idDaCelula(g.componente!, g.layer!), origem = ORIGEM_DA_CELULA_MINIMA;
        // Sem frase informada, a célula vale para as avaliações do cartão: a primeira é a ".1" e as demais entram depois.
        const avaliacoes = g.frase?.trim() ? [] : [...new Map(m.celulas.filter(c => c.componente === g.componente && c.aplicavel).flatMap(c => obrigacoesAtivasDa(c))
          .map(o => [JSON.stringify([o.texto, o.criterio, o.evidenciaEsperada]), o])).values()];
        pôr(avaliacoes.length
          ? { id, componente: g.componente!, layer: g.layer!, obrigacao: 'alterar', aplicavel: true, justificativa: frase, origem, responsaveis: [responsavel],
            obrigacoes: avaliacoes.map((a, i) => ({ id: `${id}.${i + 1}`, texto: a.texto, origem, criterio: a.criterio, evidenciaEsperada: a.evidenciaEsperada })) }
          : { id, componente: g.componente!, layer: g.layer!, obrigacao: 'alterar', aplicavel: true, justificativa: frase, origem, responsaveis: [responsavel],
            criterio: doPedido('Os critérios de verificação', responsavel), evidenciaEsperada: doPedido('As evidências esperadas', responsavel) });
        break;
      }
      case 'nao-se-aplica':
        naoSeAplica(g.componente!, g.layer!, g.motivo!, g.dono ?? null);
        break;
      case 'decidir-as-demais': {
        const sem = m.layers.filter(l => !m.celulas.some(c => c.componente === g.componente && c.layer === l.id));
        for (const l of sem) naoSeAplica(g.componente!, l.id, g.motivo!, g.dono ?? null);
        return { mapa, matriz, decididas: sem.map(l => l.nome), relacao: null };
      }
      case 'tracar-seta': {
        const origem = g.componente!, destino = g.destino!;
        const nome = (id: string) => m.componentes.find(c => c.id === id)?.nome ?? id, rotuloDe = (id: string) => m.componentes.find(c => c.id === id)?.rotulo;
        const layers = [...new Set(m.celulas.filter(c => c.componente === origem && c.aplicavel).map(c => c.layer))].filter(l => mp.layers.some(e => e.id === l));
        if (!layers.length) throw new Error(`Ligue uma layer em ${origem} antes de relacioná-lo: a relação vale nas layers ligadas da origem.`);
        let relacao = mp.relacoes.find(r => r.origem === origem && r.destino === destino);
        if (!relacao) {
          const base = `${origem}-${destino}`;
          let id = base;
          for (let n = 2; mp.relacoes.some(r => r.id === id); n++) id = `${base}-${n}`;
          relacao = { id, origem, destino, layers, gatilho: rotuloDe(origem) || `alteração em ${nome(origem)}`, motivo: g.motivo!.trim(),
            propagacao: rotuloDe(destino) || g.motivo!.trim(), verificacao: `Conferir ${nome(destino)} quando ${nome(origem)} muda.` };
          mp.relacoes.push(relacao);
        }
        // A cobertura (quem confere o impacto): a primeira célula ligada com dono do destino, na ordem das layers.
        const cobre = m.layers.map(l => m.celulas.find(c => c.componente === destino && c.layer === l.id && c.aplicavel && c.responsaveis.length > 0)).find(c => c);
        if (cobre && !(m.coberturas ?? []).some(c => c.relacao === relacao!.id)) {
          const comCobertura = { ...m, coberturas: [...(m.coberturas ?? []), { relacao: relacao!.id, celula: cobre.id }] };
          return { mapa, matriz: { ...matriz, matriz: comCobertura }, decididas: [], relacao: relacao!.id };
        }
        return { mapa, matriz, decididas: [], relacao: relacao!.id };
      }
    }
    return { mapa, matriz, decididas: [], relacao: null };
  };
}
