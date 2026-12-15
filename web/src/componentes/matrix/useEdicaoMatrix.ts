import { useCallback, useEffect, useState } from 'react';
import { api, ErroDaApi, mensagemDaFalha } from '../../api/cliente';
import type { DocumentoMatrix, EdicaoCompostaMatrix, RevisaoMatrix, ResultadoCompostoMatrix, ResultadoMatrix } from '../../api/matrix';
import { chaveRascunho, igual, lerRascunho, reaplicar, ultimo, type RascunhoDoMapa, type RascunhoMatrix } from './modelo';

export function useEdicaoMatrix({ documento, versao, token, conta, aoSalvar, aoSalvarMapa }: {
  documento: DocumentoMatrix; versao: number; token: string; conta: string; aoSalvar: (r: RevisaoMatrix) => void;
  /** (projeto visual · item 9) A revisão do mapa que o Salvar mapa e matriz gravou junto com a matriz; a aba a põe no histórico do mapa. */
  aoSalvarMapa?: (r: RevisaoMatrix) => void;
}) {
  const chave = chaveRascunho(conta, documento);
  const [rascunho, setRascunho] = useState<RascunhoMatrix>(() => lerRascunho(chave) ?? {
    edicao: { versaoEsperada: versao, documento }, base: documento,
  });
  const [previa, setPrevia] = useState<ResultadoMatrix | null>(null);
  /** A revisão do mapa que a simulação do gesto composto vai gravar (nula quando o rascunho não mexe no mapa). */
  const [previaDoMapa, setPreviaDoMapa] = useState<RevisaoMatrix | null>(null);
  const [conflito, setConflito] = useState<RevisaoMatrix | null>(() =>
    rascunho.edicao.versaoEsperada !== versao ? { versao, documento, autor: '', em: '' } : null);
  const [erro, setErro] = useState('');
  const [status, setStatus] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const alterado = !igual(rascunho.base, rascunho.edicao.documento) || !!rascunho.mapa ||
    (rascunho.edicao.versaoEsperada === 0 && !!(rascunho.edicao.documento.mapa || rascunho.edicao.documento.matriz));

  useEffect(() => {
    try {
      if (alterado) sessionStorage.setItem(chave, JSON.stringify(rascunho));
      else sessionStorage.removeItem(chave);
    }
    catch { setErro('O navegador não conseguiu preservar o rascunho. Exporte antes de sair.'); }
  }, [rascunho, alterado, chave]);
  useEffect(() => {
    if (!alterado) return;
    const avisar = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [alterado]);

  /** O documento novo, ou a mudança sobre o rascunho atual (para quem volta de uma chamada assíncrona sem sobrescrever o que mudou nela). */
  const mudar = useCallback((d: DocumentoMatrix | ((atual: DocumentoMatrix) => DocumentoMatrix)) => {
    setRascunho(r => ({ ...r, edicao: { ...r.edicao, documento: typeof d === 'function' ? d(r.edicao.documento) : d } })); setPrevia(null); setErro('');
  }, []);
  /**
   * (projeto visual · item 9) Um gesto que mexeu nos DOIS documentos: a matriz e o mapa em edição (nulo quando o gesto não mudou o mapa —
   * o do journal já serve). O mapa vai ao rascunho com a versão esperada dele e só é gravado no Salvar mapa e matriz, junto com a matriz.
   */
  const mudarDupla = useCallback((mapa: RascunhoDoMapa | null, matriz: DocumentoMatrix) => {
    setRascunho(r => ({ ...r, mapa, edicao: { ...r.edicao, documento: matriz } })); setPrevia(null); setPreviaDoMapa(null); setErro('');
  }, []);

  const gestoComposto = (): EdicaoCompostaMatrix | null => rascunho.mapa ? {
    versaoEsperadaDoMapa: rascunho.mapa.versaoEsperada, mapa: rascunho.mapa.documento,
    versaoEsperadaDaMatriz: rascunho.edicao.versaoEsperada, matriz: rascunho.edicao.documento } : null;
  const gravado = (r: ResultadoCompostoMatrix) => {
    sessionStorage.removeItem(chave); setPrevia(null); setPreviaDoMapa(null);
    setRascunho({ base: r.matriz.documento, edicao: { versaoEsperada: r.matriz.versao, documento: r.matriz.documento }, mapa: null });
    if (r.mapa) aoSalvarMapa?.(r.mapa);
    aoSalvar(r.matriz);
  };
  /** A falha do envio: o status, a mensagem e, no 409, a revisão com que comparar (a da matriz e, no gesto composto, a versão atual do mapa). */
  async function falhar(e: unknown) {
    const codigo = e instanceof ErroDaApi ? e.status : 0;
    setStatus(codigo);
    setErro(codigo === 401 ? 'Sessão expirada. Reentre para continuar; seu rascunho está preservado nesta aba.' :
      codigo === 403 ? 'Leitura permitida; salvar exige editor ou dono. O rascunho foi preservado.' :
      codigo === 409 ? 'Existe uma revisão mais recente. Compare antes de reaplicar.' :
      codigo === 0 ? 'Sem conexão. Não foi possível salvar; seu rascunho está preservado. Reconecte e tente novamente.' :
      `Não foi possível salvar. Rascunho preservado. ${mensagemDaFalha(e)}`);
    if (codigo !== 409) return;
    try {
      const h = await api.historicoMatrix(token, rascunho.edicao.documento);
      setConflito(ultimo(h) ?? null);
      // O mapa também pode ter mudado em outro cliente: a revisão atual dele passa a ser a base do mapa em edição, que o Salvar mapa e matriz grava por cima.
      if (rascunho.mapa) {
        const m = await api.historicoMatrix(token, rascunho.mapa.documento);
        const atual = ultimo(m);
        if (atual && atual.versao !== rascunho.mapa.versaoEsperada)
          setRascunho(r => r.mapa ? { ...r, mapa: { versaoEsperada: atual.versao, documento: r.mapa.documento } } : r);
      }
    } catch (falha) { setErro(`Rascunho preservado; não foi possível ler a revisão atual. ${mensagemDaFalha(falha)}`); }
  }
  async function enviar(aplicar: boolean) {
    if (ocupado || conflito || (aplicar && !previa)) return;
    setOcupado(true); setErro(''); setStatus(null);
    try {
      // Com mapa no rascunho, o gesto composto grava os dois numa operação (as duas revisões entram juntas ou nenhuma entra); sem ele, o caminho de sempre.
      if (rascunho.mapa) {
        const r = await api.editarJuntas(token, gestoComposto()!, aplicar);
        if (aplicar && r.aplicado) gravado(r);
        else { setPrevia({ aplicado: r.aplicado, revisao: r.matriz, mudancas: r.mudancas }); setPreviaDoMapa(r.mapa); }
        return;
      }
      const r = await api.editarMatrix(token, rascunho.edicao, aplicar);
      if (aplicar && r.aplicado) {
        sessionStorage.removeItem(chave); setPrevia(null);
        setRascunho({ base: r.revisao.documento, edicao: { versaoEsperada: r.revisao.versao, documento: r.revisao.documento } });
        aoSalvar(r.revisao);
      } else setPrevia(r);
    } catch (e) { await falhar(e); }
    finally { setOcupado(false); }
  }
  /**
   * (projeto visual · item 9) O SALVAR MAPA E MATRIZ: simula e grava numa cliques só — como o desktop —, cada documento com a sua versão
   * esperada; a simulação confere tudo antes de gravar qualquer coisa, e a gravação é uma operação só. Devolve se gravou.
   */
  async function salvarJunto(): Promise<boolean> {
    if (ocupado || conflito) return false;
    setOcupado(true); setErro(''); setStatus(null);
    try {
      if (rascunho.mapa) {
        const gesto = gestoComposto()!;
        await api.editarJuntas(token, gesto, false);
        const r = await api.editarJuntas(token, gesto, true);
        if (!r.aplicado) return false;
        gravado(r);
        return true;
      }
      await api.editarMatrix(token, rascunho.edicao, false);
      const r = await api.editarMatrix(token, rascunho.edicao, true);
      if (!r.aplicado) return false;
      sessionStorage.removeItem(chave); setPrevia(null);
      setRascunho({ base: r.revisao.documento, edicao: { versaoEsperada: r.revisao.versao, documento: r.revisao.documento } });
      aoSalvar(r.revisao);
      return true;
    } catch (e) { await falhar(e); return false; }
    finally { setOcupado(false); }
  }
  function reaplicarRevisao() {
    if (!conflito) return;
    setRascunho(r => ({ base: conflito.documento, edicao: { versaoEsperada: conflito.versao,
      documento: reaplicar(r.base, r.edicao.documento, conflito.documento) }, mapa: r.mapa }));
    setConflito(null); setPrevia(null); setErro('');
  }
  return { documento: rascunho.edicao.documento, versao: rascunho.edicao.versaoEsperada,
    rascunho, mudar, mudarDupla, mapa: rascunho.mapa ?? null, previa, previaDoMapa, voltar: () => { setPrevia(null); setPreviaDoMapa(null); },
    conflito, reaplicarRevisao, erro, status, ocupado, alterado, revisar: () => enviar(false), salvar: () => enviar(true), salvarJunto };
}
export type EdicaoDaMatrix = ReturnType<typeof useEdicaoMatrix>;
