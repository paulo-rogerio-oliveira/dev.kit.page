import { Fragment, useEffect, useId, useState, type ChangeEvent, type FormEvent } from 'react';
import { api } from '../../api/cliente';
import type { ItemEditavel, TipoDeItem } from '../../api/tipos';
import {
  concorrentesDoPacote, confirmacaoDaDisputaDoPacote, disputaNaoConfirmada, jaEDeCompilacao, jaEDePacote, lerFluxo, lerPlano, lerSkill,
  montarPlano, montarSkill, PLANO_VAZIO, SKILL_VAZIA, textoDoFluxo, trechosDaResolucao, validarPlano, validarSkill,
  type CamposDaSkill, type CamposDoPlano, type SkillDePacoteDoCatalogo,
} from './conteudo';
import { NOME_DO_TIPO } from './tipos';

/** O título do editor de um item novo (o gênero muda com o tipo). */
const NOVO: Record<TipoDeItem, string> = { skill: 'Nova skill', plan: 'Nova Rule', fluxo: 'Novo fluxo' };

/** Uma marcação (checkbox) do formulário, com o texto do que ela muda no dev.kit. */
function Marcacao({ rotulo, valor, aoMudar }: { rotulo: string; valor: boolean; aoMudar: (valor: boolean) => void }) {
  return (
    <label className="marcacao">
      <input type="checkbox" checked={valor} onChange={(e) => aoMudar(e.target.checked)} />
      {rotulo}
    </label>
  );
}

/**
 * O painel USO PELO DEV.KIT da proposta (skill-editor-board v9, em paridade com o editor do desktop): as marcações que mudam o
 * papel da skill — "Usar para compilação dos repositórios" (US #878) e "Usar para pacote dos repositórios" (projeto visual,
 * item 1). As duas só valem na skill somente comando (fora dela as caixas ficam desabilitadas) e são EXCLUSIVAS: marcar uma
 * com a outra marcada é recusado, com o porquê. Embaixo da de pacote, a resolução no repositório contra as outras skills de
 * pacote do catálogo. Aqui só se CONFIGURA o catálogo: quem executa a skill é o host da máquina (o devcli compilar, o Gerar
 * pacote), e o site não aciona nada.
 */
function UsoPeloDevkit({ skill, outras, aoMudar }: {
  skill: CamposDaSkill;
  outras: SkillDePacoteDoCatalogo[];
  aoMudar: (mudanca: Pick<CamposDaSkill, 'isCompilation' | 'isPackage'>) => void;
}) {
  const compilacao = skill.isCompilation === true;
  const pacote = skill.isPackage === true;
  const [recusa, setRecusa] = useState('');
  const dicaDaCompilacao = useId();
  const dicaDoPacote = useId();
  const resolucao = trechosDaResolucao(skill, outras);
  function marcar(qual: 'compilacao' | 'pacote', valor: boolean) {
    const nome = skill.name.trim();
    if (valor && qual === 'compilacao' && pacote) { setRecusa(jaEDePacote(nome)); return; }
    if (valor && qual === 'pacote' && compilacao) { setRecusa(jaEDeCompilacao(nome)); return; }
    setRecusa('');
    aoMudar(qual === 'compilacao' ? { isCompilation: valor } : { isPackage: valor });
  }
  return (
    <div className="marcacao-de-compilacao uso-pelo-devkit" role="group" aria-label="Uso pelo dev.kit">
      <p className="uso-pelo-devkit-titulo"><strong>USO PELO DEV.KIT</strong> · disponível somente para skills de comando, uma marcação por skill</p>
      <label className="marcacao">
        <input type="checkbox" checked={compilacao} disabled={!skill.isCommand} aria-describedby={dicaDaCompilacao}
          onChange={(e) => marcar('compilacao', e.target.checked)} />
        <strong>Usar para compilação dos repositórios</strong>
      </label>
      <p id={dicaDaCompilacao} className="dica-da-compilacao">O devcli aciona esta skill com os projetos ou soluções solicitados.</p>
      {compilacao && (
        <p className="dica-da-compilacao">
          <code>{'{PROJETOS}'}</code> recebe a lista de alvos; <code>{'{ARGUMENTO}'}</code> mantém a opção escolhida.
        </p>
      )}
      <hr className="uso-pelo-devkit-divisor" />
      <div className="uso-pelo-devkit-linha">
        <label className="marcacao">
          <input type="checkbox" checked={pacote} disabled={!skill.isCommand} aria-describedby={dicaDoPacote}
            onChange={(e) => marcar('pacote', e.target.checked)} />
          <strong>Usar para pacote dos repositórios</strong>
        </label>
        <span className="selo-novo" aria-hidden="true">novo</span>
      </div>
      <p id={dicaDoPacote} className="dica-da-compilacao">
        O Gerar pacote do projeto aciona esta skill em cada repositório da lista acima, no lugar da skill escolhida no projeto.
      </p>
      {pacote && (
        <p className="resolucao-do-pacote" role="note" aria-label="Resolução no repositório">
          {resolucao.map((t, i) => (t.nome ? <code key={i}>{t.texto}</code> : <Fragment key={i}>{t.texto}</Fragment>))}
        </p>
      )}
      {recusa && <p className="erro" role="status">{recusa}</p>}
    </div>
  );
}

/**
 * O editor de um item do catálogo (US #461). Skill e Rule (o tipo `plan`) são formulários com os campos do editor do dev.kit
 * desktop, e o que vai para a API é o JSON que o app grava (`montarSkill`/`montarPlano`, na mesma ordem de campos).
 * O fluxo é o envelope `devkit-fluxo` como texto — o desenho gráfico continua no dev.kit —, com a conferência local
 * e a prévia dos passos. Salvar grava RASCUNHO; quem leva às máquinas é o Publicar.
 */
export function EditorDeItem({ token, slug, tipo, item, aoSalvar, aoCancelar, tratar, itens = [] }: {
  token: string;
  slug: string;
  tipo: TipoDeItem;
  item: ItemEditavel | null;
  aoSalvar: (item: ItemEditavel) => void;
  aoCancelar: () => void;
  tratar: (falha: unknown) => string;
  /** (projeto visual, item 1) Os itens do catálogo: as skills de pacote deles dão a resolução no repositório. */
  itens?: ItemEditavel[];
}) {
  const skillsDePacote: SkillDePacoteDoCatalogo[] = itens
    .filter((i) => i.tipo === 'skill' && i.id !== item?.id && Array.isArray(i.repositoriosDoPacote))
    .map((i) => ({ nome: i.nome, repositorios: i.repositoriosDoPacote ?? [] }));
  const [carregando, setCarregando] = useState(item !== null);
  const [skill, setSkill] = useState<CamposDaSkill>(SKILL_VAZIA);
  // (projeto visual, item 1) A skill como veio da API: a disputa que ela JÁ tinha não pede confirmação de novo.
  const [skillGuardada, setSkillGuardada] = useState<CamposDaSkill>(SKILL_VAZIA);
  const [plano, setPlano] = useState<CamposDoPlano>(PLANO_VAZIO);
  const [fluxo, setFluxo] = useState('');
  const [categoria, setCategoria] = useState(item?.categoria ?? '');
  const [erros, setErros] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);

  // Editar: o conteúdo só vem no detalhe do item (a lista o traz nulo).
  useEffect(() => {
    if (!item) return;
    let vivo = true;
    api.itemDoCatalogo(token, slug, item.id)
      .then((detalhe) => {
        if (!vivo) return;
        if (tipo === 'skill') { setSkill(lerSkill(detalhe.conteudo)); setSkillGuardada(lerSkill(detalhe.conteudo)); }
        else if (tipo === 'plan') setPlano(lerPlano(detalhe.conteudo));
        else setFluxo(textoDoFluxo(detalhe.conteudo));
        setCategoria(detalhe.categoria ?? '');
      })
      .catch((falha) => vivo && setErros([tratar(falha)]))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [item, token, slug, tipo, tratar]);

  const lido = tipo === 'fluxo' ? lerFluxo(fluxo) : null;

  async function carregarArquivo(evento: ChangeEvent<HTMLInputElement>) {
    const arquivo = evento.target.files?.[0];
    if (!arquivo) return;
    setFluxo(await arquivo.text());
    setErros([]);
    evento.target.value = '';
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    const problemas = tipo === 'skill' ? validarSkill(skill) : tipo === 'plan' ? validarPlano(plano) : lido!.erros;
    setErros(problemas);
    if (problemas.length > 0) return;
    // (projeto visual, item 1) Como o desktop: a skill de pacote que passaria a disputar um repositório com outra marcada
    // pede confirmação; a disputa que ela já tinha, não. Recusada, nada vai à API.
    if (tipo === 'skill' && skill.isCommand && skill.isPackage === true) {
      const antes = skillGuardada.isPackage === true ? concorrentesDoPacote(skillGuardada, skillsDePacote).map((n) => n.toLowerCase()) : [];
      const depois = concorrentesDoPacote(skill, skillsDePacote);
      if (depois.some((n) => !antes.includes(n.toLowerCase())) && !window.confirm(confirmacaoDaDisputaDoPacote(skill, depois))) {
        setErros([disputaNaoConfirmada(skill.name.trim())]);
        return;
      }
    }

    const conteudo = tipo === 'skill' ? montarSkill(skill) : tipo === 'plan' ? montarPlano(plano) : fluxo.trim();
    const corpo = { tipo, conteudo, ...(categoria.trim() ? { categoria: categoria.trim() } : {}) };
    setSalvando(true);
    try {
      aoSalvar(item ? await api.editarItem(token, slug, item.id, corpo) : await api.criarItem(token, slug, corpo));
    } catch (falha) {
      setErros([tratar(falha)]);
    } finally {
      setSalvando(false);
    }
  }

  // A Rule é nome do produto e fica com maiúscula; skill e fluxo, em minúscula no meio da frase.
  const titulo = item ? `Editar ${tipo === 'plan' ? NOME_DO_TIPO[tipo] : NOME_DO_TIPO[tipo].toLowerCase()} ${item.nome}` : NOVO[tipo];

  return (
    <section className={tipo === 'skill' ? 'cartao editor-de-item editor-da-skill' : 'cartao editor-de-item'} aria-labelledby="titulo-do-editor">
      <h2 id="titulo-do-editor" className="titulo-do-cartao">{titulo}</h2>
      {carregando ? (
        <p className="carregando" role="status">Carregando…</p>
      ) : (
        <form className={tipo === 'skill' ? 'formulario-do-editor formulario-da-skill' : 'formulario-do-editor'} onSubmit={salvar} aria-label={titulo} noValidate>
          {tipo === 'skill' && (
            <>
              <div className="campos-lado-a-lado">
                <label>
                  Nome
                  <input className="fonte-mono" value={skill.name} onChange={(e) => setSkill({ ...skill, name: e.target.value })} placeholder="compilar-angular" maxLength={100} />
                </label>
                <label>
                  Categoria
                  <input value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="vazia: derivada do nome" maxLength={50} />
                </label>
              </div>
              <label>
                Descrição
                <input value={skill.description} onChange={(e) => setSkill({ ...skill, description: e.target.value })} maxLength={500} />
              </label>
              <label>
                Conteúdo
                <textarea className="fonte-mono conteudo-da-skill" rows={14} value={skill.content} onChange={(e) => setSkill({ ...skill, content: e.target.value })} />
              </label>
              <div className="campos-lado-a-lado">
                <label>
                  Argumentos (um por linha)
                  <textarea className="fonte-mono lista-da-skill" rows={3} value={skill.arguments} onChange={(e) => setSkill({ ...skill, arguments: e.target.value })} />
                </label>
                <label>
                  Repositórios (um por linha)
                  <textarea className="fonte-mono lista-da-skill" rows={3} value={skill.repositories} onChange={(e) => setSkill({ ...skill, repositories: e.target.value })} />
                </label>
              </div>
              <div className="marcacoes">
                {/* O nome do desktop (paridade, US #878): a skill não vai ao agente — o dev.kit a executa no host. Tirar o
                    "somente comando" da marcada a DESMARCA (o false declarado): a skill comum não salva marca inválida — a
                    de compilação e a de pacote (projeto visual, item 1). */}
                <Marcacao rotulo="Somente comando (executada pelo dev.kit)" valor={skill.isCommand}
                  aoMudar={(v) => setSkill({
                    ...skill, isCommand: v,
                    ...(!v && skill.isCompilation === true ? { isCompilation: false } : {}),
                    ...(!v && skill.isPackage === true ? { isPackage: false } : {}),
                  })} />
                <Marcacao rotulo="Roda em segundo plano" valor={skill.isBackground} aoMudar={(v) => setSkill({ ...skill, isBackground: v })} />
                <Marcacao rotulo="Fixada no combo da conversa" valor={skill.isPinned} aoMudar={(v) => setSkill({ ...skill, isPinned: v })} />
              </div>
              <UsoPeloDevkit skill={skill} outras={skillsDePacote} aoMudar={(mudanca) => setSkill({ ...skill, ...mudanca })} />
              <details className="json-montado">
                <summary>Ver o JSON que vai para o dev.kit</summary>
                <pre className="trace" aria-label="JSON da skill">{montarSkill(skill)}</pre>
              </details>
            </>
          )}

          {tipo === 'plan' && (
            <>
              <div className="campos-lado-a-lado">
                <label>
                  Chave
                  <input className="fonte-mono" value={plano.key} onChange={(e) => setPlano({ ...plano, key: e.target.value })} placeholder="vazia: derivada da descrição" maxLength={100} />
                </label>
                <label>
                  Categoria
                  <input value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="vazia: derivada da chave" maxLength={50} />
                </label>
              </div>
              <label>
                Descrição
                <input value={plano.description} onChange={(e) => setPlano({ ...plano, description: e.target.value })} maxLength={500} />
              </label>
              <label>
                Conteúdo
                <textarea className="fonte-mono" rows={14} value={plano.content} onChange={(e) => setPlano({ ...plano, content: e.target.value })} />
              </label>
              <label>
                Repositório (vazio: todos)
                <input value={plano.repository} onChange={(e) => setPlano({ ...plano, repository: e.target.value })} maxLength={200} />
              </label>
              <div className="marcacoes">
                <Marcacao rotulo="Só com work item" valor={plano.onlyWithWorkItem} aoMudar={(v) => setPlano({ ...plano, onlyWithWorkItem: v })} />
                <Marcacao rotulo="Obrigatório" valor={plano.isRequired} aoMudar={(v) => setPlano({ ...plano, isRequired: v })} />
                <Marcacao rotulo="Instrução do agente (abre o prompt)" valor={plano.isAgentInstruction} aoMudar={(v) => setPlano({ ...plano, isAgentInstruction: v })} />
              </div>
              <details className="json-montado">
                <summary>Ver o JSON que vai para o dev.kit</summary>
                <pre className="trace" aria-label="JSON da Rule">{montarPlano(plano)}</pre>
              </details>
            </>
          )}

          {tipo === 'fluxo' && lido && (
            <>
              <p className="nota-da-secao">
                O desenho gráfico do fluxo continua no dev.kit desktop. Exporte-o com <code>devcli fluxos --exportar</code> e carregue
                aqui o arquivo .json (ou cole o JSON) — as skills que as etapas usam têm de estar neste catálogo ou no básico.
              </p>
              <div className="campos-lado-a-lado">
                <label>
                  Carregar arquivo .json
                  <input type="file" accept=".json,application/json" onChange={(e) => void carregarArquivo(e)} />
                </label>
                <label>
                  Categoria
                  <input value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="vazia: derivada do nome" maxLength={50} />
                </label>
              </div>
              <label>
                JSON do fluxo
                <textarea className="fonte-mono" rows={16} value={fluxo} spellCheck={false} onChange={(e) => setFluxo(e.target.value)} />
              </label>
              {lido.erros.length === 0 && (
                <div className="previa-do-fluxo">
                  <h3>{lido.nome}</h3>
                  {lido.descricao && <p className="nota-da-secao">{lido.descricao}</p>}
                  <ol aria-label="Prévia dos passos">
                    {lido.passos.map((p) => (
                      <li key={p.id}><code>{p.id}</code> → {p.kind}{p.skillName ? <> → <code>{p.skillName}</code></> : null}</li>
                    ))}
                  </ol>
                  {lido.planos > 0 && <p className="texto-mudo">{lido.planos} Rule(s) embutida(s) vão junto com o fluxo.</p>}
                </div>
              )}
            </>
          )}

          {erros.length > 0 && (
            <ul className="erro lista-de-erros" role="alert">
              {erros.map((e) => <li key={e}>{e}</li>)}
            </ul>
          )}
          <div className="acoes">
            <button className="botao botao-primario" type="submit" disabled={salvando}>Salvar rascunho</button>
            <button className="botao botao-fantasma" type="button" onClick={aoCancelar}>Cancelar</button>
          </div>
        </form>
      )}
    </section>
  );
}
