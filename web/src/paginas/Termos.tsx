import { Fragment, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { PaginaInstitucional } from '../componentes/PaginaInstitucional';
import { TERMOS, type SecaoDosTermos, type TextoComLinks } from '../conteudo/institucional';

/** A distância do alto da janela em que uma seção passa a ser a que está sendo lida. */
const LINHA_DE_LEITURA = 140;

/**
 * A seção que o índice marca: a última que passou da linha de leitura. No fim da página as últimas seções não chegam ao alto,
 * então vale a que a pessoa escolheu (se está à vista) ou a última.
 */
function secaoNaLeitura(ids: string[], escolhida: string): string {
  const topo = (id: string) => document.getElementById(id)?.getBoundingClientRect().top ?? Infinity;
  if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
    const aVista = ids.includes(escolhida) && topo(escolhida) >= 0 && topo(escolhida) < window.innerHeight;
    return aVista ? escolhida : ids[ids.length - 1];
  }
  return ids.filter((id) => topo(id) <= LINHA_DE_LEITURA).at(-1) ?? ids[0];
}

function useSecaoAtual(ids: string[]): string {
  const escolhida = useLocation().hash.slice(1);
  const [atual, setAtual] = useState(ids[0]);
  useEffect(() => {
    if (ids.includes(escolhida)) setAtual(escolhida);
    const medir = () => setAtual(secaoNaLeitura(ids, escolhida));
    window.addEventListener('scroll', medir, { passive: true });
    return () => window.removeEventListener('scroll', medir);
  }, [ids, escolhida]);
  return atual;
}

function Texto({ partes }: { partes: TextoComLinks }) {
  return <p>{partes.map((p, i) => <Fragment key={i}>{typeof p === 'string' ? p : <Link to={p.destino}>{p.rotulo}</Link>}</Fragment>)}</p>;
}

function Secao({ secao, numero }: { secao: SecaoDosTermos; numero: number }) {
  return (
    <>
      <h2 id={secao.id}>{numero}. {secao.titulo}</h2>
      {secao.paragrafos?.map((p, i) => <Texto key={i} partes={p} />)}
      {secao.itens && (
        <ul>
          {secao.itens.map((item) => <li key={item.texto}>{item.nome && <><strong>{item.nome}</strong>{' '}</>}{item.texto}</li>)}
        </ul>
      )}
    </>
  );
}

const IDS = TERMOS.secoes.map((s) => s.id);

/** Os termos de uso (/termos, projeto termos, item 3; proposta termos-de-uso v001): o índice e as seções, com a Privacidade em #privacidade. */
export function Termos() {
  const atual = useSecaoAtual(IDS);
  return (
    <PaginaInstitucional rotulo={TERMOS.rotulo} titulo={TERMOS.titulo} subtitulo={`${TERMOS.subtitulo} Versão de ${TERMOS.versao}.`}>
      <div className="termos-corpo">
        <nav className="termos-indice" aria-labelledby="titulo-do-indice">
          <p id="titulo-do-indice" className="rotulo-da-pagina">{TERMOS.indice}</p>
          <ol>
            {TERMOS.secoes.map((s, i) => (
              <li key={s.id}><Link to={{ hash: s.id }} aria-current={s.id === atual ? 'location' : undefined}>{i + 1}. {s.titulo}</Link></li>
            ))}
          </ol>
        </nav>
        <article className="cartao termos-texto">
          {TERMOS.secoes.map((s, i) => <Secao key={s.id} secao={s} numero={i + 1} />)}
        </article>
      </div>
    </PaginaInstitucional>
  );
}
