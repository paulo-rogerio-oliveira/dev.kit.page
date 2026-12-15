import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { comRetorno } from '../navegacao';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { ItemDoProjeto, ReferenciaDeProposta } from '../api/projetos';
import type { ProjetoDeDesign, VersaoDeDesign } from '../api/tipos';
import { ImagemDaVersao, ImagemDoDesign } from './DesignCompartilhado';

/** Identidade portátil do cache, com a mesma chave normalizada devolvida pela API de Design. */
export async function identidadeDoDesign(chave: string): Promise<string> {
  const nome = chave.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+|-+$/g, '') || 'projeto';
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(chave));
  return `${nome.slice(0, 48)}-${Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('').slice(0, 16)}`;
}

/**
 * (projeto visual · item 5) A identidade de cada projeto, calculada UMA vez por chave enquanto a página vive: a aba recalculava
 * a de todos os projetos para cada referência — 10 referências e 2 projetos eram 20 SHA-256 a cada abertura.
 */
const identidades = new Map<string, Promise<string>>();

function identidadeGuardada(chave: string): Promise<string> {
  let identidade = identidades.get(chave);
  if (!identidade) {
    identidade = identidadeDoDesign(chave);
    identidades.set(chave, identidade);
    identidade.catch(() => identidades.delete(chave));
  }
  return identidade;
}

/** O repositório do projeto de design pelo último trecho da chave (github.com/acme/git.kit → git.kit), como a linha da proposta o mostra. */
const repositorioCurto = (chave: string) => chave.split('/').filter(Boolean).pop() ?? chave;

/** A proposta resolvida: a versão conferida (com o projeto e o repositório dela) ou a pendência. */
interface PropostaResolvida { referencia: ReferenciaDeProposta; projeto?: number; versao?: VersaoDeDesign; repositorio?: string; erro?: string }

/** A mesma referência fixada em mais de um item é conferida (e mostrada) pela mesma chave. */
const chaveDa = (r: ReferenciaDeProposta) => `${r.projeto}/${r.tela}/v${r.versao}/${r.hash.toLowerCase()}`;

/** (item 11) A linha do painel: a referência fixada em dois itens aparece nos dois, e a seleção é a da linha (o item e a referência). */
const chaveDaLinha = (item: number, r: ReferenciaDeProposta) => `${item}|${chaveDa(r)}`;

/**
 * (item 11) Como a proposta: a captura da janela inteira cobre a miniatura, ancorada no canto de cima à esquerda (o título e a
 * trilha legíveis); o recorte pequeno, como um modal, aparece inteiro.
 */
const LARGURA_DA_JANELA_INTEIRA = 1000;

/**
 * Os projetos de design que as referências do plano pedem: a rota leve da API traz só as telas e as versões fixadas, em vez
 * da lista inteira (todas as telas e versões de todos os projetos — perto de 1 MB com os designs do git.kit e do
 * dev.kit.page). A API anterior à rota (404/405) e a que recusa uma referência fora da forma (400) fazem cair na lista
 * inteira, como antes, e a conferência é a mesma nos dois caminhos.
 */
async function projetosDoPlano(token: string, referencias: ReferenciaDeProposta[]): Promise<ProjetoDeDesign[]> {
  try {
    return await api.propostasDeDesign(token, referencias);
  } catch (falha) {
    if (!(falha instanceof ErroDaApi && [400, 404, 405].includes(falha.status))) throw falha;
    return api.projetosDeDesign(token);
  }
}

/** O que a rota trouxe para a sessão (o token) e as referências, guardado por alguns minutos: reabrir a aba não pede de novo. */
const VALIDADE_MS = 5 * 60_000;
let guardados: { token: string; assinatura: string; em: number; projetos: Promise<ProjetoDeDesign[]> } | null = null;

function projetosGuardados(token: string, referencias: ReferenciaDeProposta[], deNovo: boolean) {
  const assinatura = referencias.map(chaveDa).sort().join('|');
  if (!deNovo && guardados?.token === token && guardados.assinatura === assinatura && Date.now() - guardados.em < VALIDADE_MS)
    return { projetos: guardados.projetos, guardados: true };
  const estes = { token, assinatura, em: Date.now(), projetos: projetosDoPlano(token, referencias) };
  guardados = estes;
  // A falha não fica guardada: a próxima abertura pede de novo.
  estes.projetos.catch(() => { if (guardados === estes) guardados = null; });
  return { projetos: estes.projetos, guardados: false };
}

/**
 * Resolve SÓ as referências dadas contra os projetos indexados pela identidade — calculada uma vez por projeto. A conferência é
 * a de sempre: a identidade, a tela, o número, o tipo proposta e o hash fixado; nenhuma versão que case (ausente, sem acesso
 * ou hash divergente) ou mais de uma (escopos ambíguos) viram a pendência, e a referência é preservada.
 */
export async function resolverPropostas(referencias: ReferenciaDeProposta[], projetos: ProjetoDeDesign[]): Promise<PropostaResolvida[]> {
  const porIdentidade = new Map<string, ProjetoDeDesign[]>();
  for (const [projeto, identidade] of await Promise.all(projetos.map(async p => [p, await identidadeGuardada(p.chave)] as const)))
    porIdentidade.set(identidade, [...(porIdentidade.get(identidade) ?? []), projeto]);
  return referencias.map(referencia => {
    const exatos = (porIdentidade.get(referencia.projeto) ?? []).flatMap(p => p.telas.filter(t => t.id === referencia.tela).flatMap(t => t.versoes
      .filter(v => v.numero === referencia.versao && v.tipo === 'proposta' && v.sha256.toLowerCase() === referencia.hash.toLowerCase())
      .map(versao => ({ projeto: p.id, versao, repositorio: repositorioCurto(p.chave) }))));
    if (exatos.length !== 1) return { referencia, erro: exatos.length > 1
      ? 'A proposta fixada está ambígua entre escopos de Design. Confira o vínculo do planejamento.'
      : 'Proposta fixada indisponível, sem acesso ou com hash divergente. Sincronize o Design; a referência será preservada.' };
    return { referencia, ...exatos[0] };
  });
}

/** Uma referência só, com a conferência de {@link resolverPropostas}. */
export async function resolverProposta(referencia: ReferenciaDeProposta, projetos: ProjetoDeDesign[]): Promise<PropostaResolvida> {
  return (await resolverPropostas([referencia], projetos))[0];
}

/**
 * (projeto visual · item 11, proposta projetos-abas-propostas v5) A aba Propostas visuais em painel e imagem, o mesmo desenho do
 * desktop: à esquerda, os itens do plano com as suas propostas fixadas (a miniatura, a tela, a versão com o repositório e o selo da
 * conferência); à direita, o container com a legenda e a imagem da proposta selecionada — só com o hash conferido; a pendência fica no
 * lugar da imagem. A primeira proposta vem selecionada com o grupo dela aberto; clicar numa linha troca a imagem. A conferência é a de
 * sempre ({@link resolverPropostas}): nenhuma imagem sem o hash fixado.
 */
export function PropostasDoPlano({ token, itens, tratar }: { token: string; itens: ItemDoProjeto[]; tratar: (erro: unknown) => void }) {
  const local = useLocation();
  const [resolvidas, setResolvidas] = useState<Map<string, PropostaResolvida>>(new Map());
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);
  // (item 11) A linha selecionada (o item e a chave da referência) e os itens abertos no painel.
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [abertos, setAbertos] = useState<ReadonlySet<number>>(new Set());
  const grupos = itens.map(item => ({ item, propostas: item.design?.propostas ?? [] })).filter(g => g.propostas.length > 0);
  useEffect(() => {
    let ativo = true;
    setErro(''); setCarregando(true); setResolvidas(new Map());
    // Só as referências do plano, cada uma uma vez (a mesma proposta fixada em dois itens é conferida uma vez).
    const referencias = [...new Map(itens.flatMap(i => i.design?.propostas ?? []).map(r => [chaveDa(r), r])).values()];
    if (referencias.length === 0) { setCarregando(false); return () => { ativo = false; }; }
    void (async () => {
      try {
        const primeira = projetosGuardados(token, referencias, false);
        let resultado = await resolverPropostas(referencias, await primeira.projetos);
        // O guardado pode ser de antes da sincronização que trouxe a proposta: a referência que não resolve com ele pede os
        // projetos de novo, uma vez, antes de mostrar a pendência.
        if (primeira.guardados && resultado.some(r => r.erro))
          resultado = await resolverPropostas(referencias, await projetosGuardados(token, referencias, true).projetos);
        if (!ativo) return;
        setResolvidas(new Map(resultado.map(r => [chaveDa(r.referencia), r])));
        // (item 11) A primeira proposta do plano vem selecionada, com o item dela aberto; uma seleção anterior é preservada.
        const primeiro = grupos[0];
        setSelecionada(atual => atual ?? (primeiro ? chaveDaLinha(primeiro.item.numero, primeiro.propostas[0]) : null));
        setAbertos(atual => atual.size > 0 || primeiro === undefined ? atual : new Set([primeiro.item.numero]));
      } catch (falha) {
        if (ativo) { setErro(mensagemDaFalha(falha)); tratar(falha); }
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    return () => { ativo = false; };
  }, [itens, token, tratar]);
  // A linha selecionada — ou a primeira, quando a de antes saiu do plano: o container sempre tem o que mostrar. Na primeira
  // conferência nada está selecionado ainda: o painel e o container dizem que a lista é conferida, sem legenda, como no desktop.
  const linhas = grupos.flatMap(g => g.propostas.map(ref => ({ item: g.item, ref })));
  const linha = carregando && selecionada === null ? undefined
    : linhas.find(l => chaveDaLinha(l.item.numero, l.ref) === selecionada) ?? linhas[0];
  const resultado = linha ? resolvidas.get(chaveDa(linha.ref)) : undefined;
  function selecionar(item: number, ref: ReferenciaDeProposta) {
    setSelecionada(chaveDaLinha(item, ref));
    setAbertos(atual => atual.has(item) ? atual : new Set([...atual, item]));
  }
  function alternar(item: number) {
    setAbertos(atual => { const proximo = new Set(atual); if (proximo.has(item)) proximo.delete(item); else proximo.add(item); return proximo; });
  }
  return <section className="propostas" aria-label="Propostas visuais do planejamento">
    {erro && <p role="alert">Não foi possível conferir o Design. {erro}</p>}
    {/* Sem proposta fixada, o painel sai e o container ocupa a aba, como no desktop. */}
    <div className={`propostas-corpo${carregando || grupos.length > 0 ? '' : ' sem-painel'}`}>
      {(carregando || grupos.length > 0) && <section className="cartao propostas-painel" aria-label="Itens com propostas fixadas">
        {carregando && <p role="status" className="propostas-status">Conferindo as propostas fixadas…</p>}
        {grupos.map(({ item, propostas }) => {
          const aberto = abertos.has(item.numero);
          return <section key={item.numero} className={`propostas-item${aberto ? ' aberto' : ''}`} aria-label={`Propostas do item ${item.numero}`}>
            <button type="button" className="propostas-item-cabecalho" aria-expanded={aberto} onClick={() => alternar(item.numero)}>
              <span className="propostas-chevron" aria-hidden="true">▸</span>
              <strong>{item.numero} · {item.titulo}</strong>
              <span className="propostas-item-resumo">{propostas.length} {propostas.length === 1 ? 'proposta' : 'propostas'}</span>
            </button>
            {aberto && <ul className="propostas-lista">
              {propostas.map(ref => {
                const chave = chaveDa(ref);
                const daLinha = resolvidas.get(chave);
                const ativa = linha !== undefined && linha.item.numero === item.numero && chaveDa(linha.ref) === chave;
                return <li key={chave}>
                  <button type="button" className={`propostas-linha${ativa ? ' selecionada' : ''}`} aria-pressed={ativa}
                          onClick={() => selecionar(item.numero, ref)} title={`${ref.tela} · v${ref.versao}`}>
                    {/* (item 5) A miniatura é baixada quando chega perto da tela; só a versão conferida (o hash) tem imagem. */}
                    <span className="propostas-miniatura">{daLinha?.versao
                      && <ImagemDoDesign token={token} link={daLinha.versao.link} tratar={tratar} sobDemanda
                          className={`propostas-miniatura-imagem${daLinha.versao.largura >= LARGURA_DA_JANELA_INTEIRA ? ' cobre' : ''}`}
                          alt={`${ref.tela} v${ref.versao}`} largura={daLinha.versao.largura} altura={daLinha.versao.altura} />}</span>
                    <span className="propostas-linha-texto">
                      <strong>{ref.tela}</strong>
                      <span>v{ref.versao}{daLinha?.repositorio ? ` · ${daLinha.repositorio}` : ''}</span>
                    </span>
                    <span className={`propostas-selo${daLinha?.versao ? ' conferida' : carregando ? '' : ' nao-conferida'}`}>
                      {daLinha?.versao ? '✓ conferida' : carregando ? '…' : '✗ não conferida'}
                    </span>
                  </button>
                </li>;
              })}
            </ul>}
          </section>;
        })}
      </section>}
      <section className="cartao propostas-imagem" aria-label="Proposta selecionada" aria-busy={carregando}>
        {/* A legenda, como a proposta: a tela e a versão em negrito, o item em cinza. Conferida, a tela e a versão levam à versão no
            Design (com o hash fixado e a volta para cá): a entrada que o antigo "Ver proposta fixada" dava, sem botão no desenho. */}
        {!erro && linha && <h3 className="propostas-legenda">
          {resultado?.versao && resultado.projeto !== undefined
            ? <Link className="propostas-legenda-link" to={comRetorno(`/design/${resultado.projeto}/${encodeURIComponent(linha.ref.tela)}/v${linha.ref.versao}?hash=${encodeURIComponent(linha.ref.hash)}`,
                local.pathname + local.search + local.hash)}><strong>{linha.ref.tela} · v{linha.ref.versao}</strong></Link>
            : <strong>{linha.ref.tela} · v{linha.ref.versao}</strong>}{' '}<span>Item {linha.item.numero} · {linha.item.titulo}</span>
        </h3>}
        <div className="propostas-imagem-area">
          {!erro && linha && (resultado?.versao
            // A imagem da proposta selecionada, ajustada à área: só a versão cujo hash bate com o fixado chega aqui.
            ? <ImagemDaVersao token={token} versao={resultado.versao} tratar={tratar} />
            : resultado?.erro
              // Hash divergente ou arquivo ausente: o aviso fica no lugar da imagem, nunca a imagem sem conferir.
              ? <p role="alert" className="propostas-aviso"><strong>Proposta não conferida</strong>{resultado.erro}</p>
              : <p role="status" className="propostas-status">Conferindo a proposta…</p>)}
          {!erro && !linha && <p className="propostas-status">{carregando ? 'Conferindo as propostas fixadas…' : 'Nenhuma proposta fixada no planejamento.'}</p>}
        </div>
      </section>
    </div>
  </section>;
}
