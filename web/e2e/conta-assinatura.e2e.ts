import { expect, test, type Page } from '@playwright/test';

/**
 * (assinaturas-e-leads, item 7) A assinatura na Minha conta no navegador: cada estado do cartão, o cancelamento e a troca da forma de
 * pagamento, em 1440 e 390 px, para comparar com as propostas conta-assinatura, conta-assinatura-pix, conta-assinatura-mobile,
 * conta-trocar-pagamento e conta-cancelar. O roteiro responde /api: os dados são os das propostas, e o relógio é fixo.
 */
const PASTA = 'test-results/conta-assinatura';
const TAMANHOS = [{ largura: 1440, altura: 900 }, { largura: 390, altura: 844 }];

const RECURSOS = ['controle-remoto', 'projetos', 'design'];
const NO_CARTAO = {
  situacao: 'ativa', plano: 'pro', periodicidade: 'mensal', valor: 79, forma: 'cartao', acessoAte: '2027-01-23T23:59:59Z', proximaCobranca: '2027-01-23',
  finalDoCartao: '8829', canceladaEm: null as string | null, cobrancaEnviadaEm: null as string | null, proximoAvisoEm: null as string | null, bandeiraDoCartao: 'VISA',
  troca: null as object | null, urlDaFatura: null as string | null,
};
type Assinatura = typeof NO_CARTAO;
const NO_PIX = { ...NO_CARTAO, forma: 'pix', finalDoCartao: null as unknown as string, bandeiraDoCartao: null as unknown as string, proximoAvisoEm: '2027-01-18' };
const TROCA = {
  situacao: 'aberta', de: 'cartao', para: 'cartao', valor: 79, iniciadaEm: '2026-12-24T12:00:00Z', primeiraCobranca: '2027-01-23',
  url: 'https://sandbox.asaas.com/checkoutSession/show?id=demo' as string | null, expiraEm: '2026-12-24T18:00:00Z', encerradaEm: null,
};
const CONTA = {
  login: 'ana.souza', nome: 'Ana Souza', email: 'ana.souza@example.com', papel: 'dev', empresa: 'Ana Souza' as string | null, individual: true, assinaturaAtiva: true,
  urlGerenciarAssinatura: null, loginObrigatorio: false, plano: 'pro', recursos: RECURSOS, pagoAte: '2027-01-23T23:59:59Z' as string | null,
  proPagoAte: '2027-01-23T23:59:59Z' as string | null, assinatura: NO_CARTAO as Assinatura | null, testeAte: null as string | null,
};
const FILA = {
  id: 11, tipo: 'fila', nome: 'dkq2x7k4m9pa', fila: 'comandos', regiao: 'brazilsouth', grupoDeRecursos: 'rg-devkit-u2', operacao: 'criar', estado: 'em-provisao', tentativas: 1,
  erro: '', endpoint: '', criadoEm: '2026-12-24T12:20:00Z', atualizadoEm: '2026-12-24T12:21:00Z', prontoEm: null as string | null, proximaTentativaEm: null,
};
const PRONTA = { ...FILA, estado: 'pronto', prontoEm: '2026-12-24T12:25:00Z' };

interface Cenario {
  conta: typeof CONTA;
  filas: (typeof FILA)[];
  troca: object | null;
  /** A resposta das rotas de escrita, por caminho. */
  escrita?: (caminho: string, corpo: { forma?: string } | null) => { status?: number; corpo: unknown };
}

const recusa = (detail: string) => ({ status: 502, corpo: { detail, codigo: 'gateway-indisponivel' } });

async function abrir(page: Page, mudancas: Partial<Cenario> = {}, { agora = '2026-12-24T12:30:00Z', endereco = '/conta' } = {}) {
  const cenario: Cenario = { conta: CONTA, filas: [FILA], troca: null, ...mudancas };
  await page.clock.setFixedTime(new Date(agora));
  await page.addInitScript((sessao) => sessionStorage.setItem('devkitpage.sessao', JSON.stringify(sessao)), {
    token: 'token-da-ana', expiraEm: new Date(Date.parse(agora) + 4 * 3_600_000).toISOString(), deveTrocarSenha: false, login: 'ana.souza', ehAdmin: false, papel: 'dev', empresa: cenario.conta.empresa,
    plano: cenario.conta.plano, recursos: cenario.conta.recursos,
  });
  await page.route('**/api/**', async (rota) => {
    const caminho = new URL(rota.request().url()).pathname;
    const json = (corpo: unknown, status = 200) => rota.fulfill({ status, json: corpo });
    if (rota.request().method() !== 'GET') {
      const resposta = cenario.escrita!(caminho, rota.request().postDataJSON() as { forma?: string } | null);
      if (!resposta.status) cenario.conta = { ...cenario.conta, assinatura: resposta.corpo as Assinatura };
      return json(resposta.corpo, resposta.status);
    }
    switch (caminho) {
      case '/api/conta': return json(cenario.conta);
      case '/api/conta/assinatura/troca': return cenario.troca ? json(cenario.troca) : json({ detail: 'Nunca houve uma troca.', codigo: 'sem-troca' }, 404);
      case '/api/provisao/permissao': return json({ liberada: true, origem: 'plano', regioes: ['brazilsouth'], regiaoPadrao: 'brazilsouth', maximoDeFilas: 1 });
      case '/api/provisao/recursos': return json(cenario.filas);
      case '/api/planos/precos': return json([{ plano: 'pro', periodicidade: 'mensal', valor: 79, moeda: 'BRL', alteradoEm: '2026-12-18T12:00:00Z' }]);
      default: return json([]);
    }
  });
  await page.goto(endereco);
  await expect(page.getByRole('region', { name: 'Assinatura' })).toBeVisible();
  return cenario;
}

const clicar = (page: Page, nome: string) => page.getByRole('button', { name: nome, exact: true }).click();

for (const { largura, altura } of TAMANHOS) {
  test.describe(`${largura} px`, () => {
    test.use({ viewport: { width: largura, height: altura } });

    /** A tela inteira ou, com o diálogo aberto, só a janela; sem rolagem horizontal. */
    async function capturar(page: Page, nome: string) {
      await page.mouse.move(0, 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      await page.screenshot({ path: `${PASTA}/${nome}-${largura}.png`, fullPage: !(await page.getByRole('dialog').count()) });
    }

    test('cartão em dia, com a fila em provisão', async ({ page }) => {
      await abrir(page);
      await expect(page.getByText('Em provisão', { exact: true })).toBeVisible();
      await capturar(page, 'cartao');
    });

    test('Pix a vencer, com o Renovar agora', async ({ page }) => {
      await abrir(page, { conta: { ...CONTA, assinatura: { ...NO_PIX, cobrancaEnviadaEm: '2027-01-18T12:00:00Z', proximoAvisoEm: '2027-01-23' } }, filas: [PRONTA] }, { agora: '2027-01-18T15:00:00Z' });
      await expect(page.getByText('Vence em 5 dias')).toBeVisible();
      await capturar(page, 'pix');
    });

    test('trocar: para o Pix, para outro cartão e a troca feita', async ({ page }) => {
      await abrir(page, { escrita: () => ({ corpo: NO_PIX }) });
      await clicar(page, 'Trocar forma de pagamento');
      await capturar(page, 'trocar');
      await page.getByRole('radio', { name: /^Outro cartão/ }).check();
      await capturar(page, 'trocar-outro-cartao');
      await page.getByRole('radio', { name: /^Pix/ }).check();
      await clicar(page, 'Trocar para o Pix');
      await expect(page.getByText('Forma de pagamento trocada: agora é o Pix.')).toBeVisible();
      await capturar(page, 'troca-concluida');
    });

    test('a troca para o cartão: aguardando, confirmando, expirada e a falha do Asaas', async ({ page }) => {
      const cenario = await abrir(page, { conta: { ...CONTA, assinatura: { ...NO_CARTAO, troca: TROCA } }, troca: TROCA });
      await expect(page.getByText('Aguardando o cartão')).toBeVisible();
      await capturar(page, 'troca-aguardando');
      cenario.conta = CONTA;
      cenario.troca = { ...TROCA, situacao: 'expirada', url: null };
      await expect(page.getByText(/A página do cartão expirou, e nada mudou/)).toBeVisible();
      await capturar(page, 'troca-expirada');
      cenario.escrita = () => recusa('A forma de pagamento NÃO foi trocada: o Asaas não confirmou, e a atual continua valendo.');
      await clicar(page, 'Trocar forma de pagamento');
      await clicar(page, 'Trocar para o Pix');
      await expect(page.getByRole('alert')).toBeVisible();
      await capturar(page, 'troca-falha');
    });

    test('a volta da página do cartão não diz que trocou', async ({ page }) => {
      await abrir(page, { conta: { ...CONTA, assinatura: { ...NO_CARTAO, troca: TROCA } }, troca: TROCA }, { endereco: '/conta?troca=confirmando' });
      await expect(page.getByText('Aguardando a confirmação do cartão')).toBeVisible();
      await expect(page).toHaveURL(/\/conta$/);
      await capturar(page, 'troca-confirmando');
    });

    test('cancelar: a confirmação, a falha e a cancelada', async ({ page }) => {
      const cenario = await abrir(page, { escrita: () => recusa('A assinatura NÃO foi cancelada: o Asaas não confirmou. Tente de novo em alguns minutos.') });
      await clicar(page, 'Cancelar assinatura');
      await capturar(page, 'cancelar');
      await clicar(page, 'Cancelar a assinatura');
      await expect(page.getByRole('alert')).toBeVisible();
      await capturar(page, 'cancelar-falha');
      await clicar(page, 'Manter a assinatura');
      await capturar(page, 'cancelar-falha-no-cartao');
      cenario.escrita = () => ({ corpo: { ...NO_CARTAO, situacao: 'cancelada', proximaCobranca: null, canceladaEm: '2026-12-24T12:30:00Z' } });
      await clicar(page, 'Cancelar assinatura');
      await clicar(page, 'Cancelar a assinatura');
      await expect(page.getByRole('link', { name: 'Assinar de novo' })).toBeVisible();
      await capturar(page, 'cancelada');
    });

    test('atraso com a fatura', async ({ page }) => {
      await abrir(page, { conta: { ...CONTA, assinatura: { ...NO_CARTAO, urlDaFatura: 'https://sandbox.asaas.com/i/demo' } }, filas: [PRONTA] }, { agora: '2027-01-24T15:00:00Z' });
      await expect(page.getByRole('link', { name: 'Pagar a fatura' })).toBeVisible();
      await capturar(page, 'atraso');
    });

    test('conta de teste', async ({ page }) => {
      await abrir(page, { conta: { ...CONTA, empresa: null, individual: false, plano: 'basico', recursos: [], pagoAte: null, proPagoAte: null, assinatura: null, testeAte: '2027-01-02T23:59:59Z' } });
      await expect(page.getByText('9 dias restantes')).toBeVisible();
      await capturar(page, 'teste');
    });

    test('compra avulsa', async ({ page }) => {
      await abrir(page, { conta: { ...CONTA, assinatura: null }, filas: [PRONTA] });
      await capturar(page, 'avulsa');
    });

    test('a fila que falhou', async ({ page }) => {
      await abrir(page, { filas: [{ ...FILA, estado: 'falhou', erro: 'O Azure recusou a criação da conta de armazenamento.' }] });
      await expect(page.getByText('Falhou', { exact: true })).toBeVisible();
      await capturar(page, 'fila-falhou');
    });

    test('Básico: sem a fila', async ({ page }) => {
      await abrir(page, { conta: { ...CONTA, plano: 'basico', recursos: [], proPagoAte: null, assinatura: { ...NO_CARTAO, plano: 'basico', valor: 39 } } });
      await expect(page.getByRole('region', { name: 'Meu contexto' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Fila do controle remoto' })).toHaveCount(0);
      await capturar(page, 'basico');
    });
  });
}
