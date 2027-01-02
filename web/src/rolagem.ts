import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/** Põe o foco do teclado num título ou numa seção, que não são controles, sem rolar a página. */
export function focar(alvo: HTMLElement) {
  alvo.tabIndex = -1;
  alvo.focus({ preventScroll: true });
}

/**
 * A posição da página pública depois de um link do site: o começo dela, ou a seção do #hash, com o foco no mesmo lugar. O React
 * Router não rola sozinho, e o link do rodapé abriria a página nova já no fim. No voltar e no avançar quem decide é o navegador;
 * a exceção é a chegada com #hash (o link aberto em outra aba), porque a seção só existe depois de a página montar. O filtro que
 * só troca a consulta da URL (replace) também não mexe na posição nem no foco: quem filtra continua no filtro.
 */
export function useRolagemDaRota() {
  const { hash, key, search } = useLocation();
  const tipo = useNavigationType();
  const chegou = useRef(false);
  const consulta = useRef(search);
  useEffect(() => {
    const chegada = !chegou.current;
    chegou.current = true;
    const filtrou = !chegada && tipo === 'REPLACE' && consulta.current !== search;
    consulta.current = search;
    if (filtrou || (tipo === 'POP' && !(chegada && hash))) return;
    const secao = hash ? document.getElementById(hash.slice(1)) : null;
    if (secao) secao.scrollIntoView?.({ block: 'start' });
    else window.scrollTo({ top: 0, behavior: 'instant' });
    const foco = secao ?? document.querySelector<HTMLElement>('main h1');
    // Um diálogo que abriu junto com a página (o Baixar o dev.kit, pelo link do e-mail) já está com o foco.
    if (!foco || document.activeElement?.closest('[role="dialog"]')) return;
    focar(foco);
  }, [hash, key, search, tipo]);
}
