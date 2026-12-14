import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { ArtefatosDoCard } from './ArtefatosDoProjeto';
import { CHAVE_DA_SESSAO, SessaoProvider } from '../sessao';
import { tokenDoDev } from '../testes/servidor';
import { ContextoDosRascunhosDeArtefatos, useRascunhoDeArtefato, type RascunhoDeArtefato } from './rascunhosDeArtefatos';

const repos = ['github.com/demo/desktop', 'github.com/demo/web'];
const sha = 'abcdef0123456789abcdef0123456789abcdef01';

describe('rascunho de artefato entre rotas', () => {
  it('conserva escolhas após desmontar o painel e isola host/projeto/sessão', () => {
    const memoria = new Map<string, RascunhoDeArtefato>();
    let atual = memoria;
    const wrapper = ({ children }: { children: ReactNode }) =>
      <ContextoDosRascunhosDeArtefatos.Provider value={atual}>{children}</ContextoDosRascunhosDeArtefatos.Provider>;
    const abrir = () => renderHook(({ maquina, projeto }) => useRascunhoDeArtefato(maquina, projeto, repos[0]), {
      wrapper, initialProps: { maquina: 'host-a', projeto: 'projeto-a' },
    });
    const primeira = abrir();
    act(() => primeira.result.current[1]({ repositorio: repos[1], formato: 'preview', sha }));
    primeira.unmount();
    const segunda = abrir();
    expect(segunda.result.current[0]).toEqual({ repositorio: repos[1], formato: 'preview', sha });
    for (const props of [{ maquina: 'host-b', projeto: 'projeto-a' }, { maquina: 'host-a', projeto: 'projeto-b' }]) {
      segunda.rerender(props);
      expect(segunda.result.current[0]).toEqual({ repositorio: repos[0], formato: '', sha: '' });
      segunda.rerender({ maquina: 'host-a', projeto: 'projeto-a' });
      expect(segunda.result.current[0].sha).toBe(sha);
    }
    atual = new Map();
    segunda.rerender({ maquina: 'host-a', projeto: 'projeto-a' });
    expect(segunda.result.current[0]).toEqual({ repositorio: repos[0], formato: '', sha: '' });
    expect(Object.keys(memoria.values().next().value!)).toEqual(['repositorio', 'formato', 'sha']);
  });

  it('o pacote atual não restaura origem confirmada nem autorização a partir do rascunho antigo', async () => {
    sessionStorage.setItem(CHAVE_DA_SESSAO, JSON.stringify(tokenDoDev()));
    const memoria = new Map<string, RascunhoDeArtefato>([
      [JSON.stringify(['host-a', 'projeto-a']), { repositorio: repos[1], formato: 'preview', sha }],
    ]);
    const gerar = vi.fn().mockResolvedValue(true);
    const painel = (leitor: boolean) => <SessaoProvider>
      <ContextoDosRascunhosDeArtefatos.Provider value={memoria}>
        <ArtefatosDoCard nome="Projeto" slug="projeto-a" repositorios={repos} artefatos={[]} gerar={gerar}
          desabilitado={leitor} motivo="Leitor" agora={Date.now()} capacidade />
      </ContextoDosRascunhosDeArtefatos.Provider>
    </SessaoProvider>;
    const tela = render(painel(false));
    expect(screen.queryByLabelText('Commit (opcional)')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar geração' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Gerar pacote' }));
    expect(gerar).toHaveBeenCalledExactlyOnceWith('projeto-a', {});
    tela.rerender(painel(true));
    expect(screen.getByRole('button', { name: 'Gerar pacote' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Gerar pacote' }));
    expect(gerar).toHaveBeenCalledTimes(1);
  });
});
