import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, codigoDaFalha, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { LinkDeDownload } from '../api/tipos';
import { salvarArquivo } from '../arquivos';
import { textoDoReenvio, useEsperaDoReenvio, useUltimaVersao } from '../componentes/BaixarDevKit';
import { PaginaEmCartao } from '../componentes/PaginaEmCartao';
import { formatar } from '../formatar';
import { quandoExpira } from '../pagamentos';

type Recusa = 'link-vencido' | 'link-esgotado' | 'link-invalido';
type Estado = { tipo: 'abrindo' } | { tipo: 'pronto'; link: LinkDeDownload } | { tipo: Recusa } | { tipo: 'falhou'; texto: string };

const RECUSAS: Record<Recusa, { titulo: string; texto: string }> = {
  'link-vencido': { titulo: 'Este link venceu', texto: 'Ele vale por 24 horas. Peça outro para o mesmo e-mail.' },
  'link-esgotado': { titulo: 'Este link já foi usado', texto: 'O limite de downloads dele acabou. Peça outro para o mesmo e-mail.' },
  'link-invalido': { titulo: 'Este link não é válido', texto: 'Confira se o endereço veio inteiro do e-mail, ou faça o cadastro do teste.' },
};

/** A falha da API como estado da página: a recusa do link pelo código dela, ou a falha de agora. */
function estadoDaFalha(falha: unknown): Estado {
  const codigo = codigoDaFalha(falha);
  if (codigo && codigo in RECUSAS) return { tipo: codigo as Recusa };
  return { tipo: 'falhou', texto: falha instanceof ErroDaApi ? mensagemDaFalha(falha) : 'Não foi possível falar com a API. Tente de novo.' };
}

/**
 * O download do teste pelo link do e-mail (/baixar?token=…, assinaturas-e-leads, item 6; proposta baixar-link v1). Abrir a página
 * só confere o link: o download, que gasta um dos usos, começa pelo botão. Vencido ou esgotado, a página pede outro para o
 * mesmo e-mail, sem mostrar qual é.
 */
export function Baixar() {
  const [parametros] = useSearchParams();
  const token = parametros.get('token')?.trim() ?? '';
  const versao = useUltimaVersao();
  const [estado, setEstado] = useState<Estado>(token ? { tipo: 'abrindo' } : { tipo: 'link-invalido' });
  const [tentativa, setTentativa] = useState(0);
  const [baixando, setBaixando] = useState(false);
  const [baixado, setBaixado] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (!token) { setEstado({ tipo: 'link-invalido' }); return; }
    const controle = new AbortController();
    setEstado({ tipo: 'abrindo' });
    api.abrirLinkDeDownload(token, controle.signal)
      .then((link) => { if (!controle.signal.aborted) setEstado({ tipo: 'pronto', link }); })
      .catch((falha) => { if (!controle.signal.aborted) setEstado(estadoDaFalha(falha)); });
    return () => controle.abort();
  }, [token, tentativa]);

  async function baixar() {
    setErro('');
    setBaixado('');
    setBaixando(true);
    try {
      const arquivo = await api.baixarPeloLink(token);
      salvarArquivo(arquivo);
      setBaixado(arquivo.nome);
    } catch (falha) {
      const proximo = estadoDaFalha(falha);
      // O link venceu ou acabou com a página aberta; a falha de agora (o pacote indisponível) mantém o botão.
      if (proximo.tipo === 'falhou') setErro(`Não foi possível baixar o dev.kit: ${proximo.texto}`);
      else setEstado(proximo);
    } finally {
      setBaixando(false);
    }
  }

  const moldura = { secao: 'download', rotulo: 'Teste de 14 dias' };
  switch (estado.tipo) {
    case 'abrindo':
      return <PaginaEmCartao {...moldura} titulo="Baixar o dev.kit"><p className="carregando" role="status">Conferindo o link…</p></PaginaEmCartao>;
    case 'falhou':
      return (
        <PaginaEmCartao {...moldura} titulo="Não deu para conferir o link">
          <p className="erro" role="alert">{estado.texto}</p>
          <div className="acoes-do-cartao"><button className="botao botao-primario" type="button" onClick={() => setTentativa((t) => t + 1)}>Tentar de novo</button></div>
        </PaginaEmCartao>
      );
    case 'pronto':
      return (
        <PaginaEmCartao {...moldura} titulo="O seu download está pronto" texto="Clique para baixar o dev.kit neste computador. O download só começa pelo botão.">
          <div className="pacote-do-download">
            <div>
              <strong>{versao.tipo === 'pronta' ? formatar.versaoDoDevKit(versao.versao.versao) : 'dev.kit'}</strong>
              <small>Windows · o link vale até {quandoExpira(estado.link.valeAte)}</small>
            </div>
            <button className="botao botao-primario" type="button" disabled={baixando} aria-busy={baixando} onClick={() => void baixar()}>
              {baixando ? 'Baixando…' : 'Baixar o dev.kit'}
            </button>
          </div>
          {baixado && <p className="aviso sucesso" role="status">Download concluído: {baixado}.</p>}
          {erro && <p className="erro" role="alert">{erro}</p>}
          <p className="nota-do-cartao">Depois de instalar, entre com o seu e-mail. Ainda não tem senha? <Link to="/definir-senha">Definir a senha</Link></p>
        </PaginaEmCartao>
      );
    default:
      return estado.tipo === 'link-invalido'
        ? <PaginaEmCartao secao={moldura.secao} {...RECUSAS[estado.tipo]} acao={<Link className="botao botao-fantasma" to="/?baixar=cadastro">Fazer o cadastro</Link>} />
        : <LinkAcabado secao={moldura.secao} recusa={estado.tipo} token={token} />;
  }
}

/** O link vencido ou esgotado, e o pedido de outro para o mesmo e-mail. A resposta da API é igual para qualquer link, e a tela a repete sem afirmar o envio. */
function LinkAcabado({ secao, recusa, token }: { secao: string; recusa: Recusa; token: string }) {
  const { espera, esperar } = useEsperaDoReenvio();
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');

  async function enviar() {
    setErro('');
    setAviso('');
    setEnviando(true);
    try {
      setAviso((await api.reenviarLinkDeDownload(token)).mensagem);
      esperar();
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? mensagemDaFalha(falha) : 'Não foi possível falar com a API. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <PaginaEmCartao secao={secao} {...RECUSAS[recusa]} acao={(
      <button className="botao botao-fantasma" type="button" disabled={enviando || espera > 0} onClick={() => void enviar()}>
        {enviando ? 'Enviando…' : textoDoReenvio(espera, 'Enviar outro link')}
      </button>
    )}>
      {aviso && <p className="aviso sucesso" role="status">{aviso}</p>}
      {erro && <p className="erro" role="alert">{erro}</p>}
    </PaginaEmCartao>
  );
}
