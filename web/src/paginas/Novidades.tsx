import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, mensagemDaFalha } from '../api/cliente';
import type { NovidadePublica } from '../api/tipos';
import { PaginaInstitucional } from '../componentes/PaginaInstitucional';
import { Selo } from '../componentes/Selo';
import { formatar } from '../formatar';
import { FILTROS_DAS_NOVIDADES, filtrarNovidades, SITUACOES_DA_NOVIDADE, TIPOS_DO_ITEM } from '../novidades';
import { focar } from '../rolagem';
import './Novidades.css';

/** O cartão de uma versão. O selo da situação fica no título: o leitor de tela lê "Versão 9 Vai sair". */
function CartaoDaVersao({ novidade }: { novidade: NovidadePublica }) {
  const { versao, titulo, previsao, itens, saiuEm } = novidade;
  const situacao = SITUACOES_DA_NOVIDADE[novidade.situacao];
  const data = saiuEm ? `Saiu em ${formatar.dataLocal(saiuEm)}` : previsao && `Previsão: ${previsao}`;
  return (
    <li className={`cartao versao-do-site versao-${novidade.situacao}`}>
      <div>
        <h2>Versão {versao} <Selo variante={situacao.variante} ponto={situacao.ponto}>{situacao.rotulo}</Selo></h2>
        {data && <p className="versao-data">{data}</p>}
      </div>
      <div>
        <h3>{titulo}</h3>
        <ul className="versao-itens">
          {itens.map((item, i) => {
            const tipo = TIPOS_DO_ITEM.find((t) => t.valor === item.tipo);
            return <li key={i}><span><Selo variante={tipo?.variante}>{tipo?.rotulo ?? item.tipo}</Selo></span> <span>{item.texto}</span></li>;
          })}
        </ul>
      </div>
    </li>
  );
}

/**
 * (termos, item 5, /novidades, pública) O que cada versão do dev.kit traz, da mais nova para a mais antiga, e se ela já saiu (propostas
 * novidades v001 e novidades-mobile v001). A lista, a ordem e a situação vêm da API; o filtro fica na URL.
 */
export function Novidades() {
  const [novidades, setNovidades] = useState<NovidadePublica[] | null>(null);
  const [falha, setFalha] = useState('');
  const [consulta, setConsulta] = useSearchParams();
  const ler = useCallback((signal?: AbortSignal) => {
    setFalha('');
    api.novidades(signal).then((lidas) => { if (!signal?.aborted) setNovidades(lidas); })
      .catch((e) => { if (!signal?.aborted) setFalha(mensagemDaFalha(e)); });
  }, []);
  useEffect(() => {
    const c = new AbortController();
    ler(c.signal);
    return () => c.abort();
  }, [ler]);

  /** O botão some com o aviso: o foco do teclado vai para o título, logo antes da lista. */
  function tentarDeNovo() {
    const titulo = document.querySelector<HTMLElement>('main h1');
    if (titulo) focar(titulo);
    ler();
  }

  // Um valor desconhecido na URL mostra todas.
  const filtro = FILTROS_DAS_NOVIDADES.find((f) => f.valor === consulta.get('situacao')) ?? FILTROS_DAS_NOVIDADES[0];
  const visiveis = filtrarNovidades(novidades ?? [], filtro.valor);
  function filtrar(valor: string) {
    const q = new URLSearchParams(consulta);
    if (valor) q.set('situacao', valor); else q.delete('situacao');
    setConsulta(q, { replace: true });
  }

  return (
    <PaginaInstitucional rotulo="dev.kit" titulo="Novidades" subtitulo="O que já está em produção e o que vem na próxima versão.">
      {falha ? (
        <section className="cartao vazio-com-acao">
          <p className="erro" role="alert">{falha}</p>
          <button className="botao botao-fantasma botao-pequeno" type="button" onClick={tentarDeNovo}>Tentar de novo</button>
        </section>
      ) : !novidades ? <section className="cartao"><p className="carregando" role="status">Carregando as novidades…</p></section>
        : novidades.length === 0 ? (
          <section className="cartao sem-novidades">
            <p>{FILTROS_DAS_NOVIDADES[0].vazio} Quando uma versão for anunciada, ela aparece aqui.</p>
            <p>Enquanto isso, <Link to="/#recursos">conheça os recursos do dev.kit</Link>.</p>
          </section>
        ) : <>
          <div className="segmentado filtro-das-novidades" role="group" aria-label="Filtrar as versões">
            {FILTROS_DAS_NOVIDADES.map((f) => <button key={f.valor} type="button" aria-pressed={f === filtro} onClick={() => filtrar(f.valor)}>{f.rotulo}</button>)}
          </div>
          {visiveis.length > 0
            ? <ul className="versoes-do-site">{visiveis.map((n) => <CartaoDaVersao key={n.versao} novidade={n} />)}</ul>
            : <section className="cartao"><p role="status">{filtro.vazio}</p></section>}
        </>}
    </PaginaInstitucional>
  );
}
