import type { ReactNode } from 'react';
import { Topo } from './Topo';
import './PaginaEmCartao.css';

/**
 * A página de um cartão só, no centro (assinaturas-e-leads, item 6; propostas baixar-link v1, renovar-pix v1 e compra-concluida
 * v2): o download pelo link do e-mail, a renovação pelo Pix e a compra concluída.
 * @param aviso A faixa acima do título (o "Pagamento confirmado.").
 * @param acao Com ela, o cartão é o curto dos links recusados: o texto à esquerda e a ação à direita, na mesma linha.
 */
export function PaginaEmCartao({ secao, rotulo, titulo, texto, aviso, acao, children }: {
  secao: string;
  rotulo?: string;
  titulo: string;
  texto?: ReactNode;
  aviso?: ReactNode;
  acao?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="pagina">
      <Topo secao={secao} />
      <main className="pagina-em-cartao">
        <section className={acao ? 'cartao cartao-curto' : 'cartao'} aria-labelledby="titulo-do-cartao">
          {aviso}
          <div>
            {rotulo && <p className="rotulo-da-pagina">{rotulo}</p>}
            <h1 id="titulo-do-cartao">{titulo}</h1>
            {texto && <p className="texto-do-cartao">{texto}</p>}
          </div>
          {acao}
          {children}
        </section>
      </main>
    </div>
  );
}
