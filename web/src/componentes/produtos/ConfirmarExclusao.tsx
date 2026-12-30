import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { codigoDaFalha, ErroDaApi } from '../../api/cliente';
import { CODIGO_EM_USO, type ProjetoComProduto } from '../../api/produtos';
import { CaixaDoDialogo } from '../CaixaDoDialogo';

/**
 * A confirmação de excluir um produto ou uma Rule. Com `lerProjetos`, só libera o Excluir depois de mostrar quem usa o produto; e,
 * se a versão ou os projetos mudaram nesse meio-tempo, mostra o que mudou e pergunta de novo.
 */
export function ConfirmarExclusao({ titulo, texto, acao, versao, lerProjetos, excluir, aoExcluir, fechar, tratar }: {
  titulo: string;
  texto: ReactNode;
  acao: string;
  versao: number;
  lerProjetos?: () => Promise<ProjetoComProduto[]>;
  excluir: (versao: number, emUso: boolean) => Promise<unknown>;
  aoExcluir: () => void;
  fechar: () => void;
  tratar: (falha: unknown) => string;
}) {
  const quemPediu = useRef<Element | null>(document.activeElement);
  const [lida, setLida] = useState(versao);
  const [projetos, setProjetos] = useState<ProjetoComProduto[] | null>(lerProjetos ? null : []);
  const [falhaDaLeitura, setFalhaDaLeitura] = useState('');
  const [erro, setErro] = useState('');
  const [excluindo, setExcluindo] = useState(false);
  const leitor = useRef(lerProjetos);

  const ler = useCallback(() => {
    if (!leitor.current) return;
    setFalhaDaLeitura('');
    leitor.current().then(setProjetos).catch((falha) => setFalhaDaLeitura(tratar(falha)));
  }, [tratar]);
  useEffect(ler, [ler]);

  async function confirmar() {
    setExcluindo(true);
    setErro('');
    try {
      await excluir(lida, projetos!.length > 0);
      aoExcluir();
    } catch (falha) {
      const corpo = falha instanceof ErroDaApi && falha.status === 409 ? falha.corpo as { atual?: { versao: number }; projetos?: ProjetoComProduto[] } | null : null;
      if (codigoDaFalha(falha) === CODIGO_EM_USO && corpo?.projetos) {
        setProjetos(corpo.projetos);
        setErro('Os projetos que usam este produto mudaram. Confira a lista antes de excluir.');
      } else if (corpo?.atual) {
        setLida(corpo.atual.versao);
        setErro('Outra máquina gravou uma versão mais nova agora. Exclua de novo se quiser mesmo assim.');
      } else setErro(tratar(falha));
      setExcluindo(false);
    }
  }

  return (
    <CaixaDoDialogo etapa="exclusao" titulo="titulo-da-exclusao" quemPediu={quemPediu} fechar={fechar}>
      <h2 id="titulo-da-exclusao">{titulo}</h2>
      <p className="dialogo-baixar-texto">{texto}</p>
      {falhaDaLeitura ? (
        <div className="produto-uso" role="alert">
          <p className="erro">Não foi possível ver quais projetos usam este produto. {falhaDaLeitura}</p>
          <button type="button" className="botao botao-fantasma" onClick={ler}>Tentar de novo</button>
        </div>
      ) : projetos === null ? <p className="carregando" role="status">Vendo quais projetos usam este produto…</p>
        : projetos.length > 0 ? (
          <div className="produto-uso">
            <p>{projetos.length === 1 ? '1 projeto usa este produto e continua, sem as Rules dele:' : `${projetos.length} projetos usam este produto e continuam, sem as Rules dele:`}</p>
            <ul>{projetos.map((p) => <li key={p.id}>{p.nome}</li>)}</ul>
          </div>
        ) : lerProjetos && <p className="produto-uso">Nenhum projeto usa este produto.</p>}
      {erro && <p className="erro produto-uso" role="alert">{erro}</p>}
      <div className="dialogo-baixar-acoes">
        <button type="button" className="botao botao-fantasma" onClick={fechar}>Cancelar</button>
        <button type="button" className="botao botao-primario" disabled={projetos === null || !!falhaDaLeitura || excluindo} onClick={() => void confirmar()}>
          {excluindo ? 'Excluindo…' : acao}
        </button>
      </div>
    </CaixaDoDialogo>
  );
}
