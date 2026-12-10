import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import type { CelulaMatrix, DocumentoMatrix, RegistroMatrix, RevisaoMatrix, ResultadoMatrix } from '../src/api/matrix';
import { prepararMatrix } from './matrix-cenario';
import { API } from './ambiente';

/** (projeto matrix-obrigacoes, item 3) O Board no contrato matrix-v2: a célula com várias obrigações, os rótulos pela ação, o aceite do desenvolvedor pelo diálogo e a obsolescência só da obrigação editada. */
const OBRIGACOES = { 'X-DevKit-Matrix-Obrigacoes': '1' };
const shas = { 'demo/aplicacao': 'a'.repeat(40) };
const revisaoDaEntrega = JSON.stringify({ Conferencia: { Ok: true }, Repositorios: [{ Name: 'demo/aplicacao', Delivery: { Head: shas['demo/aplicacao'] } }] });
const evento = 'gatilho:201';
const idDoEvento = (task: string) => 'e-' + createHash('sha256').update(task + '\n' + evento + '\nmatrix').digest('hex').toUpperCase().slice(0, 48);

/** A célula na forma v2, como a API guarda: a obrigação original vira a ".1" com os campos do v1 byte a byte. */
function comoV2(c: CelulaMatrix, extras: { texto: string; criterio: string; evidenciaEsperada: string }[] = []): CelulaMatrix {
  const { criterio: _c, evidenciaEsperada: _e, ...resto } = c;
  return { ...resto, obrigacoes: [{ id: `${c.id}.1`, texto: c.justificativa, origem: c.origem, criterio: c.criterio ?? '', evidenciaEsperada: c.evidenciaEsperada ?? '' },
    ...extras.map((o, i) => ({ id: `${c.id}.${i + 2}`, origem: `acrescentada em ${new Date().toISOString().slice(0, 10)}`, ...o }))] };
}
async function gravar(request: APIRequestContext, headers: Record<string, string>, documento: DocumentoMatrix, versaoEsperada: number): Promise<ResultadoMatrix> {
  const r = await request.put(`${API}/api/matrix/${documento.aplicacao}/${documento.tipo}/${documento.id}?aplicar=true`, { headers, data: { versaoEsperada, documento } });
  expect(r.ok(), await r.text()).toBeTruthy(); return r.json();
}
async function historico(request: APIRequestContext, headers: Record<string, string>, tipo: string): Promise<RevisaoMatrix[]> {
  const r = await request.get(`${API}/api/matrix/demo/${tipo}/matrix`, { headers });
  expect(r.ok(), await r.text()).toBeTruthy(); return r.json();
}
function resultado(obrigacao: string, resultadoDoRegistro: RegistroMatrix['resultado'], revisao: number): DocumentoMatrix {
  return { contrato: 2, aplicacao: 'demo', tipo: 'registro', id: 'matrix', projeto: 'matrix', registro: {
    celula: 'imp-008', obrigacao, revisaoDaDefinicao: revisao, responsavel: 'item-4', tipo: 'avaliacao', resultado: resultadoDoRegistro,
    justificativa: 'Pedido e recorte do evento conferidos; cenário de demonstração fictício.', evidencias: [`log-${obrigacao}.txt`], shas,
    evento, avaliador: 7, sessaoAvaliada: 'matrix-item-4', revisaoEfetiva: revisao, revisaoDoContexto: revisao, revisaoDaEntrega,
  } };
}

async function abrirCelula(page: Page, largura: number) {
  if (largura === 390) await page.getByRole('combobox', { name: 'Componente', exact: true }).selectOption('componente-1');
  await page.getByRole('button', { name: 'Avaliação × Page · imp-008' }).filter({ visible: true }).click();
  if (largura === 390) await page.getByRole('button', { name: 'Abrir editor completo →' }).click();
  return page.getByRole('dialog').last();
}
const celulaNaGrade = (page: Page, nome: string) => page.getByRole('button', { name: nome }).filter({ visible: true });
const titulo = (cartao: Locator) => cartao.locator('strong').first();
/** Abre a divulgação do cartão só se estiver fechada: clicar de novo a fecharia. */
async function divulgar(cartao: Locator, nome: string) {
  const botao = cartao.getByRole('button', { name: nome });
  if (await botao.getAttribute('aria-expanded') !== 'true') await botao.click();
  await expect(botao).toHaveAttribute('aria-expanded', 'true');
}

test('Matrix v2: obrigação por linha, rótulos pela ação, aceite do desenvolvedor no diálogo e obsolescência só da obrigação editada', async ({ page, request }) => {
  const c = await prepararMatrix(request);
  // As leituras do cenário pedem o contrato 2 à API, como o Board pede; sem o cabeçalho, a API devolve a projeção v1.
  const leitura = { ...c.headers, ...OBRIGACOES };
  await page.addInitScript(s => sessionStorage.setItem('devkitpage.sessao', JSON.stringify(s)), c.sessao);
  const capturas = fileURLToPath(new URL('../../../apoio-capturas-matrix-obrigacoes/', import.meta.url));
  mkdirSync(capturas, { recursive: true });

  // O documento v1 continua abrindo: uma obrigação por célula, os registros antigos valem para a ".1" e o rótulo é pela ação.
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto('/projetos?slug=matrix&visao=impactos&vista=grade');
  await expect(celulaNaGrade(page, 'Avaliação × Page · imp-008')).toContainText('Falta avaliar');
  await expect(celulaNaGrade(page, 'Avaliação × Page · imp-008')).not.toContainText('Falta de');
  const v1 = await abrirCelula(page, 1440);
  await expect(v1.getByRole('textbox', { name: 'Obrigação neste projeto' })).toHaveValue('Avaliação e evidências');
  await v1.getByRole('button', { name: 'Avaliação 1' }).click();
  await expect(v1.getByRole('heading', { name: 'Obrigações desta célula · falta 1 de 1' })).toBeVisible();
  await expect(v1.getByRole('article', { name: 'Obrigação imp-008.1' })).toContainText('Falta avaliar');
  await page.keyboard.press('Escape');

  // A passagem para o contrato 2 pela rota comum: a ".1" fica byte a byte e a célula ganha mais duas obrigações; nada derruba resultado.
  const atual = (await historico(request, leitura, 'matriz')).at(-1)!.documento;
  const celula = atual.matriz!.celulas.find(x => x.id === 'imp-008')!;
  const v2: DocumentoMatrix = { ...atual, contrato: 2, matriz: { ...atual.matriz!, celulas: atual.matriz!.celulas.map(x => x.id === 'imp-008' ? comoV2(celula, [
    { texto: 'Vincular a avaliação ao evento do host', criterio: 'Recibo conferido antes da leitura', evidenciaEsperada: 'Log do evento' },
    { texto: 'Conferir o resultado com usuário real', criterio: 'Rodar o cenário com usuário real', evidenciaEsperada: 'Registro da sessão' },
  ]) : comoV2(x)) } };
  const passagem = await gravar(request, { ...c.headers, ...OBRIGACOES }, v2, (await historico(request, leitura, 'matriz')).at(-1)!.versao);
  expect(passagem.mudancas.celulas).toEqual(['imp-008']);
  const revisao = passagem.revisao.versao;
  const guardada = (await historico(request, leitura, 'matriz')).at(-1)!.documento;
  expect(guardada.contrato).toBe(2);
  expect(guardada.matriz!.celulas.every(x => x.obrigacoes?.[0]?.id === `${x.id}.1`)).toBeTruthy();

  // Resultados por obrigação, vinculados a um recibo do host na revisão atual.
  await gravar(request, { ...c.headers, ...OBRIGACOES }, { contrato: 1, aplicacao: 'demo', tipo: 'evento', id: idDoEvento(c.task), projeto: 'matrix', evento: {
    evento, matriz: 'matrix', maquina: c.maquina, sessaoAvaliada: c.task, avaliador: 7, revisao, revisaoEfetiva: revisao, revisaoDoContexto: revisao,
    responsaveis: ['item-4'], celulas: guardada.matriz!.celulas.filter(x => x.responsaveis.some(r => r.id === 'item-4')).map(x => x.id), shas, revisaoDaEntrega } }, 0);
  let versaoRegistro = (await historico(request, leitura, 'registro')).length;
  for (const [obrigacao, resultadoDoRegistro] of [['imp-008.1', 'atendido'], ['imp-008.2', 'parcial'], ['imp-008.3', 'nao-atendido']] as const)
    await gravar(request, { ...c.headers, ...OBRIGACOES }, resultado(obrigacao, resultadoDoRegistro, revisao), versaoRegistro++);

  // No tema claro cada largura aceita uma obrigação (a ".2" em 1440, a ".3" em 390); no escuro só confere o estado final.
  for (const colorScheme of ['light', 'dark'] as const) for (const width of [1440, 390]) {
    const aceitar = colorScheme === 'light' ? (width === 1440 ? 2 : 3) : 0;
    const pendentes = colorScheme === 'light' ? (width === 1440 ? 2 : 1) : 0;
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width, height: width === 390 ? 980 : 1100 });
    await page.goto('/projetos?slug=matrix&visao=impactos&vista=grade');
    if (width === 390) await page.getByRole('combobox', { name: 'Componente', exact: true }).selectOption('componente-1');
    const celulaDaTask = celulaNaGrade(page, 'Avaliação × Page · imp-008');
    await expect(celulaDaTask).toContainText(pendentes ? `Falta ${pendentes} de 3` : 'Aceito por você');
    await expect(celulaDaTask).toContainText('Vincular a avaliação ao evento do host');
    await expect(celulaDaTask).toHaveClass(/mx-sua/);
    // As células de outras tasks ficam esmaecidas e o comando as oculta; as da task, com a barra azul, ficam.
    const deOutraTask = celulaNaGrade(page, 'Avaliação × API · imp-1-2');
    await expect(deOutraTask).toHaveClass(/mx-esmaecida/);
    await expect(deOutraTask).toContainText('Falta avaliar');
    await page.getByRole('button', { name: 'Ocultar esmaecidas' }).click();
    await expect(page.getByRole('button', { name: 'Avaliação × API · imp-1-2' })).toHaveCount(0);
    await expect(celulaNaGrade(page, 'Avaliação × Page · imp-008')).toBeVisible();
    await page.getByRole('button', { name: 'Mostrar esmaecidas' }).click();
    await expect(celulaNaGrade(page, 'Avaliação × API · imp-1-2')).toBeVisible();
    if (width === 1440) await page.screenshot({ path: resolve(capturas, `page-impactos-grade-${width}-${colorScheme}.png`), fullPage: true });

    const dialogo = await abrirCelula(page, width);
    await dialogo.getByRole('button', { name: pendentes ? `Avaliação ${pendentes}` : 'Avaliação', exact: true }).click();
    await expect(dialogo.getByRole('heading', { name: `Obrigações desta célula · ${pendentes ? `falta ${pendentes} de 3` : 'nenhuma pendente'}` })).toBeVisible();
    const [conferido, segunda, terceira] = [1, 2, 3].map(n => dialogo.getByRole('article', { name: `Obrigação imp-008.${n}` }));
    await expect(titulo(conferido)).toHaveText('✓ Conferido · Avaliação e evidências');
    await expect(conferido).toContainText(`revisão ${revisao}`);
    await divulgar(conferido, 'Ver evidências');
    await expect(conferido.getByText('Atendido · Vigente')).toBeVisible();
    await expect(conferido.getByText(new RegExp(`Evento ${evento} · avaliador 7 · task ${c.task} · revisão efetiva ${revisao}`))).toBeVisible();
    // A navegação pela anterior e pela próxima entre as células.
    const navegacao = dialogo.getByRole('navigation', { name: 'Células da task' });
    await expect(navegacao.getByText('7 de 19 células')).toBeVisible();
    await expect(navegacao.getByRole('button', { name: '‹ Avaliação × Desktop' })).toBeEnabled();
    await expect(navegacao.getByRole('button', { name: 'Avaliação × API ›' })).toBeEnabled();
    const cartaoAAceitar = aceitar === 2 ? segunda : terceira, outra = aceitar === 2 ? terceira : segunda;
    if (aceitar) {
      await expect(titulo(cartaoAAceitar)).toHaveText('● Aceitar ou avaliar de novo');
      await expect(cartaoAAceitar).toContainText(aceitar === 2 ? 'Parcial ·' : 'Não atendido ·');
      await divulgar(cartaoAAceitar, 'Ver resultado');
      await expect(cartaoAAceitar.getByText(`${aceitar === 2 ? 'Parcial' : 'Não atendido'} · Vigente`)).toBeVisible();
      if (aceitar === 2) {
        // A segunda obrigação a aceitar mostra o link só com o resultado aberto.
        await expect(outra.getByRole('button', { name: 'Aceitar esta obrigação' })).toHaveCount(0);
        await divulgar(outra, 'Ver resultado');
        await expect(outra.getByRole('button', { name: 'Aceitar esta obrigação' })).toBeVisible();
      } else await expect(titulo(outra)).toHaveText('✓ Aceito por você · Vincular a avaliação ao evento do host');
      await page.screenshot({ path: resolve(capturas, `page-avaliacao-antes-do-aceite-${width}-${colorScheme}.png`), fullPage: width === 390 });

      // O aceite pede motivo, vai em nome do login do token e conta nos pendentes.
      const aceite = dialogo.getByRole('form', { name: `Aceite da obrigação imp-008.${aceitar}` });
      await aceite.getByRole('button', { name: 'Confirmar aceite' }).click();
      await expect(aceite.getByRole('alert')).toContainText('Informe o motivo do aceite');
      expect((await historico(request, leitura, 'registro')).filter(r => r.documento.registro?.tipo === 'aceite')).toHaveLength(aceitar - 2);
      await aceite.getByLabel('Motivo do aceite *').fill('O perfil demo cobre o caminho principal; o teste com usuário real fica para depois da instalação oficial.');
      await aceite.getByRole('button', { name: 'Confirmar aceite' }).click();
      await expect(dialogo.getByRole('status')).toContainText(`Aceite da obrigação imp-008.${aceitar} registrado em seu nome`);
      await expect(titulo(cartaoAAceitar)).toHaveText(`✓ Aceito por você · ${aceitar === 2 ? 'Vincular a avaliação ao evento do host' : 'Conferir o resultado com usuário real'}`);
      await expect(cartaoAAceitar).toContainText('Você ·');
      await divulgar(cartaoAAceitar, 'Ver aceite');
      await expect(cartaoAAceitar.getByText('Aceito · Vigente')).toBeVisible();
      await expect(cartaoAAceitar.getByText(new RegExp(`Aceite de você · .* · revisão ${revisao} · item-4`))).toBeVisible();
      await expect(dialogo.getByRole('heading', { name: `Obrigações desta célula · ${aceitar === 2 ? 'falta 1 de 3' : 'nenhuma pendente'}` })).toBeVisible();
      const aceites = (await historico(request, leitura, 'registro')).filter(r => r.documento.registro?.tipo === 'aceite');
      expect(aceites.map(r => r.documento.registro!.obrigacao)).toEqual(aceitar === 2 ? ['imp-008.2'] : ['imp-008.2', 'imp-008.3']);
      const registro = aceites.at(-1)!.documento.registro!;
      expect([registro.obrigacao, registro.autor, registro.resultado, registro.revisaoDaDefinicao, registro.responsavel]).toEqual([`imp-008.${aceitar}`, c.sessao.login, 'aceito', revisao, 'item-4']);
      expect(registro.evidencias).toEqual([`log-imp-008.${aceitar}.txt`]);
      expect(registro.shas).toEqual(shas);
    } else {
      await expect(titulo(segunda)).toHaveText('✓ Aceito por você · Vincular a avaliação ao evento do host');
      await expect(titulo(terceira)).toHaveText('✓ Aceito por você · Conferir o resultado com usuário real');
      await expect(dialogo.getByRole('form')).toHaveCount(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.screenshot({ path: resolve(capturas, `page-avaliacao-${aceitar ? 'aceito' : 'tudo-aceito'}-${width}-${colorScheme}.png`), fullPage: width === 390 });
    await dialogo.getByRole('button', { name: 'Fechar', exact: true }).click();
    if (width === 390) await page.getByRole('combobox', { name: 'Componente', exact: true }).selectOption('componente-1');
    await expect(celulaNaGrade(page, 'Avaliação × Page · imp-008')).toContainText(aceitar === 2 ? 'Falta 1 de 3' : 'Aceito por você');
  }

  // O aceite é de quem o fez: para outro usuário a célula é "Aceito", nunca "Aceito por você"; para quem aceitou, "Aceito por você".
  const paginaDeOutro = await page.context().browser()!.newPage();
  await paginaDeOutro.addInitScript(s => sessionStorage.setItem('devkitpage.sessao', JSON.stringify(s)), c.leitor);
  await paginaDeOutro.setViewportSize({ width: 1440, height: 1100 });
  await paginaDeOutro.goto(new URL('/projetos?slug=matrix&visao=impactos&vista=grade', page.url()).href);
  await expect(celulaNaGrade(paginaDeOutro, 'Avaliação × Page · imp-008').locator('.mx-estado')).toHaveText('Aceito');
  await paginaDeOutro.close();
  await expect(celulaNaGrade(page, 'Avaliação × Page · imp-008').locator('.mx-estado')).toHaveText('Aceito por você');

  // Editar a obrigação ".3" torna obsoleto só o resultado dela: a ".2" aceita continua aceita e a ".1", conferida.
  const antesDaEdicao = (await historico(request, leitura, 'matriz')).at(-1)!.documento;
  const celulaEditada = antesDaEdicao.matriz!.celulas.find(x => x.id === 'imp-008')!;
  await gravar(request, { ...c.headers, ...OBRIGACOES }, { ...antesDaEdicao, matriz: { ...antesDaEdicao.matriz!, celulas: antesDaEdicao.matriz!.celulas.map(x => x.id === 'imp-008'
    ? { ...celulaEditada, obrigacoes: celulaEditada.obrigacoes!.map(o => o.id === 'imp-008.3' ? { ...o, criterio: 'Rodar o cenário com usuário real depois da instalação' } : o) } : x) } },
    (await historico(request, leitura, 'matriz')).at(-1)!.versao);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto('/projetos?slug=matrix&visao=impactos&vista=grade');
  await expect(celulaNaGrade(page, 'Avaliação × Page · imp-008')).toContainText('Falta 1 de 3');
  const obsoleta = await abrirCelula(page, 1440);
  await obsoleta.getByRole('button', { name: 'Avaliação 1' }).click();
  await expect(titulo(obsoleta.getByRole('article', { name: 'Obrigação imp-008.1' }))).toHaveText('✓ Conferido · Avaliação e evidências');
  await expect(titulo(obsoleta.getByRole('article', { name: 'Obrigação imp-008.2' }))).toHaveText('✓ Aceito por você · Vincular a avaliação ao evento do host');
  const terceira = obsoleta.getByRole('article', { name: 'Obrigação imp-008.3' });
  await expect(titulo(terceira)).toHaveText('○ Falta avaliar · revisão alterada');
  await expect(terceira).toContainText('obsoleto');
  await expect(terceira.getByRole('button', { name: 'Ver histórico' })).toBeVisible();
  await divulgar(terceira, 'Ver histórico');
  await expect(terceira.getByText(new RegExp(`Não atendido · Histórico · Obrigação imp-008\\.3 ou atribuição da célula alterada na revisão ${revisao + 1}\\.`))).toBeVisible();
  await expect(terceira.getByRole('form')).toHaveCount(0);
  await expect(terceira.getByRole('button', { name: 'Aceitar esta obrigação' })).toHaveCount(0);
  await page.screenshot({ path: resolve(capturas, 'page-avaliacao-obsoleta-1440-light.png'), fullPage: false });
  await page.keyboard.press('Escape');

  // O histórico da revisão mostra o aceite como decisão do desenvolvedor, com a obrigação a que se liga.
  await page.getByRole('navigation', { name: 'Visões de Impactos' }).getByRole('button', { name: 'Histórico', exact: true }).click();
  await page.getByText('Ver 5 comprovações desta revisão').first().click();
  await expect(page.getByText(/imp-008 \(imp-008\.2\) · O perfil demo cobre o caminho principal; o teste com usuário real fica para depois da instalação oficial\. · /).first()).toBeVisible();

  // Quem só consulta não vê o aceite: o leitor abre a mesma célula e não tem formulário nem link.
  const paginaLeitor = await page.context().browser()!.newPage();
  await paginaLeitor.addInitScript(s => sessionStorage.setItem('devkitpage.sessao', JSON.stringify(s)), c.leitor);
  await paginaLeitor.setViewportSize({ width: 1440, height: 1100 });
  await paginaLeitor.goto(new URL('/projetos?slug=matrix&visao=impactos&vista=grade', page.url()).href);
  const doLeitor = await abrirCelula(paginaLeitor, 1440);
  await doLeitor.getByRole('button', { name: 'Avaliação 1' }).click();
  await expect(doLeitor.getByRole('heading', { name: 'Obrigações desta célula · falta 1 de 3' })).toBeVisible();
  await expect(doLeitor.getByRole('button', { name: 'Aceitar esta obrigação' })).toHaveCount(0);
  await expect(doLeitor.getByRole('form')).toHaveCount(0);
  await expect(titulo(doLeitor.getByRole('article', { name: 'Obrigação imp-008.2' }))).toHaveText('✓ Aceito · Vincular a avaliação ao evento do host');
  await paginaLeitor.close();

  // O salvar do contrato 2 pelo próprio diálogo, com a API real: duas obrigações acrescentadas, revisadas e salvas; a ".1", a ".2" e a ".3" saem iguais.
  const antesDasMais = (await historico(request, leitura, 'matriz')).at(-1)!;
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto('/projetos?slug=matrix&visao=impactos&vista=grade');
  const edicao = await abrirCelula(page, 1440);
  for (const [texto, criterio, evidencia] of [['Registrar a sessão com o usuário real', 'Sessão gravada', 'Log da sessão'], ['Publicar o recibo no histórico', 'Recibo visível no histórico', 'Link do recibo']]) {
    await edicao.getByRole('button', { name: '+ Adicionar obrigação' }).click();
    const forma = edicao.getByRole('form', { name: 'Nova obrigação desta célula' });
    await forma.getByLabel('Obrigação', { exact: true }).fill(texto);
    await forma.getByLabel('Como validar', { exact: true }).fill(criterio);
    await forma.getByLabel('Evidência esperada', { exact: true }).fill(evidencia);
    await forma.getByRole('button', { name: 'Adicionar obrigação' }).click();
  }
  await expect(edicao.getByText('2 obrigações alteradas · 1 célula alterada · afeta Item 4')).toBeVisible();
  await edicao.getByRole('button', { name: 'Revisar e salvar →' }).click();
  // Como em matrix.spec e matrix-retomada: o diálogo da célula fecha quando a revisão começa (no quadro da troca, os dois mostram o resumo).
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Tasks afetadas: item-4', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Salvar r${antesDasMais.versao + 1} e distribuir` }).click();
  await expect(page.getByText(`Revisão r${antesDasMais.versao + 1} salva e disponível às tasks afetadas. Histórico anterior preservado.`)).toBeVisible();
  const salva = (await historico(request, leitura, 'matriz')).at(-1)!;
  expect(salva.versao).toBe(antesDasMais.versao + 1);
  expect(salva.documento.contrato).toBe(2);
  const guardadas = salva.documento.matriz!.celulas.find(x => x.id === 'imp-008')!.obrigacoes!;
  expect(guardadas.map(o => o.id)).toEqual(['imp-008.1', 'imp-008.2', 'imp-008.3', 'imp-008.4', 'imp-008.5']);
  expect(guardadas.slice(0, 3)).toEqual(antesDasMais.documento.matriz!.celulas.find(x => x.id === 'imp-008')!.obrigacoes);
  expect(guardadas.slice(3)).toMatchObject([{ texto: 'Registrar a sessão com o usuário real', criterio: 'Sessão gravada', evidenciaEsperada: 'Log da sessão' },
    { texto: 'Publicar o recibo no histórico', criterio: 'Recibo visível no histórico', evidenciaEsperada: 'Link do recibo' }]);

  // A D7: acima de três obrigações ativas, a grade mostra três linhas e "+N mais"; o diálogo traz todas.
  await page.reload();
  const comMais = celulaNaGrade(page, 'Avaliação × Page · imp-008');
  await expect(comMais).toContainText('Falta 3 de 5');
  await expect(comMais).toContainText('+2 mais');
  await expect(comMais).not.toContainText('Publicar o recibo no histórico');
  await page.screenshot({ path: resolve(capturas, 'page-impactos-mais-obrigacoes-1440-light.png'), fullPage: true });
  const dialogoComMais = await abrirCelula(page, 1440);
  await dialogoComMais.getByRole('button', { name: /^Avaliação \d+$/ }).click();
  await expect(dialogoComMais.getByRole('heading', { name: 'Obrigações desta célula · falta 3 de 5' })).toBeVisible();
  await expect(dialogoComMais.getByRole('article', { name: 'Obrigação imp-008.5' })).toContainText('Falta implementar');
  await expect(dialogoComMais.getByText('+2 mais')).toHaveCount(0);
  await page.screenshot({ path: resolve(capturas, 'page-avaliacao-cinco-obrigacoes-1440-light.png') });
  console.log(`Capturas reais da avaliação Matrix no contrato 2: ${capturas}`);
});
