import { useCallback, useEffect, useState } from 'react';
import { api, ErroDaApi, mensagemDaFalha } from '../../api/cliente';
import type { RevisaoDoDesenhoMatrix } from '../../api/matrix';
import { documentoDoDesenho, type Posicao } from './desenho';
import { igualEstavel, ultimo } from './modelo';

/**
 * O recurso do desenho (matrix-desenho-v1) como o Board o vê: a API nova serve a rota do desenho a quem manda o cabeçalho (o histórico,
 * vazio sem desenho); a anterior não tem a rota (404). Sem o recurso, o desenho fica só leitura e nada do cadastro é gravado.
 */
export type RecursoDoDesenho = 'sem-matriz' | 'carregando' | 'disponivel' | 'indisponivel' | 'falha';
const ANTERIOR = [404, 405, 501];

/**
 * O documento de desenho da matriz: o histórico, o rascunho das posições (só o que mudou nesta aba) e a gravação com a versão
 * esperada própria. A posição não é definição: gravar o desenho não cria revisão da matriz nem derruba avaliação.
 */
export function useDesenhoMatrix({ token, aplicacao, matriz, existe, ativo }: {
  token: string; aplicacao: string; matriz: string; existe: boolean; ativo: boolean;
}) {
  const [recurso, setRecurso] = useState<RecursoDoDesenho>(existe ? 'carregando' : 'sem-matriz');
  const [historico, setHistorico] = useState<RevisaoDoDesenhoMatrix[]>([]);
  const [rascunho, setRascunho] = useState<Record<string, Posicao>>({});
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    if (!ativo) return;
    if (!existe) { setRecurso('sem-matriz'); return; }
    const ctrl = new AbortController();
    setRecurso(r => r === 'disponivel' ? r : 'carregando');
    api.historicoDoDesenho(token, { aplicacao, id: matriz }, ctrl.signal).then(h => {
      if (ctrl.signal.aborted) return;
      setHistorico(h); setRecurso('disponivel'); setErro('');
    }).catch(falha => {
      if (ctrl.signal.aborted) return;
      const status = falha instanceof ErroDaApi ? falha.status : 0;
      if (ANTERIOR.includes(status)) { setRecurso('indisponivel'); setErro(''); return; }
      setRecurso('falha');
      setErro(status === 401 ? 'Sessão expirada: entre de novo para ler as posições do desenho.' : `Não foi possível ler as posições do desenho. ${mensagemDaFalha(falha)}`);
    });
    return () => ctrl.abort();
  }, [token, aplicacao, matriz, existe, ativo, tentativa]);

  const mover = useCallback((componente: string, p: Posicao) => {
    // A posição do documento é finita (RegrasDoDesenhoMatrix): coordenada inválida não entra no rascunho.
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    setRascunho(r => ({ ...r, [componente]: { x: Math.max(0, Math.round(p.x)), y: Math.max(0, Math.round(p.y)) } }));
  }, []);
  const substituir = useCallback((posicoes: Record<string, Posicao>) =>
    setRascunho(Object.fromEntries(Object.entries(posicoes).map(([c, p]) => [c, { x: Math.max(0, Math.round(p.x)), y: Math.max(0, Math.round(p.y)) }]))), []);

  /** Grava as posições dos cartões da revisão atual da matriz. 409: o desenho mudou em outro cliente — relê e conserva o rascunho. */
  async function salvar(componentes: string[], posicoes: Record<string, Posicao>): Promise<RevisaoDoDesenhoMatrix | null> {
    if (recurso !== 'disponivel' || ocupado) return null;
    const atual = ultimo(historico);
    const desenho = documentoDoDesenho(aplicacao, matriz, componentes, posicoes);
    if (atual && igualEstavel(atual.desenho, desenho)) { setRascunho({}); return atual; }
    setOcupado(true); setErro('');
    try {
      const r = await api.editarDesenho(token, { versaoEsperada: atual?.versao ?? 0, desenho }, true);
      setHistorico(h => [...h, r.revisao]); setRascunho({});
      return r.revisao;
    } catch (falha) {
      const status = falha instanceof ErroDaApi ? falha.status : 0;
      if (status === 409) {
        setErro('O desenho mudou em outro cliente. Suas posições ficaram nesta aba: salve de novo para gravá-las sobre a revisão atual.');
        try { setHistorico(await api.historicoDoDesenho(token, { aplicacao, id: matriz })); } catch { /* A releitura repete no próximo salvar. */ }
      } else setErro(status === 403 ? 'Mover os cartões exige editor ou dono; as posições ficaram só nesta aba.'
        : status === 401 ? 'Sessão expirada: as posições ficaram nesta aba; entre de novo para salvá-las.'
          : status === 0 ? 'Sem conexão: as posições ficaram nesta aba. Reconecte e salve de novo.'
            : `As posições não foram salvas e ficaram nesta aba. ${mensagemDaFalha(falha)}`);
      return null;
    } finally { setOcupado(false); }
  }

  return { recurso, historico, atual: ultimo(historico), rascunho, pendente: Object.keys(rascunho).length > 0, erro, ocupado,
    mover, substituir, salvar, descartar: () => setRascunho({}), repetir: () => setTentativa(t => t + 1) };
}
export type EdicaoDoDesenho = ReturnType<typeof useDesenhoMatrix>;
