import type { HTMLAttributes, ReactNode } from 'react';

/**
 * A MOLDURA de janela clara (US #467): a barra com os três pontos e o título por cima do conteúdo — a do vídeo do hero
 * da landing. Desde o landing-2 (item 1) a landing é inteira clara: a variante escura das mídias dos recursos saiu com
 * elas.
 */
export function Janela({ titulo, className, children, ...resto }: {
  titulo: string;
  className?: string;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLDivElement>, 'title'>) {
  return (
    <div className={['janela', className ?? ''].filter(Boolean).join(' ')} {...resto}>
      <div className="janela-barra" aria-hidden="true"><span /><span /><span /><em>{titulo}</em></div>
      {children}
    </div>
  );
}
