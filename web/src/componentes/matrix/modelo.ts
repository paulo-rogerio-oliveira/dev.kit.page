import type { CelulaMatrix, DocumentoMatrix, EdicaoMatrix, EixoMatrix, MatrizMatrix, ObrigacaoDaCelulaMatrix, RegistroMatrix, RevisaoMatrix } from '../../api/matrix';
import { contratoConhecido } from '../../api/matrix';

export const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const ultimo = <T,>(lista: T[]): T | undefined => lista[lista.length - 1];
export const identificador = (s: string) => /^[a-zA-Z0-9_.-]{1,100}$/.test(s);
export const plural = (n: number, singular: string, noPlural: string) => `${n} ${n === 1 ? singular : noPlural}`;

/** Dois parágrafos legáveis no campo de texto v1; clientes anteriores continuam lendo a obrigação e seu motivo. */
export function lerDefinicao(texto: string): { obrigacao: string; motivo: string } {
  const separador = '\n\nMotivo: ';
  if (texto.startsWith('Obrigação: ') && texto.includes(separador)) {
    const i = texto.lastIndexOf(separador);
    return { obrigacao: texto.slice('Obrigação: '.length, i), motivo: texto.slice(i + separador.length) };
  }
  return { obrigacao: texto, motivo: texto };
}
export const escreverDefinicao = (obrigacao: string, motivo: string) => `Obrigação: ${obrigacao}\n\nMotivo: ${motivo}`;

export type CelulaV2 = CelulaMatrix & { obrigacoes: ObrigacaoDaCelulaMatrix[] };
/**
 * A célula na forma v2 (VersoesDaMatrix.ComoV2): sem `obrigacoes`, a obrigação original vira a ".1" com o texto tal como
 * está no campo v1 — a passagem não muda bytes, para não derrubar o resultado da ".1". Só para leitura e comparação.
 */
export function comoV2(c: CelulaMatrix): CelulaV2 {
  const { criterio, evidenciaEsperada, ...resto } = c;
  return { ...resto, obrigacoes: c.obrigacoes ?? [{ id: `${c.id}.1`, texto: c.justificativa, origem: c.origem, criterio: criterio ?? '', evidenciaEsperada: evidenciaEsperada ?? '' }] };
}
export const obrigacoesDa = (c: CelulaMatrix): ObrigacaoDaCelulaMatrix[] => comoV2(c).obrigacoes;
export const obrigacoesAtivasDa = (c: CelulaMatrix): ObrigacaoDaCelulaMatrix[] => obrigacoesDa(c).filter(o => !o.desativacao);
export const criterioDa = (c: CelulaMatrix) => obrigacoesDa(c)[0]?.criterio ?? '';
export const evidenciaEsperadaDa = (c: CelulaMatrix) => obrigacoesDa(c)[0]?.evidenciaEsperada ?? '';
/** O texto de uma obrigação na tela: decodifica o parágrafo que o Board gravava no campo v1 antes da passagem. */
export const textoDa = (o: ObrigacaoDaCelulaMatrix) => lerDefinicao(o.texto).obrigacao;
/** O contexto (motivo) da célula, lido igual do v1 codificado e do v2. */
export const contextoDa = (c: CelulaMatrix) => lerDefinicao(c.justificativa).motivo;

/** Grava o texto da obrigação ".1": no v2 é o campo dela; no v1 segue no parágrafo legível com o contexto. */
export function comTextoDaObrigacao(c: CelulaMatrix, texto: string): CelulaMatrix {
  return c.obrigacoes ? { ...c, obrigacoes: c.obrigacoes.map((o, i) => i === 0 ? { ...o, texto } : o) } : { ...c, justificativa: escreverDefinicao(texto, contextoDa(c)) };
}
export function comContexto(c: CelulaMatrix, motivo: string): CelulaMatrix {
  return c.obrigacoes ? { ...c, justificativa: motivo } : { ...c, justificativa: escreverDefinicao(textoDa(obrigacoesDa(c)[0]), motivo) };
}
function comDaPrimeira(c: CelulaMatrix, campo: 'criterio' | 'evidenciaEsperada', valor: string): CelulaMatrix {
  return c.obrigacoes ? { ...c, obrigacoes: c.obrigacoes.map((o, i) => i === 0 ? { ...o, [campo]: valor } : o) } : { ...c, [campo]: valor };
}
export const comCriterio = (c: CelulaMatrix, criterio: string) => comDaPrimeira(c, 'criterio', criterio);
export const comEvidenciaEsperada = (c: CelulaMatrix, evidenciaEsperada: string) => comDaPrimeira(c, 'evidenciaEsperada', evidenciaEsperada);

/** O próximo id livre da célula: o maior número já usado (ativo ou desativado) mais um; id nunca é reusado. */
export function proximoIdDeObrigacao(c: CelulaMatrix): string {
  const maior = obrigacoesDa(c).reduce((n, o) => Math.max(n, Number(o.id.slice(o.id.lastIndexOf('.') + 1)) || 0), 0);
  return `${c.id}.${maior + 1}`;
}
/** Todo documento em v2 com `obrigacoes` em cada célula, como a API guarda (VersoesDaMatrix.Normalizar). */
export function normalizar(d: DocumentoMatrix): DocumentoMatrix {
  if (d.contrato < 2 || !d.matriz) return d;
  return { ...d, matriz: { ...d.matriz, celulas: d.matriz.celulas.map(comoV2),
    transferencias: d.matriz.transferencias?.map(t => ({ ...t, celulasDeOrigem: t.celulasDeOrigem.map(comoV2) })) } };
}

const estavel = (v: unknown): unknown => Array.isArray(v) ? v.map(estavel)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, estavel((v as Record<string, unknown>)[k])])) : v;
/** Igualdade por conteúdo, sem depender da ordem das chaves. */
export const igualEstavel = (a: unknown, b: unknown) => JSON.stringify(estavel(a)) === JSON.stringify(estavel(b));

/**
 * A definição normativa do eixo (CadastroDosEixosMatrix.Definicao): id, nome e orientação. O cadastro (descrição, autor, papel,
 * referência visual e rótulo, matrix-desenho-v1) fica fora — editá-lo não torna resultado obsoleto nem muda o recorte.
 */
export const definicaoDoEixo = (e: EixoMatrix | null | undefined) => e ? { id: e.id, nome: e.nome, orientacao: e.orientacao ?? '' } : null;
/** Os campos do cadastro do eixo (matrix-desenho-v1), na ordem do contrato. */
export const camposDoCadastro = ['descricao', 'autor', 'papel', 'referenciaVisual', 'rotulo'] as const;
export const temCadastro = (e: EixoMatrix) => camposDoCadastro.some(c => e[c] !== undefined && e[c] !== null);

interface Eixos { componentes?: EixoMatrix[]; layers?: EixoMatrix[]; coberturas?: { celula: string }[] | null }
/** O que derruba resultados de uma célula inteira: a definição de um eixo que ela usa mudou, ou a cobertura da relação que ela confere mudou. */
function atribuicaoAlterada(antes: Eixos | null | undefined, depois: Eixos | null | undefined) {
  const eixos = (campo: 'componentes' | 'layers') => [...(antes?.[campo] ?? []), ...(depois?.[campo] ?? [])]
    .filter(e => !igualEstavel(definicaoDoEixo((antes?.[campo] ?? []).find(x => x.id === e.id)), definicaoDoEixo((depois?.[campo] ?? []).find(x => x.id === e.id)))).map(e => e.id);
  const celulas = [...(antes?.coberturas ?? []), ...(depois?.coberturas ?? [])]
    .filter(c => !(antes?.coberturas ?? []).some(x => igualEstavel(x, c)) || !(depois?.coberturas ?? []).some(x => igualEstavel(x, c))).map(c => c.celula);
  return { componentes: new Set(eixos('componentes')), layers: new Set(eixos('layers')), relacoes: new Set(celulas) };
}
const chave = (celula: string, obrigacao: string) => `${celula}\u0000${obrigacao}`;
export const obrigacaoEfetiva = (r: RegistroMatrix) => r.obrigacao || `${r.celula}.1`;

/**
 * Obrigações (célula.N) cujo resultado fica obsoleto entre duas revisões: a própria obrigação mudou ou a atribuição da
 * célula mudou (aplicabilidade, verbo, responsáveis, eixos, cobertura, célula removida). A justificativa da célula é
 * contexto e não derruba nada; as demais obrigações da célula seguem vigentes.
 */
export function obrigacoesAlteradas(antes: DocumentoMatrix | null | undefined, depois: DocumentoMatrix | null | undefined): Set<string> {
  const a = antes?.matriz, b = depois?.matriz;
  const { componentes, layers, relacoes } = atribuicaoAlterada(a, b);
  const alteradas = new Set<string>();
  for (const id of new Set([...(a?.celulas ?? []), ...(b?.celulas ?? [])].map(c => c.id))) {
    const ca = a?.celulas.find(c => c.id === id), cb = b?.celulas.find(c => c.id === id);
    const atribuicao = !ca || !cb || relacoes.has(id) || ca.aplicavel !== cb.aplicavel || ca.obrigacao !== cb.obrigacao
      || componentes.has(ca.componente) || layers.has(ca.layer) || !igual(ca.responsaveis, cb.responsaveis);
    const oa = ca ? obrigacoesDa(ca) : [], ob = cb ? obrigacoesDa(cb) : [];
    for (const obrigacao of new Set([...oa, ...ob].map(o => o.id)))
      if (atribuicao || !igualEstavel(oa.find(o => o.id === obrigacao), ob.find(o => o.id === obrigacao))) alteradas.add(chave(id, obrigacao));
  }
  return alteradas;
}

/** Quantas obrigações tiveram a própria definição editada entre duas revisões (texto, critério, evidência, origem, desativação, acrescentada ou removida); a atribuição da célula não conta. */
export function obrigacoesEditadas(a: MatrizMatrix | null | undefined, b: MatrizMatrix | null | undefined): number {
  const antes = a?.celulas ?? [], depois = b?.celulas ?? [];
  const da = (c: CelulaMatrix | undefined) => c ? obrigacoesDa(c) : [];
  let total = 0;
  for (const id of new Set([...antes, ...depois].map(c => c.id))) {
    const oa = da(antes.find(c => c.id === id)), ob = da(depois.find(c => c.id === id));
    for (const o of new Set([...oa, ...ob].map(x => x.id))) if (!igualEstavel(oa.find(x => x.id === o), ob.find(x => x.id === o))) total++;
  }
  return total;
}

/** Células cuja definição mudou entre duas revisões, na forma v2 (a passagem v1 → v2 sem mudança de conteúdo não conta). */
export function celulasAlteradas(a: MatrizMatrix | null | undefined, b: MatrizMatrix | null | undefined): string[] {
  const antes = a?.celulas ?? [], depois = b?.celulas ?? [];
  const { componentes, layers, relacoes } = atribuicaoAlterada(a, b);
  return [...new Set([...antes, ...depois].map(c => c.id))].filter(id => {
    const ca = antes.find(c => c.id === id), cb = depois.find(c => c.id === id);
    return relacoes.has(id) || !igualEstavel(ca ? comoV2(ca) : null, cb ? comoV2(cb) : null)
      || [ca, cb].some(c => c && (componentes.has(c.componente) || layers.has(c.layer)));
  });
}

export function registroVigente(r: RegistroMatrix, historico: RevisaoMatrix[]): boolean {
  return !motivoDaObsolescencia(r, historico);
}

export function motivoDaObsolescencia(r: RegistroMatrix, historico: RevisaoMatrix[]): string {
  if (r.tipo === 'avaliacao' && !r.evento) return 'Avaliação anterior sem vínculo verificável ao evento do host.';
  let antes = historico.find(h => h.versao === r.revisaoDaDefinicao);
  if (!antes) return 'Revisão da definição indisponível.';
  for (const depois of historico.filter(h => h.versao > r.revisaoDaDefinicao).slice().sort((a, b) => a.versao - b.versao)) {
    if (obrigacoesAlteradas(antes.documento, depois.documento).has(chave(r.celula, obrigacaoEfetiva(r))))
      return `Obrigação ${obrigacaoEfetiva(r)} ou atribuição da célula alterada na revisão ${depois.versao}.`;
    antes = depois;
  }
  return '';
}

/** O aceite vigente da obrigação: o último registrado, desde que a obrigação não tenha mudado desde então. */
export function aceiteVigente(celula: string, obrigacao: string, registros: RevisaoMatrix[], historico: RevisaoMatrix[]): RegistroMatrix | null {
  const aceites = registros.map(x => x.documento.registro).filter((r): r is RegistroMatrix => r?.tipo === 'aceite' && r.celula === celula && obrigacaoEfetiva(r) === obrigacao);
  const ultimoAceite = ultimo(aceites);
  return ultimoAceite && !motivoDaObsolescencia(ultimoAceite, historico) ? ultimoAceite : null;
}

/** O estado de uma obrigação ou da célula, como nas regras do contrato; vazio é "nada registrado". */
export type EstadoMatrix = '' | 'A avaliar' | 'A avaliar · revisão alterada' | 'Não atendido' | 'Parcial' | 'Comprovado' | 'Aceito';
/** A ordem do pior estado (RegrasAvaliacaoMatrix.Gravidade): não atendido, parcial, a avaliar, nada registrado, aceito, comprovado. */
export const gravidade = (e: EstadoMatrix): number => ({ 'Não atendido': 5, Parcial: 4, Aceito: 1, Comprovado: 0, '': 2 } as Record<string, number>)[e] ?? 3;
/** O pior entre estados; sem nenhum, nada registrado. */
export const piorEstado = (estados: EstadoMatrix[]): EstadoMatrix => estados.reduce<EstadoMatrix | null>((pior, e) => pior === null || gravidade(e) > gravidade(pior) ? e : pior, null) ?? '';

/**
 * O último registro (não aceite) da obrigação, na ordem do stream, qualquer que seja o desfecho (RegrasMatrix.UltimoResultadoDaObrigacao):
 * as evidências dele são as que o desenho mostra como entregues.
 */
export function ultimoResultadoDaObrigacao(registros: RevisaoMatrix[], celula: string, obrigacao: string): RegistroMatrix | null {
  return ultimo(registros.slice().sort((a, b) => a.versao - b.versao).map(x => x.documento.registro)
    .filter((r): r is RegistroMatrix => !!r && r.tipo !== 'aceite' && r.celula === celula && obrigacaoEfetiva(r) === obrigacao)) ?? null;
}

/**
 * O estado de uma obrigação da célula (`obrigacao` nulo: qualquer uma). Aceite vigente vale como "Aceito"; sem ele, os
 * resultados de avaliação/verificação final vigentes decidem.
 */
export function estadoDaObrigacao(c: CelulaMatrix, obrigacao: string | null, registros: RevisaoMatrix[], historico: RevisaoMatrix[]): EstadoMatrix {
  if (obrigacao !== null && aceiteVigente(c.id, obrigacao, registros, historico)) return 'Aceito';
  const daObrigacao = (r: RegistroMatrix) => obrigacao === null || obrigacaoEfetiva(r) === obrigacao;
  const lista = new Map<string, RegistroMatrix>();
  registros.slice().sort((a, b) => a.versao - b.versao).forEach(x => {
    const r = x.documento.registro;
    if ((r?.tipo === 'avaliacao' || r?.tipo === 'verificacao-final') && r.celula === c.id && daObrigacao(r) && c.responsaveis.some(d => d.id === r.responsavel))
      lista.set(`${r.responsavel}:${r.avaliador ?? 0}`, r);
  });
  const todos = [...lista.values()];
  const resultados = todos.filter(r => !!r.evento || !todos.some(v => v.responsavel === r.responsavel && v.evento));
  if (!resultados.length) return registros.some(x => { const r = x.documento.registro; return !!r && r.celula === c.id && daObrigacao(r); }) ? 'A avaliar' : '';
  if (resultados.some(r => !!motivoDaObsolescencia(r, historico))) return 'A avaliar · revisão alterada';
  if (c.responsaveis.some(d => !resultados.some(r => r.responsavel === d.id))) return 'A avaliar';
  if (resultados.some(r => r.resultado === 'nao-atendido')) return 'Não atendido';
  if (resultados.some(r => r.resultado === 'parcial')) return 'Parcial';
  return c.aplicavel && resultados.every(r => r.resultado === 'atendido') ? 'Comprovado' : 'A avaliar';
}

/** O estado da célula é o pior entre as suas obrigações ativas; a não aplicável continua lida como um todo. */
export function estadoDaCelula(c: CelulaMatrix, registros: RevisaoMatrix[], historico: RevisaoMatrix[]): EstadoMatrix {
  if (!c.aplicavel) return estadoDaObrigacao(c, null, registros, historico);
  const estados = obrigacoesAtivasDa(c).map(o => estadoDaObrigacao(c, o.id, registros, historico));
  return estados.length ? estados.reduce((pior, e) => gravidade(e) > gravidade(pior) ? e : pior) : '';
}

/** Os rótulos pela ação, os mesmos do desktop; "Aceito por você" é reservado ao aceite feito pelo usuário logado. */
export type AcaoDaMatrix = 'Falta implementar' | 'Falta avaliar' | 'Aceitar ou avaliar' | 'Conferido' | 'Aceito' | 'Aceito por você' | 'Não analisada' | 'Não se aplica';
export const acaoDoEstado = (e: EstadoMatrix): AcaoDaMatrix =>
  e === 'Comprovado' ? 'Conferido' : e === 'Aceito' ? 'Aceito' : e === 'Parcial' || e === 'Não atendido' ? 'Aceitar ou avaliar' : e === '' ? 'Falta implementar' : 'Falta avaliar';
/** O tom do rótulo: verde o conferido e o aceito, âmbar o a implementar, azul o a avaliar, vermelho o a aceitar ou avaliar, cinza o resto. */
export const tomDaAcao = (acao: AcaoDaMatrix): 'ok' | 'warn' | 'info' | 'risk' | 'muted' =>
  acao === 'Conferido' || acao === 'Aceito' || acao === 'Aceito por você' ? 'ok' : acao === 'Falta implementar' ? 'warn' : acao === 'Falta avaliar' ? 'info' : acao === 'Aceitar ou avaliar' ? 'risk' : 'muted';

/** "Aceito por você" exige que todos os aceites vigentes da célula sejam do usuário logado; sem login, ou com aceite de outra pessoa, é só "Aceito". */
export const aceitoPorVoce = (c: CelulaMatrix, registros: RevisaoMatrix[], historico: RevisaoMatrix[], login: string): boolean => {
  const aceites = obrigacoesAtivasDa(c).map(o => aceiteVigente(c.id, o.id, registros, historico)).filter((r): r is RegistroMatrix => !!r);
  return !!login && aceites.length > 0 && aceites.every(r => r.autor === login);
};

export const resolvida = (e: EstadoMatrix) => e === 'Comprovado' || e === 'Aceito';
/** As obrigações ativas da célula ainda sem conferência nem aceite: é cada uma que conta como pendente. */
export const pendentesDa = (c: CelulaMatrix, registros: RevisaoMatrix[], historico: RevisaoMatrix[]): ObrigacaoDaCelulaMatrix[] =>
  obrigacoesAtivasDa(c).filter(o => !resolvida(estadoDaObrigacao(c, o.id, registros, historico)));

/** O resumo da célula na grade: o rótulo da ação (o aceite só é "por você" com o login de quem o fez); com várias obrigações e pendentes, "Falta N de M" no tom do pior pendente. */
export function situacaoDaCelula(c: CelulaMatrix, registros: RevisaoMatrix[], historico: RevisaoMatrix[], login = ''): { rotulo: string; acao: AcaoDaMatrix; pendentes: number; total: number } {
  if (!c.aplicavel) return { rotulo: 'Não se aplica', acao: 'Não se aplica', pendentes: 0, total: 0 };
  const ativas = obrigacoesAtivasDa(c), pendentes = pendentesDa(c, registros, historico).length;
  if (!ativas.length) return { rotulo: 'Falta implementar', acao: 'Falta implementar', pendentes: 0, total: 0 };
  const estado = estadoDaCelula(c, registros, historico);
  const acao: AcaoDaMatrix = estado === 'Aceito' && aceitoPorVoce(c, registros, historico, login) ? 'Aceito por você' : acaoDoEstado(estado);
  return ativas.length > 1 && pendentes ? { rotulo: `Falta ${pendentes} de ${ativas.length}`, acao, pendentes, total: ativas.length }
    : { rotulo: acao, acao, pendentes, total: ativas.length };
}

export function validarCelula(c: CelulaMatrix): string {
  const ativas = obrigacoesAtivasDa(c);
  if (!ativas.length) return 'Informe ao menos uma obrigação ativa; sem obrigação ativa, marque a célula como não se aplica e justifique.';
  if (ativas.some(o => !textoDa(o).trim() || ![o.origem, o.criterio, o.evidenciaEsperada].every(t => t.trim())) || !contextoDa(c).trim() || !c.origem.trim())
    return 'Informe obrigação e justificativa, origem, critério e evidência esperada. Não aplicação exige motivo.';
  if (c.aplicavel && !c.responsaveis.length) return 'Atribua pelo menos uma task responsável à célula aplicável.';
  if (c.responsaveis.some(r => !identificador(r.id))) return 'Use um identificador estável para cada responsável (letras, números, ponto, hífen ou sublinhado).';
  if (c.obrigacoes) {
    const numero = (o: ObrigacaoDaCelulaMatrix) => o.id.startsWith(`${c.id}.`) ? o.id.slice(c.id.length + 1) : '';
    if (c.obrigacoes.some(o => !/^[1-9]\d*$/.test(numero(o)))) return `Id da obrigação: ${c.id}.N (N ≥ 1).`;
    if (!c.obrigacoes.some(o => o.id === `${c.id}.1`)) return `A célula precisa conservar a obrigação ${c.id}.1.`;
    if (c.obrigacoes.some(o => o.desativacao && (!o.desativacao.motivo.trim() || !o.desativacao.origem.trim() || !o.desativacao.em)))
      return 'Desativar obrigação exige motivo, origem e data; a obrigação não é apagada.';
  }
  return '';
}

/**
 * (projeto visual · item 9) O mapa em edição: o documento do mapa do rascunho, com a versão esperada dele (a revisão atual do journal quando
 * o gesto começou). Só existe quando um gesto do desenho mexeu no mapa — o Salvar mapa e matriz grava os dois numa operação.
 */
export interface RascunhoDoMapa { versaoEsperada: number; documento: DocumentoMatrix }
export interface RascunhoMatrix { edicao: EdicaoMatrix; base: DocumentoMatrix; mapa?: RascunhoDoMapa | null }
// Somente na aba e separado por conta/empresa/alvo. Não guarda token ou credenciais. A chave é a mesma do contrato 1: o rascunho de antes continua sendo lido.
export const chaveRascunho = (conta: string, alvo: DocumentoMatrix) =>
  `matrix-v1:${conta}:${alvo.aplicacao}:${alvo.tipo}:${alvo.id}`;
export function lerRascunho(chave: string): RascunhoMatrix | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(chave) ?? 'null') as RascunhoMatrix | null;
    return d && contratoConhecido(d.edicao.documento.contrato) && d.base && contratoConhecido(d.base.contrato) ? d : null;
  } catch { return null; }
}
export function exportarRascunho(r: RascunhoMatrix) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = `matrix-${r.edicao.documento.id}-rascunho.json`; a.click();
  URL.revokeObjectURL(url);
}

const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Mescla em três vias por campo. Colisões no mesmo campo usam o valor local após a comparação explícita. */
function mesclar(base: unknown, local: unknown, remoto: unknown): unknown {
  if (igual(base, local)) return remoto;
  if (igual(base, remoto) || igual(local, remoto)) return local;
  if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remoto)) {
    const todos = [...base, ...local, ...remoto];
    if (todos.every(v => objeto(v) && typeof v.id === 'string')) {
      const antes = new Map(base.map(v => [v.id, v]));
      const depois = new Map(local.map(v => [v.id, v]));
      const servidor = new Map(remoto.map(v => [v.id, v]));
      return [...new Set([...servidor.keys(), ...depois.keys()])].flatMap(id => {
        if (antes.has(id) && !depois.has(id)) return []; // Desativação local explícita.
        if (!depois.has(id)) return [servidor.get(id)];
        if (!servidor.has(id)) return igual(antes.get(id), depois.get(id)) ? [] : [depois.get(id)];
        return [mesclar(antes.get(id), depois.get(id), servidor.get(id))];
      });
    }
    // Listas de IDs: conserva inclusões remotas e aplica apenas inclusões/remoções locais.
    return [...remoto.filter(v => !base.some(b => igual(b, v)) || local.some(l => igual(l, v))),
      ...local.filter(v => !base.some(b => igual(b, v)) && !remoto.some(r => igual(r, v)))];
  }
  if (objeto(base) && objeto(local) && objeto(remoto)) {
    return Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remoto)])]
      .map(k => [k, mesclar(base[k], local[k], remoto[k])]));
  }
  return local;
}

/** Só reaplica campos alterados localmente, preservando os demais campos e inclusões do servidor. */
export function reaplicar(base: DocumentoMatrix, local: DocumentoMatrix, remoto: DocumentoMatrix): DocumentoMatrix {
  if (base.aplicacao !== remoto.aplicacao || base.id !== remoto.id || base.tipo !== remoto.tipo) throw new Error('Alvos diferentes.');
  return mesclar(base, local, remoto) as DocumentoMatrix;
}
