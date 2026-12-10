import {
  acaoDoEstado, aceiteVigente, celulasAlteradas, comContexto, comTextoDaObrigacao, contextoDa, criterioDa, escreverDefinicao, estadoDaCelula, estadoDaObrigacao,
  lerDefinicao, lerRascunho, motivoDaObsolescencia, normalizar, obrigacoesAlteradas, obrigacoesDa, obrigacoesEditadas, pendentesDa, proximoIdDeObrigacao, reaplicar, registroVigente,
  situacaoDaCelula, textoDa, tomDaAcao, validarCelula,
} from './modelo';
import { documentoDeTeste, documentoDeTesteV2, registroDeTeste, revisaoDeTeste, revisaoDoRegistro } from './fixtures';
import type { RegistroMatrix } from '../../api/matrix';

describe('revisões compartilhadas Matrix', () => {
  it('mantém obrigação e motivo independentes no texto legível do contrato anterior', () => {
    expect(lerDefinicao(escreverDefinicao('Editar no celular', 'Mesmo significado no Page'))).toEqual({ obrigacao: 'Editar no celular', motivo: 'Mesmo significado no Page' });
    expect(lerDefinicao('Texto anterior')).toEqual({ obrigacao: 'Texto anterior', motivo: 'Texto anterior' });
    expect(validarCelula({ ...documentoDeTeste().matriz!.celulas[0], justificativa: escreverDefinicao('Obrigação', '') })).toMatch(/justificativa/);
  });
  it('reaplica só a célula local, preservando alteração concorrente em outra task', () => {
    const base = documentoDeTeste(), local = structuredClone(base), remoto = structuredClone(base);
    local.matriz!.celulas[0].criterio = 'Critério do celular';
    remoto.matriz!.celulas[1].criterio = 'Critério salvo pelo desktop';
    const aplicado = reaplicar(base, local, remoto);
    expect(aplicado.matriz!.celulas.find(c => c.id === 'imp-page')!.criterio).toBe('Critério do celular');
    expect(aplicado.matriz!.celulas.find(c => c.id === 'imp-api')!.criterio).toBe('Critério salvo pelo desktop');
    expect(celulasAlteradas(remoto.matriz, aplicado.matriz)).toEqual(['imp-page']);
  });
  it('uma mudança no nome do eixo invalida só avaliações das células daquele eixo', () => {
    const base = documentoDeTeste(), atual = structuredClone(base);
    atual.matriz!.layers[0].nome = 'Celular e Page';
    const r: RegistroMatrix = { celula: 'imp-page', revisaoDaDefinicao: 1, responsavel: 'item-4', tipo: 'avaliacao', resultado: 'atendido', justificativa: 'Conferido', evidencias: ['captura.png'], shas: { demo: 'a'.repeat(40) }, evento: 'gatilho:123' };
    const h = [revisaoDeTeste(base, 1), revisaoDeTeste(atual, 2)];
    expect(registroVigente(r, h)).toBe(false);
    expect(registroVigente({ ...r, celula: 'imp-api', responsavel: 'item-2' }, h)).toBe(true);
  });
  it('preserva outro campo remoto da mesma célula, inclusive responsáveis', () => {
    const base = documentoDeTeste(), local = structuredClone(base), remoto = structuredClone(base);
    local.matriz!.celulas[0].criterio = 'Critério local';
    remoto.matriz!.celulas[0].evidenciaEsperada = 'Evidência remota';
    remoto.matriz!.celulas[0].responsaveis.push({ id: 'apoio', item: null });
    const r = reaplicar(base, local, remoto).matriz!.celulas[0];
    expect(r.criterio).toBe('Critério local');
    expect(r.evidenciaEsperada).toBe('Evidência remota');
    expect(r.responsaveis).toEqual(remoto.matriz!.celulas[0].responsaveis);
  });
  it('mescla por campo nos eixos e conserva inclusões remotas', () => {
    const base = documentoDeTeste(), local = structuredClone(base), remoto = structuredClone(base);
    local.matriz!.componentes[0].nome = 'Nome local';
    remoto.matriz!.componentes[0].orientacao = 'Orientação remota';
    remoto.matriz!.layers.push({ id: 'nova', nome: 'Nova layer', orientacao: '' });
    const r = reaplicar(base, local, remoto).matriz!;
    expect(r.componentes[0]).toMatchObject({ nome: 'Nome local', orientacao: 'Orientação remota' });
    expect(r.layers.at(-1)?.id).toBe('nova');
  });
  it('mescla campos e listas de layers da mesma relação do mapa', () => {
    const base = { ...documentoDeTeste(), tipo: 'mapa' as const, matriz: undefined, mapa: {
      nome: 'Aplicação', repositorios: ['repo'], componentes: [], layers: [], relacoes: [{ id: 'rel', origem: 'a', destino: 'b',
        layers: ['page'], gatilho: 'Gatilho', motivo: 'Motivo', propagacao: 'Propagação', verificacao: 'Critério' }],
    } };
    const local = structuredClone(base), remoto = structuredClone(base);
    local.mapa.relacoes[0].motivo = 'Motivo local'; local.mapa.relacoes[0].layers.push('desktop');
    remoto.mapa.relacoes[0].verificacao = 'Critério remoto'; remoto.mapa.relacoes[0].layers.push('api');
    expect(reaplicar(base, local, remoto).mapa!.relacoes[0]).toMatchObject({ motivo: 'Motivo local', verificacao: 'Critério remoto', layers: ['page', 'api', 'desktop'] });
  });
  it('uma colisão real usa o campo local somente após reaplicação explícita', () => {
    const base = documentoDeTeste(), local = structuredClone(base), remoto = structuredClone(base);
    local.matriz!.celulas[0].criterio = 'Local'; remoto.matriz!.celulas[0].criterio = 'Servidor';
    expect(reaplicar(base, local, remoto).matriz!.celulas[0].criterio).toBe('Local');
    expect(remoto.matriz!.celulas[0].criterio).toBe('Servidor');
  });
  it('não confunde não analisada com não aplicável; exige motivo e responsável quando aplicável', () => {
    const c = documentoDeTeste().matriz!.celulas[0];
    expect(validarCelula({ ...c, aplicavel: false, justificativa: '' })).toMatch(/justificativa/);
    expect(validarCelula({ ...c, responsaveis: [] })).toMatch(/responsável/);
    expect(validarCelula({ ...c, aplicavel: false, responsaveis: [], justificativa: 'Fora da superfície' })).toBe('');
  });
});

describe('matrix-v2 no cliente: obrigação por linha', () => {
  it('lê o documento v1 como v2 sem mudar um byte: a ".1" é o campo anterior e a passagem não conta como alteração', () => {
    const v1 = documentoDeTeste(), celula = v1.matriz!.celulas[0];
    celula.justificativa = escreverDefinicao('Editar no celular', 'Mesmo significado no Page');
    const v2 = normalizar({ ...v1, contrato: 2 });
    expect(v2.matriz!.celulas.map(c => c.obrigacoes?.map(o => o.id))).toEqual([['imp-page.1'], ['imp-api.1']]);
    expect(v2.matriz!.celulas[0].obrigacoes![0]).toEqual({ id: 'imp-page.1', texto: escreverDefinicao('Editar no celular', 'Mesmo significado no Page'), origem: 'mapa r1', criterio: 'Validar em 390 px', evidenciaEsperada: 'Captura real' });
    expect(v2.matriz!.celulas[0]).not.toHaveProperty('criterio');
    expect(celulasAlteradas(v1.matriz, v2.matriz)).toEqual([]);
    expect([...obrigacoesAlteradas(v1, v2)]).toEqual([]);
    // Na tela, o texto e o contexto decodificam o parágrafo do contrato anterior.
    expect(textoDa(obrigacoesDa(v2.matriz!.celulas[0])[0])).toBe('Editar no celular');
    expect(contextoDa(v2.matriz!.celulas[0])).toBe('Mesmo significado no Page');
    expect(criterioDa(v2.matriz!.celulas[0])).toBe('Validar em 390 px');
  });
  it('edita o texto da ".1" no campo certo de cada contrato e o contexto sem encodar no v2', () => {
    const v1 = documentoDeTeste().matriz!.celulas[0];
    expect(comTextoDaObrigacao(v1, 'Outra coisa').justificativa).toBe(escreverDefinicao('Outra coisa', 'Editar no celular'));
    expect(comContexto(v1, 'Novo motivo').justificativa).toBe(escreverDefinicao('Editar no celular', 'Novo motivo'));
    const v2 = documentoDeTesteV2().matriz!.celulas[0];
    const comTexto = comTextoDaObrigacao(v2, 'Outra coisa');
    expect(comTexto.obrigacoes!.map(o => o.texto)).toEqual(['Outra coisa', 'Mostrar resultado por célula', 'Conferir o resultado com usuário real']);
    expect(comTexto.justificativa).toBe('Editar no celular');
    expect(comContexto(v2, 'Novo motivo').justificativa).toBe('Novo motivo');
    expect(comContexto(v2, 'Novo motivo').obrigacoes).toEqual(v2.obrigacoes);
  });
  it('a obsolescência é da obrigação editada: mudar a ".2" conserva o resultado da ".1"; mudar a atribuição derruba todas', () => {
    const antes = documentoDeTesteV2();
    const depois = structuredClone(antes); depois.matriz!.celulas[0].obrigacoes![1].criterio = 'Cartão por obrigação e por linha';
    const historico = [revisaoDeTeste(antes), revisaoDeTeste(depois, 2)];
    expect(celulasAlteradas(antes.matriz, depois.matriz)).toEqual(['imp-page']);
    const primeira = registroDeTeste({ obrigacao: 'imp-page.1' }).registro!, segunda = registroDeTeste({ obrigacao: 'imp-page.2' }).registro!;
    expect(registroVigente(primeira!, historico)).toBe(true);
    expect(registroVigente(segunda!, historico)).toBe(false);
    expect(registroVigente(registroDeTeste().registro!, historico)).toBe(true);
    expect(registroDeTeste().registro!.obrigacao).toBeUndefined();
    const reatribuida = structuredClone(antes); reatribuida.matriz!.celulas[0].responsaveis = [{ id: 'item-3', item: 3 }];
    expect(registroVigente(primeira!, [revisaoDeTeste(antes), revisaoDeTeste(reatribuida, 2)])).toBe(false);
    expect(registroVigente(registroDeTeste({ celula: 'imp-api', responsavel: 'item-2' }).registro!, [revisaoDeTeste(antes), revisaoDeTeste(reatribuida, 2)])).toBe(true);
  });
  it('o resumo do rodapé conta as obrigações editadas, acrescentada, desativada e removida, sem contar a atribuição da célula', () => {
    const antes = documentoDeTesteV2();
    expect(obrigacoesEditadas(antes.matriz, structuredClone(antes).matriz)).toBe(0);
    expect(obrigacoesEditadas(null, antes.matriz)).toBe(4);
    const editada = structuredClone(antes); editada.matriz!.celulas[0].obrigacoes![1].texto = 'Outro texto';
    expect(obrigacoesEditadas(antes.matriz, editada.matriz)).toBe(1);
    const acrescentada = structuredClone(editada); acrescentada.matriz!.celulas[0].obrigacoes!.push({ id: 'imp-page.4', texto: 'Quarta', origem: 'o', criterio: 'c', evidenciaEsperada: 'e' });
    expect(obrigacoesEditadas(antes.matriz, acrescentada.matriz)).toBe(2);
    const desativada = structuredClone(antes); desativada.matriz!.celulas[0].obrigacoes![2].desativacao = { motivo: 'Fora do escopo', origem: 'Page', em: '2026-12-07T15:00:00Z' };
    expect(obrigacoesEditadas(antes.matriz, desativada.matriz)).toBe(1);
    const removida = structuredClone(antes); removida.matriz!.celulas[0].obrigacoes!.splice(2, 1);
    expect(obrigacoesEditadas(antes.matriz, removida.matriz)).toBe(1);
    const reatribuida = structuredClone(antes); reatribuida.matriz!.celulas[0].responsaveis = [{ id: 'item-3', item: 3 }];
    expect(obrigacoesEditadas(antes.matriz, reatribuida.matriz)).toBe(0);
    expect(celulasAlteradas(antes.matriz, reatribuida.matriz)).toEqual(['imp-page']);
  });
  it('o motivo da obsolescência nomeia a obrigação e a revisão, e a justificativa da célula não derruba nada', () => {
    const antes = documentoDeTesteV2(), depois = structuredClone(antes);
    depois.matriz!.celulas[0].obrigacoes![2].texto = 'Outra coisa';
    const historico = [revisaoDeTeste(antes), revisaoDeTeste(depois, 2)];
    const terceira = registroDeTeste({ obrigacao: 'imp-page.3' }).registro!;
    expect(registroVigente(terceira!, historico)).toBe(false);
    expect(motivoDaObsolescencia(terceira!, historico)).toBe('Obrigação imp-page.3 ou atribuição da célula alterada na revisão 2.');
    expect(registroVigente(registroDeTeste({ obrigacao: 'imp-page.2' }).registro!, historico)).toBe(true);
    const contexto = structuredClone(antes); contexto.matriz!.celulas[0].justificativa = 'Outro contexto';
    expect(registroVigente(terceira!, [revisaoDeTeste(antes), revisaoDeTeste(contexto, 2)])).toBe(true);
  });
  it('o estado por obrigação: aceite vigente vale como aceito, parcial e não atendido ficam a aceitar, e a célula é o pior', () => {
    const d = documentoDeTesteV2(), c = d.matriz!.celulas[0], historico = [revisaoDeTeste(d)];
    const aceite = { tipo: 'aceite' as const, resultado: 'aceito' as const, justificativa: 'Conferido', motivo: 'Conferido', autor: 'demonstracao', em: '2026-12-07T12:00:00Z', evento: undefined };
    const registros = [registroDeTeste(), registroDeTeste({ obrigacao: 'imp-page.2', resultado: 'parcial' }), registroDeTeste({ obrigacao: 'imp-page.3', resultado: 'nao-atendido' })].map((x, i) => revisaoDeTeste(x, i + 1));
    expect(estadoDaObrigacao(c, 'imp-page.1', registros, historico)).toBe('Comprovado');
    expect(estadoDaObrigacao(c, 'imp-page.2', registros, historico)).toBe('Parcial');
    expect(estadoDaObrigacao(c, 'imp-page.3', registros, historico)).toBe('Não atendido');
    expect(estadoDaCelula(c, registros, historico)).toBe('Não atendido');
    expect(situacaoDaCelula(c, registros, historico)).toMatchObject({ rotulo: 'Falta 2 de 3', acao: 'Aceitar ou avaliar', pendentes: 2, total: 3 });
    expect(pendentesDa(c, registros, historico).map(o => o.id)).toEqual(['imp-page.2', 'imp-page.3']);
    const comAceite = [...registros, revisaoDeTeste(registroDeTeste({ ...aceite, obrigacao: 'imp-page.2' }), 4)];
    expect(estadoDaObrigacao(c, 'imp-page.2', comAceite, historico)).toBe('Aceito');
    expect(situacaoDaCelula(c, comAceite, historico)).toMatchObject({ rotulo: 'Falta 1 de 3', acao: 'Aceitar ou avaliar', pendentes: 1 });
    // Editar a obrigação aceita torna o aceite obsoleto e a obrigação volta a avaliar.
    const editada = structuredClone(d); editada.matriz!.celulas[0].obrigacoes![1].texto = 'Outra coisa';
    expect(estadoDaObrigacao(c, 'imp-page.2', comAceite, [revisaoDeTeste(d), revisaoDeTeste(editada, 2)])).toBe('A avaliar · revisão alterada');
    expect(aceiteVigente('imp-page', 'imp-page.2', comAceite, [revisaoDeTeste(d), revisaoDeTeste(editada, 2)])).toBeNull();
  });
  it('os rótulos pela ação, os mesmos do desktop, e a célula de uma obrigação só com o rótulo dela', () => {
    expect(acaoDoEstado('Comprovado')).toBe('Conferido'); expect(acaoDoEstado('Aceito')).toBe('Aceito'); expect(tomDaAcao('Aceito')).toBe(tomDaAcao('Conferido'));
    expect(acaoDoEstado('Parcial')).toBe('Aceitar ou avaliar'); expect(acaoDoEstado('Não atendido')).toBe('Aceitar ou avaliar');
    expect(acaoDoEstado('')).toBe('Falta implementar'); expect(acaoDoEstado('A avaliar')).toBe('Falta avaliar');
    const d = documentoDeTeste(), [page, api] = d.matriz!.celulas, historico = [revisaoDeTeste(d)];
    expect(situacaoDaCelula(page, [], historico)).toMatchObject({ rotulo: 'Falta implementar', acao: 'Falta implementar', pendentes: 1, total: 1 });
    expect(situacaoDaCelula({ ...page, aplicavel: false }, [], historico)).toMatchObject({ rotulo: 'Não se aplica', pendentes: 0 });
    expect(situacaoDaCelula(page, [revisaoDoRegistro()], historico).rotulo).toBe('Conferido');
    expect(situacaoDaCelula(page, [revisaoDoRegistro({ resultado: 'parcial' })], historico).rotulo).toBe('Aceitar ou avaliar');
    expect(situacaoDaCelula(api, [revisaoDoRegistro({ celula: 'imp-api', responsavel: 'item-2', resultado: 'parcial' })], historico).rotulo).toBe('Aceitar ou avaliar');
    expect(situacaoDaCelula(api, [revisaoDoRegistro({ celula: 'imp-api', responsavel: 'item-2', tipo: 'implementacao', evento: undefined })], historico).rotulo).toBe('Falta avaliar');
    const v2 = documentoDeTesteV2(), c = v2.matriz!.celulas[0];
    const resolvida = [revisaoDoRegistro(), revisaoDoRegistro({ obrigacao: 'imp-page.2' }, 2), revisaoDoRegistro({ obrigacao: 'imp-page.3', resultado: 'nao-atendido' }, 3),
      revisaoDoRegistro({ tipo: 'aceite', resultado: 'aceito', obrigacao: 'imp-page.3', justificativa: 'Conferido', motivo: 'Conferido', autor: 'demonstracao', em: '2026-12-07T12:00:00Z', evento: undefined }, 4)];
    // "Aceito por você" só para quem fez o aceite: outro usuário, ou sem login, lê "Aceito".
    expect(situacaoDaCelula(c, resolvida, [revisaoDeTeste(v2)], 'demonstracao')).toMatchObject({ rotulo: 'Aceito por você', acao: 'Aceito por você', pendentes: 0 });
    expect(situacaoDaCelula(c, resolvida, [revisaoDeTeste(v2)], 'colega')).toMatchObject({ rotulo: 'Aceito', acao: 'Aceito', pendentes: 0 });
    expect(situacaoDaCelula(c, resolvida, [revisaoDeTeste(v2)]).rotulo).toBe('Aceito');
    const aceiteDeOutro = [...resolvida.slice(0, 3), revisaoDoRegistro({ tipo: 'aceite', resultado: 'aceito', obrigacao: 'imp-page.3', justificativa: 'Conferido', motivo: 'Conferido', autor: 'colega', em: '2026-12-07T12:00:00Z', evento: undefined }, 4)];
    expect(situacaoDaCelula(c, aceiteDeOutro, [revisaoDeTeste(v2)], 'demonstracao').rotulo).toBe('Aceito');
    expect(estadoDaCelula(c, resolvida, [revisaoDeTeste(v2)])).toBe('Aceito');
    expect(situacaoDaCelula({ ...c, obrigacoes: c.obrigacoes!.slice(0, 1) }, resolvida, [revisaoDeTeste(v2)]).rotulo).toBe('Conferido');
    // Célula aplicável sem obrigação ativa não tem o que contar; a desativada sai do resumo.
    const desativada = { ...c, obrigacoes: [c.obrigacoes![0], c.obrigacoes![1], { ...c.obrigacoes![2], desativacao: { motivo: 'Fora do escopo', origem: 'decisão do dev', em: '2026-12-07T12:00:00Z' } }] };
    expect(situacaoDaCelula(desativada, [], [revisaoDeTeste(v2)]).total).toBe(2);
    expect(situacaoDaCelula({ ...c, obrigacoes: c.obrigacoes!.map(o => ({ ...o, desativacao: { motivo: 'm', origem: 'o', em: '2026-12-07T12:00:00Z' } })) }, [], [revisaoDeTeste(v2)]).rotulo).toBe('Falta implementar');
  });
  it('valida o contrato 2: a ".1" sempre presente, ids célula.N, desativação com motivo e célula aplicável com obrigação ativa', () => {
    const c = documentoDeTesteV2().matriz!.celulas[0];
    expect(validarCelula(c)).toBe('');
    expect(validarCelula({ ...c, obrigacoes: c.obrigacoes!.slice(1) })).toMatch(/conservar a obrigação imp-page\.1/);
    expect(validarCelula({ ...c, obrigacoes: [...c.obrigacoes!, { ...c.obrigacoes![0], id: 'imp-page.04' }] })).toMatch(/imp-page\.N/);
    expect(validarCelula({ ...c, obrigacoes: [...c.obrigacoes!, { ...c.obrigacoes![0], id: 'outra.2' }] })).toMatch(/imp-page\.N/);
    expect(validarCelula({ ...c, obrigacoes: [c.obrigacoes![0], { ...c.obrigacoes![1], desativacao: { motivo: ' ', origem: 'o', em: '2026-12-07T12:00:00Z' } }, c.obrigacoes![2]] })).toMatch(/Desativar obrigação exige motivo/);
    expect(validarCelula({ ...c, obrigacoes: c.obrigacoes!.map(o => ({ ...o, desativacao: { motivo: 'm', origem: 'o', em: '2026-12-07T12:00:00Z' } })) })).toMatch(/ao menos uma obrigação ativa/);
    expect(validarCelula({ ...c, obrigacoes: [c.obrigacoes![0], { ...c.obrigacoes![1], texto: ' ' }, c.obrigacoes![2]] })).toMatch(/Informe obrigação/);
    expect(proximoIdDeObrigacao(c)).toBe('imp-page.4');
    expect(proximoIdDeObrigacao(documentoDeTeste().matriz!.celulas[0])).toBe('imp-page.2');
  });
  it('o rascunho do contrato 2 é lido como o do contrato 1; contrato desconhecido é descartado', () => {
    const d = documentoDeTesteV2();
    sessionStorage.setItem('mx-rascunho-v2', JSON.stringify({ edicao: { versaoEsperada: 1, documento: d }, base: d }));
    expect(lerRascunho('mx-rascunho-v2')?.edicao.documento.contrato).toBe(2);
    sessionStorage.setItem('mx-rascunho-v1', JSON.stringify({ edicao: { versaoEsperada: 1, documento: documentoDeTeste() }, base: documentoDeTeste() }));
    expect(lerRascunho('mx-rascunho-v1')?.edicao.documento.contrato).toBe(1);
    sessionStorage.setItem('mx-rascunho-v3', JSON.stringify({ edicao: { versaoEsperada: 1, documento: { ...d, contrato: 3 } }, base: d }));
    expect(lerRascunho('mx-rascunho-v3')).toBeNull();
    expect(lerRascunho('mx-rascunho-vazio')).toBeNull();
  });
});
