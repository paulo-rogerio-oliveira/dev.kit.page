import type { ReactNode } from 'react';
import { useRolagemDaRota } from '../rolagem';
import { RodapePublico } from './RodapePublico';
import { Topo } from './Topo';
import './Institucional.css';

/**
 * A moldura das páginas públicas de texto (projeto termos, item 3; propostas termos-de-uso v001 e sobre-nos v005): o topo, o
 * cabeçalho da página, o conteúdo e o rodapé público. Abre com e sem login.
 */
export function PaginaInstitucional({ rotulo, titulo, subtitulo, children }: {
  rotulo: string;
  titulo: string;
  subtitulo: ReactNode;
  children: ReactNode;
}) {
  useRolagemDaRota();
  return (
    <div className="pagina">
      <Topo />
      <main className="pagina-institucional">
        <p className="rotulo-da-pagina">{rotulo}</p>
        <h1>{titulo}</h1>
        <p className="institucional-subtitulo">{subtitulo}</p>
        {children}
      </main>
      <RodapePublico />
    </div>
  );
}
