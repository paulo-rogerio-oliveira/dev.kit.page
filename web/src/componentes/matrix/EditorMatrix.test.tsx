import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { api, ErroDaApi } from '../../api/cliente';
import { EditorMatrix } from './EditorMatrix';
import { documentoDeTeste, documentoDeTesteV2, registroDeTeste, revisaoDeTeste, revisaoDoRegistro } from './fixtures';
import type { ResultadoMatrix } from '../../api/matrix';
import { chaveRascunho } from './modelo';
import { CHAVE_DA_SESSAO, SessaoProvider } from '../../sessao';

beforeEach(() => {
  sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

function montar(editar = true, recorte?: string[], opcoes: { minhasTasks?: string[]; solicitar?: (motivo?: string) => void; registros?: ReturnType<typeof revisaoDoRegistro>[] } = {}, d = documentoDeTeste()) {
  return render(<MemoryRouter><SessaoProvider><EditorMatrix alvo={{ documento: d, historico: [revisaoDeTeste(d)], mapa: [], registros: opcoes.registros ?? [], recorte, minhasTasks: opcoes.minhasTasks }}
    token="token-ficticio" conta="demonstracao" editar={editar} solicitar={opcoes.solicitar} /></SessaoProvider></MemoryRouter>);
}
const abrir = async (layer = 'Page') => {
  // Grade e lista móvel têm o mesmo controle; apenas uma delas é mostrada pelo CSS no navegador.
  await userEvent.click(screen.getAllByRole('button', { name: `Editor × ${layer} · imp-${layer.toLowerCase()}` })[0]);
  return within(screen.getByRole('dialog'));
};

describe('editor web da Matrix', () => {
  it('Minha task usa o vínculo do contexto e o botão destacado abre a célula sem edição prévia', async () => {
    montar(true, undefined, { minhasTasks: ['item-4'] });
    await userEvent.click(screen.getByRole('button', { name: 'Minha task' }));
    expect(screen.getByRole('combobox', { name: 'Tasks' })).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Editor × API · imp-api' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Editar IMP-PAGE →' }));
    expect(within(screen.getByRole('dialog')).getByLabelText('Como validar')).toBeEnabled();
  });

  it('dependência em consulta permite solicitar atualização sem alterar o documento', async () => {
    const solicitar = vi.fn(), gravar = vi.spyOn(api, 'editarMatrix');
    montar(true, ['imp-page'], { solicitar }); const d = await abrir('API');
    expect(d.getByLabelText('Como validar')).toBeDisabled();
    const acao = d.getByRole('button', { name: 'Solicitar atualização ao Orquestrador ↗' });
    expect(acao).toBeEnabled(); await userEvent.click(acao);
    expect(solicitar).toHaveBeenCalledWith('Solicitar atualização de impactos fora deste recorte');
    expect(gravar).not.toHaveBeenCalled();
  });

  it('leitor solicita acesso e recorte vinculado vazio conserva as dependências em consulta', async () => {
    const solicitar = vi.fn();
    montar(false, [], { solicitar });
    expect(screen.getByRole('heading', { name: 'Nenhuma obrigação atribuída a esta task' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Pedir revisão do recorte' }));
    expect(solicitar).toHaveBeenCalledWith('Solicitar revisão do recorte vinculado sem obrigações atribuídas');
    const d = await abrir(); expect(d.getByLabelText('Como validar')).toBeDisabled();
    await userEvent.click(d.getByRole('button', { name: 'Solicitar acesso' }));
    expect(solicitar).toHaveBeenCalledWith('Solicitar acesso de editor à definição da Matrix');
    expect(d.queryByRole('button', { name: 'Revisar e salvar →' })).not.toBeInTheDocument();
  });

  it('Tentar novamente repete a simulação com o rascunho preservado após queda de rede', async () => {
    const gravar = vi.spyOn(api, 'editarMatrix').mockRejectedValueOnce(new TypeError('offline')).mockImplementation(async (_t, edicao) => ({
      aplicado: false, revisao: revisaoDeTeste(edicao.documento, 2), mudancas: { celulas: ['imp-page'], responsaveis: ['item-4'] },
    }));
    montar(); const d = await abrir(); await userEvent.type(d.getByLabelText('Como validar'), ' · preservado');
    await userEvent.click(d.getByRole('button', { name: 'Revisar e salvar →' }));
    await userEvent.click(await d.findByRole('button', { name: 'Tentar novamente' }));
    await screen.findByRole('button', { name: 'Salvar r2 e distribuir' });
    expect(gravar.mock.calls[1][1]).toEqual(gravar.mock.calls[0][1]); expect(gravar.mock.calls[1][2]).toBe(false);
  });

  it('editar eixos na prévia invalida a confirmação e exige nova revisão antes de salvar', async () => {
    const gravar = vi.spyOn(api, 'editarMatrix').mockImplementation(async (_t, edicao, aplicar) => ({
      aplicado: aplicar ?? false, revisao: revisaoDeTeste(edicao.documento, 2), mudancas: { celulas: ['imp-page'], responsaveis: ['item-4'] },
    }));
    montar(); const d = await abrir(); await userEvent.type(d.getByLabelText('Como validar'), ' · revisar');
    await userEvent.click(d.getByRole('button', { name: 'Revisar e salvar →' }));
    await screen.findByRole('button', { name: 'Salvar r2 e distribuir' });
    const nome = screen.getByRole('textbox', { name: 'Nome da layer' });
    await userEvent.clear(nome); await userEvent.type(nome, 'Canal Page');
    expect(screen.queryByRole('button', { name: 'Salvar r2 e distribuir' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Layer' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Revisar eixos alterados' }));
    await screen.findByRole('button', { name: 'Salvar r2 e distribuir' });
    expect(gravar.mock.calls.at(-1)![1].documento.matriz!.layers[0].nome).toBe('Canal Page');
    expect(gravar.mock.calls.every(c => !c[2])).toBe(true);
  });

  it('simula e apresenta tasks afetadas antes de aplicar uma revisão', async () => {
    const gravar = vi.spyOn(api, 'editarMatrix').mockImplementation(async (_token, edicao, aplicar) => ({
      aplicado: aplicar, revisao: revisaoDeTeste(edicao.documento, 2), mudancas: { celulas: ['imp-page'], responsaveis: ['item-4'] },
    } as ResultadoMatrix));
    montar(); const dialogo = await abrir();
    await userEvent.clear(dialogo.getByLabelText('Como validar'));
    await userEvent.type(dialogo.getByLabelText('Como validar'), 'Validar persistência real em 390 px');
    await userEvent.click(dialogo.getByRole('button', { name: 'Revisar e salvar →' }));
    expect(await screen.findByText(/Tasks afetadas: item-4/)).toBeInTheDocument();
    expect(gravar).toHaveBeenCalledTimes(1); expect(gravar.mock.calls[0][2]).toBe(false);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Histórico e autoria' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar r2 e distribuir' }));
    expect(await screen.findByText(/Revisão r2 salva/)).toBeInTheDocument();
    expect(gravar.mock.calls[1][2]).toBe(true);
    expect(gravar.mock.calls[1][1].documento.matriz!.celulas[1]).toEqual(documentoDeTeste().matriz!.celulas[1]);
  });

  it('leitor e dependência fora do recorte não podem alterar a definição', async () => {
    const gravar = vi.spyOn(api, 'editarMatrix');
    const r = montar(false); let dialogo = await abrir();
    expect(dialogo.getByLabelText('Como validar')).toBeDisabled();
    expect(dialogo.queryByRole('button', { name: 'Revisar e salvar →' })).not.toBeInTheDocument();
    r.unmount(); montar(true, ['imp-page']); dialogo = await abrir('API');
    expect(dialogo.getByLabelText('Como validar')).toBeDisabled();
    expect(gravar).not.toHaveBeenCalled();
  });

  it('preserva o rascunho ao receber 401 e restaura ao reabrir', async () => {
    vi.spyOn(api, 'editarMatrix').mockRejectedValue(new ErroDaApi(401, 'Expirou'));
    sessionStorage.setItem(CHAVE_DA_SESSAO, JSON.stringify({ token: 'invalido', login: 'demonstracao', papel: 'dev', expiraEm: new Date(Date.now() + 3600000).toISOString() }));
    const r = montar(); const dialogo = await abrir();
    await userEvent.type(dialogo.getByLabelText('Como validar'), ' · rascunho');
    await userEvent.click(dialogo.getByRole('button', { name: 'Revisar e salvar →' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent('Sessão expirada');
    await waitFor(() => expect(sessionStorage.getItem(chaveRascunho('demonstracao', documentoDeTeste()))).toContain('rascunho'));
    await userEvent.click(dialogo.getByRole('link', { name: 'Entrar novamente' }));
    expect(sessionStorage.getItem(CHAVE_DA_SESSAO)).toBeNull();
    expect(sessionStorage.getItem(chaveRascunho('demonstracao', documentoDeTeste()))).toContain('rascunho');
    r.unmount(); montar(); const restaurado = await abrir();
    expect(restaurado.getByLabelText('Como validar')).toHaveValue('Validar em 390 px · rascunho');
  });
  it('editar e restaurar o original remove o rascunho e não ressuscita a edição ao remontar', async () => {
    const r = montar(), d = await abrir();
    const campo = d.getByLabelText('Como validar');
    await userEvent.type(campo, ' · edição desfeita');
    const chave = chaveRascunho('demonstracao', documentoDeTeste());
    await waitFor(() => expect(sessionStorage.getItem(chave)).toContain('edição desfeita'));
    await userEvent.clear(campo); await userEvent.type(campo, 'Validar em 390 px');
    await waitFor(() => expect(sessionStorage.getItem(chave)).toBeNull());
    r.unmount(); montar();
    expect((await abrir()).getByLabelText('Como validar')).toHaveValue('Validar em 390 px');
  });
  it('filtra a lista móvel por layer e abre o editor da célula selecionada', async () => {
    const r = montar();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Layer' }), 'api');
    const lista = within(r.container.querySelector('.mx-lista')! as HTMLElement);
    expect(lista.queryByRole('button', { name: 'Editor × Page · imp-page' })).not.toBeInTheDocument();
    await userEvent.click(lista.getByRole('button', { name: 'Editor × API · imp-api' }));
    await userEvent.click(lista.getByRole('button', { name: 'Abrir editor completo →' }));
    expect(within(screen.getByRole('dialog')).getByLabelText('Como validar')).toHaveValue(documentoDeTeste().matriz!.celulas[1].criterio);
  });

  it.each([new TypeError('Rede indisponível'), new ErroDaApi(403, 'Permissão revogada')])('preserva definição e motivo quando o servidor recusa ou a rede cai: %s', async falha => {
    const gravar = vi.spyOn(api, 'editarMatrix').mockRejectedValue(falha);
    montar(); const d = await abrir();
    await userEvent.clear(d.getByLabelText('Obrigação neste projeto'));
    await userEvent.type(d.getByLabelText('Obrigação neste projeto'), 'Editar evidências no celular');
    await userEvent.clear(d.getByLabelText('Justificativa / motivo'));
    await userEvent.type(d.getByLabelText('Justificativa / motivo'), 'Preservar o significado entre clientes');
    await userEvent.click(d.getByRole('button', { name: 'Revisar e salvar →' }));
    expect(await d.findByRole('alert')).toHaveTextContent(/rascunho.*preservado/i);
    const valor = gravar.mock.calls[0][1].documento.matriz!.celulas[0].justificativa;
    expect(valor).toContain('Obrigação: Editar evidências no celular');
    expect(valor).toContain('Motivo: Preservar o significado entre clientes');
    expect(gravar.mock.calls[0][2]).toBe(false);
  });

  it('compara conflito do desktop e exige nova revisão após reaplicar, sem sobrescrever outra task', async () => {
    const remoto = documentoDeTeste(); remoto.matriz!.celulas[1].criterio = 'Mudança do desktop';
    const gravar = vi.spyOn(api, 'editarMatrix').mockRejectedValueOnce(new ErroDaApi(409, 'Outra revisão'))
      .mockImplementation(async (_t, e, aplicar) => ({ aplicado: aplicar ?? false, revisao: revisaoDeTeste(e.documento, 3), mudancas: { celulas: ['imp-page'], responsaveis: ['item-4'] } }));
    vi.spyOn(api, 'historicoMatrix').mockResolvedValue([revisaoDeTeste(), revisaoDeTeste(remoto, 2)]);
    montar(); const d = await abrir(); await userEvent.type(d.getByLabelText('Como validar'), ' · local');
    await userEvent.click(d.getByRole('button', { name: 'Revisar e salvar →' }));
    expect(await d.findByRole('heading', { name: 'Conflito de edição' })).toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Reaplicar e revisar' }));
    expect(gravar).toHaveBeenCalledTimes(1);
    await userEvent.click(d.getByRole('button', { name: 'Revisar e salvar →' }));
    await screen.findByRole('button', { name: 'Salvar r3 e distribuir' });
    expect(gravar.mock.calls[1][1].versaoEsperada).toBe(2);
    expect(gravar.mock.calls[1][1].documento.matriz!.celulas.find(c => c.id === 'imp-api')!.criterio).toBe('Mudança do desktop');
  });

  it('a grade mostra os rótulos pela ação: as células da task com a barra azul e as de outras tasks esmaecidas, com o comando para ocultar', async () => {
    montar(true, ['imp-page'], { solicitar: vi.fn() });
    const page = screen.getAllByRole('button', { name: 'Editor × Page · imp-page' })[0], api = screen.getAllByRole('button', { name: 'Editor × API · imp-api' })[0];
    expect(page).toHaveTextContent('Falta implementar'); expect(page).toHaveClass('mx-sua'); expect(page).not.toHaveClass('mx-esmaecida');
    expect(api).toHaveClass('mx-esmaecida'); expect(api).not.toHaveClass('mx-sua');
    expect(screen.getByText(/Suas células: 1, com a barra azul\. As esmaecidas são de outras tasks e servem só de consulta\./)).toBeInTheDocument();
    expect(screen.getByLabelText('Pendentes 1')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar esmaecidas' }));
    expect(screen.queryByRole('button', { name: 'Editor × API · imp-api' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mostrar esmaecidas' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar esmaecidas' }));
    expect(screen.getAllByRole('button', { name: 'Editor × API · imp-api' })).toHaveLength(2);
  });

  it('célula com várias obrigações: o resumo "Falta N de M", as obrigações em linhas até três e o resto como "+N mais"', () => {
    const d = documentoDeTesteV2(), c = d.matriz!.celulas[0];
    c.obrigacoes!.push({ id: 'imp-page.4', texto: 'Quarta obrigação', origem: 'o', criterio: 'c', evidenciaEsperada: 'e' }, { id: 'imp-page.5', texto: 'Quinta obrigação', origem: 'o', criterio: 'c', evidenciaEsperada: 'e' });
    montar(true, undefined, {}, d);
    const celula = screen.getAllByRole('button', { name: 'Editor × Page · imp-page' })[0];
    expect(celula).toHaveTextContent('Falta 5 de 5');
    expect(celula).toHaveTextContent('Conferir o resultado com usuário real'); expect(celula).toHaveTextContent('+2 mais');
    expect(celula).not.toHaveTextContent('Quinta obrigação');
    expect(screen.getByLabelText('Pendentes 6')).toBeInTheDocument();
    expect(documentoDeTesteV2().matriz!.celulas[0].obrigacoes).toHaveLength(3);
  });

  it('o resultado muda o rótulo: conferido, aceito por você, aceitar ou avaliar e falta avaliar', () => {
    const d = documentoDeTesteV2();
    const registros = [revisaoDoRegistro({ obrigacao: 'imp-page.1' }), revisaoDoRegistro({ tipo: 'aceite', resultado: 'aceito', obrigacao: 'imp-page.2', justificativa: 'Conferido', motivo: 'Conferido', autor: 'demonstracao', em: '2026-12-07T12:00:00Z', evento: undefined }, 2),
      revisaoDoRegistro({ obrigacao: 'imp-page.3', resultado: 'parcial' }, 3), revisaoDoRegistro({ celula: 'imp-api', responsavel: 'item-2', tipo: 'implementacao', evento: undefined }, 4)];
    montar(true, undefined, { registros }, d);
    const celula = (id: string) => screen.getAllByRole('button', { name: new RegExp(`· ${id}$`) })[0];
    expect(celula('imp-page')).toHaveTextContent('Falta 1 de 3');
    expect(celula('imp-page').querySelector('.mx-tom-ok .mx-dot')).toBeInTheDocument();
    expect(celula('imp-api')).toHaveTextContent('Falta avaliar');
    expect(screen.getByLabelText('Pendentes 2')).toBeInTheDocument();
  });

  it('adicionar obrigação leva a célula ao contrato 2 e salva as obrigações com a ".1" intacta; vazia, não é adicionada', async () => {
    const gravar = vi.spyOn(api, 'editarMatrix').mockImplementation(async (_t, e, aplicar) => ({ aplicado: aplicar ?? false, revisao: revisaoDeTeste(e.documento, 2), mudancas: { celulas: ['imp-page'], responsaveis: ['item-4'] } }));
    montar(); const d = await abrir();
    expect(d.queryByRole('heading', { name: 'Obrigações a mais desta célula' })).not.toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: '+ Adicionar obrigação' }));
    const forma = within(d.getByRole('form', { name: 'Nova obrigação desta célula' }));
    expect(d.getByRole('form', { name: 'Nova obrigação desta célula' })).toHaveTextContent('Nova obrigação desta célula · imp-page.2');
    await userEvent.click(forma.getByRole('button', { name: 'Adicionar obrigação' }));
    expect(d.getByRole('alert')).toHaveTextContent('Informe a obrigação, como validar e a evidência esperada da nova obrigação.');
    await userEvent.type(forma.getByLabelText('Obrigação'), 'Cobrir o rollback');
    await userEvent.type(forma.getByLabelText('Como validar'), 'Rollback testado');
    await userEvent.type(forma.getByLabelText('Evidência esperada'), 'log do rollback');
    await userEvent.click(forma.getByRole('button', { name: 'Adicionar obrigação' }));
    expect(d.getByRole('heading', { name: 'Obrigações a mais desta célula' })).toBeInTheDocument();
    expect(d.getByLabelText('Obrigação 2')).toHaveValue('Cobrir o rollback');
    expect(d.getByRole('button', { name: 'Remover obrigação 2' })).toBeInTheDocument();
    await userEvent.type(d.getByLabelText('Como validar'), ' · com nova obrigação');
    expect(d.getByText('2 obrigações alteradas · 1 célula alterada · afeta Item 4')).toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Revisar e salvar →' }));
    await screen.findByRole('button', { name: 'Salvar r2 e distribuir' });
    const enviado = gravar.mock.calls[0][1].documento;
    expect(enviado.contrato).toBe(2);
    const celula = enviado.matriz!.celulas.find(c => c.id === 'imp-page')!;
    expect(celula.obrigacoes!.map(o => o.id)).toEqual(['imp-page.1', 'imp-page.2']);
    expect(celula.obrigacoes![0]).toEqual({ id: 'imp-page.1', texto: 'Editar no celular', origem: 'mapa r1', criterio: 'Validar em 390 px · com nova obrigação', evidenciaEsperada: 'Captura real' });
    expect(celula.obrigacoes![1]).toMatchObject({ texto: 'Cobrir o rollback', criterio: 'Rollback testado', evidenciaEsperada: 'log do rollback' });
    expect(enviado.matriz!.celulas[1].obrigacoes!.map(o => o.id)).toEqual(['imp-api.1']);
    expect(enviado.matriz!.celulas[1]).not.toHaveProperty('criterio');
  });

  it('desativar obrigação exige motivo, mantém a obrigação no histórico e não deixa remover a que já foi salva', async () => {
    montar(true, undefined, {}, documentoDeTesteV2()); const d = await abrir();
    await userEvent.click(d.getAllByRole('button', { name: 'Desativar obrigação… histórico preservado' })[0]);
    const confirmar = d.getByRole('button', { name: 'Confirmar desativação' });
    expect(confirmar).toBeDisabled();
    await userEvent.type(d.getByLabelText('Motivo da desativação *'), 'Fora do escopo');
    await userEvent.click(confirmar);
    expect(d.getByText(/^imp-page\.2 · desativada em \d{4}-\d{2}-\d{2} · Fora do escopo$/)).toBeInTheDocument();
    expect(d.getAllByRole('button', { name: 'Desativar obrigação… histórico preservado' })).toHaveLength(1);
    expect(d.queryByRole('button', { name: /Remover obrigação/ })).not.toBeInTheDocument();
    expect(d.getByRole('button', { name: 'Revisar e salvar →' })).toBeEnabled();
    expect(d.getByText('1 obrigação alterada · 1 célula alterada · afeta Item 4')).toBeInTheDocument();
  });

  it('o diálogo navega pela anterior e pela próxima entre as células da task', async () => {
    montar(true, ['imp-page', 'imp-api'], { minhasTasks: ['item-4'] });
    const d = await abrir('API');
    const navegacao = within(d.getByRole('navigation', { name: 'Células da task' }));
    expect(navegacao.getByText('2 de 2 células da sua task')).toBeInTheDocument();
    expect(navegacao.getByRole('button', { name: '‹ Editor × Page' })).toBeEnabled();
    expect(navegacao.getByRole('button', { name: '›' })).toBeDisabled();
    await userEvent.click(navegacao.getByRole('button', { name: '‹ Editor × Page' }));
    const novo = within(screen.getByRole('dialog'));
    expect(await novo.findByLabelText('Obrigação neste projeto')).toHaveValue('Editar no celular');
    expect(novo.getByText('1 de 2 células da sua task')).toBeInTheDocument();
    expect(novo.getByRole('button', { name: 'Editor × API ›' })).toBeEnabled();
  });

  it('nas abas de Evidências e de Avaliação, a navegação vem antes da nota, como na proposta; sem edição, o rodapé traz zeros', async () => {
    montar(true, ['imp-page', 'imp-api'], { minhasTasks: ['item-4'] });
    const d = await abrir();
    const nota = () => d.getByText('Editar a definição não reescreve a comprovação nem o resultado do avaliador.');
    for (const aba of ['Evidências', /^Avaliação/]) {
      await userEvent.click(d.getByRole('button', { name: aba }));
      expect(nota().compareDocumentPosition(d.getByRole('navigation', { name: 'Células da task' })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    }
    expect(d.getByText('0 obrigações alteradas · 0 células alteradas')).toBeInTheDocument();
  });

  it('a grade só diz "Aceito por você" do aceite feito pelo usuário logado; o de outra pessoa é "Aceito"', () => {
    const aceites = (autor: string) => [revisaoDoRegistro({ obrigacao: 'imp-page.1' }),
      revisaoDoRegistro({ tipo: 'aceite', resultado: 'aceito', obrigacao: 'imp-page.2', justificativa: 'Conferido', motivo: 'Conferido', autor, em: '2026-12-07T12:00:00Z', evento: undefined }, 2),
      revisaoDoRegistro({ obrigacao: 'imp-page.3' }, 3)];
    const sessao = JSON.stringify({ token: 'token-ficticio', login: 'demonstracao', papel: 'dev', expiraEm: new Date(Date.now() + 3600000).toISOString() });
    const rotulo = () => screen.getAllByRole('button', { name: 'Editor × Page · imp-page' })[0].querySelector('.mx-estado')!;
    sessionStorage.setItem(CHAVE_DA_SESSAO, sessao);
    const deOutro = montar(true, undefined, { registros: aceites('colega') }, documentoDeTesteV2());
    expect(rotulo()).toHaveTextContent('Aceito'); expect(rotulo()).not.toHaveTextContent('por você');
    expect(screen.getByLabelText('Pendentes 1')).toBeInTheDocument();
    expect(screen.getByText('Aceito', { selector: '.mx-legenda span' })).toBeInTheDocument();
    deOutro.unmount(); sessionStorage.setItem(CHAVE_DA_SESSAO, sessao);
    montar(true, undefined, { registros: aceites('demonstracao') }, documentoDeTesteV2());
    expect(rotulo()).toHaveTextContent('Aceito por você');
  });

  it('no contrato 2 a célula criada pela grade nasce com a ".1" explícita, sem o parágrafo legado, e é assim que sai no salvar', async () => {
    const d2 = documentoDeTesteV2(); d2.matriz!.celulas = d2.matriz!.celulas.slice(0, 1);
    const gravar = vi.spyOn(api, 'editarMatrix').mockImplementation(async (_t, e, aplicar) => ({ aplicado: aplicar ?? false, revisao: revisaoDeTeste(e.documento, 2), mudancas: { celulas: ['imp-api'], responsaveis: ['item-2'] } }));
    montar(true, undefined, {}, d2);
    await userEvent.click(screen.getAllByRole('button', { name: '○ Não analisada · definir' })[0]);
    const d = within(screen.getByRole('dialog'));
    await userEvent.type(d.getByLabelText('Obrigação neste projeto'), 'Preservar o contrato da API');
    await userEvent.type(d.getByLabelText('Justificativa / motivo'), 'A API não pode quebrar');
    await userEvent.type(d.getByLabelText('Como validar'), 'Teste de contrato');
    await userEvent.type(d.getByLabelText('Evidência esperada'), 'Log do contrato');
    await userEvent.type(d.getByLabelText('Outros responsáveis (IDs separados por vírgula)'), 'item-2');
    await userEvent.click(d.getByRole('button', { name: 'Revisar e salvar →' }));
    await screen.findByRole('button', { name: 'Salvar r2 e distribuir' });
    const enviado = gravar.mock.calls[0][1].documento;
    expect(enviado.contrato).toBe(2);
    const nova = enviado.matriz!.celulas.find(c => c.componente === 'editor' && c.layer === 'api')!;
    expect(nova.id).toMatch(/^imp-[0-9a-f-]{36}$/);
    expect(nova).not.toHaveProperty('criterio');
    expect(nova.obrigacoes).toEqual([{ id: `${nova.id}.1`, texto: 'Preservar o contrato da API', origem: 'Edição manual no Page', criterio: 'Teste de contrato', evidenciaEsperada: 'Log do contrato' }]);
    expect(nova.justificativa).toBe('A API não pode quebrar');
    expect(nova.responsaveis).toEqual([{ id: 'item-2', item: null }]);
  });

  it('a aba Avaliação do diálogo mostra os cartões e o aceite com motivo em nome do usuário logado', async () => {
    const d2 = documentoDeTesteV2();
    const aceite = revisaoDeTeste(registroDeTeste({ tipo: 'aceite', resultado: 'aceito', obrigacao: 'imp-page.3', justificativa: 'O perfil demo cobre o caminho principal', motivo: 'O perfil demo cobre o caminho principal', autor: 'demonstracao', em: '2026-12-07T12:00:00Z', evento: undefined }), 4);
    const registros = [revisaoDoRegistro({ obrigacao: 'imp-page.1' }), revisaoDoRegistro({ obrigacao: 'imp-page.2' }, 2), revisaoDoRegistro({ obrigacao: 'imp-page.3', resultado: 'parcial', justificativa: 'O perfil demo cobre o caminho principal' }, 3)];
    const aceitar = vi.spyOn(api, 'aceitarObrigacao').mockResolvedValue({ aplicado: true, revisao: aceite, mudancas: { celulas: [], responsaveis: [] } });
    vi.spyOn(api, 'historicoMatrix').mockResolvedValue([...registros, aceite]);
    sessionStorage.setItem(CHAVE_DA_SESSAO, JSON.stringify({ token: 'token-ficticio', login: 'demonstracao', papel: 'dev', expiraEm: new Date(Date.now() + 3600000).toISOString() }));
    montar(true, undefined, { registros }, d2);
    expect(screen.getAllByRole('button', { name: 'Editor × Page · imp-page' })[0]).toHaveTextContent('Falta 1 de 3');
    const d = await abrir();
    await userEvent.click(d.getByRole('button', { name: 'Avaliação 1' }));
    expect(d.getByRole('heading', { name: 'Obrigações desta célula · falta 1 de 3' })).toBeInTheDocument();
    await userEvent.type(d.getByLabelText('Motivo do aceite *'), 'O perfil demo cobre o caminho principal');
    await userEvent.click(d.getByRole('button', { name: 'Confirmar aceite' }));
    await waitFor(() => expect(d.getByRole('article', { name: 'Obrigação imp-page.3' }).querySelector('strong')).toHaveTextContent('✓ Aceito por você · Conferir o resultado com usuário real'));
    expect(d.getByRole('heading', { name: 'Obrigações desta célula · nenhuma pendente' })).toBeInTheDocument();
    expect(aceitar).toHaveBeenCalledWith('token-ficticio', { aplicacao: 'demo', id: 'matrix' }, 'imp-page.3', 'O perfil demo cobre o caminho principal', true);
    expect(screen.getAllByRole('button', { name: 'Editor × Page · imp-page' })[0]).toHaveTextContent('Aceito por você');
  });
});
