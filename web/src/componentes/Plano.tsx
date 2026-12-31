import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { PlanoDoUsuario, PrecoDoPlano, RecursoDoPlano } from '../api/tipos';
import { chamadaDoPro, liberaRecurso, NOME_DO_PLANO, NOME_DO_RECURSO, usePrecosDosPlanos } from '../planos';
import { useSessao } from '../sessao';
import { Pagina } from './Pagina';
import { Topo } from './Topo';
import './Plano.css';

/** O que o Pro libera, na ordem do cartão Plano da Minha conta (proposta navegacao-usuario v006). */
const ITENS_DO_PRO: { recurso: RecursoDoPlano; titulo: string; texto: string; curto: string }[] = [
  {
    recurso: 'projetos', titulo: 'Projetos sincronizados',
    texto: 'o plano, as ondas e os itens, enviados pelo Sincronizar e abertos aqui e em outra máquina.',
    curto: 'Projetos sincronizados: abrir o plano e as ondas aqui e em outra máquina',
  },
  {
    recurso: 'design', titulo: 'Design sincronizado',
    texto: 'capturas e propostas das telas, com o link estável de cada versão.',
    curto: 'Design sincronizado: capturas e propostas com o link estável de cada versão',
  },
  {
    recurso: 'controle-remoto', titulo: 'Remote control',
    texto: 'conversar com o Orquestrador, decidir e acompanhar as máquinas pelo site.',
    curto: 'Conversar com o Orquestrador, decidir e acompanhar as execuções pelo site',
  },
];

/** O selo pequeno do plano (o "• Pro" dos cartões). */
export function SeloPlano({ plano, children }: { plano: PlanoDoUsuario | 'admin'; children?: ReactNode }) {
  return <span className={`perfil-selo ${plano === 'admin' ? 'perfil-admin' : `plano-${plano}`}`}>
    <span aria-hidden="true" className="perfil-ponto" />{children ?? (plano === 'admin' ? 'Admin' : NOME_DO_PLANO[plano])}</span>;
}

/** A frase do preço e da orientação: o preço do Pro só quando o admin o gravou e a API respondeu. */
export function ChamadaDoPro({ precos }: { precos: PrecoDoPlano[] | null }) {
  return <p className="plano-chamada">{chamadaDoPro(precos)}Para passar ao Pro, fale com o administrador do dev.kit.</p>;
}

/**
 * (projeto sync, item 2) O cartão Plano da Minha conta: o plano (Básico ou Pro), o que está incluído — o dev.kit na máquina
 * no Básico; Projetos, Design e o Remote control no Pro —, o preço do Pro lido de /api/planos/precos e a orientação de
 * falar com o admin para mudar.
 */
export function CartaoDoPlano({ plano }: { plano: PlanoDoUsuario }) {
  const precos = usePrecosDosPlanos();
  const pro = plano === 'pro';
  return (
    <section aria-labelledby="titulo-plano" className="cartao secao-do-plano">
      <p className="rotulo-da-pagina">Plano</p>
      <h2 id="titulo-plano" className="plano-titulo">{NOME_DO_PLANO[plano]} <SeloPlano plano={plano}>seu plano</SeloPlano></h2>
      <p className="nota-da-secao">
        {pro
          ? 'No Pro, os seus projetos e o design vão para esta conta — só você os vê, e qualquer máquina em que você entrar no dev.kit baixa os dois — e o Remote control fica liberado.'
          : 'No Básico, o dev.kit trabalha na sua máquina. O Pro leva os seus projetos e o design para esta conta — só você os vê, e qualquer máquina em que você entrar no dev.kit baixa os dois — e libera o Remote control.'}
      </p>
      <ul className="plano-itens">
        <li className="plano-item incluido">
          <span className="plano-marca" aria-hidden="true">✓</span>
          <span><strong>dev.kit na sua máquina</strong> — tasks, fluxos, projetos e design locais, com a licença desta conta.<span className="visualmente-oculto"> Incluído.</span></span>
        </li>
        {ITENS_DO_PRO.map((item) => (
          <li key={item.recurso} className={`plano-item${pro ? ' incluido' : ''}`}>
            <span className="plano-marca" aria-hidden="true">{pro ? '✓' : '—'}</span>
            <span><strong>{item.titulo}</strong> — {item.texto}{' '}
              {pro ? <span className="visualmente-oculto">Incluído.</span> : <SeloPlano plano="pro"><span className="visualmente-oculto">Só no plano </span>Pro</SeloPlano>}</span>
          </li>
        ))}
      </ul>
      {pro
        ? <p className="plano-chamada">Para mudar de plano, fale com o administrador do dev.kit.</p>
        : <ChamadaDoPro precos={precos} />}
    </section>
  );
}

/** O que cada recurso diz no cartão do Pro: o título e os outros recursos do Pro no site. */
const TITULO_DO_RECURSO: Record<RecursoDoPlano, string> = {
  'controle-remoto': 'O Remote control é do plano Pro',
  projetos: 'Os Projetos são do plano Pro',
  design: 'O Design é do plano Pro',
};
const OUTROS_DO_PRO: Record<RecursoDoPlano, string> = {
  'controle-remoto': 'Projetos e Design no site também são do Pro.',
  projetos: 'O Design e o Remote control no site também são do Pro. O que já foi enviado fica guardado e volta a abrir no Pro.',
  design: 'Os Projetos e o Remote control no site também são do Pro. O que já foi enviado fica guardado e volta a abrir no Pro.',
};

/** Uma página que vai com um recurso do Pro sem ser a dele: o nome e os textos dela no cartão. */
export interface PaginaDoPro { nome: string; titulo: string; outros: string; item: string }

/** (new-sync, item 11) Os Produtos vão com o recurso Projetos. */
export const PRODUTOS_NO_PRO: PaginaDoPro = {
  nome: 'Produtos',
  titulo: 'Os Produtos são do plano Pro',
  outros: 'Os Projetos, o Design e o Remote control no site também são do Pro. O que já foi enviado fica guardado e volta a abrir no Pro.',
  item: 'Produtos sincronizados: as Rules de cada produto aqui e em outra máquina',
};

/**
 * (projeto sync, item 2) O cartão do recurso Pro (proposta board-usuario v004): a página que o Básico vê no lugar do
 * Remote control, dos Projetos e do Design — o que fica indisponível, o preço, Ver meu plano e Baixar o dev.kit. Não chama
 * a API do recurso: só os preços públicos.
 */
export function CartaoDoRecursoPro({ recurso, pagina }: { recurso: RecursoDoPlano; pagina?: PaginaDoPro }) {
  const precos = usePrecosDosPlanos();
  const nome = pagina?.nome ?? NOME_DO_RECURSO[recurso];
  const itens = [...ITENS_DO_PRO].sort((a, b) => Number(b.recurso === recurso) - Number(a.recurso === recurso));
  return (
    <div className="pagina">
      <Topo secao={nome.toLowerCase()} />
      <Pagina rotulo="Trabalho" titulo={nome}>
        <section className="cartao recurso-pro" aria-labelledby="titulo-recurso-pro">
          <h2 id="titulo-recurso-pro" className="recurso-pro-titulo"><SeloPlano plano="pro" /> {pagina?.titulo ?? TITULO_DO_RECURSO[recurso]}</h2>
          <p className="recurso-pro-texto">
            No plano Básico, o dev.kit trabalha só na sua máquina: nada dela sobe para esta conta, e nenhum comando sai daqui para o
            dev.kit. {pagina?.outros ?? OUTROS_DO_PRO[recurso]}
          </p>
          <ul className="recurso-pro-lista" aria-label="Indisponível no plano Básico">
            {[...(pagina ? [pagina.item] : []), ...itens.map((item) => item.curto)].map((texto) => (
              <li key={texto}><span className="plano-marca" aria-hidden="true">—</span>{texto}</li>
            ))}
          </ul>
          <ChamadaDoPro precos={precos} />
          <div className="recurso-pro-acoes">
            <Link className="botao botao-primario" to="/conta">Ver meu plano</Link>
            <Link className="botao botao-fantasma" to="/">Baixar o dev.kit</Link>
          </div>
        </section>
      </Pagina>
    </div>
  );
}

/**
 * A rota de um recurso do Pro: no Pro (e para o admin) a página de sempre; no Básico, o cartão do recurso Pro — a página do
 * recurso nem monta, então nenhuma chamada a /api/remoto, /api/projetos ou /api/design sai do navegador.
 */
export function RecursoDoPro({ recurso, pagina, children }: { recurso: RecursoDoPlano; pagina?: PaginaDoPro; children: ReactNode }) {
  const { sessao } = useSessao();
  if (sessao && liberaRecurso(sessao, recurso)) return <>{children}</>;
  return <CartaoDoRecursoPro recurso={recurso} pagina={pagina} />;
}
