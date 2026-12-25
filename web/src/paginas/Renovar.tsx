import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, codigoDaFalha, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { RenovacaoDoPlano } from '../api/tipos';
import { AguardandoPagamento, PixDaCobranca, useAcompanharCompra } from '../componentes/Cobranca';
import { PaginaEmCartao } from '../componentes/PaginaEmCartao';
import { useAtualizarPlanoDaSessao } from '../componentes/useAtualizarPlanoDaSessao';
import { diaPorExtenso } from '../pagamentos';
import { NOME_DO_PLANO, precoCompleto } from '../planos';
import { useSessao } from '../sessao';

type Estado =
  | { tipo: 'abrindo' }
  | { tipo: 'aberta' | 'paga' | 'vencida'; renovacao: RenovacaoDoPlano }
  /** O link não abre mais a renovação: inválido, vencido ou de uma assinatura que não renova pelo Pix. */
  | { tipo: 'recusado'; titulo: string; texto: string }
  /** Uma falha de agora (o Asaas ou a rede): tentar de novo resolve. */
  | { tipo: 'falhou'; texto: string };

const TITULO_DA_RECUSA: Record<string, string> = {
  'link-invalido': 'Este link não é válido',
  'link-vencido': 'Este link venceu',
  'link-cancelado': 'Este link não vale mais',
  // As recusas de quem renova pela Minha conta, sem o link.
  'sem-assinatura': 'Você ainda não tem uma assinatura',
  'assinatura-cancelada': 'A sua assinatura está cancelada',
  'renova-no-cartao': 'A sua assinatura renova no cartão',
};

/**
 * A renovação pelo Pix, pelo link do e-mail (/renovar?token=…, assinaturas-e-leads, item 6; proposta renovar-pix v1): o plano, o
 * valor, as datas, o QR Code e o copia e cola, sem login e sem nome, e-mail ou documento. A tela acompanha a cobrança: paga,
 * diz até quando vai o acesso; vencida, gera outra pelo mesmo link. Sem o link, serve ao "Renovar agora com Pix" da Minha conta
 * (item 7): a cobrança é a da assinatura de quem está logado.
 */
export function Renovar() {
  const [parametros] = useSearchParams();
  const token = parametros.get('token')?.trim() ?? '';
  const { sessao, sair } = useSessao();
  const navegar = useNavigate();
  const daSessao = token ? null : sessao?.token ?? null;
  const [estado, setEstado] = useState<Estado>({ tipo: 'abrindo' });
  useAtualizarPlanoDaSessao(estado.tipo === 'paga');

  const abrir = useCallback(async (sinal?: AbortSignal) => {
    setEstado({ tipo: 'abrindo' });
    try {
      const renovacao = await (daSessao ? api.renovarAssinatura(daSessao, sinal) : api.abrirRenovacao(token, sinal));
      if (!sinal?.aborted) setEstado({ tipo: renovacao.situacao, renovacao });
    } catch (falha) {
      if (sinal?.aborted) return;
      if (daSessao && falha instanceof ErroDaApi && falha.status === 401) {
        sair('expirou');
        navegar('/login', { replace: true, state: { de: '/renovar' } });
        return;
      }
      const titulo = TITULO_DA_RECUSA[codigoDaFalha(falha) ?? ''];
      if (titulo) setEstado({ tipo: 'recusado', titulo, texto: mensagemDaFalha(falha) });
      else setEstado({ tipo: 'falhou', texto: falha instanceof ErroDaApi ? mensagemDaFalha(falha) : 'Não foi possível falar com a API. Tente de novo.' });
    }
  }, [token, daSessao, sair, navegar]);

  useEffect(() => {
    const controle = new AbortController();
    void abrir(controle.signal);
    return () => controle.abort();
  }, [abrir]);

  const falha = useAcompanharCompra(estado.tipo === 'aberta' ? estado.renovacao.compra : null, (fim) => {
    if (estado.tipo !== 'aberta') return;
    const { renovacao } = estado;
    if (fim !== 'nao-encontrada' && fim.situacao === 'paga')
      setEstado({ tipo: 'paga', renovacao: { ...renovacao, acessoAte: renovacao.novoAcessoAte ?? renovacao.acessoAte } });
    else setEstado({ tipo: 'vencida', renovacao });
  });

  const moldura = { secao: 'renovação', rotulo: 'Renovação da assinatura' };
  const paraAConta = sessao ? 'Voltar para a minha conta' : 'Entrar na minha conta';
  if (estado.tipo === 'abrindo')
    return <PaginaEmCartao {...moldura} titulo="Renove a sua assinatura"><p className="carregando" role="status">Abrindo a renovação…</p></PaginaEmCartao>;

  if (estado.tipo === 'recusado')
    return (
      <PaginaEmCartao {...moldura} titulo={estado.titulo} texto={estado.texto}>
        <div className="acoes-do-cartao"><Link className="botao botao-primario" to="/conta">{paraAConta}</Link></div>
      </PaginaEmCartao>
    );

  if (estado.tipo === 'falhou')
    return (
      <PaginaEmCartao {...moldura} titulo="Não deu para abrir a renovação">
        <p className="erro" role="alert">{estado.texto}</p>
        <div className="acoes-do-cartao"><button className="botao botao-primario" type="button" onClick={() => void abrir()}>Tentar de novo</button></div>
      </PaginaEmCartao>
    );

  const { renovacao } = estado;
  const nome = NOME_DO_PLANO[renovacao.plano];
  const plano = `${nome} ${renovacao.periodicidade} · ${precoCompleto(renovacao.valor)}`;
  const ate = diaPorExtenso(renovacao.acessoAte);

  if (estado.tipo === 'paga')
    return (
      <PaginaEmCartao {...moldura} titulo={`O seu ${nome} está renovado`} texto={`${plano}. O acesso vai até ${ate}.`}
        aviso={<p className="aviso sucesso" role="status">Pagamento confirmado.</p>}>
        <div className="acoes-do-cartao"><Link className="botao botao-primario" to="/conta">{paraAConta}</Link></div>
      </PaginaEmCartao>
    );

  const novo = diaPorExtenso(renovacao.novoAcessoAte);
  return (
    <PaginaEmCartao {...moldura} titulo={`Renove o seu ${nome} com Pix`}
      texto={`${plano}. ${novo ? `O acesso passa de ${ate} para ${novo}.` : `O acesso vai até ${ate}.`}`}>
      {estado.tipo === 'vencida' ? (
        <>
          <p className="aviso" role="alert"><strong>Esta cobrança não vale mais.</strong> Ela venceu ou foi cancelada, e nada foi pago. Gere outra para renovar.</p>
          <div className="acoes-do-cartao"><button className="botao botao-primario" type="button" onClick={() => void abrir()}>Gerar outra cobrança</button></div>
        </>
      ) : (
        <>
          <AguardandoPagamento falha={falha} />
          {renovacao.pix && <PixDaCobranca pix={renovacao.pix} />}
        </>
      )}
      <p className="nota-do-cartao">Prefere não pagar {renovacao.periodicidade === 'mensal' ? 'todo mês' : 'todo ano'} à mão? <Link to="/conta">{sessao ? 'Troque para o cartão em Minha conta' : 'Entre e troque para o cartão'}</Link></p>
    </PaginaEmCartao>
  );
}
