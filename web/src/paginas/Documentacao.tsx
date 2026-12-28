import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import {
  GRUPOS_DA_DOCUMENTACAO, topicoNovo, type ConteudoDaDocumentacao, type IndiceDaDocumentacao, type TopicoDaDocumentacao,
} from '../api/documentacao';
import { linkExterno, Markdown, type DestinoDoLink } from '../componentes/Markdown';
import { Pagina } from '../componentes/Pagina';
import { Topo } from '../componentes/Topo';
import { ROTA_DA_DOCUMENTACAO } from '../navegacao';
import { useSessao } from '../sessao';
import './Documentacao.css';

const NOME_DO_GRUPO = Object.fromEntries(GRUPOS_DA_DOCUMENTACAO.map(g => [g.grupo, g.titulo]));

/** O texto sem acento e em minúsculas: a busca acha "automacao" em "Automação". */
const normalizar = (texto: string) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** O tópico casa com a busca pelo título, pela descrição ou pelo id. */
export function casaComABusca(topico: TopicoDaDocumentacao, busca: string): boolean {
  const termos = normalizar(busca).split(/\s+/).filter(Boolean);
  const alvo = normalizar(`${topico.titulo} ${topico.descricao} ${topico.id}`);
  return termos.every(t => alvo.includes(t));
}

/**
 * O link do markdown para outro tópico: `../recursos/x.md`, `fluxos/x.md` ou `x.md` (relativo à pasta do tópico atual). O id
 * sai do índice — o recurso pelo nome do arquivo, o fluxo como `fluxo-<arquivo>` (ou o próprio nome, como em fluxo-simples).
 * O que não é tópico conhecido fica só texto.
 */
export function destinoDoLink(href: string, atual: TopicoDaDocumentacao | undefined, topicos: TopicoDaDocumentacao[]): DestinoDoLink {
  const externo = linkExterno(href);
  if (externo) return { externo };
  const md = /^(?:\.\.\/)?(?:(recursos|fluxos)\/)?([a-z0-9]+(?:-[a-z0-9]+)*)\.md(?:#[\w-]*)?$/.exec(href);
  if (!md) return null;
  const pasta = md[1] ?? (atual?.categoria === 'fluxo' ? 'fluxos' : 'recursos');
  const candidatos = pasta === 'fluxos' ? [`fluxo-${md[2]}`, md[2]] : [md[2]];
  const achado = candidatos.map(id => topicos.find(t => t.id === id && (t.categoria === 'fluxo') === (pasta === 'fluxos'))).find(Boolean);
  return achado ? { interno: achado.id } : null;
}

/** "21/12/2026" da data do commit da documentação. */
const dataCurta = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
};

/**
 * (new-direction, item 6) A aba Documentação, só com login (proposta nd-documentacao v2): o índice à esquerda, com a busca e os
 * grupos Recursos do dev.kit, Fluxos e Fluxos de projeto; à direita, o tópico escolhido (?topico=id) — a origem, a data e a
 * revisão, o título, a descrição, as etiquetas e o markdown. O conteúdo vem de GET /api/docs/{topico} a cada escolha; o 401
 * volta ao login. (doc-user-2, item 2, proposta v12) O grupo Guia de uso vem no topo, com o selo NOVO pela data de publicação.
 */
export function Documentacao() {
  const { sessao, sair } = useSessao();
  const token = sessao!.token;
  const [consulta] = useSearchParams();
  const [indice, setIndice] = useState<IndiceDaDocumentacao | null>(null);
  const [conteudo, setConteudo] = useState<ConteudoDaDocumentacao | null>(null);
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState('');
  const [erroDoTopico, setErroDoTopico] = useState('');
  const [carregando, setCarregando] = useState(false);

  const tratar = useCallback((falha: unknown, definir: (texto: string) => void) => {
    if (falha instanceof DOMException && falha.name === 'AbortError') return;
    if (falha instanceof ErroDaApi && falha.status === 401) { sair('expirou'); return; }
    definir(falha instanceof ErroDaApi && falha.status === 404 ? 'Este tópico não está na documentação.' : mensagemDaFalha(falha));
  }, [sair]);

  useEffect(() => {
    const controle = new AbortController();
    api.indiceDaDocumentacao(token, controle.signal).then(setIndice).catch(f => tratar(f, setErro));
    return () => controle.abort();
  }, [token, tratar]);

  const topicos = useMemo(() => indice?.topicos ?? [], [indice]);
  const pedido = consulta.get('topico');
  const escolhido = pedido ?? topicos[0]?.id ?? null;
  const atual = topicos.find(t => t.id === escolhido);

  useEffect(() => {
    if (!escolhido || !indice) return;
    const controle = new AbortController();
    setCarregando(true);
    setErroDoTopico('');
    api.topicoDaDocumentacao(token, escolhido, controle.signal)
      .then(c => { setConteudo(c); setCarregando(false); })
      .catch(f => { if (!controle.signal.aborted) { setConteudo(null); setCarregando(false); tratar(f, setErroDoTopico); } });
    return () => controle.abort();
  }, [token, escolhido, indice, tratar]);

  const visiveis = topicos.filter(t => casaComABusca(t, busca));
  const resolverLink = useCallback((href: string) => destinoDoLink(href, atual, topicos), [atual, topicos]);
  const renderInterno = useCallback((para: string, filhos: ReactNode, chave: string) =>
    <Link key={chave} to={`${ROTA_DA_DOCUMENTACAO}?topico=${encodeURIComponent(para)}`}>{filhos}</Link>, []);
  const mostrado = conteudo && conteudo.topico.id === escolhido ? conteudo : null;

  return (
    <div className="pagina documentacao-pagina">
      <Topo secao="documentação" />
      <Pagina titulo="Documentação" subtitulo="Como usar o dev.kit no dia a dia, os recursos e cada fluxo, na versão que você usa">
        {erro && <p className="erro" role="alert">{erro}</p>}
        {indice && <div className="documentacao">
          <nav className="documentacao-indice" aria-label="Índice da documentação">
            <label className="visualmente-oculto" htmlFor="documentacao-busca">Procurar na documentação</label>
            <input id="documentacao-busca" className="documentacao-busca" type="search" placeholder="Procurar na documentação"
              value={busca} onChange={e => setBusca(e.target.value)} />
            {GRUPOS_DA_DOCUMENTACAO.map(({ grupo, titulo }) => {
              const doGrupo = visiveis.filter(t => t.grupo === grupo);
              if (doGrupo.length === 0) return null;
              return <div key={grupo} className="documentacao-grupo" role="group" aria-labelledby={`documentacao-grupo-${grupo}`}>
                <span className="documentacao-grupo-titulo" id={`documentacao-grupo-${grupo}`}>{titulo}</span>
                <ul>
                  {doGrupo.map(t => <li key={t.id}>
                    <Link to={`${ROTA_DA_DOCUMENTACAO}?topico=${encodeURIComponent(t.id)}`} title={t.descricao}
                      className={`documentacao-link${t.id === escolhido ? ' ativo' : ''}`} aria-current={t.id === escolhido ? 'page' : undefined}>
                      {t.titulo}{topicoNovo(t) && <>{' '}<span className="documentacao-novo">NOVO</span></>}
                    </Link>
                  </li>)}
                </ul>
              </div>;
            })}
            {visiveis.length === 0 && <p className="documentacao-vazio" role="status">Nenhum tópico com “{busca.trim()}”.</p>}
          </nav>
          <article className="documentacao-topico" aria-busy={carregando} aria-labelledby="documentacao-titulo">
            {erroDoTopico && <p className="erro" role="alert">{erroDoTopico}</p>}
            {!erroDoTopico && atual && <>
              <p className="documentacao-origem">
                {NOME_DO_GRUPO[atual.grupo] ?? atual.grupo} · atualizado em {dataCurta((mostrado ?? indice).atualizadoEm)}
                {/* O guia é escrito no dev.kit.page: a revisão do dev.kit.docs não é a origem dele. */}
                {atual.categoria !== 'guia' && <> · dev.kit.docs {(mostrado ?? indice).revisao.slice(0, 7)}</>}
              </p>
              <h2 id="documentacao-titulo" className="documentacao-titulo">{atual.titulo}</h2>
              <p className="documentacao-resumo">{atual.descricao}</p>
              <ul className="documentacao-etiquetas" aria-label="Etiquetas do tópico">
                <li>{atual.categoria}</li>
                <li>{atual.id}</li>
                {atual.identidade && <li>{atual.identidade}</li>}
              </ul>
              {mostrado
                ? <Markdown texto={mostrado.markdown} semTitulo resolverLink={resolverLink} renderInterno={renderInterno} />
                : <p className="documentacao-carregando" role="status">Carregando o tópico…</p>}
            </>}
          </article>
        </div>}
        {!indice && !erro && <p role="status">Carregando a documentação…</p>}
      </Pagina>
    </div>
  );
}
