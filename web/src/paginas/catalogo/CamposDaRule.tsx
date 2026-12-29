import { LIMITES_DO_PRODUTO } from '../../api/produtos';
import type { CamposDoPlano } from './conteudo';

/** Uma marcação (checkbox) do formulário, com o texto do que ela muda no dev.kit. */
export function Marcacao({ rotulo, valor, aoMudar }: { rotulo: string; valor: boolean; aoMudar: (valor: boolean) => void }) {
  return (
    <label className="marcacao">
      <input type="checkbox" checked={valor} onChange={(e) => aoMudar(e.target.checked)} />
      {rotulo}
    </label>
  );
}

/**
 * Os campos de uma Rule, os mesmos no catálogo (US #461) e nos produtos do usuário (new-sync, item 11). `doProduto` usa os nomes e
 * os limites da página Produtos e reúne em "Quando vale" as condições que o dev.kit confere, com a stack.
 */
export function CamposDaRule({ plano, aoMudar, doProduto = false }: { plano: CamposDoPlano; aoMudar: (plano: CamposDoPlano) => void; doProduto?: boolean }) {
  const repositorio = (
    <label>
      Repositório (vazio: todos)
      <input value={plano.repository} onChange={(e) => aoMudar({ ...plano, repository: e.target.value })} maxLength={doProduto ? LIMITES_DO_PRODUTO.repositorio : 200} />
    </label>
  );
  const comWorkItem = <Marcacao rotulo="Só com work item" valor={plano.onlyWithWorkItem} aoMudar={(v) => aoMudar({ ...plano, onlyWithWorkItem: v })} />;
  const texto = (
    <label>
      {doProduto ? 'Texto' : 'Conteúdo'}
      <textarea className="fonte-mono" rows={14} value={plano.content} onChange={(e) => aoMudar({ ...plano, content: e.target.value })} />
    </label>
  );
  return (
    <>
      <label>
        {doProduto ? 'Nome da Rule' : 'Descrição'}
        <input value={plano.description} onChange={(e) => aoMudar({ ...plano, description: e.target.value })} maxLength={doProduto ? LIMITES_DO_PRODUTO.nomeDaRule : 500} />
      </label>
      {doProduto ? (
        <>
          <fieldset className="quando-vale">
            <legend>Quando vale</legend>
            <div className="campos-lado-a-lado">
              <label>
                Stack (vazia: todas)
                <input value={plano.stack ?? ''} onChange={(e) => aoMudar({ ...plano, stack: e.target.value })} placeholder="dotnet, angular" maxLength={LIMITES_DO_PRODUTO.stack} />
              </label>
              {repositorio}
            </div>
            {comWorkItem}
          </fieldset>
          {texto}
        </>
      ) : <>{texto}{repositorio}</>}
      <div className="marcacoes">
        {!doProduto && comWorkItem}
        <Marcacao rotulo="Obrigatório" valor={plano.isRequired} aoMudar={(v) => aoMudar({ ...plano, isRequired: v })} />
        <Marcacao rotulo="Instrução do agente (abre o prompt)" valor={plano.isAgentInstruction} aoMudar={(v) => aoMudar({ ...plano, isAgentInstruction: v })} />
      </div>
    </>
  );
}
