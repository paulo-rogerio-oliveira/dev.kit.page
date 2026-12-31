import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import './MenuDeAcoes.css';

export interface AcaoDoMenu {
  rotulo: string;
  aoEscolher: () => void;
  /** A ação existe, mas não vale agora: fica no menu, desligada, com o motivo na dica. */
  desabilitada?: boolean;
  motivo?: string;
  /** A ação que tira algo do curso (Cancelar item): o texto no tom do erro e um filete acima, como no desktop. */
  perigo?: boolean;
}

/**
 * (repo-e-matriz · item 9, propostas nd-board-com-dados v16 e projeto-ondas v4) O menu ··· das telas enxutas do projeto e do
 * Board: o botão abre a lista das ações que não ficam à vista. Pelo teclado, Enter, Espaço ou seta abrem e levam o foco à
 * primeira ação ligada; as setas, Home e End andam entre as ligadas; Esc fecha e devolve o foco ao ···; Tab fecha e segue a
 * ordem da página. O clique fora fecha. Escolher fecha, devolve o foco ao ··· e só então executa — o diálogo que a ação abrir
 * devolve o foco a ele ao fechar. O clique no menu não chega ao card em volta (o card abre o modal do item).
 */
export function MenuDeAcoes({ rotulo, acoes, className = '' }: { rotulo: string; acoes: AcaoDoMenu[]; className?: string }) {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const gatilho = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const foco = useRef<'primeira' | 'ultima'>('primeira');
  const id = useId();

  useEffect(() => {
    if (!aberto) return;
    const ligadas = itensLigados();
    (foco.current === 'ultima' ? ligadas.at(-1) : ligadas[0])?.focus();
    const fora = (evento: MouseEvent) => { if (!raiz.current?.contains(evento.target as Node)) setAberto(false); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  function itensLigados() {
    return [...(lista.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)') ?? [])];
  }
  function abrir(onde: 'primeira' | 'ultima') { foco.current = onde; setAberto(true); }
  function fechar(devolverFoco: boolean) { setAberto(false); if (devolverFoco) gatilho.current?.focus(); }
  function noGatilho(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); abrir(e.key === 'ArrowUp' ? 'ultima' : 'primeira'); }
  }
  function naLista(e: KeyboardEvent<HTMLDivElement>) {
    const ligadas = itensLigados();
    const atual = ligadas.indexOf(document.activeElement as HTMLButtonElement);
    const ir = (indice: number) => { e.preventDefault(); ligadas[(indice + ligadas.length) % ligadas.length]?.focus(); };
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(true); }
    else if (e.key === 'Tab') fechar(false);
    else if (e.key === 'ArrowDown') ir(atual + 1);
    else if (e.key === 'ArrowUp') ir(atual < 0 ? -1 : atual - 1);
    else if (e.key === 'Home') ir(0);
    else if (e.key === 'End') ir(-1);
  }
  function escolher(acao: AcaoDoMenu) {
    if (acao.desabilitada) return;
    fechar(true);
    acao.aoEscolher();
  }

  return <div className={`menu-da-linha menu-de-acoes ${className}`.trim()} ref={raiz} onClick={e => e.stopPropagation()}>
    <button ref={gatilho} type="button" className="menu-de-acoes-gatilho" aria-label={rotulo} title={rotulo}
      aria-haspopup="menu" aria-expanded={aberto} aria-controls={aberto ? id : undefined}
      onClick={() => aberto ? fechar(false) : abrir('primeira')} onKeyDown={noGatilho}>
      <span aria-hidden="true">···</span>
    </button>
    {aberto && <div ref={lista} id={id} className="menu-flutuante" role="menu" aria-label={rotulo} onKeyDown={naLista}>
      {acoes.map(a => <button key={a.rotulo} type="button" role="menuitem" tabIndex={-1} disabled={a.desabilitada}
        className={a.perigo ? 'menu-de-acoes-perigo' : undefined} title={a.motivo} onClick={() => escolher(a)}>{a.rotulo}</button>)}
    </div>}
  </div>;
}
