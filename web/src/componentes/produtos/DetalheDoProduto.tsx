import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ErroDaApi } from '../../api/cliente';
import {
  LIMITES_DO_PRODUTO, nomeNormalizado, quandoVale, ultimaGravacao, type ProdutoDoUsuario, type ProjetoComProduto, type RuleDoProduto,
} from '../../api/produtos';
import { formatar } from '../../formatar';
import { Selo } from '../Selo';
import { ConfirmarExclusao } from './ConfirmarExclusao';
import { ConflitoDeVersao, type CampoEmConflito } from './ConflitoDeVersao';
import { EditorDaRule, editarRule, envioDaRule, ruleMudou, type RuleEmEdicao } from './EditorDaRule';

type Alvo = 'produto' | 'rule';
/** `produtoSalvo`: o Salvar do topo já gravou o produto, e o que falta é a Rule. */
type Conflito = { pedido: Alvo | 'tudo'; produtoSalvo: boolean } & ({ alvo: 'produto'; atual: ProdutoDoUsuario } | { alvo: 'rule'; atual: RuleDoProduto });

/** O nome do campo na tela, no lugar do nome do contrato com que a API começa a recusa ("conteudo: tem senha…"). */
const CAMPO_DA_API: Record<Alvo, Record<string, string>> = {
  produto: { nome: 'Nome', descricao: 'Descrição' },
  rule: { descricao: 'Nome da Rule', conteudo: 'Texto', stack: 'Stack', repositorio: 'Repositório', chave: 'Nome da Rule' },
};
const comOCampoDaTela = (alvo: Alvo, texto: string) => texto.replace(/^(\w+):/, (inteiro, campo: string) => (CAMPO_DA_API[alvo][campo] ? `${CAMPO_DA_API[alvo][campo]}:` : inteiro));

/** "Salvo às 16:40"; de outro dia, com a data. */
function textoDoSalvo(iso: string): string {
  return new Date(iso).toDateString() === new Date().toDateString() ? `Salvo às ${formatar.hora(iso)}` : `Salvo em ${formatar.momento(iso)}`;
}

const semAsExcluidas = (p: ProdutoDoUsuario): ProdutoDoUsuario => ({ ...p, rules: p.rules.filter((r) => !r.excluidaEm) });
const simOuNao = (valor: boolean) => (valor ? 'Sim' : 'Não');

function diferencas(campos: CampoEmConflito[]) { return campos.filter((c) => c.minha !== c.gravada); }

function diferencasDaRule(edicao: RuleEmEdicao, atual: RuleDoProduto): CampoEmConflito[] {
  const [minha, gravada] = [envioDaRule(edicao), envioDaRule(editarRule(atual))];
  return diferencas([
    { nome: 'Nome da Rule', minha: minha.descricao, gravada: gravada.descricao },
    { nome: 'Stack', minha: minha.stack, gravada: gravada.stack },
    { nome: 'Repositório', minha: minha.repositorio, gravada: gravada.repositorio },
    { nome: 'Só com work item', minha: simOuNao(minha.somenteComWorkItem), gravada: simOuNao(gravada.somenteComWorkItem) },
    { nome: 'Texto', minha: minha.conteudo, gravada: gravada.conteudo },
    { nome: 'Obrigatório', minha: simOuNao(minha.obrigatoria), gravada: simOuNao(gravada.obrigatoria) },
    { nome: 'Instrução do agente', minha: simOuNao(minha.instrucaoDoAgente), gravada: simOuNao(gravada.instrucaoDoAgente) },
    { nome: 'Situação', minha: minha.ativa ? 'Ativa' : 'Inativa', gravada: gravada.ativa ? 'Ativa' : 'Inativa' },
  ]);
}

/**
 * (new-sync, item 11) O cadastro de um produto: nome, descrição e as Rules. Sem `id`, o produto novo, que ganha as Rules depois de
 * criado. "Salvo" só aparece com a resposta da API, e a recusa conserva o que a pessoa escreveu.
 */
export function DetalheDoProduto({ token, id, projetos, focar, pedir, tratar, aoSujar, aoGravar, aoCriar, aoExcluir, aoCancelar }: {
  token: string;
  id: number | null;
  /** Os projetos que usam o produto; nulo quando não deu para ler. */
  projetos: ProjetoComProduto[] | null;
  /** Leva o foco ao título quando o cadastro abre. */
  focar: boolean;
  pedir: (acao: () => void, perde?: boolean) => void;
  tratar: (falha: unknown) => string;
  aoSujar: (sujo: boolean) => void;
  aoGravar: (produto: ProdutoDoUsuario) => void;
  aoCriar: (produto: ProdutoDoUsuario) => void;
  aoExcluir: (produto: ProdutoDoUsuario) => void;
  aoCancelar: () => void;
}) {
  const [gravado, setGravado] = useState<ProdutoDoUsuario | null>(null);
  const [falhaDaLeitura, setFalhaDaLeitura] = useState('');
  const [nome, setNome] = useState('');
  const [descricao, setDescricao] = useState('');
  const [edicao, setEdicao] = useState<RuleEmEdicao | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erros, setErros] = useState<string[]>([]);
  const [aviso, setAviso] = useState('');
  const [conflito, setConflito] = useState<Conflito | null>(null);
  const [excluindo, setExcluindo] = useState<Alvo | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  /** O botão que recebe o foco quando o editor da Rule fecha. */
  const voltarAo = useRef('');

  const ler = useCallback((signal?: AbortSignal) => {
    if (id === null) return;
    setFalhaDaLeitura('');
    api.produto(token, id, signal).then((lido) => {
      if (signal?.aborted) return;
      setGravado(semAsExcluidas(lido));
      setNome(lido.nome);
      setDescricao(lido.descricao);
    }).catch((falha) => { if (!signal?.aborted) setFalhaDaLeitura(tratar(falha)); });
  }, [id, token, tratar]);
  useEffect(() => {
    const c = new AbortController();
    ler(c.signal);
    return () => c.abort();
  }, [ler]);

  const aberto = id === null || gravado !== null;
  useEffect(() => { if (aberto && focar) titulo.current?.focus(); }, [aberto, focar]);
  useEffect(() => {
    if (edicao || !voltarAo.current) return;
    (document.getElementById(voltarAo.current) ?? document.getElementById('nova-rule'))?.focus();
    voltarAo.current = '';
  }, [edicao]);

  const produtoMudou = nome !== (gravado?.nome ?? '') || descricao !== (gravado?.descricao ?? '');
  const ruleSuja = edicao !== null && ruleMudou(edicao);
  const sujo = aberto && (produtoMudou || ruleSuja);
  useEffect(() => {
    aoSujar(sujo);
    return () => aoSujar(false);
  }, [sujo, aoSujar]);

  function guardar(produto: ProdutoDoUsuario) {
    setGravado(produto);
    aoGravar(produto);
  }

  function abrirRule(rule: RuleDoProduto | null) {
    voltarAo.current = rule ? `editar-rule-${rule.id}` : 'nova-rule';
    setErros([]);
    setAviso('');
    setEdicao(editarRule(rule));
  }

  /** Grava o que foi pedido. `sobre` é o conflito que a pessoa resolveu com a própria versão, por cima da gravada. */
  async function salvar(pedido: Alvo | 'tudo', sobre?: Conflito) {
    const vaiProduto = pedido !== 'rule' && (id === null || produtoMudou);
    const vaiRule = pedido !== 'produto' && edicao !== null && (ruleSuja || (pedido === 'rule' && edicao.rule === null));
    const problemas = [
      ...(vaiProduto && !nome.trim() ? ['Informe o nome do produto.'] : []),
      ...(vaiRule && !edicao.campos.description.trim() ? ['Informe o nome da Rule.'] : []),
      ...(vaiRule && !edicao.campos.content.trim() ? ['Informe o texto da Rule.'] : []),
    ];
    setErros(problemas);
    setAviso('');
    if (problemas.length > 0) return;
    if (!vaiProduto && !vaiRule) {
      if (pedido === 'rule') setEdicao(null);
      else setAviso('Nada mudou desde a última gravação.');
      return;
    }

    let passo: Alvo = 'produto';
    // Mudado de novo durante o conflito, o produto volta a depender desta gravação.
    let produtoSalvo = !vaiProduto && (sobre?.produtoSalvo ?? false);
    setConflito(null);
    setOcupado(true);
    try {
      let atual = gravado;
      if (vaiProduto) {
        const lido = await api.gravarProduto(token, id, {
          nome, descricao, ...(atual ? { versao: sobre?.alvo === 'produto' ? sobre.atual.versao : atual.versao } : {}),
        });
        if (!atual) { aoCriar(semAsExcluidas(lido)); return; }
        // A resposta da gravação traz as Rules como a máquina as vê (a inativa, como excluída): as da tela continuam.
        atual = { ...atual, nome: lido.nome, descricao: lido.descricao, versao: lido.versao, alteradoEm: lido.alteradoEm };
        guardar(atual);
        produtoSalvo = true;
        setNome((n) => (n === nome ? lido.nome : n));
        setDescricao((d) => (d === descricao ? lido.descricao : d));
      }
      passo = 'rule';
      if (vaiRule && atual) {
        const base = edicao.rule;
        const salva = await api.gravarRule(token, atual.id, base?.id ?? null, {
          ...envioDaRule(edicao), ...(base ? { versao: sobre?.alvo === 'rule' ? sobre.atual.versao : base.versao } : {}),
        });
        guardar({ ...atual, rules: base ? atual.rules.map((r) => (r.id === salva.id ? salva : r)) : [...atual.rules, salva] });
        voltarAo.current = `editar-rule-${salva.id}`;
        // O que a pessoa escreveu enquanto gravava continua no editor.
        setEdicao((e) => (e === edicao ? null : e && { ...e, rule: salva }));
      }
    } catch (falha) {
      const corpo = falha instanceof ErroDaApi && falha.status === 409 ? falha.corpo as { atual?: ProdutoDoUsuario | RuleDoProduto } | null : null;
      // O 409 com outro id é nome ou chave repetidos, e a mensagem da API já diz qual.
      if (corpo?.atual && passo === 'produto' && corpo.atual.id === id) setConflito({ alvo: passo, atual: corpo.atual as ProdutoDoUsuario, pedido, produtoSalvo });
      else if (corpo?.atual && passo === 'rule' && corpo.atual.id === edicao?.rule?.id) setConflito({ alvo: passo, atual: corpo.atual as RuleDoProduto, pedido, produtoSalvo });
      else {
        const sumiu = falha instanceof ErroDaApi && falha.status === 404 ? ' Pode ter sido excluído em outra máquina. O que você escreveu continua aqui.' : '';
        setErros([`${produtoSalvo ? 'O produto foi salvo, mas a Rule não.' : 'Não foi salvo.'} ${comOCampoDaTela(passo, tratar(falha))}${sumiu}`]);
      }
    } finally {
      setOcupado(false);
    }
  }

  function ficarComAGravada() {
    if (!conflito || !gravado) return;
    if (conflito.alvo === 'produto') {
      const { nome: outroNome, descricao: outraDescricao, versao, alteradoEm } = conflito.atual;
      guardar({ ...gravado, nome: outroNome, descricao: outraDescricao, versao, alteradoEm });
      setNome(outroNome);
      setDescricao(outraDescricao);
      titulo.current?.focus();
    } else {
      const { atual } = conflito;
      guardar({ ...gravado, rules: gravado.rules.map((r) => (r.id === atual.id ? atual : r)) });
      setEdicao(null);
    }
    setConflito(null);
    setAviso('Ficou a versão gravada.');
  }

  if (falhaDaLeitura) {
    return (
      <section className="cartao produto-detalhe" aria-label="Produto">
        <p className="erro" role="alert">Não foi possível abrir o produto. {falhaDaLeitura}</p>
        <button type="button" className="botao botao-fantasma" onClick={() => ler()}>Tentar de novo</button>
      </section>
    );
  }
  if (!aberto) return <section className="cartao produto-detalhe" aria-label="Produto"><p className="carregando" role="status">Carregando o produto…</p></section>;

  let selo: ReactNode = null;
  if (ocupado) selo = <Selo>Salvando…</Selo>;
  else if (sujo) selo = <Selo variante="aviso">Alteração não salva</Selo>;
  else if (gravado) selo = <Selo variante="sucesso">{textoDoSalvo(ultimaGravacao(gravado))}</Selo>;

  const deixamDeUsar = gravado && projetos?.length && nome.trim() && nomeNormalizado(nome) !== nomeNormalizado(gravado.nome) ? projetos.length : 0;
  return (
    <section className="cartao produto-detalhe" aria-labelledby="titulo-do-produto">
      <header className="produto-cabecalho">
        <div className="produto-titulo">
          <h2 id="titulo-do-produto" ref={titulo} tabIndex={-1}>{gravado?.nome ?? 'Novo produto'}</h2>
          <span role="status">{selo}</span>
        </div>
        <div className="produto-acoes">
          {gravado
            ? <button type="button" className="botao botao-fantasma" disabled={ocupado} onClick={() => setExcluindo('produto')}>Excluir</button>
            : <button type="button" className="botao botao-fantasma" disabled={ocupado} onClick={() => pedir(aoCancelar)}>Cancelar</button>}
          <button type="submit" form="formulario-do-produto" className="botao botao-primario" disabled={ocupado || conflito !== null}>{gravado ? 'Salvar' : 'Criar produto'}</button>
        </div>
      </header>

      {aviso && <p className="nota-da-secao" role="status">{aviso}</p>}
      {erros.length > 0 && <ul className="erro lista-de-erros" role="alert">{erros.map((e) => <li key={e}>{e}</li>)}</ul>}
      {conflito && (
        <ConflitoDeVersao oQue={conflito.alvo === 'produto' ? 'Este produto' : 'Esta Rule'} produtoSalvo={conflito.produtoSalvo} ocupado={ocupado}
          campos={conflito.alvo === 'rule' ? (edicao ? diferencasDaRule(edicao, conflito.atual) : []) : diferencas([
            { nome: 'Nome', minha: nome, gravada: conflito.atual.nome },
            { nome: 'Descrição', minha: descricao, gravada: conflito.atual.descricao },
          ])}
          aoFicarComAMinha={() => void salvar(conflito.pedido, conflito)}
          aoFicarComAGravada={ficarComAGravada} />
      )}

      <form id="formulario-do-produto" className="formulario-do-editor produto-campos" noValidate onSubmit={(e) => { e.preventDefault(); if (!ocupado && !conflito) void salvar('tudo'); }}>
        <label>
          Nome
          <input value={nome} maxLength={LIMITES_DO_PRODUTO.nome} autoComplete="off" onChange={(e) => setNome(e.target.value)} />
        </label>
        {deixamDeUsar > 0 && (
          <p className="nota-da-secao" role="status">
            {deixamDeUsar === 1 ? '1 projeto cita' : `${deixamDeUsar} projetos citam`} este produto pelo nome atual. Com outro nome, {deixamDeUsar === 1 ? 'ele fica' : 'eles ficam'} sem
            as Rules até você marcar o produto de novo no projeto.
          </p>
        )}
        <label>
          Descrição
          {/* A API guarda a descrição em uma linha só. */}
          <textarea rows={1} value={descricao} maxLength={LIMITES_DO_PRODUTO.descricao} onChange={(e) => setDescricao(e.target.value.replace(/\s*\n\s*/g, ' '))} />
        </label>
      </form>

      {!gravado ? <p className="nota-da-secao">Crie o produto para cadastrar as Rules dele.</p>
        : edicao ? (
          <EditorDaRule edicao={edicao} ocupado={ocupado || conflito !== null} aoMudar={setEdicao} aoSalvar={() => void salvar('rule')}
            aoCancelar={() => pedir(() => { setErros([]); setEdicao(null); }, ruleSuja)} aoExcluir={() => setExcluindo('rule')} />
        ) : (
          <div className="produto-rules">
            <div className="produto-rules-topo">
              <h3 id="titulo-das-rules">Rules</h3>
              <button type="button" id="nova-rule" className="botao botao-fantasma" disabled={ocupado} onClick={() => abrirRule(null)}>+ Nova Rule</button>
            </div>
            {gravado.rules.length === 0
              ? <p className="vazio">Este produto ainda não tem Rules. Elas entram no prompt das tasks dos projetos que usam o produto.</p>
              : (
                <ul aria-labelledby="titulo-das-rules">
                  {gravado.rules.map((r) => (
                    <li key={r.id}>
                      <div className="produto-rule-textos">
                        <strong>{r.descricao}</strong>
                        <span>{quandoVale(r)}</span>
                      </div>
                      <span className={`produto-rule-situacao${r.ativa ? '' : ' inativa'}`}><Selo variante={r.ativa ? 'sucesso' : 'neutro'}>{r.ativa ? 'Ativa' : 'Inativa'}</Selo></span>
                      <button type="button" id={`editar-rule-${r.id}`} className="botao botao-fantasma" aria-label={`Editar a Rule ${r.descricao}`} disabled={ocupado} onClick={() => abrirRule(r)}>Editar</button>
                    </li>
                  ))}
                </ul>
              )}
          </div>
        )}

      {excluindo === 'produto' && gravado && (
        <ConfirmarExclusao titulo={`Excluir ${gravado.nome}?`} acao="Excluir produto" versao={gravado.versao} tratar={tratar} fechar={() => setExcluindo(null)}
          texto="O produto e as Rules dele saem daqui e, ao sincronizar, das suas máquinas. Não dá para desfazer."
          lerProjetos={() => api.projetosDoProduto(token, gravado.id)}
          excluir={(versao, emUso) => api.excluirProduto(token, gravado.id, versao, emUso)} aoExcluir={() => aoExcluir(gravado)} />
      )}
      {excluindo === 'rule' && gravado && edicao?.rule && (
        <ConfirmarExclusao titulo={`Excluir a Rule ${edicao.rule.descricao}?`} acao="Excluir Rule" versao={edicao.rule.versao} tratar={tratar} fechar={() => setExcluindo(null)}
          texto="Ela sai deste produto e, ao sincronizar, das suas máquinas. Para só guardá-la aqui, deixe a Rule inativa."
          excluir={(versao) => api.excluirRule(token, gravado.id, edicao.rule!.id, versao)}
          aoExcluir={() => {
            setExcluindo(null);
            guardar({ ...gravado, rules: gravado.rules.filter((r) => r.id !== edicao.rule!.id) });
            setErros([]);
            setEdicao(null);
            setAviso(`Rule ${edicao.rule!.descricao} excluída.`);
          }} />
      )}
    </section>
  );
}
