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
const PEDIDA = { ...FILA, estado: 'pedido', tentativas: 0, atualizadoEm: FILA.criadoEm };
const PRONTA = { ...FILA, estado: 'pronto', prontoEm: '2026-12-24T12:25:00Z' };

interface Cenario {
  conta: typeof CONTA;
  filas: (typeof FILA)[];
  troca: object | null;
  /** A resposta das rotas de escrita, por caminho. */
  escrita?: (caminho: string, corpo: { forma?: string } | null) => { status?: number; corpo: unknown };
}

const RENOVACAO = { situacao: 'aberta', plano: 'pro', periodicidade: 'mensal', valor: 79, acessoAte: '2027-01-23', novoAcessoAte: '2027-02-23', compra: 'd'.repeat(32), vencimento: '2027-01-23' };

/** Um QR "de mentira", desenhado no navegador: a captura não depende de pacote de QR nem de uma cobrança. */
const qrDeMentira = (page: Page) => page.evaluate(() => {
  const tela = document.createElement('canvas');
  tela.width = tela.height = 29 * 8;
  const tinta = tela.getContext('2d')!;
  tinta.fillStyle = '#fff';
  tinta.fillRect(0, 0, tela.width, tela.height);
  tinta.fillStyle = '#000';
  for (let y = 0; y < 29; y++) for (let x = 0; x < 29; x++) if ((x * 7 + y * 13 + x * y) % 5 < 2) tinta.fillRect(x * 8, y * 8, 8, 8);
  for (const [cx, cy] of [[0, 0], [22, 0], [0, 22]]) {
    for (const [margem, cor] of [[0, '#000'], [1, '#fff'], [2, '#000']] as const) {
      tinta.fillStyle = cor;
      tinta.fillRect((cx + margem) * 8, (cy + margem) * 8, (7 - 2 * margem) * 8, (7 - 2 * margem) * 8);
    }
  }
  return tela.toDataURL('image/png').split(',')[1];
});

const recusa = (detail: string) => ({ status: 502, corpo: { detail, codigo: 'gateway-indisponivel' } });

async function abrir(page: Page, mudancas: Partial<Cenario> = {}, { agora = '2026-12-24T12:30:00Z', endereco = '/conta', comCartao = true } = {}) {
  const cenario: Cenario = { conta: CONTA, filas: [FILA], troca: null, ...mudancas };
  await page.clock.setFixedTime(new Date(agora));
  await page.addInitScript((sessao) => sessionStorage.setItem('devkitpage.sessao', JSON.stringify(sessao)), {
    token: 'token-da-ana', expiraEm: new Date(Date.parse(agora) + 4 * 3_600_000).toISOString(), deveTrocarSenha: false, login: cenario.conta.login, ehAdmin: cenario.conta.papel === 'admin', papel: cenario.conta.papel, empresa: cenario.conta.empresa,
    plano: cenario.conta.plano, recursos: cenario.conta.recursos,
  });
  await page.route('**/api/**', async (rota) => {
    const caminho = new URL(rota.request().url()).pathname;
    const json = (corpo: unknown, status = 200) => rota.fulfill({ status, json: corpo });
    if (rota.request().method() !== 'GET') {
      const resposta = cenario.escrita!(caminho, rota.request().postDataJSON() as { forma?: string } | null);
      if (!resposta.status && !caminho.endsWith('/renovar')) cenario.conta = { ...cenario.conta, assinatura: resposta.corpo as Assinatura };
      return json(resposta.corpo, resposta.status);
    }
    switch (caminho) {
      case '/api/conta': return json(cenario.conta);
      case '/api/conta/assinatura/troca': return cenario.troca ? json(cenario.troca) : json({ detail: 'Nunca houve uma troca.', codigo: 'sem-troca' }, 404);
      case `/api/pagamentos/compras/${RENOVACAO.compra}`:
        return json({ codigo: RENOVACAO.compra, situacao: 'pendente', forma: 'pix', plano: 'pro', periodicidade: 'mensal', valor: 79, criadaEm: agora, pagaEm: null, url: null, pix: null, boleto: null });
      case '/api/provisao/permissao': return json({ liberada: true, origem: 'plano', regioes: ['brazilsouth'], regiaoPadrao: 'brazilsouth', maximoDeFilas: 1 });
      case '/api/provisao/recursos': return json(cenario.filas);
      case '/api/planos/precos': return json([{ plano: 'pro', periodicidade: 'mensal', valor: 79, moeda: 'BRL', alteradoEm: '2026-12-18T12:00:00Z' }]);
      default: return json([]);
    }
  });
  await page.goto(endereco);
  if (comCartao) await expect(page.getByRole('region', { name: 'Assinatura' })).toBeVisible();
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

    test('Renovar agora com Pix abre a cobrança da própria assinatura', async ({ page }) => {
      const cenario = await abrir(page, { conta: { ...CONTA, assinatura: { ...NO_PIX, cobrancaEnviadaEm: '2027-01-18T12:00:00Z', proximoAvisoEm: '2027-01-23' } }, filas: [PRONTA] }, { agora: '2027-01-18T15:00:00Z' });
      const pedidos: string[] = [];
      const pix = { qrCodeBase64: await qrDeMentira(page), copiaECola: '00020101021226EXEMPLODEMONSTRACAO5204000053039865802BR6304ABCD', expiraEm: null };
      cenario.escrita = (caminho) => { pedidos.push(caminho); return { corpo: { ...RENOVACAO, pix } }; };
      await page.getByRole('link', { name: 'Renovar agora com Pix' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Renove o seu Pro com Pix' })).toBeVisible();
      await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
      expect(new Set(pedidos)).toEqual(new Set(['/api/conta/assinatura/renovar']));
      await capturar(page, 'renovar');
    });

    test('do Pix para o cartão: o diálogo e, confirmado pelo Asaas, a troca concluída', async ({ page }) => {
      const troca = { ...TROCA, de: 'pix' };
      const cenario = await abrir(page, { conta: { ...CONTA, assinatura: NO_PIX } });
      await clicar(page, 'Trocar forma de pagamento');
      await expect(page.getByText('Você pode voltar ao Pix quando quiser.')).toBeVisible();
      await capturar(page, 'trocar-do-pix');
      await clicar(page, 'Manter o Pix');
      cenario.conta = { ...CONTA, assinatura: { ...NO_PIX, troca } };
      cenario.troca = troca;
      await page.goto('/conta?troca=confirmando');
      await expect(page.getByText('Aguardando a confirmação do cartão')).toBeVisible();
      cenario.conta = CONTA;
      cenario.troca = { ...troca, situacao: 'concluida', url: null, encerradaEm: '2026-12-24T12:31:00Z' };
      await expect(page.getByText(/Forma de pagamento trocada: agora é o cartão/)).toBeVisible();
      await capturar(page, 'troca-concluida-cartao');
    });

    test('usuário de empresa: sem o cartão Assinatura', async ({ page }) => {
      await abrir(page, { conta: { ...CONTA, empresa: 'Empresa Exemplo', individual: false, pagoAte: null, proPagoAte: null, assinatura: null }, filas: [PRONTA] }, { comCartao: false });
      await expect(page.getByRole('region', { name: 'Fila do controle remoto' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Assinatura' })).toHaveCount(0);
      await capturar(page, 'empresa');
    });

    test('usuário de empresa que ainda paga uma assinatura própria: só cancela', async ({ page }) => {
      const propria = { ...NO_CARTAO, acessoAte: null as unknown as string, proximaCobranca: null as unknown as string };
      await abrir(page, { conta: { ...CONTA, empresa: 'Empresa Exemplo', individual: false, pagoAte: null, proPagoAte: null, assinatura: propria }, filas: [PRONTA],
        escrita: () => ({ corpo: { ...propria, situacao: 'cancelada', canceladaEm: '2026-12-24T12:30:00Z' } }) });
      await expect(page.getByRole('button', { name: 'Trocar forma de pagamento' })).toHaveCount(0);
      await capturar(page, 'empresa-assinatura-propria');
      await clicar(page, 'Cancelar assinatura');
      await capturar(page, 'empresa-cancelar');
      await clicar(page, 'Cancelar a assinatura');
      await expect(page.getByText(/^Assinatura cancelada\. Não haverá novas cobranças/)).toBeVisible();
      await expect(page.getByRole('region', { name: 'Assinatura' })).toHaveCount(0);
      await capturar(page, 'empresa-cancelada');
    });

    test('no último dia do período, a troca para o cartão', async ({ page }) => {
      await abrir(page, { conta: { ...CONTA, assinatura: { ...NO_PIX, cobrancaEnviadaEm: '2027-01-18T12:00:00Z', proximoAvisoEm: '2027-01-23' } }, filas: [PRONTA] }, { agora: '2027-01-23T15:00:00Z' });
      await clicar(page, 'Trocar forma de pagamento');
      await expect(page.getByRole('dialog')).toContainText('O período pago termina hoje');
      await capturar(page, 'trocar-ultimo-dia');
    });

    test('admin: sem o cartão Assinatura', async ({ page }) => {
      await abrir(page, { conta: { ...CONTA, login: 'admin', nome: 'Administração', email: 'admin@example.com', papel: 'admin', empresa: null, individual: false, pagoAte: null, proPagoAte: null, assinatura: null }, filas: [PRONTA] }, { comCartao: false });
      await expect(page.getByRole('region', { name: 'Fila do controle remoto' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Assinatura' })).toHaveCount(0);
      await capturar(page, 'admin');
    });

    test('a fila pedida', async ({ page }) => {
      await abrir(page, { filas: [PEDIDA] });
      await expect(page.getByText('Pedida', { exact: true })).toBeVisible();
      await capturar(page, 'fila-pedida');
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
