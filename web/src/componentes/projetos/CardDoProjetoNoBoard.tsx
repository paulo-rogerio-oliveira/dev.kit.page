import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { RetratoDaMaquina } from '../../api/remoto';
import { comRetorno } from '../../navegacao';
import { aguardandoORetrato, pedidoEmCursoNoRetrato } from '../ArtefatosDoProjeto';
import { ArtefatosLocaisDoCard } from '../ArtefatosLocaisDoCard';
import type { CriacaoDoBoard } from '../CriacaoRemota';
import { MenuDeAcoes } from '../MenuDeAcoes';
import { PacoteDoBoard } from '../PacoteDoBoard';

export type ProjetoDoRetrato = NonNullable<RetratoDaMaquina['retrato']['projetos']>[number];

/**
 * (repo-e-matriz · item 9, proposta nd-board-com-dados v16 e regra projeto-devkit) O card do projeto no Board do site, enxuto como
 * o do desktop: o nome, o andamento e a situação (o clique abre o projeto), e embaixo só o ↗ Acompanhar à vista — o Executando
 * deste painel filtrado pelo projeto — e o menu ··· com as demais ações que o site tem: Editar projeto (a aba Ondas), Ver
 * pacote do projeto e Gerar pacote. O pacote e o preview local da máquina aparecem embaixo só com o painel aberto pelo menu.
 */
export function CardDoProjetoNoBoard({ projeto: p, situacao, origem, foto, agora, criacao, desabilitado, consultarArtefatos, acompanhar }: {
  projeto: ProjetoDoRetrato; situacao: string; origem: string; foto: RetratoDaMaquina | null; agora: number; criacao: CriacaoDoBoard;
  desabilitado: boolean; consultarArtefatos: () => void; acompanhar: (slug: string) => void;
}) {
  const navegar = useNavigate();
  const [pacote, setPacote] = useState(false);
  const itens = p.itens ?? [];
  const integrados = itens.filter(i => i.situacao === 'integrado').length;
  const estados = p.artefatos ?? [];
  const capacidade = p.podeGerarArtefato === true;
  const semPacote = criacao.desabilitado || desabilitado || p.podeGerarArtefato === false;
  // (artefato-test, item 2) O Gerar pacote vale pelo podeGerarArtefato do retrato — a regra única do host —, e não pelo estado
  // publicado: o estado só explica o desligado. O pedido que o host acabou de aceitar espera o retrato descrevê-lo.
  const aguardando = aguardandoORetrato(p.slug, criacao.pedidosDoPacote, estados, agora);
  const emCurso = aguardando || pedidoEmCursoNoRetrato(p.podeGerarArtefato, estados);
  const motivoDoGerar = emCurso ? 'Um pedido de pacote deste projeto está em andamento.'
    : criacao.desabilitado && criacao.motivo ? criacao.motivo
      : !capacidade ? 'Esta máquina não anunciou a geração de pacote para este projeto.'
        : criacao.motivo || 'Gera o projeto inteiro no host, sem confirmação.';
  return <div className="br-card br-proj-card">
    <Link className="br-proj br-abrir" to={comRetorno(`/projetos?slug=${encodeURIComponent(p.slug)}`, origem)} aria-label={`Abrir ${p.nome}`}>
      <b>{p.nome}<span>{integrados} de {itens.length}</span></b>
      <div className="br-bar" role="progressbar" aria-label={`Progresso de ${p.nome}`} aria-valuenow={integrados} aria-valuemin={0} aria-valuemax={itens.length || 1}><i style={{ width: `${itens.length ? integrados / itens.length * 100 : 0}%` }} /></div>
      <small>{situacao}</small>
    </Link>
    <div className="br-proj-acoes">
      <button type="button" className="br-btn br-acompanhar" onClick={() => acompanhar(p.slug)} aria-label={`Acompanhar ${p.nome}`}
        title="Filtra o Executando deste painel pelo projeto."><span aria-hidden="true">↗</span> Acompanhar</button>
      <MenuDeAcoes rotulo={`Mais ações de ${p.nome}`} acoes={[
        { rotulo: 'Editar projeto', aoEscolher: () => navegar(comRetorno(`/projetos?slug=${encodeURIComponent(p.slug)}&visao=ondas`, origem)),
          motivo: 'Abre o projeto na aba Ondas, para consultar e editar os itens.' },
        { rotulo: pacote ? 'Recolher pacote' : 'Ver pacote do projeto', aoEscolher: () => setPacote(a => !a),
          motivo: 'O pacote do projeto, os links gerados e o preview local da máquina.' },
        { rotulo: 'Gerar pacote', desabilitada: semPacote || !capacidade || aguardando, motivo: motivoDoGerar,
          aoEscolher: () => { setPacote(true); void criacao.gerarArtefato(p.slug); } },
      ]} />
    </div>
    {pacote && p.artefatosLocais && <ArtefatosLocaisDoCard locais={p.artefatosLocais} slug={p.slug} maquina={foto?.maquina}
      atualizado={!!foto && agora - Date.parse(foto.recebidoEm) < 90_000 && agora - Date.parse(foto.recebidoEm) >= -5000}
      operarPreview={async pedido => { await criacao.operarPreview(pedido); }} consultar={consultarArtefatos}
      desabilitado={criacao.desabilitado || desabilitado} />}
    <PacoteDoBoard nome={p.nome} slug={p.slug} criacao={criacao} aberto={pacote} recolher={() => setPacote(false)}
      previsaoRemota={p.previsaoDoPacote} skillNoRetrato={p.skillDoPacote} configuracaoNoRetrato={p.configuracaoDoPacote}
      locais={p.artefatosLocais}
      repositorios={p.repositorios ?? []} branch={p.branch ?? ''} estados={estados} capacidade={capacidade}
      desabilitado={semPacote} agora={agora} />
  </div>;
}
