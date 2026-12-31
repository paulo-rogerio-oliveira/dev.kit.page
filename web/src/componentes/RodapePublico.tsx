import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LINKS_DO_RODAPE } from '../conteudo/institucional';
import { CABECALHOS } from '../conteudo/landing';
import './Institucional.css';

/**
 * O rodapé das páginas públicas (projeto termos, item 3): quem desenvolve e os links institucionais. A landing usa o mesmo, com
 * a `marca` dela no lugar do nome e as seções da página (os `children`, em <li>) antes dos links comuns.
 */
export function RodapePublico({ marca, children }: { marca?: ReactNode; children?: ReactNode }) {
  return (
    <footer className={marca ? 'rodape' : 'rodape rodape-institucional'}>
      {marca
        ? <div className="rodape-marca">{marca}<span>{CABECALHOS.rodape}</span></div>
        : <span>dev.kit · {CABECALHOS.rodape}</span>}
      <nav aria-label="Rodapé">
        <ul>
          {children}
          {LINKS_DO_RODAPE.map((l) => <li key={l.destino}><Link to={l.destino}>{l.rotulo}</Link></li>)}
        </ul>
      </nav>
    </footer>
  );
}
