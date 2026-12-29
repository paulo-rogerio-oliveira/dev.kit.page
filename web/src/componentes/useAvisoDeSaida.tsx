import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CaixaDoDialogo } from './CaixaDoDialogo';

/** A posição da página no histórico, que o react-router grava em cada entrada. */
const posicaoNoHistorico = () => (window.history.state as { idx?: number } | null)?.idx;

/**
 * O voltar do navegador, para a página com alteração pendente. O ouvinte entra ao carregar o módulo, antes de o react-router montar:
 * na janela, o navegador chama os ouvintes pela ordem de registro, e só o primeiro consegue segurar os outros.
 */
let segurarOVoltar: ((e: PopStateEvent) => void) | null = null;
window.addEventListener('popstate', (e) => segurarOVoltar?.(e));

/** O link leva a outra página do site: o externo e o da própria página não (o externo cai no aviso do navegador). */
function saiDaPagina(link: HTMLAnchorElement): boolean {
  if (link.target && link.target !== '_self') return false;
  const destino = new URL(link.href, window.location.href);
  return destino.origin === window.location.origin && destino.pathname + destino.search !== window.location.pathname + window.location.search;
}

/**
 * (new-sync, item 11) O aviso antes de perder uma alteração não salva. Com `sujo`, segura o fechar e o recarregar (o aviso do
 * navegador), os links do site, o voltar do navegador e o que estiver marcado com `data-sai-da-pagina` (o Sair), e pergunta. O que
 * troca de assunto dentro da própria página passa por `pedir`; com `perde`, quem chama diz se há o que perder e descarta só a parte
 * dela. No resto, `descartar` limpa o que não foi salvo quando a pessoa confirma. Quem usa põe o `dialogo` na tela.
 */
export function useAvisoDeSaida(sujo: boolean, texto: string, descartar: () => void): { pedir: (acao: () => void, perde?: boolean) => void; dialogo: ReactNode } {
  const titulo = useId();
  const [pendente, setPendente] = useState<{ seguir: () => void; soAParte: boolean } | null>(null);
  const quemPediu = useRef<Element | null>(null);
  /** A pessoa já decidiu descartar: o clique ou o voltar repetido passa. */
  const liberado = useRef(false);

  const perguntar = useCallback((seguir: () => void, soAParte = false) => {
    quemPediu.current = document.activeElement;
    setPendente({ seguir, soAParte });
  }, []);

  useEffect(() => {
    if (!sujo) return;
    liberado.current = false;
    const posicao = posicaoNoHistorico();
    let restaurando = false;

    const aoFechar = (e: BeforeUnloadEvent) => { if (!liberado.current) e.preventDefault(); };
    const aoClicar = (e: MouseEvent) => {
      if (liberado.current || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !(e.target instanceof Element)) return;
      const alvo = e.target.closest<HTMLElement>('a[href], [data-sai-da-pagina]');
      if (!alvo || (alvo instanceof HTMLAnchorElement && !saiDaPagina(alvo))) return;
      e.preventDefault();
      e.stopPropagation();
      perguntar(() => { liberado.current = true; alvo.click(); });
    };
    const aoVoltar = (e: PopStateEvent) => {
      if (liberado.current) return;
      e.stopImmediatePropagation();
      if (restaurando) { restaurando = false; return; }
      // O endereço já mudou: volta ao desta página e só então pergunta.
      const destino = posicaoNoHistorico();
      const passos = posicao !== undefined && destino !== undefined ? destino - posicao : -1;
      if (passos === 0) return;
      restaurando = true;
      window.history.go(-passos);
      perguntar(() => { liberado.current = true; window.history.go(passos); });
    };

    window.addEventListener('beforeunload', aoFechar);
    document.addEventListener('click', aoClicar, true);
    segurarOVoltar = aoVoltar;
    return () => {
      window.removeEventListener('beforeunload', aoFechar);
      document.removeEventListener('click', aoClicar, true);
      segurarOVoltar = null;
    };
  }, [sujo, perguntar]);

  const pedir = useCallback((acao: () => void, perde?: boolean) => {
    if (perde ?? sujo) perguntar(acao, perde !== undefined); else acao();
  }, [sujo, perguntar]);

  const dialogo = pendente && (
    <CaixaDoDialogo etapa="saida" titulo={titulo} quemPediu={quemPediu} fechar={() => setPendente(null)}>
      <h2 id={titulo}>Sair sem salvar?</h2>
      <p className="dialogo-baixar-texto">{texto}</p>
      <div className="dialogo-baixar-acoes">
        <button type="button" className="botao botao-fantasma" onClick={() => setPendente(null)}>Continuar editando</button>
        <button type="button" className="botao botao-primario" onClick={() => { setPendente(null); if (!pendente.soAParte) descartar(); pendente.seguir(); }}>Descartar e sair</button>
      </div>
    </CaixaDoDialogo>
  );
  return { pedir, dialogo };
}
