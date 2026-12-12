import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { comRetorno } from '../navegacao';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { ItemDoProjeto, ReferenciaDeProposta } from '../api/projetos';
import type { ProjetoDeDesign, VersaoDeDesign } from '../api/tipos';
import { ImagemDaVersao } from './DesignCompartilhado';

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

interface PropostaResolvida { referencia: ReferenciaDeProposta; projeto?: number; versao?: VersaoDeDesign; erro?: string }

/** A mesma referência fixada em mais de um item é conferida (e mostrada) pela mesma chave. */
const chaveDa = (r: ReferenciaDeProposta) => `${r.projeto}/${r.tela}/v${r.versao}/${r.hash.toLowerCase()}`;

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
      .map(versao => ({ projeto: p.id, versao }))));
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

export function PropostasDoPlano({ token, itens, tratar }: { token: string; itens: ItemDoProjeto[]; tratar: (erro: unknown) => void }) {
  const local = useLocation();
  const [resolvidas, setResolvidas] = useState<Map<string, PropostaResolvida>>(new Map());
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);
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
        if (ativo) setResolvidas(new Map(resultado.map(r => [chaveDa(r.referencia), r])));
      } catch (falha) {
        if (ativo) { setErro(mensagemDaFalha(falha)); tratar(falha); }
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    return () => { ativo = false; };
  }, [itens, token, tratar]);
  return <section aria-label="Propostas visuais do planejamento">
    <h3>Propostas definidas no planejamento</h3>
    <p>Implementador e avaliador recebem a mesma referência. A recaptura real da implementação é entregue separadamente, com o SHA enviado.</p>
    {carregando && <p role="status">Conferindo as propostas fixadas…</p>}
    {erro && <p role="alert">Não foi possível conferir o Design. {erro}</p>}
    {itens.map(item => <section key={item.numero} className="projeto-propostas-item" aria-label={`Propostas do item ${item.numero}`}>
      <h4>{item.numero} · {item.titulo}</h4>
      {!item.design ? <p>Este item não tem proposta visual vinculada.</p> : <>
        <p>Revisão {item.design.revisao} · {item.design.alteraTela ? 'Altera tela' : 'Sem alteração de tela'}</p>
        {item.design.alteraTela && item.design.propostas.length === 0 && <p role="alert">Proposta visual ausente. Complete o planejamento antes da aprovação ou execução.</p>}
        {item.design.propostas.map(ref => {
          const resultado = resolvidas.get(chaveDa(ref));
          return <div className="projeto-proposta" key={`${ref.projeto}/${ref.tela}`}>
            <code>{ref.projeto}/{ref.tela}/v{ref.versao}</code><code>SHA-256: {ref.hash}</code>
            {resultado?.erro && <p role="alert">{resultado.erro}</p>}
            {resultado?.versao && <>
              {/* (projeto visual · item 5) A imagem é baixada quando chega perto da tela, e não todas ao abrir a aba. */}
              <ImagemDaVersao token={token} versao={resultado.versao} tratar={tratar} sobDemanda />
              <Link className="botao botao-fantasma" to={comRetorno(`/design/${resultado.projeto}/${encodeURIComponent(ref.tela)}/v${ref.versao}?hash=${encodeURIComponent(ref.hash)}`, local.pathname + local.search + local.hash)}>Ver proposta fixada · v{ref.versao}</Link>
            </>}
          </div>;
        })}
      </>}
    </section>)}
  </section>;
}
