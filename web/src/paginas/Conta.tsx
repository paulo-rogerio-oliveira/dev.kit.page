import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { ConvencaoDaEmpresa, Conta as DadosDaConta } from '../api/tipos';
import { visaoDaAssinatura } from '../assinatura';
import { Abas } from '../componentes/Abas';
import { CartaoDaAssinatura, type VoltaDoAsaas } from '../componentes/Assinatura';
import { EditorDeContexto, ehContexto, ehSugestao, temaDa } from '../componentes/EditorDeContexto';
import { FilaDoControleRemoto } from '../componentes/FilaDoControleRemoto';
import { CartaoDoPlano } from '../componentes/Plano';
import { RELATO_EM_BRANCO, RelatosDaConta } from '../componentes/RelatosDaConta';
import { Topo } from '../componentes/Topo';
import { NOME_DO_PLANO, planoDaSessao, sessaoComPlano } from '../planos';
import { papelDa, useSessao } from '../sessao';

/** As abas da Minha conta do usuário e do gestor; a aba fica na URL (/conta?aba=relatos). */
const ABAS = [{ id: 'conta', rotulo: 'Conta' }, { id: 'relatos', rotulo: 'Relatos' }];

/**
 * A conta de quem está logado (US #425, /conta) — o INÍCIO do usuário (projeto sync): o cartão Plano (Básico ou Pro), quem é, a empresa, a política
 * de login que vale para ele e, na assinatura individual, o "Gerenciar assinatura" (o portal do gateway). O gestor
 * chega daqui à administração da empresa. Desde a US #550, é aqui que cada um cadastra o PRÓPRIO contexto do dev.kit. Com a
 * provisão liberada (controle remoto v2, item 4), a situação da fila do controle remoto no Azure, que o admin pede ao liberar.
 * Os sites e APIs (App Service e Static Web App, item 12) saíram daqui no remote-control-v3 (item 5): o usuário não os cria
 * pelo site — as rotas e o worker ficam, sem acesso pela tela.
 *
 * Desde assinaturas-e-leads (item 7), quem comprou vê a Assinatura ao lado dos dados: troca a forma de pagamento, renova o Pix e
 * cancela aqui. A conta é relida quando a aba volta a ficar visível, para a compra feita em outra aba valer sem outro login.
 *
 * (projeto termos, item 2) A aba Relatos é o canal direto com o dev.kit: enviar um relato e ler a resposta (RelatosDaConta).
 */
export function Conta() {
  const { sessao, sair, entrar } = useSessao();
  const [conta, setConta] = useState<DadosDaConta | null>(null);
  const [erro, setErro] = useState('');
  // A assinatura própria cancelada por quem está numa empresa: o cartão dela já saiu da tela, e o foco vem para cá.
  const [encerrada, setEncerrada] = useState('');
  const daEncerrada = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (encerrada) daEncerrada.current?.focus(); }, [encerrada]);
  const token = sessao!.token;
  const [parametros, setParametros] = useSearchParams();
  // O relato em edição fica na página: ir à aba Conta e voltar não o perde.
  const [relato, setRelato] = useState(RELATO_EM_BRANCO);
  const [volta] = useState(() => voltaDoAsaas(parametros.get('troca')));

  // A volta da página do cartão é lida uma vez: recarregar a página não a repete.
  useEffect(() => {
    if (!parametros.has('troca')) return;
    const outros = new URLSearchParams(parametros);
    outros.delete('troca');
    setParametros(outros, { replace: true });
  }, [parametros, setParametros]);

  const carregar = useCallback(async () => {
    const lida = await api.conta(token);
    setConta(lida);
    setErro('');
    return lida;
  }, [token]);

  useEffect(() => {
    carregar().catch((falha) => {
      if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
      else setErro(falha instanceof Error ? falha.message : 'Falha ao consultar a API.');
    });
  }, [carregar, sair]);

  /** A releitura com a conta já na tela: sem resposta, fica o que está nela. */
  const recarregar = useCallback(() => carregar().catch((falha) => {
    if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
    return null;
  }), [carregar, sair]);

  useEffect(() => {
    const voltou = () => { if (document.visibilityState === 'visible') void recarregar(); };
    document.addEventListener('visibilitychange', voltou);
    return () => document.removeEventListener('visibilitychange', voltou);
  }, [recarregar]);

  // (projeto sync) O plano da conta é o atual: se o admin o trocou depois do login, a sessão passa a valer o novo — o menu e
  // os recursos do Pro acompanham sem pedir outro login (a API confere o plano de novo a cada requisição).
  useEffect(() => {
    if (!sessao || !conta) return;
    const nova = sessaoComPlano(sessao, conta);
    if (nova !== sessao) entrar(nova);
  }, [conta, sessao, entrar]);

  const daEmpresa = papelDa(sessao!) !== 'admin';
  const aba = daEmpresa && parametros.get('aba') === 'relatos' ? 'relatos' : 'conta';
  function mudarDeAba(id: string) {
    const outros = new URLSearchParams(parametros);
    if (id === 'conta') outros.delete('aba');
    else outros.set('aba', id);
    setParametros(outros);
  }
  const plano = conta?.plano ?? planoDaSessao(sessao!);
  const visao = conta && visaoDaAssinatura(conta);
  const dados = (
    <div className={`conta${visao ? ' conta-com-assinatura' : ''}`}>
      <section aria-labelledby="titulo-conta" className="cartao dados-da-conta">
        {erro && <p className="erro" role="alert">{erro}</p>}
        {encerrada && <p ref={daEncerrada} tabIndex={-1} className="aviso sucesso" role="status">{encerrada}</p>}
        {!conta ? (
          !erro && <p className="carregando" role="status">Carregando…</p>
        ) : (
          <dl>
            <dt>Login</dt><dd>{conta.login}</dd>
            <dt>Nome</dt><dd>{conta.nome || '—'}</dd>
            <dt>E-mail</dt><dd>{conta.email || '—'}</dd>
            {daEmpresa && <><dt>Plano</dt><dd>{NOME_DO_PLANO[plano]}</dd></>}
            {!visao && <CamposDaLicenca conta={conta} />}
          </dl>
        )}
      </section>
      {visao && (
        <CartaoDaAssinatura visao={visao} conta={conta} volta={volta} token={token} sair={sair} recarregar={recarregar} aoEncerrar={setEncerrada}
          aoMudar={(assinatura) => setConta((atual) => atual && { ...atual, assinatura })} />
      )}
      {!visao && conta?.urlGerenciarAssinatura && (
        <section aria-labelledby="titulo-assinatura" className="cartao">
          <h2 id="titulo-assinatura">Assinatura</h2>
          <p className="nota-da-secao">Troque o cartão, veja as faturas ou cancele no portal de pagamento.</p>
          <a className="botao botao-primario" href={conta.urlGerenciarAssinatura} target="_blank" rel="noreferrer">Gerenciar assinatura</a>
        </section>
      )}
      <section aria-labelledby="titulo-baixar" className="cartao">
        <h2 id="titulo-baixar">O dev.kit</h2>
        <p className="nota-da-secao">Entre no dev.kit com o mesmo login: a licença se renova sozinha enquanto a assinatura valer.</p>
        <Link className="botao botao-fantasma" to="/">Baixar o dev.kit</Link>
      </section>
      {/* A fila é do Pro: no Básico a seção não aparece. */}
      {conta && (!daEmpresa || plano === 'pro') && <FilaDoControleRemoto token={token} sair={sair} comprouOPro={!!conta.proPagoAte} doAdmin={!daEmpresa} />}
      {/* (projeto sync) O plano do usuário; o admin acessa tudo, e o plano não se aplica a ele. */}
      {daEmpresa && <CartaoDoPlano plano={plano} />}
      {conta && daEmpresa && <MeuContexto token={token} temEmpresa={!!conta.empresa} sair={sair} />}
      {visao && (
        <section aria-labelledby="titulo-licenca" className="cartao dados-da-conta secao-da-licenca">
          <h2 id="titulo-licenca">Empresa e licença</h2>
          <dl><CamposDaLicenca conta={conta} /></dl>
        </section>
      )}
    </div>
  );
  return (
    <div className="pagina">
      <Topo secao="conta" />
      <main className="painel">
        <header className="cabecalho-da-conta">
          <p className="rotulo-da-pagina">Conta</p>
          <h1 id="titulo-conta">Sua conta</h1>
        </header>
        {/* O admin não tem a aba Relatos: ele já tem a gestão em /relatos. */}
        {!daEmpresa ? dados : (
          <Abas rotulo="Sua conta" abas={ABAS} ativa={aba} aoMudar={mudarDeAba} prefixo="conta">
            {aba === 'relatos'
              ? <RelatosDaConta token={token} sair={sair} rascunho={relato} aoMudarRascunho={setRelato}
                  comEmpresa={conta ? !!conta.empresa && !conta.individual : !!sessao!.empresa} />
              : dados}
          </Abas>
        )}
      </main>
    </div>
  );
}

/** O `?troca=` com que o Asaas devolve a pessoa da página do cartão; nulo em qualquer outro valor. */
const voltaDoAsaas = (valor: string | null): VoltaDoAsaas | null =>
  valor === 'confirmando' || valor === 'cancelada' || valor === 'expirada' ? valor : null;

/** A empresa, a licença e a política de login: junto dos dados ou, com o cartão Assinatura na tela, embaixo dele. */
function CamposDaLicenca({ conta }: { conta: DadosDaConta }) {
  return (
    <>
      <dt>Empresa</dt><dd>{conta.empresa ?? '—'}{conta.individual ? ' (individual)' : ''}</dd>
      <dt>Licença do dev.kit</dt><dd>{conta.empresa ? (conta.assinaturaAtiva ? 'Ativa' : 'Não renova mais') : '—'}</dd>
      <dt>Login no dev.kit</dt><dd>{conta.loginObrigatorio ? 'Obrigatório' : 'Opcional'}</dd>
    </>
  );
}

/**
 * O contexto do dev.kit NO NÍVEL DO USUÁRIO (US #550): o que os agentes do dev.kit dele recebem em toda task, por
 * cima do da equipe e do da empresa — em conflito, vale o dele. Sem empresa, não há a quem o dev.kit pedir o contexto.
 */
function MeuContexto({ token, temEmpresa, sair }: { token: string; temEmpresa: boolean; sair: (motivo?: 'expirou') => void }) {
  const [convencoes, setConvencoes] = useState<ConvencaoDaEmpresa[] | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  const tratar = useCallback((falha: unknown) => {
    if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
    else setErro(mensagemDaFalha(falha));
  }, [sair]);

  const carregar = useCallback(() => api.minhasConvencoes(token).then(setConvencoes).catch(tratar), [token, tratar]);

  useEffect(() => {
    if (temEmpresa) void carregar();
  }, [temEmpresa, carregar]);

  async function gravar(chave: string, valor: string) {
    setErro('');
    setAviso('');
    try {
      await api.gravarConvencao(token, 'usuario', chave, valor, '');
      setAviso(valor ? `Tema ${temaDa(chave)} gravado no seu contexto.` : `Tema ${temaDa(chave)} removido do seu contexto.`);
      await carregar();
      return true;
    } catch (falha) {
      tratar(falha);
      return false;
    }
  }

  /** Promove ou descarta a sugestão de um agente (US #663): a mesma rota do site e do dev.kit. */
  async function naSugestao(acao: () => Promise<unknown>, mensagem: string) {
    setErro('');
    setAviso('');
    try {
      await acao();
      setAviso(mensagem);
      await carregar();
      return true;
    } catch (falha) {
      tratar(falha);
      await carregar();
      return false;
    }
  }

  const meus = (convencoes ?? []).filter((c) => c.nivel === 'usuario' && ehContexto(c.chave));
  const daEmpresa = (convencoes ?? []).filter((c) => c.nivel === 'empresa' && ehContexto(c.chave) && !ehSugestao(c));
  return (
    <section aria-labelledby="titulo-meu-contexto" className="cartao secao-do-contexto">
      <p className="rotulo-da-pagina">Contexto</p>
      <h2 id="titulo-meu-contexto">Meu contexto</h2>
      <p className="nota-da-secao">
        O que os agentes do seu dev.kit devem saber de você em toda task: como prefere as respostas, o que revisar, o que
        evitar. Ele chega por cima do contexto da equipe e do da empresa — num tema em conflito, vale o seu.
      </p>
      {!temEmpresa ? (
        <p className="vazio">O seu usuário não é de uma empresa: o contexto do dev.kit é compartilhado pela empresa.</p>
      ) : (
        <>
          {erro && <p className="erro" role="alert">{erro}</p>}
          {aviso && <p className="aviso" role="status">{aviso}</p>}
          {!convencoes ? (
            !erro && <p className="carregando" role="status">Carregando…</p>
          ) : (
            <EditorDeContexto rotulo="Seu contexto" itens={meus} editavel aoGravar={gravar}
              vazio="Nenhum tema ainda: o dev.kit usa só o contexto da equipe e o da empresa."
              aoPromover={(c) => naSugestao(() => api.promoverContexto(token, c.id!, c.versao), `Sugestão ${temaDa(c.chave)} promovida a regra do seu contexto.`)}
              aoDescartar={(c) => naSugestao(() => api.descartarContexto(token, c.id!), `Sugestão ${temaDa(c.chave)} descartada.`)} />
          )}
          {daEmpresa.length > 0 && (
            <p className="nota-da-secao">A empresa já define: {daEmpresa.map((c) => temaDa(c.chave)).join(', ')}.</p>
          )}
        </>
      )}
    </section>
  );
}
