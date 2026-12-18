import { useEffect, useState } from 'react';
import { api, ErroDaApi } from '../api/cliente';
import type { ContaDeDemonstracao, LoginResponse } from '../api/tipos';

/**
 * O aviso "Prévia de demonstração" do login (projeto previa-completa, item 1): só aparece quando a API responde que está no
 * modo demonstração (GET /api/previa) — a prévia local do dev.kit, com a API do mesmo commit e o banco temporário. Mostra as
 * contas da semente e um botão por conta que entra direto. Fora do modo (produção), a API não traz contas e nada aparece; uma
 * API anterior, sem a rota, também não.
 */
export function AvisoDePrevia({ aoEntrar }: { aoEntrar: (resposta: LoginResponse) => void }) {
  const [contas, setContas] = useState<ContaDeDemonstracao[]>([]);
  const [entrando, setEntrando] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    const controle = new AbortController();
    api.previa(controle.signal)
      .then((previa) => setContas(previa.demonstracao ? previa.contas : []))
      .catch(() => setContas([]));
    return () => controle.abort();
  }, []);

  if (contas.length === 0) return null;

  async function entrar(conta: ContaDeDemonstracao) {
    setErro('');
    setEntrando(conta.login);
    try {
      aoEntrar(await api.login(conta.login, conta.senha));
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : 'Não foi possível falar com a API. Tente de novo.');
    } finally {
      setEntrando('');
    }
  }

  return (
    <section className="cartao aviso-de-previa" aria-labelledby="titulo-previa">
      <div className="formulario-cabecalho">
        <h2 id="titulo-previa">Prévia de demonstração</h2>
        <p>Esta API roda no modo demonstração, com um banco temporário. Entre com uma das contas abaixo.</p>
      </div>
      <ul className="contas-de-previa">
        {contas.map((conta) => (
          <li key={conta.login}>
            <div>
              <strong>{conta.perfil}</strong>
              <span className="conta-de-previa-credencial"><code>{conta.login}</code> · <code>{conta.senha}</code></span>
              <span className="conta-de-previa-descricao">{conta.descricao}</span>
            </div>
            <button className="botao botao-fantasma botao-pequeno" type="button" disabled={entrando !== ''} onClick={() => void entrar(conta)}
              aria-label={`Entrar como ${conta.perfil} (${conta.login})`}>
              {entrando === conta.login ? 'Entrando…' : 'Entrar'}
            </button>
          </li>
        ))}
      </ul>
      {erro && <p className="erro" role="alert">{erro}</p>}
    </section>
  );
}
