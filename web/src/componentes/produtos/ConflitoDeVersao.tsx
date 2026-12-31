import { useEffect, useRef } from 'react';

/** Um campo que as duas versões trazem diferente. */
export interface CampoEmConflito { nome: string; minha: string; gravada: string }

/**
 * (new-sync, item 11) A versão gravada mudou enquanto a pessoa editava (outra máquina ou outra aba enviou): mostra os campos
 * diferentes das duas e deixa escolher. O que está em conflito só é gravado depois da escolha.
 */
export function ConflitoDeVersao({ oQue, onde = 'em outra máquina', produtoSalvo, campos, ocupado, aoFicarComAMinha, aoFicarComAGravada }: {
  oQue: string;
  /** De onde veio a outra gravação. */
  onde?: string;
  /** O conflito é da Rule, e o produto, enviado junto, já foi gravado. */
  produtoSalvo: boolean;
  campos: CampoEmConflito[];
  ocupado: boolean;
  aoFicarComAMinha: () => void;
  aoFicarComAGravada: () => void;
}) {
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titulo.current?.focus(); }, []);
  return (
    <section className="produto-conflito" aria-labelledby="titulo-do-conflito">
      <h3 id="titulo-do-conflito" ref={titulo} tabIndex={-1}>{oQue} mudou {onde}</h3>
      <p>Uma versão mais nova foi gravada enquanto você editava. {produtoSalvo ? 'O produto foi salvo; a sua Rule, ainda não' : 'Nada seu foi salvo ainda'}: escolha qual das duas fica.</p>
      {campos.length === 0 ? <p>As duas versões têm o mesmo conteúdo.</p> : (
        <dl>
          {campos.map((c) => (
            <div key={c.nome} className="produto-conflito-campo">
              <dt>{c.nome}</dt>
              <dd><span>A sua</span><pre tabIndex={0} aria-label={`${c.nome}, a sua`}>{c.minha || '(vazio)'}</pre></dd>
              <dd><span>A gravada</span><pre tabIndex={0} aria-label={`${c.nome}, a gravada`}>{c.gravada || '(vazio)'}</pre></dd>
            </div>
          ))}
        </dl>
      )}
      <div className="acoes">
        <button className="botao botao-primario" type="button" disabled={ocupado} onClick={aoFicarComAMinha}>Ficar com a minha</button>
        <button className="botao botao-fantasma" type="button" disabled={ocupado} onClick={aoFicarComAGravada}>Ficar com a gravada</button>
      </div>
    </section>
  );
}
