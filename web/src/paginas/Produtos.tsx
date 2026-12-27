import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import { nomeNormalizado, resumoDoProduto, type ProdutoDoUsuario, type ProjetoComProduto } from '../api/produtos';
import { Pagina } from '../componentes/Pagina';
import { DetalheDoProduto } from '../componentes/produtos/DetalheDoProduto';
import { Topo } from '../componentes/Topo';
import { useAvisoDeSaida } from '../componentes/useAvisoDeSaida';
import { useSessao } from '../sessao';
import './Produtos.css';

const emOrdem = (produtos: ProdutoDoUsuario[]) => [...produtos].sort((a, b) => nomeNormalizado(a.nome).localeCompare(nomeNormalizado(b.nome), 'pt-BR'));

/**
 * (new-sync, item 11) Os produtos do usuário e as Rules deles (proposta produtos v001 e produtos-mobile v002): a lista e, ao lado, o
 * cadastro. É o mesmo cadastro que o dev.kit lê e envia ao sincronizar. Carregando ou com falha, a tela não diz que não há produtos.
 */
export function Produtos() {
  const { sessao, sair } = useSessao();
  const token = sessao!.token;
  const [consulta, setConsulta] = useSearchParams();
  const [produtos, setProdutos] = useState<ProdutoDoUsuario[] | null>(null);
  /** Os projetos por produto; nulo enquanto não se sabe, e então a lista não diz quantos são. */
  const [usos, setUsos] = useState<Map<number, ProjetoComProduto[]> | null>(null);
  const [falha, setFalha] = useState<{ texto: string; semPermissao: boolean } | null>(null);
  const [novo, setNovo] = useState(false);
  const [focar, setFocar] = useState(false);
  const [sujo, setSujo] = useState(false);
  const [descartes, setDescartes] = useState(0);
  const [aviso, setAviso] = useState('');
  const avisoNaTela = useRef<HTMLParagraphElement>(null);
  const novoNaTela = useRef<HTMLButtonElement>(null);
  /** Cancelado o cadastro novo, o foco volta ao botão que o abriu. */
  const voltarAoNovo = useRef(false);
  const { pedir, dialogo } = useAvisoDeSaida(sujo, 'Há alterações neste produto que ainda não foram salvas. Se você sair, elas se perdem.',
    useCallback(() => setDescartes((n) => n + 1), []));

  const tratar = useCallback((e: unknown) => {
    if (e instanceof ErroDaApi && e.status === 401) sair('expirou');
    return mensagemDaFalha(e);
  }, [sair]);
  const lerUsos = useCallback((signal?: AbortSignal) => {
    api.usosDosProdutos(token, signal).then((lidos) => { if (!signal?.aborted) setUsos(new Map(lidos.map((u) => [u.produto, u.projetos]))); })
      .catch(() => { if (!signal?.aborted) setUsos(null); });
  }, [token]);
  const ler = useCallback((signal?: AbortSignal) => {
    setFalha(null);
    lerUsos(signal);
    api.produtos(token, signal).then((lidos) => { if (!signal?.aborted) setProdutos(lidos); }).catch((e) => {
      if (!signal?.aborted) setFalha({ texto: tratar(e), semPermissao: e instanceof ErroDaApi && e.status === 403 });
    });
  }, [token, tratar, lerUsos]);
  useEffect(() => {
    const c = new AbortController();
    ler(c.signal);
    return () => c.abort();
  }, [ler]);
  useEffect(() => { if (aviso) avisoNaTela.current?.focus(); }, [aviso]);
  useEffect(() => {
    if (novo || !voltarAoNovo.current) return;
    voltarAoNovo.current = false;
    novoNaTela.current?.focus();
  }, [novo]);

  const escolhido = novo ? null : produtos?.find((p) => String(p.id) === consulta.get('produto')) ?? produtos?.[0] ?? null;

  function abrir(id: number | null, comFoco: boolean) {
    setNovo(id === null);
    setFocar(comFoco);
    setAviso('');
    // A troca não entra no histórico: o voltar do navegador sai da página, e é um aviso só.
    if (id !== null) setConsulta({ produto: String(id) }, { replace: true });
  }
  /** Volta ao que estava na tela: o produto do endereço ou, sem nenhum, o estado vazio. */
  function cancelarNovo() {
    voltarAoNovo.current = true;
    setNovo(false);
    setFocar(false);
  }
  function aoGravar(gravado: ProdutoDoUsuario) {
    const antes = produtos?.find((p) => p.id === gravado.id);
    setProdutos((lista) => lista && emOrdem(lista.map((p) => (p.id === gravado.id ? gravado : p))));
    if (antes && nomeNormalizado(antes.nome) !== nomeNormalizado(gravado.nome)) lerUsos();
  }
  function aoCriar(criado: ProdutoDoUsuario) {
    setProdutos((lista) => emOrdem([...(lista ?? []), criado]));
    setUsos((atuais) => atuais && new Map(atuais).set(criado.id, []));
    lerUsos();
    abrir(criado.id, true);
  }
  function aoExcluir(excluido: ProdutoDoUsuario) {
    setProdutos((lista) => lista && lista.filter((p) => p.id !== excluido.id));
    setConsulta({}, { replace: true });
    setFocar(false);
    setAviso(`Produto ${excluido.nome} excluído.`);
  }

  const vazio = produtos?.length === 0 && !novo;
  const botaoNovo = (
    <button type="button" ref={novoNaTela} className="botao botao-primario" disabled={!produtos || novo} onClick={() => pedir(() => abrir(null, true))}>+ Novo produto</button>
  );
  return (
    <div className="pagina pagina-produtos">
      <Topo secao="produtos" />
      <Pagina rotulo="Trabalho" titulo="Produtos" subtitulo="As Rules de cada produto chegam às suas máquinas ao sincronizar." acao={!falha && !vazio && botaoNovo}>
        {aviso && <p className="aviso-de-exclusao" role="status" ref={avisoNaTela} tabIndex={-1}>{aviso}</p>}
        {falha?.semPermissao ? (
          <section className="cartao estado-vazio" role="alert">
            <h2>Você não tem acesso aos Produtos</h2>
            <p>{falha.texto}</p>
            <Link className="botao botao-fantasma" to="/conta">Ver minha conta</Link>
          </section>
        ) : falha ? (
          <section className="cartao estado-vazio" role="alert">
            <h2>Não foi possível ler os seus produtos</h2>
            <p>{falha.texto}</p>
            <button type="button" className="botao botao-primario" onClick={() => ler()}>Tentar de novo</button>
          </section>
        ) : !produtos ? <section className="cartao"><p className="carregando" role="status">Carregando os seus produtos…</p></section>
          : vazio ? (
            <section className="cartao estado-vazio">
              <h2>Nenhum produto ainda</h2>
              <p>Cadastre um produto e as Rules dele para usá-los em qualquer máquina sua. Os que você criou no dev.kit aparecem aqui depois do Sincronizar.</p>
              {botaoNovo}
            </section>
          ) : (
            <div className="produtos-lado-a-lado">
              <section className="cartao produtos-lista" aria-labelledby="titulo-da-lista">
                <h2 id="titulo-da-lista">Seus produtos</h2>
                {produtos.length === 0 ? <p className="vazio">O primeiro produto está em cadastro.</p> : (
                  <ul>
                    {produtos.map((p) => (
                      <li key={p.id}>
                        <button type="button" aria-current={p.id === escolhido?.id ? 'true' : undefined}
                          onClick={() => { if (p.id !== escolhido?.id) pedir(() => abrir(p.id, window.matchMedia?.('(max-width: 1000px)').matches ?? false)); }}>
                          <strong>{p.nome}</strong>
                          <span>{resumoDoProduto(p.rules.length, usos ? usos.get(p.id)?.length ?? 0 : null)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <DetalheDoProduto key={`${escolhido?.id ?? 'novo'}-${descartes}`} token={token} id={escolhido?.id ?? null} focar={focar} pedir={pedir} tratar={tratar}
                projetos={(escolhido && usos?.get(escolhido.id)) ?? null} aoSujar={setSujo} aoGravar={aoGravar} aoCriar={aoCriar} aoExcluir={aoExcluir}
                aoCancelar={cancelarNovo} />
            </div>
          )}
        {dialogo}
      </Pagina>
    </div>
  );
}
