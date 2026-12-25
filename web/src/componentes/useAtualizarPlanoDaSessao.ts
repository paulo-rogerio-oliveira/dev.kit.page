import { useEffect } from 'react';
import { api } from '../api/cliente';
import { sessaoComPlano } from '../planos';
import { useSessao } from '../sessao';

/**
 * Com o pagamento confirmado, relê a conta de quem está logado e passa a sessão ao plano de agora: o menu e os recursos do Pro
 * abrem sem outro login. Sem sessão, ou sem resposta, não faz nada: a Minha conta relê ao abrir.
 */
export function useAtualizarPlanoDaSessao(pago: boolean) {
  const { sessao, entrar } = useSessao();
  const token = sessao?.token;
  useEffect(() => {
    if (!pago || !token || !sessao) return;
    let vivo = true;
    api.conta(token).then((conta) => {
      const nova = sessaoComPlano(sessao, conta);
      if (vivo && nova !== sessao) entrar(nova);
    }).catch(() => undefined);
    return () => { vivo = false; };
    // Uma leitura por pagamento: a sessão que esta leitura troca não pede outra.
  }, [pago, token]);
}
