import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { Novidade } from '../api/tipos';
import { EditorDaNovidade } from '../componentes/novidades/EditorDaNovidade';
import { Pagina } from '../componentes/Pagina';
import { Selo } from '../componentes/Selo';
import { Topo } from '../componentes/Topo';
import { useAvisoDeSaida } from '../componentes/useAvisoDeSaida';
import { formatar } from '../formatar';
import { porVersao, quantosItens, SITUACOES_DA_NOVIDADE } from '../novidades';
import { useSessao } from '../sessao';
import './NovidadesAdmin.css';

/**
 * (termos, item 4, /novidades/gerenciar, só do admin) O que cada versão do dev.kit traz: a lista, com a situação que vem da publicação,
 * e, ao lado, o cadastro da versão escolhida (proposta admin-novidades v001). O rascunho só aparece aqui.
 */
export function NovidadesAdmin() {
  const { sessao, sair } = useSessao();
  const token = sessao!.token;
  const [novidades, setNovidades] = useState<Novidade[] | null>(null);
  const [falha, setFalha] = useState('');
  const [aberta, setAberta] = useState<number | null>(null);
  const [nova, setNova] = useState(false);
  const [focar, setFocar] = useState(false);
  const [sujo, setSujo] = useState(false);
  const [descartes, setDescartes] = useState(0);
  const [aviso, setAviso] = useState('');
  const avisoNaTela = useRef<HTMLParagraphElement>(null);
  /** A versão excluída leva embora o botão que tinha o foco: ele vai para o aviso. */
  const focarOAviso = useRef(false);
  const { pedir, dialogo } = useAvisoDeSaida(sujo, 'Há alterações nesta versão que ainda não foram gravadas. Se você sair, elas se perdem.',
    useCallback(() => setDescartes((n) => n + 1), []));

  const tratar = useCallback((e: unknown) => {
    if (e instanceof ErroDaApi && e.status === 401) sair('expirou');
    return mensagemDaFalha(e);
  }, [sair]);
  const ler = useCallback((signal?: AbortSignal) => {
    setFalha('');
    api.novidadesDoAdmin(token, signal).then((lidas) => { if (!signal?.aborted) setNovidades(lidas); })
      .catch((e) => { if (!signal?.aborted) setFalha(tratar(e)); });
  }, [token, tratar]);
  useEffect(() => {
    const c = new AbortController();
    ler(c.signal);
    return () => c.abort();
  }, [ler]);
  useEffect(() => {
    if (!aviso || !focarOAviso.current) return;
    focarOAviso.current = false;
    avisoNaTela.current?.focus();
  }, [aviso]);

  const vazia = novidades?.length === 0;
  const escolhida = nova ? null : novidades?.find((n) => n.id === aberta) ?? novidades?.[0] ?? null;

  function abrir(id: number | null) {
    setNova(id === null);
    if (id !== null) setAberta(id);
    setFocar(true);
    setAviso('');
  }
  function aoGravar(gravada: Novidade) {
    setNovidades((antes) => [...(antes ?? []).filter((n) => n.id !== gravada.id), gravada].sort(porVersao));
    setNova(false);
    setAberta(gravada.id);
    setAviso(`Versão ${gravada.versao} gravada: ${gravada.noSite ? 'aparece no site' : 'é um rascunho, fora do site'}.`);
  }
  function aoExcluir(excluida: Novidade) {
    setNovidades((antes) => (antes ?? []).filter((n) => n.id !== excluida.id));
    setAberta(null);
    setFocar(false);
    focarOAviso.current = true;
    setAviso(`Versão ${excluida.versao} excluída.`);
  }

  return (
    <div className="pagina">
      <Topo secao="novidades" />
      <Pagina
        rotulo="Administração"
        titulo="Novidades"
        subtitulo="O que cada versão traz, como aparece no site."
        acao={(
          <div className="acoes-das-novidades">
            <Link className="botao botao-fantasma" to="/novidades">Ver no site</Link>
            <button className="botao botao-primario" type="button" disabled={!novidades || !!falha || nova} onClick={() => pedir(() => abrir(null))}>+ Nova versão</button>
          </div>
        )}
      >
        {aviso && <p className="aviso sucesso aviso-das-novidades" role="status" ref={avisoNaTela} tabIndex={-1}>{aviso}</p>}
        {falha ? (
          <section className="cartao vazio-com-acao">
            <p className="erro" role="alert">{falha}</p>
            <button className="botao botao-fantasma botao-pequeno" type="button" onClick={() => ler()}>Tentar de novo</button>
          </section>
        ) : !novidades ? <section className="cartao"><p className="carregando" role="status">Carregando as novidades…</p></section> : (
          <div className={vazia && !nova ? 'sem-lateral' : 'com-lateral novidades-com-editor'}>
            <section className="cartao cartao-de-tabela" aria-label="Versões">
              {vazia ? <p className="vazio">Nenhuma versão ainda. Use “+ Nova versão” para escrever o que a próxima traz.</p> : (
                <div className="tabela-rolavel-simples">
                  <table className="tabela tabela-do-cartao tabela-das-novidades">
                    <thead><tr><th>Versão</th><th>Título</th><th>Situação</th><th>No site</th><th>Alterada em</th></tr></thead>
                    <tbody>
                      {novidades.map((n) => {
                        const situacao = SITUACOES_DA_NOVIDADE[n.situacao];
                        const atual = n.id === escolhida?.id;
                        return (
                          // O clique na linha inteira é atalho do mouse; pelo teclado, o botão com o título faz o mesmo.
                          <tr key={n.id} className={atual ? 'linha-selecionada' : undefined} onClick={() => { if (!atual) pedir(() => abrir(n.id)); }}>
                            <td className="novidade-numero">{n.versao}</td>
                            <td>
                              <span className="nome-e-login">
                                <button className="novidade-titulo" type="button" aria-label={`Abrir a versão ${n.versao}, ${n.titulo}`} aria-current={atual ? 'true' : undefined}>{n.titulo}</button>
                                <small>{quantosItens(n.itens)}</small>
                              </span>
                            </td>
                            <td><Selo variante={situacao.variante} ponto={situacao.ponto}>{situacao.rotulo}</Selo></td>
                            <td><Selo variante={n.noSite ? 'sucesso' : 'neutro'}>{n.noSite ? 'Visível' : 'Rascunho'}</Selo></td>
                            <td className="novidade-alterada" title={`por ${n.alteradaPor}`}>{formatar.momento(n.alteradaEm)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            {(escolhida || nova) && (
              <EditorDaNovidade key={`${escolhida?.id ?? 'nova'}-${descartes}`} token={token} novidade={escolhida} focar={focar} tratar={tratar} aoSujar={setSujo}
                aoGravar={aoGravar} aoExcluir={aoExcluir} aoCancelar={() => pedir(() => { setNova(false); setFocar(false); })} />
            )}
          </div>
        )}
        {dialogo}
      </Pagina>
    </div>
  );
}
