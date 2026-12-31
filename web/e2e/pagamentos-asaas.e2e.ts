import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * (pagamento-asaas, item 2; assinaturas-e-leads, item 6) O checkout com Pix e cartão, as páginas dos links dos e-mails e o admin Pagamentos no navegador, contra a API FALSA do
 * servidor de testes (e2e/servidor-pagamentos.mjs, o contrato de docs/pagamentos-asaas.md): o QR e o copia-e-cola,
 * a página hospedada do cartão numa aba nova, o polling até a compra concluída, a cobrança vencida gerada de
 * novo, o "Simular pagamento" do admin no sandbox e o checkout simulado de antes. As capturas (1440 e 390 px, preferência
 * clara e escura — o site tem um tema só, o claro) vão para test-results/pagamentos-asaas/.
 */
const PASTA = 'test-results/pagamentos-asaas';

/** A sessão do admin como o login a grava (sessionStorage): a API falsa só reconhece este token. */
const SESSAO_DO_ADMIN = {
  token: 'token-admin-e2e', expiraEm: new Date(Date.now() + 4 * 3_600_000).toISOString(), deveTrocarSenha: false,
  login: 'admin', ehAdmin: true, papel: 'admin', empresa: null,
};

async function controle(page: Page, caminho: string, corpo: unknown = {}) {
  const resposta = await page.request.post(caminho, { data: corpo });
  expect(resposta.ok(), await resposta.text()).toBeTruthy();
  return resposta.json();
}

async function estado(page: Page): Promise<{ compras: { codigo: string; situacao: string; forma: string }[]; escritas: { caminho: string; corpo: Record<string, unknown> | null }[] }> {
  return (await page.request.get('/__asaas/estado')).json();
}

async function capturar(page: Page, nome: string, inteira = false) {
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${PASTA}/${nome}.png`, fullPage: inteira });
}

/** A página do comprador, com o tamanho e a preferência de cor pedidos. */
async function comprador(browser: Browser, largura = 1440, esquema: 'light' | 'dark' = 'light') {
  const contexto = await browser.newContext({ viewport: { width: largura, height: largura === 390 ? 844 : 900 }, colorScheme: esquema });
  await contexto.grantPermissions(['clipboard-read', 'clipboard-write']);
  return { contexto, page: await contexto.newPage() };
}

async function administrador(browser: Browser, largura = 1440, esquema: 'light' | 'dark' = 'light') {
  const contexto = await browser.newContext({ viewport: { width: largura, height: largura === 390 ? 844 : 900 }, colorScheme: esquema });
  await contexto.addInitScript((sessao) => sessionStorage.setItem('devkitpage.sessao', JSON.stringify(sessao)), SESSAO_DO_ADMIN);
  return { contexto, page: await contexto.newPage() };
}

async function preencher(page: Page, forma: 'Pix' | 'Cartão de crédito', email = 'rui@solo.com') {
  await page.goto('/comprar?plano=pro-anual');
  await expect(page.getByRole('option', { name: 'Pro anual · R$ 790,00/ano' })).toBeAttached();
  await expect(page.getByLabel('CPF ou CNPJ', { exact: true })).toBeVisible();
  await page.getByLabel('Nome').fill('Rui Solo');
  await page.getByRole('textbox', { name: 'E-mail' }).fill(email);
  await page.getByLabel('CPF ou CNPJ', { exact: true }).pressSequentially('52998224725');
  await expect(page.getByLabel('CPF ou CNPJ', { exact: true })).toHaveValue('529.982.247-25');
  await page.getByLabel('Telefone (opcional)').pressSequentially('11987654321');
  await expect(page.getByLabel('Telefone (opcional)')).toHaveValue('(11) 98765-4321');
  await page.getByRole('radio', { name: new RegExp(`^${forma}`) }).check();
  // (bugs-v9) No cartão, o endereço de cobrança que o Asaas Checkout exige do cliente.
  if (forma === 'Cartão de crédito') {
    await page.getByLabel('CEP').pressSequentially('01310100');
    await expect(page.getByLabel('CEP')).toHaveValue('01310-100');
    await page.getByLabel('Número').fill('1000');
  }
}

test.beforeEach(async ({ request }) => {
  expect((await request.post('/__asaas/reiniciar')).ok()).toBeTruthy();
});

test('Pix: QR e copia-e-cola; o admin simula o pagamento no sandbox e o polling leva à compra concluída', async ({ browser }) => {
  const { contexto, page } = await comprador(browser);
  await preencher(page, 'Pix');
  await capturar(page, '01-comprar-formulario-asaas-1440-claro');
  await page.getByRole('button', { name: 'Ir para o pagamento' }).click();

  await expect(page.getByRole('heading', { name: 'Pague com Pix' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  await expect(page.getByText(/O QR Code expira em \d{2}\/\d{2}\/\d{4} às 23:59\./)).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Aguardando o pagamento');
  await page.getByRole('button', { name: 'Copiar o código Pix' }).click();
  await expect(page.getByText('Copiado', { exact: true })).toBeVisible();
  const copiado = await page.evaluate(() => navigator.clipboard.readText());
  expect(copiado).toMatch(/^00020101/);
  await capturar(page, '02-comprar-pix-1440-claro');

  // O corpo do checkout: os dados de cobrança e a forma; nunca o preço.
  const { compras, escritas } = await estado(page);
  expect(escritas[0].corpo).toEqual({
    email: 'rui@solo.com', nome: 'Rui Solo', plano: 'pro', periodicidade: 'anual', documento: '529.982.247-25', telefone: '(11) 98765-4321', forma: 'pix', origem: {},
  });

  // O admin, no sandbox: a compra pendente com o "Simular pagamento".
  const adm = await administrador(browser);
  await adm.page.goto('/pagamentos');
  await expect(adm.page.getByRole('heading', { level: 1, name: 'Pagamentos' })).toBeVisible();
  await expect(adm.page.getByText('https://api-sandbox.asaas.com/v3')).toBeVisible();
  await expect(adm.page.getByRole('list', { name: 'Chaves Pix da conta' })).toBeVisible();
  const linha = adm.page.getByRole('row', { name: /rui@solo\.com/ });
  await expect(linha).toContainText('Aguardando o pagamento');
  await capturar(adm.page, '10-admin-pagamentos-sandbox-1440-claro', true);
  await linha.getByRole('button', { name: 'Simular pagamento da compra de rui@solo.com' }).click();
  await expect(adm.page.getByRole('status')).toContainText('Pagamento simulado no sandbox');
  // O efeito chega pelo webhook, depois da resposta da simulação: o Atualizar o traz.
  await expect(async () => {
    await adm.page.getByRole('button', { name: 'Atualizar' }).click();
    await expect(linha).toContainText('Paga', { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await capturar(adm.page, '11-admin-pagamentos-simulado-o-pagamento-1440-claro', true);

  // O comprador: o polling vê a compra paga e leva à compra concluída.
  await expect(page.getByRole('heading', { name: 'O seu Pro está ativo' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('status')).toHaveText('Pagamento confirmado.');
  expect(page.url()).toContain(`/compra-concluida?compra=${compras[0].codigo}`);
  await capturar(page, '03-compra-concluida-paga-1440-claro');
  expect((await estado(page)).compras.find((c) => c.codigo === compras[0].codigo)?.situacao).toBe('paga');
  await adm.contexto.close();
  await contexto.close();
});

test('vencida: a mensagem e a cobrança nova com os mesmos dados', async ({ browser }) => {
  const { contexto, page } = await comprador(browser);
  await preencher(page, 'Pix');
  await page.getByRole('button', { name: 'Ir para o pagamento' }).click();
  await expect(page.getByRole('button', { name: 'Copiar o código Pix' })).toBeVisible();

  const [primeira] = (await estado(page)).compras;
  await controle(page, '/__asaas/situacao', { codigo: primeira.codigo, situacao: 'vencida' });
  await expect(page.getByRole('alert')).toContainText('A cobrança venceu sem pagamento.', { timeout: 15_000 });
  await capturar(page, '05-comprar-pix-vencido-1440-claro');
  await page.getByRole('button', { name: 'Gerar nova cobrança' }).click();
  await expect(page.getByRole('button', { name: 'Copiar o código Pix' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Aguardando o pagamento');
  const depois = await estado(page);
  expect(depois.compras).toHaveLength(2);
  expect(depois.compras[0].codigo).not.toBe(primeira.codigo);
  expect(depois.escritas.filter((e) => e.caminho === '/api/pagamentos/checkout').map((e) => e.corpo)).toEqual([depois.escritas[0].corpo, depois.escritas[0].corpo]);
  await contexto.close();
});

test('cartão: a página hospedada (falsa) do Asaas numa aba nova; paga lá, esta vai à compra concluída', async ({ browser }) => {
  const { contexto, page } = await comprador(browser);
  await preencher(page, 'Cartão de crédito');
  const [aba] = await Promise.all([contexto.waitForEvent('page'), page.getByRole('button', { name: 'Ir para o pagamento' }).click()]);

  await expect(page.getByRole('heading', { name: 'Pague com cartão' })).toBeVisible();
  await expect(page.getByText(/Abrimos a página segura do Asaas numa aba nova/)).toBeVisible();
  // NEGATIVO: o site não tem campo de cartão — ele está só na página do Asaas.
  await expect(page.getByLabel(/número do cartão/i)).toHaveCount(0);
  await capturar(page, '06-comprar-cartao-1440-claro');
  await aba.waitForLoadState();
  expect(aba.url()).toMatch(/\/__asaas\/fatura\/[0-9a-f]{32}$/);
  expect(await aba.evaluate(() => window.opener)).toBeNull();
  await aba.getByRole('button', { name: 'Pagar com cartão' }).click();
  await expect(aba.getByRole('heading', { name: 'Pagamento aprovado' })).toBeVisible();

  await expect(page.getByRole('heading', { name: 'O seu Pro está ativo' })).toBeVisible({ timeout: 20_000 });
  const { escritas } = await estado(page);
  // NEGATIVO: nenhum dado de cartão foi à API do dev.kit — só o endereço de cobrança (bugs-v9).
  expect(Object.keys(escritas[0].corpo ?? {}).sort()).toEqual(['cep', 'documento', 'email', 'forma', 'nome', 'numeroDoEndereco', 'origem', 'periodicidade', 'plano', 'telefone']);
  expect(escritas[0].corpo).toMatchObject({ cep: '01310-100', numeroDoEndereco: '1000' });
  await contexto.close();
});

test('NEGATIVO: CPF com dígito errado não chega à API; sem gateway, o checkout simulado de antes continua', async ({ browser }) => {
  const { contexto, page } = await comprador(browser);
  await page.goto('/comprar');
  await expect(page.getByLabel('CPF ou CNPJ', { exact: true })).toBeVisible();
  await page.getByLabel('Nome').fill('Rui Solo');
  await page.getByRole('textbox', { name: 'E-mail' }).fill('rui@solo.com');
  await page.getByLabel('CPF ou CNPJ', { exact: true }).pressSequentially('52998224724');
  await page.getByRole('button', { name: 'Ir para o pagamento' }).click();
  await expect(page.getByRole('alert')).toHaveText('O CPF ou o CNPJ não confere: revise os dígitos.');
  await capturar(page, '07-comprar-cpf-invalido-1440-claro');
  expect((await estado(page)).escritas).toEqual([]);

  await controle(page, '/__asaas/modo', { modo: 'simulado' });
  await page.goto('/comprar');
  await expect(page.getByText('Ambiente de demonstração: o pagamento é simulado e nada é cobrado.')).toBeVisible();
  await expect(page.getByLabel('CPF ou CNPJ (opcional)')).toBeVisible();
  await page.getByRole('textbox', { name: 'E-mail' }).fill('rui@solo.com');
  await capturar(page, '08-comprar-simulado-1440-claro');
  await page.getByRole('button', { name: 'Ir para o pagamento' }).click();
  await expect(page.getByRole('heading', { name: 'Compra concluída' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Checkout simulado: nenhum pagamento foi cobrado.');
  const { escritas } = await estado(page);
  expect(escritas[0].corpo).toEqual({ email: 'rui@solo.com', nome: '', plano: 'basico', periodicidade: 'mensal', origem: {} });

  // O admin no simulado: o ambiente sem a chave, as chaves Pix sem consulta e nenhuma simulação.
  const adm = await administrador(browser);
  await adm.page.goto('/pagamentos');
  await expect(adm.page.getByText('Configure a chave de API do Asaas para listar e criar as chaves Pix.')).toBeVisible();
  await expect(adm.page.getByRole('button', { name: 'Criar chave aleatória' })).toBeDisabled();
  await capturar(adm.page, '12-admin-pagamentos-simulado-1440-claro', true);
  await adm.contexto.close();
  await contexto.close();
});

test('admin: cria a chave Pix aleatória; em produção, sem simulação', async ({ browser }) => {
  const { contexto, page } = await comprador(browser);
  await preencher(page, 'Pix', 'ana@solo.com');
  await page.getByRole('button', { name: 'Ir para o pagamento' }).click();
  await expect(page.getByRole('heading', { name: 'Pague com Pix' })).toBeVisible();
  await contexto.close();

  const adm = await administrador(browser);
  await adm.page.goto('/pagamentos');
  const lista = adm.page.getByRole('list', { name: 'Chaves Pix da conta' });
  await expect(lista.getByRole('listitem')).toHaveCount(1);
  await adm.page.getByRole('button', { name: 'Criar chave aleatória' }).click();
  await expect(adm.page.getByRole('status')).toContainText('Chave Pix aleatória criada (Aguardando ativação).');
  await expect(lista.getByRole('listitem')).toHaveCount(2);
  await capturar(adm.page, '13-admin-chave-pix-criada-1440-claro', true);
  // NEGATIVO: a chave de API e o token não aparecem (só "configurada"/"configurado").
  await expect(adm.page.getByText(/\$aact_/)).toHaveCount(0);

  await controle(adm.page, '/__asaas/modo', { modo: 'producao' });
  await adm.page.reload();
  await expect(adm.page.getByText('https://api.asaas.com/v3')).toBeVisible();
  await expect(adm.page.getByText('Em produção o pagamento é real: não há simulação.')).toBeVisible();
  await expect(adm.page.getByRole('row', { name: /ana@solo\.com/ })).toBeVisible();
  await expect(adm.page.getByRole('button', { name: /Simular pagamento/ })).toHaveCount(0);
  await capturar(adm.page, '14-admin-pagamentos-producao-1440-claro', true);
  await adm.contexto.close();
});

test('(item 3) 1440 px com os dados do sandbox real: a tabela das compras cabe no cartão e o "Simular pagamento" fica à vista', async ({ browser }) => {
  // A validação no sandbox (item 3) mostrou: ids pay_0_ de 20 caracteres (o formato do servidor falso agora) e e-mails longos,
  // com uma compra pendente, levavam a tabela além do cartão — o botão cortado e o valor quebrado em "R$ / 990,00".
  for (const [forma, email] of [['Pix', 'comprador.site.sandbox.mxunp18g@example.com'], ['Cartão de crédito', 'outro.comprador.do.site.mxunrxnw@example.com']] as const) {
    const { contexto, page } = await comprador(browser);
    await preencher(page, forma, email);
    await page.getByRole('button', { name: 'Ir para o pagamento' }).click();
    await expect(page.getByRole('status')).toContainText('Aguardando o pagamento');
    await contexto.close();
  }

  const adm = await administrador(browser);
  await adm.page.goto('/pagamentos');
  const botao = adm.page.getByRole('button', { name: 'Simular pagamento da compra de comprador.site.sandbox.mxunp18g@example.com' });
  await expect(botao).toBeVisible();
  const medida = await adm.page.evaluate(() => {
    const rolavel = document.querySelector('.tabela-rolavel-simples')!;
    const cartao = rolavel.closest('.cartao')!.getBoundingClientRect();
    const botoes = [...document.querySelectorAll('.tabela-das-compras .botao-pequeno')].map((b) => b.getBoundingClientRect());
    // As linhas do TEXTO do plano e do valor (a altura da célula é a da linha da tabela): uma só, sem "R$ / 790,00".
    const linhasDoTexto = (celula: Element) => {
      const faixa = document.createRange();
      faixa.selectNodeContents(celula);
      return new Set([...faixa.getClientRects()].map((r) => Math.round(r.top))).size;
    };
    const semQuebra = [...document.querySelectorAll('.tabela-das-compras td.pagamentos-sem-quebra')];
    return { sobra: rolavel.scrollWidth - rolavel.clientWidth, botoesNoCartao: botoes.every((b) => b.left >= cartao.left && b.right <= cartao.right), botoes: botoes.length,
      celulasSemQuebra: semQuebra.length, todasEmUmaLinha: semQuebra.every((c) => linhasDoTexto(c) === 1) };
  });
  expect(medida).toEqual({ sobra: 0, botoesNoCartao: true, botoes: 2, celulasSemQuebra: 4, todasEmUmaLinha: true });
  await expect(adm.page.getByRole('row', { name: /comprador\.site\.sandbox/ })).toContainText('R$ 790,00');
  await capturar(adm.page, '16-admin-pagamentos-ids-reais-1440-claro', true);
  await adm.contexto.close();
});

test('390 px e preferência escura: o checkout e o admin cabem na largura, no tema claro do site', async ({ browser }) => {
  for (const esquema of ['light', 'dark'] as const) {
    const sufixo = esquema === 'light' ? 'claro' : 'escuro';
    const { contexto, page } = await comprador(browser, 390, esquema);
    await preencher(page, 'Pix');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await capturar(page, `20-comprar-formulario-390-${sufixo}`, true);
    await page.getByRole('button', { name: 'Ir para o pagamento' }).click();
    await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await capturar(page, `21-comprar-pix-390-${sufixo}`, true);
    await contexto.close();

    const adm = await administrador(browser, 390, esquema);
    await adm.page.goto('/pagamentos');
    await expect(adm.page.getByRole('row', { name: /rui@solo\.com/ }).first()).toBeVisible();
    expect(await adm.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await capturar(adm.page, `23-admin-pagamentos-390-${sufixo}`, true);
    await adm.contexto.close();

    if (esquema === 'light') {
      const largo = await comprador(browser, 1440, 'dark');
      await preencher(largo.page, 'Cartão de crédito');
      await capturar(largo.page, '09-comprar-formulario-1440-escuro');
      await largo.contexto.close();
      const admEscuro = await administrador(browser, 1440, 'dark');
      await admEscuro.page.goto('/pagamentos');
      await expect(admEscuro.page.getByRole('row', { name: /rui@solo\.com/ }).first()).toBeVisible();
      await capturar(admEscuro.page, '15-admin-pagamentos-sandbox-1440-escuro', true);
      await admEscuro.contexto.close();
    }
  }
});

/** A conta de teste logada: sem empresa e fora do Pro. */
const SESSAO_DE_TESTE = { ...SESSAO_DO_ADMIN, token: 'token-teste-e2e', login: 'bia@example.com', ehAdmin: false, papel: 'dev', plano: 'basico', recursos: [] };

const LARGURAS = [1440, 390] as const;

/** Uma tela dos links e da compra no tamanho dado: abre, espera o título, confere que cabe na largura e captura. */
async function tela(browser: Browser, largura: number, rota: string, titulo: string, nome: string) {
  const { contexto, page } = await comprador(browser, largura);
  await page.goto(rota);
  await expect(page.getByRole('heading', { level: 1, name: titulo })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(largura);
  await capturar(page, `${nome}-${largura}-claro`, true);
  return { contexto, page };
}

for (const largura of LARGURAS) {
  test(`(assinaturas-e-leads, item 6) ${largura} px: o resumo da compra muda com a forma, sem boleto`, async ({ browser }) => {
    const { contexto, page } = await comprador(browser, largura);
    await page.goto('/comprar?plano=pro-mensal&utm_source=linkedin&utm_campaign=lancamento');
    await expect(page.getByRole('option', { name: 'Pro mensal · R$ 79,00/mês' })).toBeAttached();
    await expect(page.getByLabel('CPF ou CNPJ', { exact: true })).toBeVisible();
    await page.getByLabel('Nome').fill('Ana Souza');
    await page.getByRole('textbox', { name: 'E-mail' }).fill('ana.souza@example.com');
    const resumo = page.locator('#resumo-da-compra');
    await expect(resumo).toHaveText(/^R\$ 79,00 hoje, com acesso até \d{2}\/\d{2}\/\d{4}\. Cinco dias antes, enviamos o Pix do próximo mês por e-mail\. Nada é debitado sozinho\.$/);
    await expect(page.locator('body')).not.toContainText(/boleto/i);
    await capturar(page, `30-comprar-pix-${largura}-claro`, true);
    await page.getByRole('radio', { name: /^Cartão de crédito/ }).check();
    await expect(resumo).toHaveText(/^R\$ 79,00 hoje no cartão, com acesso até \d{2}\/\d{2}\/\d{4}\. A renovação é automática no mesmo cartão; cancele quando quiser\.$/);
    await expect(page.getByLabel('CEP')).toBeVisible();
    await expect(page.getByLabel('Número')).toBeVisible();
    await capturar(page, `31-comprar-cartao-${largura}-claro`, true);
    await page.getByLabel('CPF ou CNPJ', { exact: true }).fill('52998224725');
    await page.getByRole('radio', { name: /^Pix/ }).check();
    await page.getByRole('button', { name: 'Ir para o pagamento' }).click();
    await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
    expect((await estado(page)).escritas[0].corpo).toMatchObject({ origem: { utmSource: 'linkedin', utmCampaign: 'lancamento' } });
    await contexto.close();
  });

  test(`(assinaturas-e-leads, item 6) ${largura} px: o link do download em cada estado`, async ({ browser }) => {
    const { contexto, page } = await tela(browser, largura, '/baixar?token=baixar', 'O seu download está pronto', '40-baixar-pronto');
    expect((await estado(page)).escritas.map((e) => e.caminho)).toEqual(['/api/versoes/link/abrir']);
    const arquivo = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Baixar o dev.kit' }).click();
    expect((await arquivo).suggestedFilename()).toBe('devkit-5.zip');
    await expect(page.getByRole('status')).toHaveText('Download concluído: devkit-5.zip.');
    await capturar(page, `43-baixar-concluido-${largura}-claro`, true);
    await contexto.close();

    for (const [token, titulo] of [['vencido', 'Este link venceu'], ['esgotado', 'Este link já foi usado'], ['xyz', 'Este link não é válido']] as const) {
      const recusado = await tela(browser, largura, `/baixar?token=${token}`, titulo, `41-baixar-${token === 'xyz' ? 'invalido' : token}`);
      if (token === 'vencido') {
        await recusado.page.getByRole('button', { name: 'Enviar outro link' }).click();
        await expect(recusado.page.getByRole('status')).toContainText('outro chega em instantes ao mesmo e-mail');
        await capturar(recusado.page, `42-baixar-outro-link-pedido-${largura}-claro`, true);
      }
      await recusado.contexto.close();
    }
  });

  test(`(assinaturas-e-leads, item 6) ${largura} px: o painel da cobrança na compra — Pix, vencida e cartão`, async ({ browser }) => {
    const { contexto, page } = await comprador(browser, largura);
    const painel = async (nome: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(largura);
      await capturar(page, `${nome}-${largura}-claro`, true);
    };
    await preencher(page, 'Pix');
    await page.getByRole('button', { name: 'Ir para o pagamento' }).click();
    await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Aguardando o pagamento');
    await painel('32-comprar-pix-aguardando');
    await controle(page, '/__asaas/situacao', { codigo: (await estado(page)).compras[0].codigo, situacao: 'vencida' });
    await expect(page.getByRole('alert')).toContainText('A cobrança venceu sem pagamento.', { timeout: 15_000 });
    await painel('33-comprar-vencida');
    await preencher(page, 'Cartão de crédito');
    await Promise.all([contexto.waitForEvent('page'), page.getByRole('button', { name: 'Ir para o pagamento' }).click()]);
    await expect(page.getByRole('heading', { name: 'Pague com cartão' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Aguardando o pagamento');
    await painel('34-comprar-cartao-aguardando');
    await contexto.close();
  });

  test(`(assinaturas-e-leads, item 6) ${largura} px: o cadastro do teste diz para onde o link vai, sem afirmar o envio`, async ({ browser }) => {
    const { contexto, page } = await comprador(browser, largura);
    await page.goto('/?baixar=cadastro');
    await page.getByRole('dialog', { name: 'Baixar o dev.kit' }).getByLabel('Nome').fill('Ana Souza');
    await page.getByRole('dialog').getByLabel('E-mail').fill('ana.souza@example.com');
    await page.getByRole('dialog').getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Enviar o link de download' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Confira o seu e-mail' });
    await expect(dialogo.getByRole('status')).toContainText('O link de download vai para ana.souza@example.com');
    await expect(dialogo).not.toContainText(/enviamos/i);
    await capturar(page, `52-cadastro-confira-o-email-${largura}-claro`);
    await contexto.close();
  });

  test(`(assinaturas-e-leads, item 6) ${largura} px: a conta de teste logada só recebe o link por e-mail`, async ({ browser }) => {
    for (const saiu of [true, false]) {
      const { contexto, page } = await comprador(browser, largura);
      await contexto.addInitScript((sessao) => sessionStorage.setItem('devkitpage.sessao', JSON.stringify(sessao)), SESSAO_DE_TESTE);
      await controle(page, '/__asaas/email', { saiu });
      await page.goto('/');
      const botao = page.locator('#inicio').getByRole('button', { name: /^Enviar o link para o meu e-mail/ });
      await expect(botao).toBeEnabled();
      await expect(page.getByRole('button', { name: /^Testar grátis/ })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(largura);
      if (saiu) await capturar(page, `50-conta-de-teste-landing-${largura}-claro`);
      await botao.click();
      const dialogo = page.getByRole('dialog', { name: saiu ? 'Enviamos o link' : 'O e-mail ainda não saiu' });
      await expect(dialogo.getByRole('button', { name: /^Reenviar em/ })).toBeDisabled();
      await capturar(page, `51-conta-de-teste-${saiu ? 'enviado' : 'nao-saiu'}-${largura}-claro`);
      // O teclado no navegador de verdade: o foco não sai do diálogo, e o Esc o devolve ao botão.
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Tab');
        expect(await dialogo.evaluate((d) => d.contains(document.activeElement))).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(botao).toBeFocused();
      await contexto.close();
    }
  });

  test(`(assinaturas-e-leads, item 6) ${largura} px: a renovação pelo Pix em cada estado`, async ({ browser }) => {
    const { contexto, page } = await tela(browser, largura, '/renovar?token=renovar', 'Renove o seu Pro com Pix', '60-renovar-aguardando');
    await expect(page.getByText('Pro mensal · R$ 79,00. O acesso passa de 23/01/2027 para 23/02/2027.')).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/@|Ana/);
    const [primeira] = (await estado(page)).compras;
    await controle(page, '/__asaas/situacao', { codigo: primeira.codigo, situacao: 'vencida' });
    await expect(page.getByRole('alert')).toContainText('Esta cobrança não vale mais.', { timeout: 15_000 });
    await capturar(page, `61-renovar-vencida-${largura}-claro`, true);
    await page.getByRole('button', { name: 'Gerar outra cobrança' }).click();
    await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
    const [segunda] = (await estado(page)).compras;
    expect(segunda.codigo).not.toBe(primeira.codigo);
    await controle(page, '/__asaas/situacao', { codigo: segunda.codigo, situacao: 'paga' });
    await expect(page.getByRole('heading', { level: 1, name: 'O seu Pro está renovado' })).toBeVisible({ timeout: 15_000 });
    await capturar(page, `62-renovar-paga-${largura}-claro`, true);
    await contexto.close();

    for (const [token, titulo] of [['xyz', 'Este link não é válido'], ['vencido', 'Este link venceu'], ['cancelado', 'Este link não vale mais']] as const)
      await (await tela(browser, largura, `/renovar?token=${token}`, titulo, `63-renovar-link-${token === 'xyz' ? 'invalido' : token}`)).contexto.close();
  });

  test(`(assinaturas-e-leads, item 6) ${largura} px: a compra concluída em cada situação`, async ({ browser }) => {
    const { contexto, page } = await tela(browser, largura, `/compra-concluida?compra=${'a'.repeat(32)}`, 'O seu Pro está ativo', '70-compra-ativa-email-tentando');
    await expect(page.getByText('Pro mensal, com acesso até 23/01/2027. Cinco dias antes, enviamos o Pix da renovação por e-mail.')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'O e-mail ainda não saiu' })).toBeVisible();
    await page.getByRole('button', { name: 'Reenviar o e-mail' }).click();
    await expect(page.getByText(/^Pedido recebido\./)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Reenviar em/ })).toBeDisabled();
    await expect(page.locator('main')).not.toContainText('@');
    await capturar(page, `71-compra-reenvio-${largura}-claro`, true);
    await contexto.close();

    for (const [letra, titulo, nome] of [['b', 'Estamos conferindo o pagamento', '72-compra-aguardando'], ['c', 'A compra não foi paga', '73-compra-vencida'],
      ['d', 'O seu Pro está ativo', '74-compra-ativa-cartao-email-enviado'],
      ['e', 'O seu Pro está ativo', '76-compra-ativa-email-falhou'], ['0', 'Recebemos o seu pagamento', '77-compra-sem-ativacao'], ['f', 'Não encontramos esta compra', '75-compra-desconhecida']] as const)
      await (await tela(browser, largura, `/compra-concluida?compra=${letra.repeat(32)}`, titulo, nome)).contexto.close();
  });
}
