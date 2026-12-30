import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * A posição da página pública depois de um link do site: o começo dela, ou a seção do #hash, com o foco no mesmo lugar. O React
 * Router não rola sozinho, e o link do rodapé abriria a página nova já no fim. No voltar e no avançar quem decide é o navegador;
 * a exceção é a chegada com #hash (o link aberto em outra aba), porque a seção só existe depois de a página montar.
 */
export function useRolagemDaRota() {
  const { hash, key } = useLocation();
  const tipo = useNavigationType();
  const chegou = useRef(false);
  useEffect(() => {
    const chegada = !chegou.current;
    chegou.current = true;
    if (tipo === 'POP' && !(chegada && hash)) return;
    const secao = hash ? document.getElementById(hash.slice(1)) : null;
    if (secao) secao.scrollIntoView?.({ block: 'start' });
    else window.scrollTo({ top: 0, behavior: 'instant' });
    const foco = secao ?? document.querySelector<HTMLElement>('main h1');
    // Um diálogo que abriu junto com a página (o Baixar o dev.kit, pelo link do e-mail) já está com o foco.
    if (!foco || document.activeElement?.closest('[role="dialog"]')) return;
    foco.tabIndex = -1;
    foco.focus({ preventScroll: true });
  }, [hash, key, tipo]);
}
