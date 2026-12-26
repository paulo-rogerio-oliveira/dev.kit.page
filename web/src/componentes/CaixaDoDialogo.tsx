import { useEffect, useRef, type ReactNode, type RefObject } from 'react';

/** O que recebe o foco dentro do diálogo. */
const FOCAVEIS = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href]';

/**
 * A caixa dos diálogos do site (o "Baixar o dev.kit" e os da assinatura), com o teclado: Esc e o × fecham, o Tab circula dentro
 * dela, o foco entra no primeiro campo (ou ação) a cada `etapa` e volta, ao fechar, para o botão que a abriu.
 */
export function CaixaDoDialogo({ etapa, titulo, quemPediu, fechar, children }: {
  /** Também é o sufixo da classe: `dialogo-baixar-<etapa>`. */
  etapa: string;
  titulo: string;
  quemPediu: RefObject<Element | null>;
  fechar: () => void;
  children: ReactNode;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const aoFechar = useRef(fechar);
  useEffect(() => { aoFechar.current = fechar; });

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { aoFechar.current(); return; }
      if (e.key !== 'Tab' || !caixa.current) return;
      const focaveis = [...caixa.current.querySelectorAll<HTMLElement>(FOCAVEIS)];
      const [primeiro, ultimo] = [focaveis[0], focaveis[focaveis.length - 1]];
      const atual = document.activeElement;
      const fora = !caixa.current.contains(atual) || atual === caixa.current;
      if (e.shiftKey ? fora || atual === primeiro : fora || atual === ultimo) {
        e.preventDefault();
        (e.shiftKey ? ultimo : primeiro)?.focus();
      }
    };
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('keydown', tecla);
      if (quemPediu.current instanceof HTMLElement) quemPediu.current.focus();
    };
  }, [quemPediu]);
  useEffect(() => {
    (caixa.current?.querySelector<HTMLElement>('input, .dialogo-baixar-acoes button:not(:disabled)') ?? caixa.current)?.focus();
  }, [etapa]);

  return (
    <div className="dialogo-baixar-fundo" onMouseDown={(e) => e.target === e.currentTarget && fechar()}>
      <div ref={caixa} tabIndex={-1} className={`dialogo-baixar dialogo-baixar-${etapa}`} role="dialog" aria-modal="true" aria-labelledby={titulo}>
        <button type="button" className="dialogo-baixar-fechar" aria-label="Fechar" onClick={fechar}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
        {children}
      </div>
    </div>
  );
}
