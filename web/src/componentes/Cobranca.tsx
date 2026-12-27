import { useEffect, useRef, useState } from 'react';
import { api, ErroDaApi } from '../api/cliente';
import type { Compra, PixDaCompra } from '../api/tipos';
import { INTERVALO_DO_POLLING_MS, NOME_DA_SITUACAO, quandoExpira } from '../pagamentos';
import { BotaoCopiar } from './BotaoCopiar';
import '../paginas/Pagamentos.css';

/** O que o acompanhamento diz a quem o pede: a compra saiu de "pendente", ou o código não existe. */
export type FimDoAcompanhamento = Compra | 'nao-encontrada';

/**
 * Acompanha uma compra pendente (GET /api/pagamentos/compras/{codigo}) até ela sair de "pendente", e então avisa uma vez. O
 * mesmo laço serve à compra, à renovação pelo Pix e à volta da página do cartão. Uma falha de rede não encerra: devolve o
 * aviso para a tela e continua consultando.
 * @param codigo Nulo para não consultar.
 * @param agora Consulta já na abertura, e não só depois do primeiro intervalo (quem chega sem saber a situação).
 */
export function useAcompanharCompra(codigo: string | null | undefined, aoTerminar: (fim: FimDoAcompanhamento) => void, agora = false): string {
  const [falha, setFalha] = useState('');
  const terminar = useRef(aoTerminar);
  useEffect(() => { terminar.current = aoTerminar; });

  useEffect(() => {
    setFalha('');
    if (!codigo) return;
    const controle = new AbortController();
    let relogio: number | undefined;
    const consultar = async () => {
      try {
        const compra = await api.compra(codigo, controle.signal);
        if (controle.signal.aborted) return;
        setFalha('');
        if (compra.situacao !== 'pendente') { terminar.current(compra); return; }
      } catch (erro) {
        if (controle.signal.aborted) return;
        if (erro instanceof ErroDaApi && erro.status === 404) { terminar.current('nao-encontrada'); return; }
        setFalha('Sem resposta da API agora; continuamos conferindo o pagamento.');
      }
      relogio = window.setTimeout(() => void consultar(), INTERVALO_DO_POLLING_MS);
    };
    if (agora) void consultar();
    else relogio = window.setTimeout(() => void consultar(), INTERVALO_DO_POLLING_MS);
    return () => { controle.abort(); window.clearTimeout(relogio); };
  }, [codigo, agora]);

  return falha;
}

/** "Aguardando o pagamento", com o aviso do acompanhamento quando a API não responde. */
export function AguardandoPagamento({ falha }: { falha: string }) {
  return (
    <>
      <p className="situacao-da-cobranca" role="status">
        <span className="pulso" aria-hidden="true" />
        <span>{NOME_DA_SITUACAO.pendente} · a tela avança sozinha quando ele for confirmado.</span>
      </p>
      {falha && <p className="nota-do-formulario aviso-do-polling">{falha}</p>}
    </>
  );
}

/** O Pix a pagar: o QR Code (quando o Asaas o devolveu), o copia e cola e a expiração. */
export function PixDaCobranca({ pix }: { pix: PixDaCompra }) {
  const expira = quandoExpira(pix.expiraEm);
  return (
    <div className="pix">
      {pix.qrCodeBase64
        ? <img className="pix-qr" src={`data:image/png;base64,${pix.qrCodeBase64}`} alt="QR Code do Pix" width={220} height={220} />
        : <p className="nota-do-formulario">A imagem do QR Code não veio agora. Pague pelo copia e cola.</p>}
      <div className="campo-copiavel">
        <span className="rotulo-copiavel">Pix copia e cola</span>
        <span className="codigo-da-cobranca">
          <code>{pix.copiaECola}</code>
          <BotaoCopiar texto={pix.copiaECola} rotulo="Copiar o código Pix" nome="Copiar" />
        </span>
      </div>
      {expira && <p className="nota-do-formulario">O QR Code expira em {expira}.</p>}
    </div>
  );
}
