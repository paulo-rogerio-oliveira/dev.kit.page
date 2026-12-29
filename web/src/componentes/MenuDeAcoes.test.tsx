import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MenuDeAcoes } from './MenuDeAcoes';

/** (repo-e-matriz · item 9) O menu ··· das telas enxutas: o teclado, o clique fora e a ação desligada. */
function montar() {
  const escolhidas: string[] = [];
  const noCard = vi.fn();
  render(<div onClick={noCard}>
    <button>Antes</button>
    <MenuDeAcoes rotulo="Mais ações do item 3" acoes={[
      { rotulo: 'Concluir manualmente', aoEscolher: () => escolhidas.push('concluir') },
      { rotulo: 'Desligada', desabilitada: true, motivo: 'Motivo da ação desligada.', aoEscolher: () => escolhidas.push('desligada') },
      { rotulo: 'Cancelar item', perigo: true, aoEscolher: () => escolhidas.push('cancelar') },
    ]} />
    <button>Depois</button>
  </div>);
  return { escolhidas, noCard, gatilho: screen.getByRole('button', { name: 'Mais ações do item 3' }) };
}

it('fechado não mostra as ações; o ··· anuncia o menu e o estado aberto', async () => {
  const { gatilho } = montar();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(gatilho).toHaveAttribute('aria-haspopup', 'menu');
  expect(gatilho).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(gatilho);
  expect(gatilho).toHaveAttribute('aria-expanded', 'true');
  expect(gatilho).toHaveAttribute('aria-controls', screen.getByRole('menu').id);
  await userEvent.click(gatilho);
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

it('as setas pulam a ação desligada; a desligada mostra o motivo e não executa', async () => {
  const { gatilho, escolhidas } = montar();
  gatilho.focus();
  await userEvent.keyboard('{ArrowUp}');
  const menu = within(screen.getByRole('menu', { name: 'Mais ações do item 3' }));
  expect(menu.getByRole('menuitem', { name: 'Cancelar item' })).toHaveFocus();
  expect(menu.getByRole('menuitem', { name: 'Cancelar item' })).toHaveClass('menu-de-acoes-perigo');
  await userEvent.keyboard('{ArrowUp}');
  expect(menu.getByRole('menuitem', { name: 'Concluir manualmente' })).toHaveFocus();
  const desligada = menu.getByRole('menuitem', { name: 'Desligada' });
  expect(desligada).toBeDisabled();
  expect(desligada).toHaveAttribute('title', 'Motivo da ação desligada.');
  await userEvent.click(desligada);
  expect(escolhidas).toEqual([]);
});

it('escolher fecha, devolve o foco ao ··· e executa uma vez; o clique não chega ao card em volta', async () => {
  const { gatilho, escolhidas, noCard } = montar();
  await userEvent.click(gatilho);
  await userEvent.click(screen.getByRole('menuitem', { name: 'Cancelar item' }));
  expect(escolhidas).toEqual(['cancelar']);
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(gatilho).toHaveFocus();
  expect(noCard).not.toHaveBeenCalled();
});

it('Tab fecha e segue a ordem da página; o clique fora fecha sem escolher', async () => {
  const { gatilho, escolhidas } = montar();
  gatilho.focus();
  await userEvent.keyboard('{Enter}');
  expect(screen.getByRole('menuitem', { name: 'Concluir manualmente' })).toHaveFocus();
  await userEvent.tab();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  await userEvent.click(gatilho);
  expect(screen.getByRole('menu')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Antes' }));
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(escolhidas).toEqual([]);
});
