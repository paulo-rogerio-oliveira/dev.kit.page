import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ErroDaApi } from '../../api/cliente';
import type { EnvioDaNovidade, ItemDaNovidade, Novidade, TipoDoItemDaNovidade } from '../../api/tipos';
import { formatar } from '../../formatar';
import { comOCampoDaTela, LIMITES_DA_NOVIDADE, TIPOS_DO_ITEM } from '../../novidades';
import { PainelLateral } from '../PainelLateral';
import { ConflitoDeVersao, type CampoEmConflito } from '../produtos/ConflitoDeVersao';
import { ConfirmarExclusaoDaNovidade } from './ConfirmarExclusaoDaNovidade';

type Edicao = Omit<EnvioDaNovidade, 'revisao'>;

const NOVA: Edicao = { versao: '', titulo: '', previsao: '', itens: [{ tipo: 'novo', texto: '' }], noSite: false };

const editar = (n: Novidade | null): Edicao => (n
  ? { versao: n.versao, titulo: n.titulo, previsao: n.previsao ?? '', itens: n.itens, noSite: n.noSite } : NOVA);

const itensEmTexto = (itens: readonly ItemDaNovidade[]) =>
  itens.map((i) => `${TIPOS_DO_ITEM.find((t) => t.valor === i.tipo)?.rotulo ?? i.tipo}: ${i.texto}`).join('\n');

function diferencas(minha: Edicao, gravada: Edicao): CampoEmConflito[] {
  return [
    { nome: 'Versão', minha: minha.versao, gravada: gravada.versao },
    { nome: 'Título', minha: minha.titulo, gravada: gravada.titulo },
    { nome: 'Previsão', minha: minha.previsao, gravada: gravada.previsao },
    { nome: 'O que muda', minha: itensEmTexto(minha.itens), gravada: itensEmTexto(gravada.itens) },
    { nome: 'Mostrar no site', minha: minha.noSite ? 'Sim' : 'Não', gravada: gravada.noSite ? 'Sim' : 'Não' },
  ].filter((c) => c.minha !== c.gravada);
}

/**
 * (termos, item 4) O cadastro do que uma versão traz, ao lado da lista (proposta admin-novidades v001). Sem `novidade`, a versão nova.
 * A situação não se edita: vem da publicação. Gravada por outra pessoa no meio da edição, a tela mostra as duas e deixa escolher.
 */
export function EditorDaNovidade({ token, novidade, focar, tratar, aoSujar, aoGravar, aoExcluir, aoCancelar }: {
  token: string;
  novidade: Novidade | null;
  /** Leva o foco ao título quando a pessoa abre o cadastro. */
  focar: boolean;
  /** O texto da falha; a sessão vencida já volta ao login. */
  tratar: (falha: unknown) => string;
  aoSujar: (sujo: boolean) => void;
  aoGravar: (gravada: Novidade) => void;
  aoExcluir: (excluida: Novidade) => void;
  /** Desiste da versão nova; ausente quando não há outra para mostrar. */
  aoCancelar?: () => void;
}) {
  const [gravada, setGravada] = useState(novidade);
  const [edicao, setEdicao] = useState(() => editar(novidade));
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [conflito, setConflito] = useState<Novidade | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);
  const maisUmItem = useRef<HTMLButtonElement>(null);
  /** O campo de texto que recebe o foco depois de "+ Item". */
  const itemNovo = useRef<number | null>(null);

  const sujo = JSON.stringify(edicao) !== JSON.stringify(editar(gravada));
  useEffect(() => {
    aoSujar(sujo);
    return () => aoSujar(false);
  }, [sujo, aoSujar]);
  useEffect(() => { if (focar) document.getElementById('titulo-da-novidade')?.focus(); }, [focar]);
  useEffect(() => {
    if (itemNovo.current === null) return;
    formulario.current?.querySelector<HTMLElement>(`[data-item="${itemNovo.current}"]`)?.focus();
    itemNovo.current = null;
  }, [edicao.itens.length]);

  const mudar = (mudanca: Partial<Edicao>) => setEdicao((antes) => ({ ...antes, ...mudanca }));
  const mudarItem = (indice: number, mudanca: Partial<ItemDaNovidade>) =>
    mudar({ itens: edicao.itens.map((item, i) => (i === indice ? { ...item, ...mudanca } : item)) });

  function acrescentarItem() {
    itemNovo.current = edicao.itens.length;
    mudar({ itens: [...edicao.itens, { tipo: 'novo', texto: '' }] });
  }
  function tirarItem(indice: number) {
    mudar({ itens: edicao.itens.filter((_, i) => i !== indice) });
    maisUmItem.current?.focus();
  }

  function mostrar(atual: Novidade) {
    setGravada(atual);
    setEdicao(editar(atual));
    setConflito(null);
    aoGravar(atual);
  }

  /** Grava por cima da revisão lida ou, resolvido o conflito, da que está gravada agora. */
  async function gravar(sobre: Novidade | null) {
    setErro('');
    setOcupado(true);
    try {
      mostrar(sobre ? await api.alterarNovidade(token, sobre.id, { ...edicao, revisao: sobre.revisao }) : await api.criarNovidade(token, edicao));
    } catch (falha) {
      const atual = falha instanceof ErroDaApi && falha.status === 409 ? (falha.corpo as { atual?: Novidade } | null)?.atual : undefined;
      // O 409 da versão repetida traz a OUTRA novidade: não há o que escolher, só o número a trocar.
      if (atual && atual.id === sobre?.id) setConflito(atual);
      else { setConflito(null); setErro(comOCampoDaTela(tratar(falha))); }
    } finally {
      setOcupado(false);
    }
  }

  const numero = edicao.versao.trim();
  return (
    <PainelLateral id="titulo-da-novidade" titulo={gravada ? `Versão ${gravada.versao}` : 'Nova versão'}>
      {conflito ? (
        <ConflitoDeVersao oQue={`A versão ${conflito.versao}`} onde="em outra sessão" produtoSalvo={false} campos={diferencas(edicao, editar(conflito))}
          ocupado={ocupado} aoFicarComAMinha={() => void gravar(conflito)} aoFicarComAGravada={() => mostrar(conflito)} />
      ) : (
        <form className="formulario-lateral formulario-da-novidade" aria-labelledby="titulo-da-novidade" ref={formulario}
          onSubmit={(e: FormEvent) => { e.preventDefault(); void gravar(gravada); }}>
          <div className="novidade-versao-e-titulo">
            <label>
              Versão
              <input value={edicao.versao} maxLength={LIMITES_DA_NOVIDADE.versao} inputMode="decimal" placeholder="9.1" readOnly={!!gravada?.saiuEm}
                aria-describedby="situacao-da-novidade" onChange={(e) => mudar({ versao: e.target.value })} />
            </label>
            <label>
              Título
              <input value={edicao.titulo} maxLength={LIMITES_DA_NOVIDADE.titulo} onChange={(e) => mudar({ titulo: e.target.value })} />
            </label>
          </div>
          <label>
            Previsão (opcional)
            <input value={edicao.previsao} maxLength={LIMITES_DA_NOVIDADE.previsao} onChange={(e) => mudar({ previsao: e.target.value })} />
          </label>
          <p className="nota-do-formulario" id="situacao-da-novidade">
            {gravada?.saiuEm
              ? `A versão ${gravada.versao} saiu em ${formatar.dataLocal(gravada.saiuEm)}: o número não muda mais, e a previsão não aparece no site.`
              : `A situação muda sozinha para Em produção quando a versão ${numero} for publicada.`.replace('  ', ' ')}
          </p>
          <fieldset className="novidade-itens">
            <legend>O que muda</legend>
            {edicao.itens.map((item, i) => (
              // A posição é a identidade do item: os campos são controlados, e nada fica guardado na linha.
              <div className="novidade-item" key={i}>
                <select aria-label={`Tipo do item ${i + 1}`} value={item.tipo} onChange={(e) => mudarItem(i, { tipo: e.target.value as TipoDoItemDaNovidade })}>
                  {TIPOS_DO_ITEM.map((t) => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
                </select>
                <input aria-label={`Texto do item ${i + 1}`} data-item={i} value={item.texto} maxLength={LIMITES_DA_NOVIDADE.item}
                  onChange={(e) => mudarItem(i, { texto: e.target.value })} />
                <button className="novidade-tirar-item" type="button" aria-label={`Tirar o item ${i + 1}`} onClick={() => tirarItem(i)}>
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
                </button>
              </div>
            ))}
            <button className="botao botao-fantasma botao-pequeno" type="button" ref={maisUmItem} disabled={edicao.itens.length >= LIMITES_DA_NOVIDADE.itens}
              onClick={acrescentarItem}>+ Item</button>
          </fieldset>
          <label className="novidade-no-site">
            <input type="checkbox" checked={edicao.noSite} onChange={(e) => mudar({ noSite: e.target.checked })} />
            Mostrar no site
          </label>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <div className="novidade-acoes">
            <button className="botao botao-primario" type="submit" disabled={ocupado}>{ocupado ? 'Gravando…' : 'Gravar'}</button>
            {gravada
              ? <button className="botao botao-fantasma" type="button" disabled={ocupado} onClick={() => setExcluindo(true)}>Excluir versão</button>
              : aoCancelar && <button className="botao botao-fantasma" type="button" disabled={ocupado} onClick={aoCancelar}>Cancelar</button>}
          </div>
        </form>
      )}
      {excluindo && gravada && (
        <ConfirmarExclusaoDaNovidade novidade={gravada} excluir={(revisao) => api.excluirNovidade(token, gravada.id, revisao)} tratar={tratar}
          aoExcluir={() => { setExcluindo(false); aoExcluir(gravada); }} fechar={() => setExcluindo(false)} />
      )}
    </PainelLateral>
  );
}
