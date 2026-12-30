import type { ReactNode } from 'react';

/** Um link que abre em outra aba, e diz isso ao leitor de tela: a página atual (um formulário preenchido, por exemplo) fica como está. */
export function LinkEmNovaAba({ para, className, children }: { para: string; className?: string; children: ReactNode }) {
  return (
    <a className={className} href={para} target="_blank" rel="noopener noreferrer">
      {children}<span className="visualmente-oculto"> (abre em nova aba)</span>
    </a>
  );
}
