import { useEffect, useRef } from 'react';
import type { EnvioDaRule, RuleDoProduto } from '../../api/produtos';
import { CamposDaRule, Marcacao } from '../../paginas/catalogo/CamposDaRule';
import { PLANO_VAZIO, type CamposDoPlano } from '../../paginas/catalogo/conteudo';

/** A Rule em edição: a gravada (nula na nova) e o que está no formulário. */
export interface RuleEmEdicao { rule: RuleDoProduto | null; campos: CamposDoPlano; ativa: boolean }

export function editarRule(rule: RuleDoProduto | null): RuleEmEdicao {
  if (!rule) return { rule, campos: { ...PLANO_VAZIO, stack: '' }, ativa: true };
  return {
    rule, ativa: rule.ativa,
    campos: {
      key: rule.chave, description: rule.descricao, content: rule.conteudo ?? '', repository: rule.repositorio, stack: rule.stack,
      onlyWithWorkItem: rule.somenteComWorkItem, isRequired: rule.obrigatoria, isAgentInstruction: rule.instrucaoDoAgente,
    },
  };
}

export function envioDaRule({ campos, ativa }: RuleEmEdicao): EnvioDaRule {
  return {
    descricao: campos.description, conteudo: campos.content, stack: campos.stack ?? '', repositorio: campos.repository,
    obrigatoria: campos.isRequired, somenteComWorkItem: campos.onlyWithWorkItem, instrucaoDoAgente: campos.isAgentInstruction, ativa,
  };
}

/** Se o formulário tem o que ainda não foi gravado. */
export function ruleMudou(edicao: RuleEmEdicao): boolean {
  return JSON.stringify(envioDaRule(edicao)) !== JSON.stringify(envioDaRule(editarRule(edicao.rule)));
}

/** O editor de uma Rule do produto: os campos do editor do catálogo, mais a situação dela. */
export function EditorDaRule({ edicao, ocupado, aoMudar, aoSalvar, aoCancelar, aoExcluir }: {
  edicao: RuleEmEdicao;
  ocupado: boolean;
  aoMudar: (edicao: RuleEmEdicao) => void;
  aoSalvar: () => void;
  aoCancelar: () => void;
  aoExcluir: () => void;
}) {
  const formulario = useRef<HTMLFormElement>(null);
  useEffect(() => { formulario.current?.querySelector('input')?.focus(); }, []);
  const titulo = edicao.rule ? `Editar Rule ${edicao.rule.descricao}` : 'Nova Rule';
  return (
    <form ref={formulario} className="formulario-do-editor produto-editor-da-rule" aria-labelledby="titulo-da-rule" noValidate
      onSubmit={(e) => { e.preventDefault(); aoSalvar(); }}>
      <h3 id="titulo-da-rule">{titulo}</h3>
      <CamposDaRule doProduto plano={edicao.campos} aoMudar={(campos) => aoMudar({ ...edicao, campos })} />
      <div className="produto-situacao-da-rule">
        <Marcacao rotulo="Ativa" valor={edicao.ativa} aoMudar={(ativa) => aoMudar({ ...edicao, ativa })} />
        <p className="nota-da-secao">{edicao.ativa
          ? 'Vai para as suas máquinas ao sincronizar.'
          : 'Inativa: fica guardada aqui e sai das suas máquinas ao sincronizar.'}</p>
      </div>
      <div className="acoes">
        <button className="botao botao-primario" type="submit" disabled={ocupado}>Salvar Rule</button>
        <button className="botao botao-fantasma" type="button" disabled={ocupado} onClick={aoCancelar}>Cancelar</button>
        {edicao.rule && <button className="botao botao-fantasma produto-excluir-rule" type="button" disabled={ocupado} onClick={aoExcluir}>Excluir Rule</button>}
      </div>
    </form>
  );
}
