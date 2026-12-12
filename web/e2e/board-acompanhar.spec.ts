import { expect, test, type APIRequestContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { garantirSenhaDefinitiva } from './admin';
import { API, NOVA_SENHA } from './ambiente';

/**
 * (visual · item 4, proposta visual-board-acompanhar v1) O ACOMPANHAR do Board sobre a API real, com dados FICTÍCIOS: o retrato da
 * máquina (o controle-remoto v2 com os itens 3 e 4, o deploy-azure v2 sem execução e uma task avulsa) e os projetos sincronizados.
 * O cartão escolhe o projeto em Projetos em execução, traz o Executando à vista (o foco vai ao título) com a faixa Acompanhando, e o
 * Todos os projetos desfaz; /board?projeto=<slug> abre igual (também o projeto sem execução, com o vazio próprio), e o Acompanhar de
 * /projetos leva para lá — em 1456 (a largura da proposta) e no celular, sem estouro horizontal.
 */
async function sessaoDeDev(request: APIRequestContext) {
  await garantirSenhaDefinitiva(request);
  const { token } = await (await request.post(`${API}/api/auth/login`, { data: { login: 'admin', senha: NOVA_SENHA } })).json();
  const criado = await request.post(`${API}/api/usuarios`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { login: `acompanhar-demo-${Date.now()}`, nome: 'Pessoa Demonstração Acompanhar', papel: 'dev' },
  });
  expect(criado.ok()).toBeTruthy();
  const { usuario: { login }, senhaTemporaria } = await criado.json();
  const inicial = await (await request.post(`${API}/api/auth/login`, { data: { login, senha: senhaTemporaria } })).json();
  const troca = await request.post(`${API}/api/auth/trocar-senha`, {
    headers: { Authorization: `Bearer ${inicial.token}` }, data: { senhaAtual: senhaTemporaria, novaSenha: NOVA_SENHA },
  });
  expect(troca.ok()).toBeTruthy();
  return troca.json();
}

const item = (numero: number, titulo: string, situacao: string, onda: number) => ({ numero, titulo, situacao, onda });

test('Acompanhar: o cartão e /projetos levam ao Executando filtrado e à vista; /board?projeto= abre igual', async ({ page, request }) => {
  const sessao = await sessaoDeDev(request);
  const headers = { Authorization: `Bearer ${sessao.token}` };
  const modelo = JSON.parse(readFileSync(new URL('./projetos-demo.json', import.meta.url), 'utf8'));
  for (const [slug, nome] of [['controle-remoto-v2', 'controle-remoto v2'], ['deploy-azure-v2', 'deploy-azure v2']]) {
    const escrita = await request.put(`${API}/api/projetos`, { headers, data: { ...modelo, slug, nome, branch: `feature/dev/projeto-${slug}`, versao: null } });
    expect(escrita.ok(), await escrita.text()).toBeTruthy();
  }
  const heartbeat = { contrato: 1, maquinaId: 'maquina-acompanhar', nome: 'Máquina de demonstração', versaoDevKit: '8', origem: 'servico',
    appAberto: true, estadoDoAgente: 'ativo', turnoEmAndamento: false };
  expect((await request.post(`${API}/api/remoto/heartbeat`, { headers, data: heartbeat })).ok()).toBeTruthy();
  const retrato = {
    contrato: 1, maquinaId: heartbeat.maquinaId, geradoEm: new Date().toISOString(), pendencias: [],
    projetos: [
      { slug: 'controle-remoto-v2', nome: 'controle-remoto v2', situacao: 'aprovado', ondaAtual: 2, itens: [
        item(1, 'Pareamento do aparelho', 'integrado', 1), item(2, 'Fila de comandos', 'integrado', 1),
        item(3, 'Tela de comandos remotos', 'pergunta', 2), item(4, 'Contrato do comando remoto no serviço', 'rodando', 2),
        item(5, 'Atalhos do controle', 'planejado', 3)] },
      { slug: 'deploy-azure-v2', nome: 'deploy-azure v2', situacao: 'fechando', ondaAtual: 3,
        itens: [1, 2, 3].map(n => item(n, `Etapa de publicação ${n}`, 'integrado', n)) },
    ],
    fluxos: [
      { id: 'exec-item-3', nome: 'Item 3 · Tela de comandos remotos', etapa: 'Implementação', situacao: 'decidir', projeto: 'controle-remoto-v2', item: 3, agente: 'claude' },
      { id: 'exec-item-4', nome: 'Item 4 · Contrato do comando remoto no serviço', etapa: 'Implementação', situacao: 'executando', projeto: 'controle-remoto-v2', item: 4, agente: 'claude' },
      { id: 'exec-avulsa', nome: 'Exportar relatório de horas', etapa: 'Implementação', situacao: 'executando', agente: 'claude' },
    ],
  };
  expect((await request.put(`${API}/api/remoto/retrato`, { headers, data: retrato })).ok()).toBeTruthy();
  await page.addInitScript(s => sessionStorage.setItem('devkitpage.sessao', JSON.stringify(s)), sessao);
  await page.setViewportSize({ width: 1456, height: 1100 });
  await page.goto('/board');

  const painel = page.getByRole('complementary', { name: 'Board' });
  const select = painel.getByRole('combobox', { name: 'Projetos em execução' });
  const faixa = painel.getByText(/o Acompanhar escolheu o projeto aqui e trouxe a lista à vista/);
  await painel.getByRole('checkbox', { name: /Mostrar concluídos/ }).check();   // o deploy-azure v2 em fechamento, como na proposta
  await painel.getByRole('button', { name: 'Acompanhar controle-remoto v2' }).click();

  await expect(page).toHaveURL(/[?&]projeto=controle-remoto-v2/);
  await expect(select).toHaveValue('controle-remoto-v2');
  await expect(faixa).toContainText('Acompanhando controle-remoto v2');
  await expect(painel.getByText('Item 3 · Tela de comandos remotos')).toBeVisible();
  await expect(painel.getByText('Item 4 · Contrato do comando remoto no serviço')).toBeVisible();
  await expect(painel.getByText('Exportar relatório de horas')).toHaveCount(0);
  const titulo = painel.getByRole('heading', { name: /^Executando · 2/ });
  await expect(titulo).toBeFocused();
  await expect(titulo).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();

  await painel.getByRole('button', { name: 'Todos os projetos' }).click();
  await expect(page).not.toHaveURL(/projeto=/);
  await expect(select).toHaveValue('');
  await expect(faixa).toHaveCount(0);
  await expect(painel.getByText('Exportar relatório de horas')).toBeVisible();

  // O endereço abre igual, também o projeto sem execução: ele entra no select com 0, e o vazio é o dele.
  await page.goto('/board?projeto=deploy-azure-v2');
  await expect(select).toHaveValue('deploy-azure-v2');
  await expect(select.getByRole('option', { name: 'deploy-azure v2 · 0' })).toHaveCount(1);
  await expect(painel.getByText('Nenhuma execução de deploy-azure v2 no período.')).toBeVisible();
  await expect(painel.getByRole('heading', { name: /^Executando · 0/ })).toBeFocused();

  // O Acompanhar de /projetos leva ao Board com o projeto acompanhado.
  await page.goto('/projetos');
  await page.getByRole('link', { name: 'Acompanhar controle-remoto v2' }).click();
  await expect(page).toHaveURL(/\/board\?projeto=controle-remoto-v2/);
  await expect(faixa).toContainText('Acompanhando controle-remoto v2');

  // No celular, a aba Board vem à frente com a faixa, sem estouro horizontal.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('tab', { name: 'Board', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(faixa).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});
