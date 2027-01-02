import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BaixarDevKit, useDownloadDoDevKit, useUltimaVersao } from '../componentes/BaixarDevKit';
import { Cta } from '../componentes/Cta';
import { FormularioDeDemonstracao } from '../componentes/FormularioDeDemonstracao';
import { Secao } from '../componentes/Secao';
import { VideoDoHero } from '../componentes/VideoDoHero';
import {
  BOARD_WEB, CABECALHOS, CATALOGO, CHAMADAS, COMO_AJUDA, COMPARATIVO, CONCEITOS, CONTEXTO, EMPRESAS, FABRICA, HERO, INTEGRACOES, MENU, MODOS, MOTIVOS,
  O_QUE_RECEBE, PASSOS, PERGUNTAS, PLANOS, PLANOS_DO_USUARIO, PLATAFORMA, POR_QUE_FABRICA, PRODUTOS_COMPARADOS, RECURSOS, RODAPE, ROTULO_DA_DISPONIBILIDADE, rotuloDaSecao,
  SEGURANCA, VIDEO_DO_HERO,
} from '../conteudo/landing';
import { precoCurto, precoDe, useOfertaDosPlanos } from '../planos';

/**
 * (projeto sync) Os preços do Básico e do Pro no cartão Individual, lidos de /api/planos/precos — sem valor fixo no código.
 * Sem resposta da API (ou sem o preço gravado), o plano aparece sem o valor. (bugs-v9, item 3) Só os planos à venda: o que o
 * admin desligou some do cartão.
 */
function PrecosDosPlanos() {
  const { precos, aVenda } = useOfertaDosPlanos();
  const texto = (plano: 'basico' | 'pro') => {
    const mensal = precoDe(precos, plano, 'mensal');
    const anual = precoDe(precos, plano, 'anual');
    return [mensal !== null && `${precoCurto(mensal)}/mês`, anual !== null && `${precoCurto(anual)}/ano`].filter(Boolean).join(' ou ');
  };
  return (
    <dl className="precos-dos-planos" aria-label="Planos da assinatura individual">
      {PLANOS_DO_USUARIO.filter((p) => aVenda.includes(p.id)).map((p) => (
        <div key={p.id} className={`preco-do-plano preco-do-plano-${p.id}`}>
          <dt>{p.nome}</dt>
          <dd>{p.texto}{texto(p.id) && <strong className="preco-do-plano-valor"> {texto(p.id)}</strong>}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A marca "dK" do cabeçalho e do rodapé (o quadrado da cor da marca e o ponto vermelho). */
function Marca() {
  return (
    <a className="marca marca-landing" href="#inicio">
      <span className="marca-icone" aria-hidden="true">dK</span><span>dev<span className="marca-ponto">.</span>kit</span>
    </a>
  );
}

/** Um título com o trecho final em destaque, na cor da marca (o do hero e o da chamada final). */
function ComDestaque({ texto, destaque }: { texto: string; destaque: string }) {
  const [antes, depois] = texto.split(destaque);
  return <>{antes}<span className="destaque">{destaque}</span>{depois}</>;
}

/** O visto dos itens de "O que você recebe" — traço simples, na cor da marca. */
function Visto() {
  return (
    <span className="visto" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5 9-10" /></svg>
    </span>
  );
}

/** A classe da pílula de cada duração na tabela dos modos (a cor que a proposta home-motivos-e-modos v002 dá a cada uma). */
const CLASSE_DA_DURACAO = { Curta: 'duracao-curta', Normal: 'duracao-normal', Média: 'duracao-media', Longa: 'duracao-longa' } as const;

/**
 * A landing pública — a página de venda do dev.kit, com o argumento do landing-2 (item 1; propostas home v010,
 * home-motivos-e-modos v002, home-mobile v008 e home-recursos v003): cabeçalho (marca, o menu Por que o dev.kit · Modos
 * de uso · Recursos · Planos, Entrar e Testar grátis) → hero (o rótulo, "Autonomia de agente, controle de
 * desenvolvedor." com o destaque, o subtítulo, o VÍDEO de uso com a legenda, o Pausar e os capítulos, os botões Testar
 * grátis por 14 dias e Por que o dev.kit e a nota) → por que uma fábrica → o que você recebe → por que o dev.kit (os
 * sete motivos) → os modos de uso → como ajuda → as seções preservadas (plataforma, Remote control, como funciona, recursos
 * em cartões, conceitos, fábrica agêntica, catálogo, comparativo, integrações, segurança, empresas, planos, Fale com a
 * gente e FAQ) → a chamada final → rodapé (as seções que não estão no menu). O texto vem de conteudo/landing.ts, na
 * ordem de SECOES; cada promessa tem o dono conferido em docs/landing-conteudo.md.
 */
export function Landing() {
  // O menu das seções na tela estreita (proposta home-mobile v003): abaixo de 1100px ele some da barra e abre pelo botão.
  const [menuAberto, setMenuAberto] = useState(false);
  // A última versão, lida uma vez: o teste grátis do topo, do hero, dos planos e da chamada final é o mesmo download.
  const versao = useUltimaVersao();
  // O download exige o login (new-direction, item 8): logado baixa direto (a conta de teste recebe o link no e-mail); sem login
  // abre o cadastro curto. Os e-mails antigos (/?baixar=1) abrem o diálogo no Entrar; o link inválido (/?baixar=cadastro), no cadastro.
  const [parametros] = useSearchParams();
  const baixar = parametros.get('baixar');
  const download = useDownloadDoDevKit({ abrirAoCarregar: baixar === '1' ? 'entrar' : baixar === 'cadastro' ? 'cadastro' : null });
  return (
    <div className="pagina landing">
      {/* A âncora do conteúdo é a do site inteiro (o FocoDaRota do App dá esse id a todo <main>, e o Topo pula para ele). */}
      <a className="pular" href="#conteudo-principal">Pular para o conteúdo</a>
      <header className="topo">
        <Marca />
        <nav aria-label="Seções" className="nav-landing">
          <ul id="menu-da-landing" className={menuAberto ? 'menu menu-aberto' : 'menu'}>
            {MENU.map((id) => <li key={id}><a href={`#${id}`} onClick={() => setMenuAberto(false)}>{rotuloDaSecao(id)}</a></li>)}
          </ul>
          <div className="nav-acoes">
            <Link className="link-entrar" to="/login">Entrar</Link>
            <BaixarDevKit estado={versao} download={download} texto={CHAMADAS.topo} textoPeloEmail="Enviar o link" variante="chamada" />
            <button type="button" className="botao-do-menu" aria-controls="menu-da-landing" aria-expanded={menuAberto}
              aria-label={menuAberto ? 'Fechar o menu' : 'Abrir o menu'} onClick={() => setMenuAberto((aberto) => !aberto)}>
              <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
            </button>
          </div>
        </nav>
      </header>

      <main id="conteudo-principal">
        <section id="inicio" className="hero hero-com-video" aria-labelledby="titulo-inicio">
          <div className="hero-texto">
            <p className="secao-rotulo">{HERO.rotulo}</p>
            <h1 id="titulo-inicio"><ComDestaque texto={HERO.titulo} destaque={HERO.destaque} /></h1>
            <p className="hero-subtitulo">{HERO.texto}</p>
          </div>
          <div className="hero-video">
            <VideoDoHero {...VIDEO_DO_HERO} />
            <ol className="capitulos-do-video" aria-label="Capítulos do vídeo">
              {VIDEO_DO_HERO.capitulos.map((c, i) => (
                <li key={c}><span className="capitulo-numero" aria-hidden="true">{i + 1}</span>{c}</li>
              ))}
            </ol>
          </div>
          <div className="hero-acoes">
            <div className="ctas">
              <BaixarDevKit estado={versao} download={download} texto={CHAMADAS.testar} variante="chamada" seta />
              <Cta para={CHAMADAS.porQue.destino} variante="secundario">{CHAMADAS.porQue.rotulo}</Cta>
            </div>
            <p className="hero-nota">{HERO.nota}</p>
            {/* O motivo do Testar grátis desabilitado fica fora da nota: no celular a nota sai do hero (home-mobile v008), o aviso não. */}
            {versao.tipo === 'indisponivel' && <p className="hero-aviso baixar-nota" role="status">Download indisponível no momento.</p>}
          </div>
        </section>

        <Secao id="por-que-fabrica" rotulo={POR_QUE_FABRICA.rotulo} titulo={POR_QUE_FABRICA.titulo} subtitulo={POR_QUE_FABRICA.texto} className="secao-tinta secao-pitch">
          <ul className="cartoes-do-pitch">
            {POR_QUE_FABRICA.cartoes.map((c) => (
              <li key={c.titulo} className="cartao"><h3>{c.titulo}</h3><p>{c.texto}</p></li>
            ))}
          </ul>
        </Secao>

        <Secao id="o-que-recebe" rotulo={O_QUE_RECEBE.rotulo} titulo={O_QUE_RECEBE.titulo}>
          <ul className="o-que-recebe">
            {O_QUE_RECEBE.itens.map((item) => <li key={item} className="cartao"><Visto /><span>{item}</span></li>)}
          </ul>
        </Secao>

        <Secao id="beneficios" rotulo={MOTIVOS.rotulo} titulo={MOTIVOS.titulo} className="secao-tinta">
          <ol className="motivos">
            {MOTIVOS.itens.map((m, i) => (
              <li key={m.titulo} className="cartao">
                <span className="motivo-numero" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                <h3>{m.titulo}</h3>
                <p>{m.texto}</p>
              </li>
            ))}
          </ol>
        </Secao>

        <Secao id="modos" rotulo={MODOS.rotulo} titulo={MODOS.titulo} subtitulo={MODOS.subtitulo}>
          <table className="tabela-dos-modos">
            <caption className="visualmente-oculto">{MODOS.titulo}: a duração do trabalho, o modo, o tipo de fluxo e quando usar.</caption>
            <thead><tr>{MODOS.colunas.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>
              {MODOS.linhas.map((l) => (
                <tr key={l.modo}>
                  <td><span className={`duracao ${CLASSE_DA_DURACAO[l.duracao]}`}>{l.duracao}</span></td>
                  <th scope="row">{l.modo}</th>
                  <td className="tipo-do-fluxo">{l.tipo}</td>
                  <td>{l.quando}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="regua-de-autonomia">
            <span>{MODOS.regua.de}</span><span className="regua" aria-hidden="true" /><span>{MODOS.regua.ate}</span>
          </p>
          {/* A legenda dos cinco tipos (proposta home-motivos-e-modos v5): como o fluxo de cada tipo termina. */}
          <ul className="tipos-de-fluxo" aria-label={MODOS.tipos.rotulo}>
            {MODOS.tipos.itens.map((t) => <li key={t.nome}><b>{t.nome}:</b> {t.texto}</li>)}
          </ul>
        </Secao>

        <Secao id="como-ajuda" rotulo={COMO_AJUDA.rotulo} titulo={COMO_AJUDA.titulo} subtitulo={COMO_AJUDA.texto} className="secao-tinta">
          <div className="cartoes-de-como-ajuda">
            {COMO_AJUDA.cartoes.map((c) => (
              <article key={c.titulo} className="cartao" aria-labelledby={`titulo-${c.titulo.replace(/\W+/g, '-').toLowerCase()}`}>
                <h3 id={`titulo-${c.titulo.replace(/\W+/g, '-').toLowerCase()}`}>{c.titulo}</h3>
                <ul className="etiquetas" aria-label={`${c.titulo}: em resumo`}>
                  {c.etiquetas.map((e) => <li key={e}>{e}</li>)}
                </ul>
                <p>{c.texto}</p>
              </article>
            ))}
          </div>
        </Secao>

        <Secao id="plataforma" rotulo={PLATAFORMA.rotulo} titulo={PLATAFORMA.titulo} className="secao-plataforma">
          <ul className="grade-cartoes grade-tres">
            {PLATAFORMA.cartoes.map((c) => (
              <li key={c.titulo} className="cartao cartao-com-link">
                <h3>{c.titulo}</h3>
                <p>{c.texto}</p>
                <Cta para={c.link.destino} variante="texto">{c.link.rotulo} <span aria-hidden="true">→</span></Cta>
              </li>
            ))}
          </ul>
          <h3 className="subtitulo-da-secao" id="titulo-pecas">{PLATAFORMA.pecas.titulo}</h3>
          <p className="texto-da-subsecao">{PLATAFORMA.pecas.texto}</p>
          <ul className="grade-cartoes pecas" aria-labelledby="titulo-pecas">
            {PLATAFORMA.pecas.itens.map((p) => (
              <li key={p.id} id={`peca-${p.id}`} className="cartao peca">
                <p className="peca-onde">{p.onde}</p>
                <h4>{p.nome}</h4>
                <p>{p.texto}</p>
              </li>
            ))}
          </ul>
        </Secao>

        <Secao id="board-web" rotulo={BOARD_WEB.rotulo} titulo={BOARD_WEB.titulo} subtitulo={BOARD_WEB.subtitulo} className="secao-tinta">
          <ul className="grade-cartoes grade-tres recursos-remotos" aria-label="Recursos do Remote control">
            {BOARD_WEB.recursos.map((r) => (
              <li key={r.titulo} className="cartao recurso-remoto">
                <span className={`requisito requisito-${r.requisito}`}>{BOARD_WEB.requisitos[r.requisito]}</span>
                <h3>{r.titulo}</h3>
                <p>{r.texto}</p>
              </li>
            ))}
          </ul>
          <div className="condicoes-do-board">
            <h3 id="titulo-condicoes-do-board">{BOARD_WEB.condicoes.titulo}</h3>
            <ul className="marcadores" aria-labelledby="titulo-condicoes-do-board">
              {BOARD_WEB.condicoes.itens.map((c) => <li key={c}>{c}</li>)}
            </ul>
          </div>
          <div className="ctas ctas-da-secao">
            <Cta para={BOARD_WEB.ctas.entrar.destino}>{BOARD_WEB.ctas.entrar.rotulo}</Cta>
            <Cta para={BOARD_WEB.ctas.planos.destino} variante="secundario">{BOARD_WEB.ctas.planos.rotulo}</Cta>
          </div>
        </Secao>

        <Secao id="como-funciona" rotulo={CABECALHOS.comoFunciona.rotulo} titulo={CABECALHOS.comoFunciona.titulo} subtitulo={CABECALHOS.comoFunciona.subtitulo}>
          <ol className="etapas">
            {PASSOS.map((p) => (
              <li key={p.titulo}><h3>{p.titulo}</h3><p>{p.texto}</p></li>
            ))}
          </ol>
        </Secao>

        <Secao id="recursos" rotulo={CABECALHOS.recursos.rotulo} titulo={CABECALHOS.recursos.titulo} subtitulo={CABECALHOS.recursos.subtitulo}>
          <ul className="cartoes-dos-recursos">
            {RECURSOS.map((r) => (
              <li key={r.id} id={`recurso-${r.id}`} className="cartao" aria-labelledby={`titulo-recurso-${r.id}`}>
                <span className="recurso-numero" aria-hidden="true">{r.numero}</span>
                <h3 id={`titulo-recurso-${r.id}`}>{r.titulo}</h3>
                <p>{r.texto}</p>
                <ul className="marcadores">
                  {r.marcadores.map((m) => <li key={m}>{m}</li>)}
                </ul>
              </li>
            ))}
          </ul>
        </Secao>

        <Secao id="conceitos" rotulo={CONCEITOS.rotulo} titulo={CONCEITOS.titulo} subtitulo={CONCEITOS.subtitulo}>
          <div className="conceitos">
            {CONCEITOS.itens.map((c) => (
              <article key={c.id} id={`conceito-${c.id}`} className="cartao conceito" aria-labelledby={`titulo-conceito-${c.id}`}>
                <h3 id={`titulo-conceito-${c.id}`}>{c.titulo}</h3>
                <p>{c.texto}</p>
                <ul className="marcadores">
                  {c.marcadores.map((m) => <li key={m}>{m}</li>)}
                </ul>
                <figure className="exemplo">
                  <figcaption>Exemplo · <code>{c.exemplo.arquivo}</code></figcaption>
                  <pre><code>{c.exemplo.codigo}</code></pre>
                </figure>
              </article>
            ))}
          </div>
          <h3 className="subtitulo-da-secao" id="titulo-exemplo-de-ponta-a-ponta">{CONCEITOS.exemplo.titulo}</h3>
          <ol className="etapas etapas-quatro" aria-labelledby="titulo-exemplo-de-ponta-a-ponta">
            {CONCEITOS.exemplo.passos.map((p) => (
              <li key={p.titulo}><h4>{p.titulo}</h4><p>{p.texto}</p></li>
            ))}
          </ol>
        </Secao>

        <Secao id="fabrica" rotulo={FABRICA.rotulo} titulo={FABRICA.titulo} subtitulo={FABRICA.subtitulo} className="secao-tinta">
          <div className="fabrica">
            <article aria-labelledby="titulo-fabrica-agentica">
              <h3 id="titulo-fabrica-agentica">{FABRICA.fabrica.titulo}</h3>
              <p>{FABRICA.fabrica.texto}</p>
              <ol className="etapas etapas-seis" aria-label="Estações da fábrica">
                {FABRICA.fabrica.estacoes.map((e) => (
                  <li key={e.titulo}><h4>{e.titulo}</h4><p>{e.texto}</p></li>
                ))}
              </ol>
              <ul className="marcadores">
                {FABRICA.fabrica.marcadores.map((m) => <li key={m}>{m}</li>)}
              </ul>
            </article>
            <article aria-labelledby="titulo-time-agentico">
              <h3 id="titulo-time-agentico">{FABRICA.time.titulo}</h3>
              <p>{FABRICA.time.texto}</p>
              <ul className="grade-cartoes grade-tres" aria-label="Papéis do time agêntico">
                {FABRICA.time.papeis.map((p) => (
                  <li key={p.titulo} className="cartao"><h4>{p.titulo}</h4><p>{p.texto}</p></li>
                ))}
              </ul>
            </article>
          </div>
        </Secao>

        <Secao id="catalogo" rotulo="Catálogo e contexto" titulo={CATALOGO.titulo} subtitulo={CATALOGO.subtitulo} className="secao-tinta">
          <ul className="grade-cartoes grade-tres" aria-label="O catálogo">
            {CATALOGO.itens.map((item) => (
              <li key={item.titulo} className="cartao"><h3>{item.titulo}</h3><p>{item.texto}</p></li>
            ))}
          </ul>
          <h3 className="subtitulo-da-secao" id="titulo-contexto">{CONTEXTO.titulo}</h3>
          <p className="texto-da-subsecao">{CONTEXTO.texto}</p>
          <ul className="grade-cartoes grade-tres" aria-labelledby="titulo-contexto">
            {CONTEXTO.itens.map((item) => (
              <li key={item.titulo} className="cartao"><h4>{item.titulo}</h4><p>{item.texto}</p></li>
            ))}
          </ul>
          <div className="ctas ctas-da-secao">
            <Cta para="/catalogo" variante="secundario">Ver o catálogo completo</Cta>
          </div>
        </Secao>

        <Secao id="comparativo" rotulo="Comparativo" titulo="dev.kit e as alternativas" subtitulo="O que pesa para quem trabalha no Azure DevOps, lado a lado.">
          <div className="tabela-rolavel">
            <table className="comparativo">
              <caption>Comparativo do dev.kit com Copilot coding agent + Azure Boards, Devin e Cursor, conforme as páginas públicas de cada produto.</caption>
              <thead>
                <tr>
                  <th scope="col">Recurso</th>
                  {PRODUTOS_COMPARADOS.map((p) => <th key={p.id} scope="col">{p.nome}</th>)}
                </tr>
              </thead>
              <tbody>
                {COMPARATIVO.map((linha) => (
                  <tr key={linha.recurso}>
                    <th scope="row">{linha.recurso}</th>
                    {PRODUTOS_COMPARADOS.map((p) => (
                      <td key={p.id} className={`valor-${linha.valores[p.id]}`}>{ROTULO_DA_DISPONIBILIDADE[linha.valores[p.id]]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Secao>

        <Secao id="integracoes" rotulo="Ecossistema" titulo="Integrações" subtitulo="Com as ferramentas que o time já usa.">
          <ul className="grade-cartoes integracoes">
            {INTEGRACOES.map((i) => (
              <li key={i.nome} className="cartao"><h3>{i.nome}</h3><p>{i.texto}</p></li>
            ))}
          </ul>
        </Secao>

        <Secao id="seguranca" rotulo="Segurança" titulo="Segurança e privacidade" subtitulo="O agente trabalha com o que o time permite, e nada além." className="secao-tinta">
          <ul className="grade-cartoes grade-tres">
            {SEGURANCA.map((s) => (
              <li key={s.titulo} className="cartao"><h3>{s.titulo}</h3><p>{s.texto}</p></li>
            ))}
          </ul>
        </Secao>

        <Secao id="empresas" rotulo="Empresas" titulo={EMPRESAS.titulo} subtitulo={EMPRESAS.subtitulo}>
          <ul className="grade-cartoes">
            {EMPRESAS.itens.map((item) => (
              <li key={item.titulo} className="cartao"><h3>{item.titulo}</h3><p>{item.texto}</p></li>
            ))}
          </ul>
          <div className="ctas ctas-da-secao">
            <Cta para={CHAMADAS.faleConosco.destino}>{CHAMADAS.faleConosco.rotulo}</Cta>
          </div>
        </Secao>

        <Secao id="planos" rotulo="Planos" titulo="Planos" subtitulo="Comece com o teste grátis; assine para você ou para o time.">
          <ul className="grade-cartoes grade-tres planos">
            {PLANOS.map((plano) => (
              <li key={plano.id} className="cartao plano" aria-labelledby={`plano-${plano.id}`}>
                <h3 id={`plano-${plano.id}`}>{plano.nome}</h3>
                <p>{plano.resumo}</p>
                <ul>{plano.itens.map((item) => <li key={item}>{item}</li>)}</ul>
                {plano.id === 'individual' && <PrecosDosPlanos />}
                {plano.id === 'teste' && <BaixarDevKit estado={versao} download={download} texto={CHAMADAS.testar} />}
                {plano.id === 'individual' && <Cta para="/comprar">Assinar o individual</Cta>}
                {plano.id === 'empresas' && <Cta para={CHAMADAS.faleConosco.destino} variante="secundario">{CHAMADAS.faleConosco.rotulo}</Cta>}
              </li>
            ))}
          </ul>
        </Secao>

        <Secao id="contato" rotulo={CABECALHOS.contato.rotulo} titulo={CABECALHOS.contato.titulo} subtitulo={CABECALHOS.contato.subtitulo} className="secao-tinta">
          <FormularioDeDemonstracao />
        </Secao>

        <Secao id="faq" rotulo="Perguntas" titulo="Perguntas frequentes">
          <div className="faq">
            {PERGUNTAS.map((p) => (
              <details key={p.pergunta}>
                <summary>{p.pergunta}</summary>
                <p>{p.resposta}</p>
              </details>
            ))}
          </div>
        </Secao>

        <section id="comecar" className="secao cta-final" aria-labelledby="titulo-comecar">
          <h2 id="titulo-comecar"><ComDestaque texto={CABECALHOS.ctaFinal.titulo} destaque={CABECALHOS.ctaFinal.destaque} /></h2>
          <div className="ctas">
            <BaixarDevKit estado={versao} download={download} texto={CHAMADAS.testar} variante="chamada" />
            <Cta para={CHAMADAS.planos.destino} variante="secundario">{CHAMADAS.planos.rotulo}</Cta>
          </div>
        </section>
      </main>

      <footer className="rodape">
        <div className="rodape-marca"><Marca /><span>{CABECALHOS.rodape}</span></div>
        <nav aria-label="Rodapé">
          <ul>
            {RODAPE.map((id) => <li key={id}><a href={`#${id}`}>{rotuloDaSecao(id)}</a></li>)}
            <li><Link to="/login">Entrar</Link></li>
          </ul>
        </nav>
      </footer>
      {download.dialogo}
    </div>
  );
}
