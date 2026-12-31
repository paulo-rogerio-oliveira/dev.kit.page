import { useRef, useState } from 'react';
import { ErroDaApi } from '../../api/cliente';
import type { Novidade } from '../../api/tipos';
import { CaixaDoDialogo } from '../CaixaDoDialogo';

/** (termos, item 4) A confirmação de excluir a novidade de uma versão. Alterada por outra pessoa nesse meio-tempo, diz e pergunta de novo. */
export function ConfirmarExclusaoDaNovidade({ novidade, excluir, tratar, aoExcluir, fechar }: {
  novidade: Novidade;
  excluir: (revisao: number) => Promise<unknown>;
  tratar: (falha: unknown) => string;
  aoExcluir: () => void;
  fechar: () => void;
}) {
  const quemPediu = useRef<Element | null>(document.activeElement);
  const [atual, setAtual] = useState(novidade);
  const [erro, setErro] = useState('');
  const [excluindo, setExcluindo] = useState(false);

  async function confirmar() {
    setExcluindo(true);
    setErro('');
    try {
      await excluir(atual.revisao);
      aoExcluir();
    } catch (falha) {
      const mudou = falha instanceof ErroDaApi && falha.status === 409 ? (falha.corpo as { atual?: Novidade } | null)?.atual : undefined;
      if (mudou) setAtual(mudou);
      setErro(mudou ? `${mudou.alteradaPor} alterou esta versão agora. Exclua de novo se quiser mesmo assim.` : tratar(falha));
      setExcluindo(false);
    }
  }

  return (
    <CaixaDoDialogo etapa="exclusao" titulo="titulo-da-exclusao" quemPediu={quemPediu} fechar={fechar}>
      <h2 id="titulo-da-exclusao">Excluir a versão {atual.versao}?</h2>
      <p className="dialogo-baixar-texto">
        “{atual.titulo}” {atual.noSite ? 'sai do site e do cadastro' : 'sai do cadastro'}. A publicação da versão não muda. Não há como desfazer.
      </p>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="dialogo-baixar-acoes acoes-da-exclusao">
        <button type="button" className="botao botao-fantasma" onClick={fechar}>Cancelar</button>
        <button type="button" className="botao botao-primario" disabled={excluindo} onClick={() => void confirmar()}>{excluindo ? 'Excluindo…' : 'Excluir versão'}</button>
      </div>
    </CaixaDoDialogo>
  );
}
