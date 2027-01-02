import { createHash } from 'node:crypto';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ReferenciaDeProposta } from '../api/projetos';
import type {
  CatalogoNomeado, ColaboradorResumo, Conta, ConvencaoDaEmpresa, DemonstracaoResumo, EmpresaDoGestor, EmpresaResumo, GrupoDeErroDetalhe, GrupoDeErroResumo,
  ItemDaEmpresa, ItemEditavel, LoginResponse, MaquinaResumo, Pagina, EventoDoLog, PedidoDeDemonstracao, QualidadeResposta, QuantidadeResposta,
  EstadoDoRelato, RelatoDetalhe, RelatoResumo, RenovacaoDoPlano, RelatorioDePublicacao, ReleaseDoCatalogo, RepositorioDaEmpresa, RoiResposta, UsuarioDaEmpresa, UsuarioEditado, UsuarioNovo, UsuarioResumo, VersaoDoDevKit,
  AcessosDoDesign, PapelDeAcessoAoDesign, ProjetoDeDesign, UsoDoDesign, VersaoDeDesign, Vitrine,
  AnexoDoItem, DetalheDaLicenca, DiferencasDoItem, HistoricoDoItem, UtilidadeResposta,
  EventoDaProvisao, FilaDoUsuario, PermissaoDeProvisao, RecursoProvisionado,
  PrecoDoPlano, RecursoDoPlano, UsuarioDoPlano, AssinaturaDaConta, TrocaDaForma, FormaDeCompra, PlanoDoUsuario, VendaDoSite,
  AmbienteDoGateway, ChavePix, CheckoutCriado, Compra, CompraDoAdmin, FormaDePagamento, SituacaoDaCompra,
  EnvioDeEmail, EstadoDoEmail, Lead, LeadResumo, TotaisDosLeads,
  EnvioDaNovidade, Novidade, NovidadePublica,
} from '../api/tipos';

/** A raiz da API nos testes (o VITE_API_URL do vite.config.ts). */
export const API = 'http://api.test';

/** A identidade do projeto no cache do dev.kit, a mesma regra da API (DesignV1.IdentidadeDoCache). */
export const identidadeDoCache = (chave: string) =>
  `${(chave.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+|-+$/g, '') || 'projeto').slice(0, 48)}-${createHash('sha256').update(chave).digest('hex').slice(0, 16)}`;

/**
 * (projeto visual · item 5) O que <c>POST /api/design/propostas</c> devolve: dos projetos, só os de identidade pedida, com a
 * tela e a versão de mesmo número de cada referência — a conferência (tipo e hash) fica com quem pediu.
 */
export function propostasDoDesign(projetos: ProjetoDeDesign[], referencias: ReferenciaDeProposta[]): ProjetoDeDesign[] {
  const pares = new Set(referencias.map((r) => `${r.projeto}|${r.tela}|${r.versao}`));
  return projetos
    .map((p) => ({ ...p, telas: p.telas
      .map((t) => ({ ...t, versoes: t.versoes.filter((v) => pares.has(`${identidadeDoCache(p.chave)}|${t.id}|${v.numero}`)) }))
      .filter((t) => t.versoes.length > 0) }))
    .filter((p) => p.telas.length > 0);
}

export const tokenValido = (deveTrocarSenha = false): LoginResponse => ({
  token: deveTrocarSenha ? 'token-troca' : 'token-ok',
  expiraEm: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  deveTrocarSenha,
  login: 'admin',
  ehAdmin: true,
  papel: 'admin',
  empresa: null,
});

/** (projeto sync) Os recursos que o login do Pro (e do admin) traz. */
export const RECURSOS_DO_PRO: RecursoDoPlano[] = ['controle-remoto', 'projetos', 'design'];

/** O gestor da Empresa A (US #381): vê só a empresa dele. No Pro (projeto sync), como os cenários do Board e dos projetos. */
export const tokenDoGestor = (): LoginResponse => ({
  ...tokenValido(), token: 'token-gestor', login: 'gestor.a', ehAdmin: false, papel: 'gestor', empresa: 'Empresa A',
  plano: 'pro', recursos: RECURSOS_DO_PRO,
});

export const colaboradores: ColaboradorResumo[] = [
  { maquinaId: 1, colaborador: 'Ana Souza', apelido: 'máquina a1b2c3d4', empresa: 'Empresa A', versaoDevKit: '1.4.0', consentiuEm: '2026-10-01T10:00:00Z', ultimoEnvioEm: '2026-10-03T10:00:00Z' },
  { maquinaId: 3, colaborador: '', apelido: 'máquina k1l2m3n4', empresa: 'Empresa A', versaoDevKit: '1.4.0', consentiuEm: '2026-10-02T10:00:00Z', ultimoEnvioEm: null },
];

export const empresa: EmpresaResumo = {
  id: 4, nome: 'Empresa A', plano: 'Empresarial', assentos: 10, codigoDeAdesao: 'DK-7QH4-M2XA', colaboradores: 2, criadaEm: '2026-10-01T10:00:00Z',
  gestor: null, assentosEmUso: 3,
  dados: {
    cnpj: '11222333000181', segmento: 'Software / ERP', cidade: 'São Paulo', uf: 'SP', contato: 'gestor@empresa-a.com.br', telefone: '', site: '',
    contratoAte: '2027-03-16', alteradaEm: '2026-10-22T10:00:00Z', alteradaPor: 'admin',
  },
};

/** A segunda empresa (US #461): já tem gestor e o único assento ocupado. */
export const outraEmpresa: EmpresaResumo = {
  id: 5, nome: 'Empresa B', plano: 'Individual', assentos: 1, codigoDeAdesao: 'DK-B0B0-0001', colaboradores: 1, criadaEm: '2026-10-05T10:00:00Z',
  gestor: 'gestor.b', assentosEmUso: 1,
};

/** As empresas criadas e os gestores convidados pelo admin no servidor de mentira. */
export const cadastros: { empresas: unknown[]; gestores: { empresa: string; login: string }[] } = { empresas: [], gestores: [] };

export const maquinas: MaquinaResumo[] = [
  { id: 1, maquinaId: 'a1b2c3d4e5', apelido: 'máquina a1b2c3d4', versaoDevKit: '1.4.0', registradaEm: '2026-10-01T10:00:00Z', ultimoEnvioEm: '2026-10-03T10:00:00Z', eventos: 12 },
  { id: 2, maquinaId: 'f6g7h8i9j0', apelido: 'máquina f6g7h8i9', versaoDevKit: '1.4.0', registradaEm: '2026-10-01T10:00:00Z', ultimoEnvioEm: null, eventos: 0 },
];

export const quantidade: QuantidadeResposta = {
  de: '2026-09-04', ate: '2026-10-03', sessoes: 3, turnos: 8, fluxos: 2, ferramentas: 41, comandosDelegados: 5, arquivosAlterados: 17,
  maquinasAtivas: 1, maquinasRegistradas: 2,
  serieDiaria: [
    { dia: '2026-10-02', sessoes: 1, turnos: 3, fluxos: 1, ferramentas: 20, comandosDelegados: 2, arquivosAlterados: 7 },
    { dia: '2026-10-03', sessoes: 2, turnos: 5, fluxos: 1, ferramentas: 21, comandosDelegados: 3, arquivosAlterados: 10 },
  ],
};

export const qualidade: QualidadeResposta = {
  de: '2026-09-04', ate: '2026-10-03', turnos: 8, turnosComFalha: 2, taxaDeFalha: 0.25, duracaoMediaDoTurnoMs: 42500,
  falhasPorCausa: [{ causa: 'limite-de-uso', quantidade: 2 }], avaliacoes: 2, notaMedia: 91.5,
  objetivosCumpridos: 1, objetivosRecusados: 1, razaoCumpridosRecusados: 1, turnosPorObjetivoCumprido: 8,
  // US #405: os cartões Impasses e Árbitro.
  impasses: {
    detectados: 3, porOrigem: [{ recorte: 'mensagem-parada', quantidade: 2 }, { recorte: 'objetivo-parado', quantidade: 1 }],
    minutosParadoNaDeteccao: 32.5, destravados: 2, minutosAteDestravar: 12,
    comoDestravaram: [{ recorte: 'arbitro-reagiu', quantidade: 1 }, { recorte: 'dev-falou', quantidade: 1 }],
  },
  arbitro: {
    acoes: 7, cobrancas: 4, cobrancasPorRegra: [{ recorte: 'Arquivos alterados no turno', quantidade: 3 }, { recorte: '', quantidade: 1 }],
    corrigidas: 3, taxaDeCorrecao: 0.75, escaladasAoDev: 1,
    porAcao: [{ recorte: 'cobrou', quantidade: 4 }, { recorte: 'corrigido', quantidade: 3 }],
  },
};

/** A qualidade de um período sem turno, nota nem objetivo: todo divisor é zero. */
export const qualidadeVazia: QualidadeResposta = {
  ...qualidade, turnos: 0, turnosComFalha: 0, taxaDeFalha: null, duracaoMediaDoTurnoMs: null, falhasPorCausa: [],
  avaliacoes: 0, notaMedia: null, objetivosCumpridos: 0, objetivosRecusados: 0, razaoCumpridosRecusados: null, turnosPorObjetivoCumprido: null,
  impasses: { detectados: 0, porOrigem: [], minutosParadoNaDeteccao: null, destravados: 0, minutosAteDestravar: null, comoDestravaram: [] },
  arbitro: { acoes: 0, cobrancas: 0, cobrancasPorRegra: [], corrigidas: 0, taxaDeCorrecao: null, escaladasAoDev: 0, porAcao: [] },
};

/** A última versão do dev.kit (US #405), como a API a devolve da GitHub Release. */
export const versao: VersaoDoDevKit = {
  versao: 136, tag: 'v136', nome: 'dev.kit 136', publicadaEm: '2026-10-09T18:00:00Z', destaques: ['"Precisa de você" no Board'],
  tamanhoBytes: 52_428_800, sha256: 'ab'.repeat(32), urlDownload: '/api/versoes/136/download', loginObrigatorio: false,
};

/** O dev da gestão de usuários (US #405): entra no app, mas não no painel. */
export const tokenDoDev = (): LoginResponse => ({
  ...tokenValido(), token: 'token-dev', login: 'ana.dev', ehAdmin: false, papel: 'dev', empresa: null,
  plano: 'pro', recursos: RECURSOS_DO_PRO,
});

/** (projeto sync) O usuário no plano Básico, o padrão da API: o login não traz nenhum recurso do site. */
export const tokenDoDevBasico = (): LoginResponse => ({ ...tokenDoDev(), token: 'token-dev-basico', login: 'bia.demo', plano: 'basico', recursos: [] });

/** (projeto sync) O gestor no plano Básico. */
export const tokenDoGestorBasico = (): LoginResponse => ({ ...tokenDoGestor(), token: 'token-gestor-basico', plano: 'basico', recursos: [] });

/** (projeto sync) Os preços que o admin gravou (GET /api/planos/precos). */
export const precosDosPlanos: PrecoDoPlano[] = [
  { plano: 'basico', periodicidade: 'mensal', valor: 39, moeda: 'BRL', alteradoEm: '2026-12-17T09:00:00Z' },
  { plano: 'basico', periodicidade: 'anual', valor: 390, moeda: 'BRL', alteradoEm: '2026-12-17T09:00:00Z' },
  { plano: 'pro', periodicidade: 'mensal', valor: 79, moeda: 'BRL', alteradoEm: '2026-12-17T09:00:00Z' },
  { plano: 'pro', periodicidade: 'anual', valor: 790, moeda: 'BRL', alteradoEm: '2026-12-17T09:00:00Z' },
];

/**
 * (bugs-v9, item 3) A Venda no site (GET /api/planos/venda): os ligados e o teto. O que foi desligado tem o autor e a hora; o
 * `permitidas` é o teto da configuração (Pagamentos:Asaas:Formas).
 */
export const vendaDoSite = (
  planos: PlanoDoUsuario[] = ['basico', 'pro'], formas: FormaDeCompra[] = ['pix', 'cartao'], permitidas: FormaDeCompra[] = ['pix', 'cartao'],
): VendaDoSite => ({
  planos: (['basico', 'pro'] as const).map((id) => ({ id, ligado: planos.includes(id), permitido: true,
    alteradoEm: planos.includes(id) ? null : '2026-12-29T10:00:00Z', alteradoPor: planos.includes(id) ? null : 'admin' })),
  formas: (['pix', 'cartao'] as const).map((id) => ({ id, ligado: formas.includes(id), permitido: permitidas.includes(id),
    alteradoEm: formas.includes(id) ? null : '2026-12-29T10:00:00Z', alteradoPor: formas.includes(id) ? null : 'admin' })),
});

/** (projeto sync) Os usuários da aba Planos do admin (GET /api/planos). */
export const usuariosDosPlanos = (): UsuarioDoPlano[] => [
  { id: 1, login: 'admin', nome: '', papel: 'admin', empresaId: null, empresa: null, plano: 'basico', recursos: RECURSOS_DO_PRO, alteradoEm: null, alteradoPor: null },
  { id: 2, login: 'bia.demo', nome: 'Bia Demonstração', papel: 'dev', empresaId: 4, empresa: 'Empresa A', plano: 'basico', recursos: [], alteradoEm: null, alteradoPor: null },
  { id: 3, login: 'gestor.a', nome: '', papel: 'gestor', empresaId: 4, empresa: 'Empresa A', plano: 'pro', recursos: RECURSOS_DO_PRO, alteradoEm: '2026-12-17T10:20:00Z', alteradoPor: 'admin' },
];

/** Os usuários da lista do admin (US #405). */
export const usuarios: UsuarioResumo[] = [
  {
    id: 1, login: 'admin', nome: '', papel: 'admin', empresaId: null, empresa: null, bloqueado: false, bloqueadoAte: null, deveTrocarSenha: false, criadoEm: '2026-10-01T10:00:00Z',
    licenca: { tipo: 'admin', situacao: 'sem-prazo', validaAte: null, diasRestantes: null, inicio: '2026-10-01T10:00:00Z', definidaPeloAdmin: false, ultimoUso: null },
  },
  {
    id: 2, login: 'ana.dev', nome: 'Ana Souza', papel: 'dev', empresaId: 4, empresa: 'Empresa A', bloqueado: false, bloqueadoAte: null, deveTrocarSenha: true, criadoEm: '2026-10-02T10:00:00Z',
    licenca: { tipo: 'trial', situacao: 'vencendo', validaAte: '2026-10-28T23:59:59Z', diasRestantes: 3, inicio: '2026-10-02T10:00:00Z', definidaPeloAdmin: true, ultimoUso: '2026-10-25T11:42:00Z' },
    ultimoLogin: '2026-10-25T11:40:00Z',
  },
];

// ----- US #687 -----

/** O painel de utilidade (GET /api/dashboard/utilidade). */
export const utilidade: UtilidadeResposta = {
  de: '2026-09-26', ate: '2026-10-25',
  saude: {
    tasksParadas: { quantidade: 6, novos24h: 4, maisAntigo: '2026-10-08T10:00:00Z', itens: [] },
    perguntas: { quantidade: 10, novos24h: 2, maisAntigo: '2026-10-22T10:00:00Z', itens: [] },
    fechamentos: { quantidade: 2, novos24h: 1, maisAntigo: '2026-10-24T10:00:00Z', itens: ['#669', '#585'] },
    maquinas: { quantidade: 1, novos24h: 1, maisAntigo: '2026-10-25T10:00:00Z', itens: ['máquina a1b2c3d4: disco 8 MB · memória 124 MB livres'] },
  },
  resultado: {
    aprovadas: 14, integradas: 11, aprovadasNaSemana: 11, percentualNaPrimeira: 57, variacaoNaPrimeira: 9, notaMedia: 91, rodadasAteANota: 2.1,
    medianaAteAprovacaoMinutos: 400, variacaoDaMedianaMinutos: 110, percentualEsperandoDev: 62, turnosPorEntrega: 17.7, turnos: 248, comandosDelegados: 63,
    arquivosAlterados: 296,
  },
  turnosPorDesfecho: [
    { dia: '2026-10-24', trabalhou: 9, esperouDev: 2, limiteDeUso: 1, falhou: 1 },
    { dia: '2026-10-25', trabalhou: 5, esperouDev: 1, limiteDeUso: 0, falhou: 2 },
  ],
  ondeTravam: [
    { causa: 'Esperou processo em segundo plano que morreu', vezes: 9, selo: 'sugestão #3', tipoDoSelo: 'sugestao' },
    { causa: 'Pergunta sem chegar ao dev', vezes: 7, selo: 'corrigido #568', tipoDoSelo: 'corrigido' },
  ],
  adocao: { usuariosAtivos: 3, usuariosCadastrados: 4, maquinasAtivas: 4, maquinasRegistradas: 5, maquinasSemLogin: 1 },
};

/** A licença da Ana (GET /api/usuarios/2/licenca). */
export const licencaDaAna: DetalheDaLicenca = {
  usuarioId: 2, login: 'ana.dev', nome: 'Ana Souza', papel: 'dev', empresa: 'Empresa A', licenca: usuarios[1].licenca!,
  historico: [
    { em: '2026-10-21T10:00:00Z', acao: 'renovada', descricao: 'login renovou a licença do dev.kit até 28/10/2026', motivo: '', autor: 'ana.dev' },
    { em: '2026-10-14T10:00:00Z', acao: 'definida', descricao: 'validade até 28/10/2026 · trial', motivo: 'trial de 14 dias', autor: 'admin' },
  ],
};

/** O catálogo da edição de artefato: a skill do básico com o rascunho da v2. */
export const itemDoBasico: ItemEditavel = {
  id: 31, tipo: 'skill', nome: 'compilar-net-framework', descricao: 'Compilar projetos .NET Framework', categoria: '.NET', hash: 'h31', versaoPublicada: 1,
  situacao: 'alterado', alteradoEm: '2026-10-25T11:58:00Z', alteradoPor: 'admin', dependencias: [], conteudo: null, catalogo: 'basico', escopo: 'base', stack: '',
  ruleDeImpacto: false,
};

export const diferencasDoItem: DiferencasDoItem = {
  versaoPublicada: 1, publicado: '---\nname: compilar-net-framework\n---\n\n1. Ache o MSBuild.', rascunho: '', adicionadas: 1, removidas: 0,
  linhas: [{ tipo: 'igual', texto: '---', numero: 1 }, { tipo: 'adicionada', texto: '3. Use -m:1 -nodeReuse:false', numero: 7 }],
};

export const historicoDoItem: HistoricoDoItem[] = [
  { em: '2026-10-25T11:58:00Z', acao: 'rascunho', versao: 1, release: '', autor: 'admin' },
  { em: '2026-10-23T10:00:00Z', acao: 'publicado', versao: 1, release: 'catalogo-v1', autor: 'admin' },
];

export const anexosDoItem: AnexoDoItem[] = [{ id: 1, nome: 'exemplo.log', tipoDeConteudo: 'text/plain', tamanhoBytes: 2048, autor: 'admin', em: '2026-10-24T10:00:00Z' }];

/** O que chegou às rotas de escrita da gestão de usuários (o corpo, ou a ação). */
export const gestaoDeUsuarios: { metodo: string; caminho: string; corpo: unknown }[] = [];

/** Os downloads do zip que chegaram ao servidor de mentira, com o Authorization de cada um. */
export const downloads: (string | null)[] = [];

export const eventos: Pagina<EventoDoLog> = {
  itens: [{ eventId: 'e1', maquinaId: 1, apelido: 'máquina a1b2c3d4', tipo: 'TurnoExecutado', sessaoId: 's1', quantidade: 1, valor: 42500, detalhe: 'claude', em: '2026-10-03T10:00:00Z' }],
  total: 1, numeroDaPagina: 1, tamanho: 20,
};

export const demonstracao: DemonstracaoResumo = {
  id: 7, nome: 'Ana Souza', email: 'ana@empresa.com.br', empresa: 'Empresa X', mensagem: 'Quero ver o fluxo com avaliadores.',
  recebidoEm: '2026-10-03T10:00:00Z', consentimentoEm: '2026-10-03T10:00:00Z',
};

export const demonstracoes: Pagina<DemonstracaoResumo> = { itens: [demonstracao], total: 1, numeroDaPagina: 1, tamanho: 10 };

/** Um grupo de exceção não classificada (US #381). */
export const grupoDeErro: GrupoDeErroResumo = {
  id: 5, assinatura: 'abc123', tipo: 'System.InvalidOperationException', estado: 'Novo', resolvidoNaVersao: null,
  ocorrencias: 3, maquinas: 2, primeiraVersao: '1.4.0', ultimaVersao: '1.4.2',
  primeiroVistoEm: '2026-10-01T10:00:00Z', ultimoVistoEm: '2026-10-03T10:00:00Z',
};

export const erros: Pagina<GrupoDeErroResumo> = { itens: [grupoDeErro], total: 1, numeroDaPagina: 1, tamanho: 10 };

/** O detalhe do grupo — o trace como o dev.kit o manda: sem caminhos. */
export const erroDetalhe: GrupoDeErroDetalhe = {
  grupo: grupoDeErro,
  trace: 'System.InvalidOperationException: Sequence contains no elements\n   at GitKit.Core.Services.Planejador.Escolher() linha 42',
  ocorrencias: [{ eventId: 'x1', apelido: 'máquina a1b2c3d4', versaoDevKit: '1.4.2', trace: '…', em: '2026-10-03T10:00:00Z' }],
  porDia: [{ dia: '2026-10-01', quantidade: 1 }, { dia: '2026-10-03', quantidade: 2 }],
  versoes: ['1.4.0', '1.4.2'],
  maquinas: ['máquina a1b2c3d4', 'máquina f6g7h8i9'],
};

/** O ROI por work item (US #387): uma US encerrada e um Bug aberto (sem turno: horas/turno nulo). */
export const roi: RoiResposta = {
  de: '2026-09-04', ate: '2026-10-03',
  itens: [
    {
      maquinaId: 1, apelido: 'máquina a1b2c3d4', colaborador: 'Ana Souza', workItem: 387, tipo: 'User Story', estado: 'Closed',
      de: '2026-10-01', ate: '2026-10-04', turnosDoAgente: 42, sessoes: 3, horas: 31.5, horasNoBoard: 30, horasNoTimesheet: 31.5,
      horasPorTurno: 0.75, leadTimeDias: 3.5, aberto: false, pullRequests: 2, pullRequestsMergeadas: 1, atualizadoEm: '2026-10-03T13:01:07Z',
    },
    {
      maquinaId: 2, apelido: 'máquina f6g7h8i9', colaborador: '', workItem: 401, tipo: 'Bug', estado: 'Active',
      de: '2026-10-02', ate: '2026-10-03', turnosDoAgente: 0, sessoes: 1, horas: 2, horasNoBoard: 2, horasNoTimesheet: null,
      horasPorTurno: null, leadTimeDias: null, aberto: true, pullRequests: 0, pullRequestsMergeadas: 0, atualizadoEm: '2026-10-02T10:00:00Z',
    },
  ],
  totais: { itens: 2, turnos: 42, horas: 33.5, leadTimeMedioDias: 3.5, pullRequests: 2, pullRequestsMergeadas: 1 },
};

// ----- US #425: o catálogo, a conta e a compra -----

/** A vitrine do catálogo básico. */
export const vitrine: Vitrine = {
  versao: 2, publicadaEm: '2026-10-08T12:00:00Z',
  grupos: [
    { tecnologia: 'Angular', itens: [{ tipo: 'skill', nome: 'compilar-angular', descricao: 'Compila o Angular', tecnologia: 'Angular', versao: 1 }] },
    { tecnologia: 'Git', itens: [
      { tipo: 'skill', nome: 'revisar-alteracoes', descricao: 'Revisa antes do commit', tecnologia: 'Git', versao: 2 },
      { tipo: 'fluxo', nome: 'tarefa-avulsa', descricao: 'Uma tarefa sem work item', tecnologia: 'Git', versao: 1 },
    ] },
  ],
};

/** As releases do catálogo básico (a aba Releases do admin). */
export const releasesDoCatalogo: ReleaseDoCatalogo[] = [
  { versao: 2, tag: 'catalogo-v2', nome: 'Catálogo 2', publicadaEm: '2026-10-08T12:00:00Z', itens: 4, retirados: 1, tamanhoBytes: 3_145_728, sha256: 'b'.repeat(64) },
  { versao: 1, tag: 'catalogo-v1', nome: 'Catálogo 1', publicadaEm: '2026-10-02T12:00:00Z', itens: 1, retirados: 0, tamanhoBytes: 1_048_576, sha256: null },
];

// ----- US #461: os catálogos nomeados -----

/** O básico (vale para todas as empresas) e um catálogo do admin, relacionado à Empresa A e ainda sem release. */
export const catalogoBasico: CatalogoNomeado = {
  id: 1, slug: 'basico', nome: 'Catálogo básico', descricao: 'O que vem com o dev.kit.', basico: true, versao: 2,
  publicadaEm: '2026-10-08T12:00:00Z', itens: 4, pendentes: 0, empresas: [], criadoEm: '2026-10-01T10:00:00Z',
};

export const catalogoUau: CatalogoNomeado = {
  id: 2, slug: 'equipe-uau', nome: 'Equipe UAU', descricao: 'As skills do time do UAU.', basico: false, versao: 0, publicadaEm: null,
  itens: 2, pendentes: 2, empresas: [{ id: 4, nome: 'Empresa A', relacionadaEm: '2026-10-09T10:00:00Z' }], criadoEm: '2026-10-09T09:00:00Z',
};

/** Os itens do catálogo Equipe UAU: a skill e o fluxo que a usa, os dois nunca publicados. */
export const itensDoCatalogo: ItemEditavel[] = [
  {
    id: 21, tipo: 'skill', nome: 'compilar-uau', descricao: 'Compila o UAU', categoria: 'UAU', hash: 'h1', versaoPublicada: 0, situacao: 'novo',
    alteradoEm: '2026-10-09T11:00:00Z', alteradoPor: 'admin', dependencias: [], conteudo: null,
  },
  {
    id: 22, tipo: 'fluxo', nome: 'entrega-uau', descricao: 'A entrega do UAU', categoria: 'UAU', hash: 'h2', versaoPublicada: 0, situacao: 'novo',
    alteradoEm: '2026-10-09T11:30:00Z', alteradoPor: 'admin', dependencias: ['skill:compilar-uau'], conteudo: null,
  },
];

/** O conteúdo guardado da skill compilar-uau — o SkillJson do dev.kit. */
export const conteudoDaSkill = JSON.stringify({
  name: 'compilar-uau', description: 'Compila o UAU', content: '# Compilar\nRode o build do UAU.', arguments: ['branch'], repositories: [],
  isCommand: true, isBackground: false, isPinned: false,
}, null, 2);

/** O envelope devkit-fluxo do entrega-uau: a task e a etapa que roda a skill. */
export const fluxoDeExemplo = {
  formato: 'devkit-fluxo', versao: 1, nome: 'entrega uau', descricao: 'Compila e entrega o UAU.',
  desenho: {
    nodes: [
      { id: 'task', kind: 'Task', title: 'Task', skillName: '' },
      { id: 'e1', kind: 'Step', title: 'compilar-uau', skillName: 'compilar-uau' },
    ],
    links: [{ from: 'task', fromPort: 'next', to: 'e1', kind: 'Sequence' }],
  },
  agentes: [],
  planos: [],
};

/** A conferência da publicação do Equipe UAU: pode publicar a v1. */
export const relatorioDePublicacao: RelatorioDePublicacao = {
  slug: 'equipe-uau', versaoAtual: 0, proxima: 1, podePublicar: true, minDevKit: 136,
  mudancas: ['+ skill:compilar-uau v1', '+ fluxo:entrega-uau v1'], problemas: [],
};

/** O manifesto de uma release (o formato do dev.kit, resumido). */
export const manifestoDaRelease = { catalogo: 2, minDevKit: 130, itens: [{ tipo: 'skill', nome: 'revisar-alteracoes', versao: 2, catalogo: 2 }] };

/** A release que a publicação do catálogo grava (a primeira dele). */
const releaseNova = (slug: string): ReleaseDoCatalogo => ({
  versao: 1, tag: `${slug}-v1`, nome: `${slug} 1`, publicadaEm: '2026-10-13T10:00:00Z', itens: 2, retirados: 0, tamanhoBytes: 104_857, sha256: 'c'.repeat(64),
});

/** O catálogo da Empresa A: uma skill publicada e um fluxo retirado. */
export const itensDaEmpresa: ItemDaEmpresa[] = [
  {
    id: 11, tipo: 'skill', nome: 'compilar-uau', descricao: 'Compila o UAU', versao: 3, hash: 'h3', autor: 'Ana Souza', assinantes: 4, assinado: false,
    publicadoEm: '2026-10-09T10:00:00Z', retirado: null, dependencias: [],
  },
  {
    id: 12, tipo: 'fluxo', nome: 'entrega-uau', descricao: 'A entrega do UAU', versao: 1, hash: 'f1', autor: 'Bia', assinantes: 0, assinado: false,
    publicadoEm: '2026-10-05T10:00:00Z', retirado: '2026-10-06T10:00:00Z', dependencias: ['skill:compilar-uau'],
  },
];

/** A conta da Ana (dev da Empresa A). */
export const conta: Conta = {
  login: 'ana.dev', nome: 'Ana Souza', email: 'ana@empresa.com', papel: 'dev', empresa: 'Empresa A', individual: false,
  assinaturaAtiva: true, urlGerenciarAssinatura: null, loginObrigatorio: true,
};

/** A conta do Rui (a compra individual). */
export const contaIndividual: Conta = {
  ...conta, login: 'rui@solo.com', nome: 'Rui', email: 'rui@solo.com', empresa: 'Rui', individual: true, urlGerenciarAssinatura: 'https://gateway.test/portal',
};

/** A assinatura da Ana no cartão, em dia: os dados das propostas (assinaturas-e-leads, item 7). */
export const assinaturaNoCartao = (mudancas: Partial<AssinaturaDaConta> = {}): AssinaturaDaConta => ({
  situacao: 'ativa', plano: 'pro', periodicidade: 'mensal', valor: 79, forma: 'cartao', acessoAte: '2027-01-23T23:59:59Z', proximaCobranca: '2027-01-23',
  finalDoCartao: '8829', canceladaEm: null, cobrancaEnviadaEm: null, proximoAvisoEm: null, bandeiraDoCartao: 'VISA', troca: null, urlDaFatura: null, ...mudancas,
});

/** A mesma assinatura no Pix, antes do primeiro e-mail de cobrança. */
export const assinaturaNoPix = (mudancas: Partial<AssinaturaDaConta> = {}): AssinaturaDaConta =>
  assinaturaNoCartao({ forma: 'pix', finalDoCartao: null, bandeiraDoCartao: null, proximoAvisoEm: '2027-01-18', ...mudancas });

/** A troca para o cartão que espera o cartão na página do Asaas. */
export const trocaAberta = (mudancas: Partial<TrocaDaForma> = {}): TrocaDaForma => ({
  situacao: 'aberta', de: 'pix', para: 'cartao', valor: 79, iniciadaEm: '2026-12-24T12:00:00Z', primeiraCobranca: '2027-01-23',
  url: 'https://sandbox.asaas.com/checkoutSession/show?id=abc', expiraEm: '2026-12-24T18:00:00Z', encerradaEm: null, ...mudancas,
});

/** A conta individual de quem assina o Pro. */
export const contaAssinante = (assinatura: AssinaturaDaConta | null = assinaturaNoCartao(), mudancas: Partial<Conta> = {}): Conta => ({
  ...conta, login: 'ana.souza', email: 'ana.souza@example.com', empresa: 'Ana Souza', individual: true, loginObrigatorio: false, plano: 'pro',
  recursos: RECURSOS_DO_PRO, pagoAte: '2027-01-23T23:59:59Z', proPagoAte: '2027-01-23T23:59:59Z', assinatura, testeAte: null, ...mudancas,
});

/** A empresa do gestor e os usuários dela. */
export const empresaDoGestor: EmpresaDoGestor = {
  id: 4, nome: 'Empresa A', plano: 'Empresarial', assentos: 10, assentosOcupados: 3, codigoDeAdesao: 'DK-7QH4-M2XA', loginObrigatorio: null, loginObrigatorioEfetivo: false,
};

export const usuariosDaEmpresa: UsuarioDaEmpresa[] = [
  { id: 2, login: 'ana@empresa.com', nome: 'Ana Souza', email: 'ana@empresa.com', papel: 'dev', bloqueado: false, criadoEm: '2026-10-02T10:00:00Z', ultimoLogin: '2026-10-25T11:40:00Z' },
  { id: 3, login: 'bia@empresa.com', nome: '', email: 'bia@empresa.com', papel: 'dev', bloqueado: true, criadoEm: '2026-10-03T10:00:00Z' },
  { id: 5, login: 'gestor.a', nome: '', email: '', papel: 'gestor', bloqueado: false, criadoEm: '2026-10-01T10:00:00Z' },
];

/** O que chegou às rotas de escrita da US #425 (o método, o caminho e o corpo). */
export const escritas: { metodo: string; caminho: string; corpo: unknown }[] = [];

/** O catálogo de repositórios da empresa (US #491). */
export const repositoriosDaEmpresa: RepositorioDaEmpresa[] = [
  { origem: 'https://github.com/acme/vendas-api', descricao: 'API de vendas (.NET 8)', autor: 'Ana Souza', atualizadoEm: '2026-10-14T10:00:00Z' },
];

/** As convenções em seus níveis, como a auditoria as devolve (US #491). */
export const convencoesDaEmpresa: ConvencaoDaEmpresa[] = [
  { nivel: 'empresa', chave: 'branch.feature', valor: 'feature/{equipe}/{id}', time: '', usuario: '', autor: 'Gestor A', atualizadoEm: '2026-10-14T09:00:00Z' },
  { nivel: 'time', chave: 'branch.feature', valor: 'vendas/{id}', time: 'vendas', usuario: '', autor: 'Ana Souza', atualizadoEm: '2026-10-14T09:30:00Z' },
  { nivel: 'usuario', chave: 'branch.bug', valor: 'ana/bug-{id}', time: '', usuario: 'Ana Souza', autor: 'Ana Souza', atualizadoEm: '2026-10-14T09:45:00Z' },
];

/** O contexto do dev.kit nos três níveis (US #550): as chaves contexto.<tema> das mesmas convenções. */
export const contextosDaEmpresa: ConvencaoDaEmpresa[] = [
  { nivel: 'empresa', chave: 'contexto.stack', valor: '.NET 10 na API e React 19 na web.', time: '', usuario: '', autor: 'Gestor A', atualizadoEm: '2026-10-16T09:00:00Z' },
  { nivel: 'time', chave: 'contexto.stack', valor: 'Angular 19 no front.\nTestes com Jasmine.', time: 'vendas', usuario: '', autor: 'Gestor A', atualizadoEm: '2026-10-16T09:10:00Z' },
  { nivel: 'usuario', chave: 'contexto.estilo', valor: 'Respostas curtas, com o porquê.', time: '', usuario: 'Ana Souza', autor: 'Ana Souza', atualizadoEm: '2026-10-16T09:20:00Z' },
];

/** As SUGESTÕES dos agentes (US #663), ao lado das regras: origem agente, com o id e a versão. */
export const sugestoesDaEmpresa: ConvencaoDaEmpresa[] = [
  { nivel: 'empresa', chave: 'contexto.testes', valor: 'Rode o lint antes do PR.', time: '', usuario: '', autor: 'Ana Souza', atualizadoEm: '2026-10-22T18:00:00Z', id: 101, origem: 'agente', versao: 1 },
  { nivel: 'time', chave: 'contexto.stack', valor: 'Angular 19 standalone.', time: 'vendas', usuario: '', autor: 'Ana Souza', atualizadoEm: '2026-10-22T18:10:00Z', id: 102, origem: 'agente', versao: 2 },
  { nivel: 'usuario', chave: 'contexto.revisao', valor: 'Prefere diffs pequenos.', time: '', usuario: 'Ana Souza', autor: 'Ana Souza', atualizadoEm: '2026-10-22T18:20:00Z', id: 103, origem: 'agente', versao: 1 },
];

// ----- US #669: o design compartilhado -----

const versaoDeDesign = (numero: number, tipo: 'captura' | 'proposta', extra: Partial<VersaoDeDesign> = {}): VersaoDeDesign => ({
  numero, tipo, base: null, tema: 'light', largura: 1440, altura: 900, origem: tipo === 'proposta' ? 'proposta' : 'web', alvo: 'http://localhost:5173/checkout',
  branch: 'feature/dev/semana5', commit: '3f9c2a1', descricao: '', autor: 'Ana Souza', autorTipo: 'agente', runner: 'claude',
  criadaEm: '2026-10-23T14:05:00Z', sha256: String(numero).repeat(64).slice(0, 64), bytes: 48_000,
  link: `/api/design/7/checkout/v${numero}`, podeApagar: false, ...extra,
});

/**
 * Os projetos de design que a API devolve (US #669): o portal da empresa (a tela Checkout com captura, proposta e
 * recaptura — a da Ana o gestor apaga — e o Login só com captura, de outro branch) e um projeto do nível usuário.
 */
export const projetosDeDesign: ProjetoDeDesign[] = [
  {
    id: 7, repositorio: 'https://github.com/acme/portal', chave: 'github.com/acme/portal', nivel: 'empresa', time: '', dono: 'Gestor A', papel: 'dono', atualizadoEm: '2026-10-23T16:40:00Z',
    telas: [
      {
        id: 'checkout', nome: 'Checkout', estado: '', versoes: [
          versaoDeDesign(1, 'captura', { branch: 'feature/dev/semana4', commit: '81c0e2d', criadaEm: '2026-10-21T10:12:00Z' }),
          versaoDeDesign(2, 'proposta', { base: 1, descricao: 'Botão de pagar em destaque.', podeApagar: true }),
          versaoDeDesign(3, 'captura', { base: 2, commit: '9d41b07', criadaEm: '2026-10-23T16:40:00Z', podeApagar: true }),
        ],
      },
      {
        id: 'login', nome: 'Login', estado: '', versoes: [
          versaoDeDesign(1, 'captura', { branch: 'feature/dev/semana3', link: '/api/design/7/login/v1' }),
        ],
      },
    ],
  },
  {
    id: 9, repositorio: 'https://github.com/acme/portal', chave: 'github.com/acme/portal', nivel: 'usuario', time: '', dono: 'Ana Souza', papel: 'leitor', atualizadoEm: '2026-10-22T10:00:00Z',
    telas: [{ id: 'rascunho', nome: 'Rascunho', estado: '', versoes: [versaoDeDesign(1, 'proposta', { link: '/api/design/9/rascunho/v1', podeApagar: true })] }],
  },
];

/**
 * Os acessos dos projetos de design, como o gestor da Empresa A os vê: no 7 ele é o DONO (a Ana editora, a Bia
 * candidata); no 9, do nível usuário da Ana, ele é leitor — sem candidatos nem controles.
 */
export const acessosDoDesign = (projeto: number): AcessosDoDesign => projeto === 7
  ? {
    projeto: 7, repositorio: 'https://github.com/acme/portal', dono: { id: 5, login: 'gestor.a', nome: 'Gestor A' }, papel: 'dono',
    acessos: [{ usuario: { id: 2, login: 'ana@empresa.com', nome: 'Ana Souza' }, papel: 'editor', concedidoEm: '2026-11-05T09:00:00Z' }],
    candidatos: [{ id: 3, login: 'bia@empresa.com', nome: '' }],
  }
  : {
    projeto, repositorio: 'https://github.com/acme/portal', dono: { id: 2, login: 'ana@empresa.com', nome: 'Ana Souza' }, papel: 'leitor',
    acessos: [{ usuario: { id: 5, login: 'gestor.a', nome: 'Gestor A' }, papel: 'leitor', concedidoEm: '2026-11-05T09:00:00Z' }],
    candidatos: [],
  };

export const usoDoDesign: UsoDoDesign = { versoes: 37, tetoDeVersoes: 500, bytes: 48 * 1_048_576, tetoDeBytes: 2048 * 1_048_576, plano: 'Empresarial' };

// ----- US #602: os relatos -----

/** O PNG de 1x1 em base64 (a captura do relato). */
export const CAPTURA_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** O defeito do caso real (da Empresa A, com contexto e captura) e uma sugestão já respondida (da Empresa B). */
const relatosIniciais = (): RelatoDetalhe[] => [
  {
    id: 41, categoria: 'defeito', estado: 'novo', texto: 'A PR da task multirepo foi criada no repositório errado (dev.kit.page em vez de git.kit)',
    contexto: '{"versao":"137","task":"t_602","repositorios":["git.kit","dev.kit.page"]}', captura: CAPTURA_PNG, versaoDevKit: '137',
    autor: 'Ana Souza', empresaId: 4, empresa: 'Empresa A', criadoEm: '2026-10-18T10:00:00Z', atualizadoEm: '2026-10-18T10:00:00Z',
    resposta: '', respondidoPor: '', respondidoEm: null,
  },
  {
    id: 42, categoria: 'sugestao', estado: 'em-analise', texto: 'Mostrar o custo do turno no Board.', contexto: '', captura: null, versaoDevKit: '136',
    autor: 'bia@empresa-b.com', empresaId: 5, empresa: 'Empresa B', criadoEm: '2026-10-17T10:00:00Z', atualizadoEm: '2026-10-17T12:00:00Z',
    resposta: 'Entrou no planejamento.', respondidoPor: 'admin', respondidoEm: '2026-10-17T12:00:00Z',
  },
];

/** Os relatos do servidor de mentira: a troca de estado e a resposta os alteram (o setup os reinicia a cada teste). */
export const relatosNoServidor: RelatoDetalhe[] = relatosIniciais();

export function reiniciarRelatos() {
  relatosNoServidor.splice(0, relatosNoServidor.length, ...relatosIniciais());
}

const resumoDoRelato = (r: RelatoDetalhe): RelatoResumo => ({
  id: r.id, categoria: r.categoria, estado: r.estado, resumo: r.texto.slice(0, 120), autor: r.autor, empresaId: r.empresaId, empresa: r.empresa,
  criadoEm: r.criadoEm, atualizadoEm: r.atualizadoEm, temCaptura: r.captura !== null, respondido: r.resposta !== '',
});

// ----- A provisão no Azure (controle remoto v2, item 4) -----

/** A permissão de quem TEM a provisão liberada (o padrão do servidor é a de quem não tem). */
export const permissaoLiberada: PermissaoDeProvisao = {
  liberada: true, origem: 'permissao', regioes: ['brazilsouth', 'eastus2'], regiaoPadrao: 'brazilsouth', maximoDeFilas: 1,
};

/** A fila pronta da Ana, depois de uma falha transitória e da repetição do worker. */
export const filaPronta = (): RecursoProvisionado => ({
  id: 11, tipo: 'fila', nome: 'dkq2x7k4m9pa', fila: 'comandos', regiao: 'brazilsouth', grupoDeRecursos: 'rg-devkit-u2', operacao: 'criar',
  estado: 'pronto', tentativas: 2, erro: '', endpoint: 'https://dkq2x7k4m9pa.queue.core.windows.net/comandos',
  criadoEm: '2026-11-03T14:40:00Z', atualizadoEm: '2026-11-03T14:42:00Z', prontoEm: '2026-11-03T14:42:00Z', proximaTentativaEm: null,
});

export const eventosDaFila: EventoDaProvisao[] = [
  { em: '2026-11-03T14:40:00Z', evento: 'pedido', autor: 'ana.dev', detalhe: 'brazilsouth · conta dkq2x7k4m9pa · grupo rg-devkit-u2' },
  { em: '2026-11-03T14:40:05Z', evento: 'inicio', autor: 'worker', detalhe: 'criação · tentativa 1' },
  { em: '2026-11-03T14:41:00Z', evento: 'falha-transitoria', autor: 'worker', detalhe: 'O Azure limitou os pedidos (TooManyRequests). — nova tentativa em 30 s' },
  { em: '2026-11-03T14:41:31Z', evento: 'inicio', autor: 'worker', detalhe: 'criação · tentativa 2' },
  { em: '2026-11-03T14:42:00Z', evento: 'pronto', autor: 'worker', detalhe: 'grupo, conta e fila comandos prontos' },
];

/** A fila que a liberação do admin pede (remote-control-v3, item 5), como a lista de /usuarios a vê. */
export const filaPedidaNaLiberacao: FilaDoUsuario = {
  id: 12, nome: 'dkq2novafila1', fila: 'comandos', regiao: 'brazilsouth', operacao: 'criar', estado: 'pedido',
};

/** O estado da provisão no servidor de mentira: a permissão e os recursos (o setup os reinicia a cada teste). */
export const provisao: { permissao: PermissaoDeProvisao; recursos: RecursoProvisionado[]; segundoFatorAtivo: boolean } = {
  permissao: { ...permissaoLiberada, liberada: false, origem: 'nenhuma' }, recursos: [], segundoFatorAtivo: true,
};

export function reiniciarProvisao() {
  provisao.permissao = { ...permissaoLiberada, liberada: false, origem: 'nenhuma' };
  provisao.recursos = [];
  provisao.segundoFatorAtivo = true;
}

const naoLiberada = () => HttpResponse.json({ detail: 'A provisão no Azure não está liberada para o seu usuário.', codigo: 'provisao-nao-liberada' }, { status: 403 });

/** As reações (PUT de estado) que chegaram ao servidor de mentira. */
export const reacoes: { id: string; estado: string; versao: string | null }[] = [];

/** Os pedidos de demonstração que chegaram ao POST público. */
export const pedidosRecebidos: PedidoDeDemonstracao[] = [];

/** As requisições que chegaram ao servidor de mentira (para conferir os filtros). */
export const requisicoes: URL[] = [];

// ----- pagamento-asaas: o gateway Asaas falso (o contrato de docs/pagamentos-asaas.md) -----

/** O ambiente sem a chave de API: o checkout simulado. */
export const ambienteSimulado: AmbienteDoGateway = {
  gateway: 'asaas', modo: 'simulado', baseUrl: 'https://api-sandbox.asaas.com/v3', chaveConfigurada: false, webhookConfigurado: false,
  formas: ['pix', 'boleto', 'cartao'], diasDeVencimento: 3, rotaDoWebhook: '/api/pagamentos/asaas/webhook',
};
export const ambienteSandbox: AmbienteDoGateway = { ...ambienteSimulado, modo: 'sandbox', chaveConfigurada: true, webhookConfigurado: true };

export const PIX_COPIA_E_COLA = '00020101021226820014br.gov.bcb.pix2560qrpix-h.bradesco.com.br/9d36b84f-c70b-478f-b95c-12729b90ca255204000053039865406790.005802BR5905ASAAS6009JOINVILLE62070503***6304ABCD';
export const LINHA_DIGITAVEL = '00190000090275928800021932978170187890000005000';

/** A resposta do checkout do Asaas falso em cada forma (o código da compra é 32 hexadecimais). */
export function checkoutDoAsaas(forma: FormaDePagamento, codigo = 'c0ffee00c0ffee00c0ffee00c0ffee00'): CheckoutCriado {
  return {
    url: `https://sandbox.asaas.com/i/pay_${forma}`, simulado: false, plano: 'pro', periodicidade: 'anual', valor: 790, compra: codigo, forma,
    pix: forma === 'pix' ? { qrCodeBase64: CAPTURA_PNG, copiaECola: PIX_COPIA_E_COLA, expiraEm: '2026-12-21T23:59:59-03:00' } : null,
    boleto: forma === 'boleto' ? { linhaDigitavel: LINHA_DIGITAVEL, url: 'https://sandbox.asaas.com/b/pdf/pay_boleto', vencimento: '2026-12-21' } : null,
  };
}

export const REENVIO_DA_COMPRA = 'Pedido recebido. Se ainda der para reenviar, o e-mail sai para o endereço informado na compra: a espera é de um minuto entre um envio e outro, e cada compra tem até 5 reenvios. Se ele não chegar, fale com o suporte.';

/** A compra como o polling a vê (GET /api/pagamentos/compras/{codigo}). */
export function compraNoAsaas(codigo: string, forma: FormaDePagamento, situacao: SituacaoDaCompra): Compra {
  return {
    codigo, situacao, forma, plano: 'pro', periodicidade: 'anual', valor: 790, criadaEm: '2026-12-18T12:00:00Z',
    pagaEm: situacao === 'paga' ? '2026-12-18T12:05:00Z' : null, vencimento: '2026-12-21', urlDaFatura: `https://sandbox.asaas.com/i/pay_${forma}`,
    pixCopiaECola: forma === 'pix' ? PIX_COPIA_E_COLA : null, boleto: null,
    ...(situacao === 'paga' ? { acessoAte: '2027-12-18', ativacao: 'ativada', email: 'enviado' } as const : {}),
  };
}

export const chavesPixDoAsaas = (): ChavePix[] => [
  { id: 'chave-1', chave: 'b1c2d3e4-0000-4000-8000-000000000001', tipo: 'EVP', situacao: 'ACTIVE', criadaEm: '2026-12-10T10:00:00Z' },
];

export const comprasDoAdminNoAsaas = (): CompraDoAdmin[] => [
  { codigo: 'a'.repeat(32), email: 'rui@solo.com', nome: 'Rui Solo', plano: 'pro', periodicidade: 'anual', valor: 790, forma: 'pix',
    situacao: 'pendente', cobranca: 'pay_pix_1', criadaEm: '2026-12-18T12:00:00Z', pagaEm: null },
  { codigo: 'b'.repeat(32), email: 'ana@solo.com', nome: 'Ana Solo', plano: 'basico', periodicidade: 'mensal', valor: 39, forma: 'boleto',
    situacao: 'paga', cobranca: 'pay_boleto_2', criadaEm: '2026-12-17T12:00:00Z', pagaEm: '2026-12-17T15:00:00Z' },
];

// ----- assinaturas-e-leads, item 8: os leads e a situação do e-mail (docs/arquitetura.md) -----

/** Os leads da proposta admin-leads v2: a compra iniciada, a falha do e-mail e o que pediu só a demonstração. */
export const leadsDoAdmin = (): LeadResumo[] => [
  { id: 1, nome: 'Ana Souza', email: 'ana.souza@example.com', empresa: null, etapa: 'iniciou-compra', etapaTitulo: 'Iniciou a compra', etapaEm: '2026-12-23T03:20:00Z',
    origem: 'google', campanha: 'lancamento', situacao: 'em-contato', primeiroContatoEm: '2026-12-20T12:12:00Z' },
  { id: 4, nome: 'Diego Alves', email: 'diego@example.com', empresa: null, etapa: 'email-falhou', etapaTitulo: 'E-mail falhou', etapaEm: '2026-12-22T14:15:00Z',
    origem: null, campanha: null, situacao: 'novo', primeiroContatoEm: '2026-12-22T14:14:00Z' },
  { id: 5, nome: 'Elisa Rocha', email: 'elisa@example.com', empresa: 'Empresa Exemplo', etapa: 'pediu-demonstracao', etapaTitulo: 'Pediu demonstração', etapaEm: '2026-12-21T19:30:00Z',
    origem: 'indicação', campanha: null, situacao: 'em-contato', primeiroContatoEm: '2026-12-21T19:30:00Z' },
];

export const leadDaAna = (): Lead => ({
  ...leadsDoAdmin()[0], midia: 'cpc', site: null, anotacao: 'Pediu para falar na segunda.',
  etapas: [
    { etapa: 'pediu-demonstracao', titulo: 'Pediu demonstração', em: null },
    { etapa: 'pediu-teste', titulo: 'Pediu o teste', em: '2026-12-20T12:12:00Z' },
    { etapa: 'email-falhou', titulo: 'E-mail falhou', em: null },
    { etapa: 'email-enviado', titulo: 'E-mail enviado', em: '2026-12-20T12:12:00Z' },
    { etapa: 'abriu-link', titulo: 'Abriu o link', em: '2026-12-20T12:20:00Z' },
    { etapa: 'baixou', titulo: 'Baixou', em: '2026-12-20T12:21:00Z' },
    { etapa: 'entrou', titulo: 'Entrou no dev.kit', em: '2026-12-20T13:05:00Z' },
    { etapa: 'iniciou-compra', titulo: 'Iniciou a compra', em: '2026-12-23T03:20:00Z' },
    { etapa: 'comprou', titulo: 'Comprou', em: null },
    { etapa: 'cancelou', titulo: 'Cancelou', em: null },
  ],
  aceites: [{ tipo: 'teste', cobre: 'Receber o link e os avisos do teste.', em: '2026-12-20T15:12:00Z' }],
  autorizaMarketing: false, ultimaAtividadeEm: '2026-12-23T03:20:00Z',
});

export const totaisDosLeads = (): TotaisDosLeads => ({
  total: 50,
  etapas: [
    { etapa: 'pediu-demonstracao', titulo: 'Pediu demonstração', total: 4 }, { etapa: 'pediu-teste', titulo: 'Pediu o teste', total: 48 },
    { etapa: 'email-falhou', titulo: 'E-mail falhou', total: 1 }, { etapa: 'email-enviado', titulo: 'E-mail enviado', total: 47 },
    { etapa: 'abriu-link', titulo: 'Abriu o link', total: 35 }, { etapa: 'baixou', titulo: 'Baixou', total: 31 },
    { etapa: 'entrou', titulo: 'Entrou no dev.kit', total: 22 }, { etapa: 'iniciou-compra', titulo: 'Iniciou a compra', total: 9 },
    { etapa: 'comprou', titulo: 'Comprou', total: 6 }, { etapa: 'cancelou', titulo: 'Cancelou', total: 0 },
  ],
  origens: ['direto', 'google', 'indicação'],
});

export const envioDeEmail = (mudanca: Partial<EnvioDeEmail> = {}): EnvioDeEmail => ({
  id: 1, para: 'ana.souza@example.com', tipo: 'compra', situacao: 'enviado', tentativas: 1, erro: null, criadoEm: '2026-12-23T03:21:00Z',
  ultimaTentativaEm: '2026-12-23T03:21:00Z', proximaTentativaEm: null, enviadoEm: '2026-12-23T03:21:00Z', ...mudanca,
});

/** O estado da proposta admin-email v2: um enviado, uma falha definitiva e uma que a API ainda vai repetir. */
export const estadoDoEmail = (mudanca: Partial<EstadoDoEmail> = {}): EstadoDoEmail => {
  const itens = [
    envioDeEmail(),
    envioDeEmail({ id: 2, para: 'diego@example.com', tipo: 'cadastro', situacao: 'falhou', tentativas: 5, erro: 'Caixa de entrada inexistente', enviadoEm: null }),
    envioDeEmail({ id: 3, para: 'bruno@example.com', tipo: 'cadastro', situacao: 'falhou', tentativas: 3, erro: 'O servidor SMTP não respondeu em 30 s.',
      proximaTentativaEm: '2026-12-23T04:20:00Z', enviadoEm: null }),
  ];
  return {
    configuracao: { pronta: true, servidor: true, credenciais: true, remetente: true, site: true, faltas: [] },
    ultimoTeste: envioDeEmail({ id: 9, para: 'admin@example.com', tipo: 'teste', enviadoEm: '2026-12-22T13:58:00Z' }),
    falhasSemNovaTentativa: 1, envios: { itens, total: itens.length, numeroDaPagina: 1, tamanho: 20 }, ...mudanca,
  };
};

/** A recusa da API com o `codigo`, como o ProblemDetails dela. */
export const recusa = (status: number, codigo: string, detail: string) => HttpResponse.json({ detail, codigo }, { status });

/** A renovação pelo Pix como o link do e-mail a abre (POST /api/pagamentos/renovacao/abrir). */
export const renovacaoAberta = (mudancas: Partial<RenovacaoDoPlano> = {}): RenovacaoDoPlano => ({
  situacao: 'aberta', plano: 'pro', periodicidade: 'mensal', valor: 79, acessoAte: '2027-01-23', novoAcessoAte: '2027-02-23',
  compra: 'd'.repeat(32), vencimento: '2027-01-23', pix: { qrCodeBase64: CAPTURA_PNG, copiaECola: PIX_COPIA_E_COLA, expiraEm: null }, ...mudancas,
});

/** (termos, item 4) As novidades da proposta admin-novidades v1: a que vai sair (rascunho), a em produção e a que já saiu. */
export const novidadesDoAdmin = (): Novidade[] => [
  {
    id: 9, versao: '9', titulo: 'Mais perto de quem usa', previsao: 'janeiro de 2027', noSite: false, situacao: 'vai-sair', saiuEm: null,
    itens: [{ tipo: 'novo', texto: 'Relatos na sua conta.' }, { tipo: 'melhoria', texto: 'Design por usuário do Pro.' }, { tipo: 'correcao', texto: 'A digitação não trava mais.' }],
    revisao: 3, alteradaEm: '2026-12-30T16:40:00Z', alteradaPor: 'admin',
  },
  {
    id: 8, versao: '8', titulo: 'Projetos em mais de uma máquina', previsao: null, noSite: true, situacao: 'em-producao', saiuEm: '2026-12-15T18:00:00Z',
    itens: [{ tipo: 'novo', texto: 'O projeto abre em outra máquina.' }, { tipo: 'melhoria', texto: 'O plano mostra as ondas.' }],
    revisao: 1, alteradaEm: '2026-12-20T12:15:00Z', alteradaPor: 'admin',
  },
  {
    id: 7, versao: '7', titulo: 'Finalização única', previsao: null, noSite: true, situacao: 'ja-saiu', saiuEm: '2026-12-01T18:00:00Z',
    itens: [{ tipo: 'melhoria', texto: 'A entrega fecha num passo só.' }],
    revisao: 1, alteradaEm: '2026-12-05T21:02:00Z', alteradaPor: 'admin',
  },
];

/** (termos, item 5) As novidades como a rota pública as devolve: sem os rascunhos, sem o id nem o autor. */
export const novidadesDoSite = (): NovidadePublica[] => novidadesDoAdmin().map(({ versao, titulo, previsao, itens, situacao, saiuEm }) => ({ versao, titulo, previsao, itens, situacao, saiuEm }));

export const handlersPadrao = [
  http.get(`${API}/api/novidades`, () => HttpResponse.json(novidadesDoSite())),
  // (termos, item 4) As novidades por versão do admin.
  http.get(`${API}/api/admin/novidades`, () => HttpResponse.json(novidadesDoAdmin())),
  http.post(`${API}/api/admin/novidades`, async ({ request }) => {
    const corpo = (await request.json()) as EnvioDaNovidade;
    escritas.push({ metodo: 'POST', caminho: '/api/admin/novidades', corpo });
    return HttpResponse.json({ ...corpo, id: 10, previsao: corpo.previsao || null, situacao: 'vai-sair', saiuEm: null, revisao: 1, alteradaEm: '2026-12-30T17:00:00Z', alteradaPor: 'admin' }, { status: 201 });
  }),
  http.put(`${API}/api/admin/novidades/:id`, async ({ request, params }) => {
    const corpo = (await request.json()) as EnvioDaNovidade;
    escritas.push({ metodo: 'PUT', caminho: `/api/admin/novidades/${params.id}`, corpo });
    const antes = novidadesDoAdmin().find((n) => n.id === Number(params.id))!;
    return HttpResponse.json({ ...antes, ...corpo, previsao: corpo.previsao || null, revisao: corpo.revisao! + 1 });
  }),
  http.delete(`${API}/api/admin/novidades/:id`, ({ request, params }) => {
    escritas.push({ metodo: 'DELETE', caminho: `/api/admin/novidades/${params.id}${new URL(request.url).search}`, corpo: null });
    return HttpResponse.json(novidadesDoAdmin().find((n) => n.id === Number(params.id)));
  }),
  // (assinaturas-e-leads, item 8) Os leads e o e-mail do admin.
  http.get(`${API}/api/admin/leads`, () => HttpResponse.json({ itens: leadsDoAdmin(), total: 3, numeroDaPagina: 1, tamanho: 20 })),
  http.get(`${API}/api/admin/leads/totais`, () => HttpResponse.json(totaisDosLeads())),
  http.get(`${API}/api/admin/leads/:id`, ({ params }) => (params.id === '1' ? HttpResponse.json(leadDaAna())
    : HttpResponse.json({ detail: 'Lead não encontrado.' }, { status: 404 }))),
  http.get(`${API}/api/admin/email`, () => HttpResponse.json(estadoDoEmail())),
  http.post(`${API}/api/auth/login`, async ({ request }) => {
    const { login, senha } = (await request.json()) as { login: string; senha: string };
    if (login === 'admin' && senha === 'certa') return HttpResponse.json(tokenValido());
    if (login === 'admin' && senha === 'inicial') return HttpResponse.json(tokenValido(true));
    if (login === 'gestor.a' && senha === 'certa') return HttpResponse.json(tokenDoGestor());
    if (login === 'ana.dev' && senha === 'certa') return HttpResponse.json(tokenDoDev());
    if (login === 'bia.demo' && senha === 'certa') return HttpResponse.json(tokenDoDevBasico());
    return HttpResponse.json({ detail: 'Login ou senha inválidos.' }, { status: 401 });
  }),
  http.post(`${API}/api/auth/trocar-senha`, () => HttpResponse.json(tokenValido())),
  // A API fora do modo demonstração (a de produção): nenhuma conta, e o login não mostra o aviso da prévia.
  http.get(`${API}/api/previa`, () => HttpResponse.json({ demonstracao: false, contas: [] })),
  // (projeto sync) Os planos: os preços são públicos; a lista, a troca de plano e os preços novos são do admin.
  http.get(`${API}/api/planos/precos`, () => HttpResponse.json({ precos: precosDosPlanos, aVenda: ['basico', 'pro'] })),
  http.get(`${API}/api/planos/sem-periodo`, () => HttpResponse.json([])),
  // (bugs-v9, item 3) A Venda no site: tudo à venda até o admin gravar; o PUT devolve o que ficou ligado.
  http.get(`${API}/api/planos/venda`, () => HttpResponse.json(vendaDoSite())),
  http.put(`${API}/api/planos/venda`, async ({ request }) => {
    const corpo = (await request.json()) as { planos: PlanoDoUsuario[]; formas: FormaDeCompra[] };
    escritas.push({ metodo: 'PUT', caminho: '/api/planos/venda', corpo });
    return HttpResponse.json(vendaDoSite(corpo.planos, corpo.formas));
  }),
  http.get(`${API}/api/planos`, () => HttpResponse.json(usuariosDosPlanos())),
  http.put(`${API}/api/planos/precos`, async ({ request }) => {
    const corpo = (await request.json()) as { precos: { plano: string; periodicidade: string; valor: number }[] };
    escritas.push({ metodo: 'PUT', caminho: '/api/planos/precos', corpo });
    const novos = precosDosPlanos.map((p) => {
      const novo = corpo.precos.find((n) => n.plano === p.plano && n.periodicidade === p.periodicidade);
      return novo ? { ...p, valor: novo.valor, alteradoPor: 'admin' } : p;
    });
    return HttpResponse.json({ precos: novos });
  }),
  http.put(`${API}/api/usuarios/:id/plano`, async ({ request, params }) => {
    const corpo = (await request.json()) as { plano: 'basico' | 'pro' };
    escritas.push({ metodo: 'PUT', caminho: `/api/usuarios/${params.id}/plano`, corpo });
    const usuario = usuariosDosPlanos().find((u) => u.id === Number(params.id))!;
    return HttpResponse.json({ ...usuario, plano: corpo.plano, recursos: corpo.plano === 'pro' ? RECURSOS_DO_PRO : [], alteradoEm: '2026-12-17T10:30:00Z', alteradoPor: 'admin', proPagoAte: null });
  }),
  http.get(`${API}/api/dashboard/maquinas`, () => HttpResponse.json(maquinas)),
  http.get(`${API}/api/dashboard/quantidade`, ({ request }) => {
    requisicoes.push(new URL(request.url));
    return HttpResponse.json(quantidade);
  }),
  // US #687: o painel de utilidade, a licença por usuário, a edição da empresa e a edição de artefato do catálogo.
  http.get(`${API}/api/dashboard/utilidade`, ({ request }) => {
    requisicoes.push(new URL(request.url));
    return HttpResponse.json(utilidade);
  }),
  http.get(`${API}/api/usuarios/:id/licenca`, () => HttpResponse.json(licencaDaAna)),
  http.post(`${API}/api/usuarios/:id/licenca/previa`, async ({ request }) => {
    const corpo = (await request.json()) as { modo: string; dias?: number };
    return HttpResponse.json({
      validaAte: '2026-11-27T23:59:59Z', semPrazo: corpo.modo === 'sem-prazo', diasAPartirDeHoje: 33, tipo: 'individual',
      mensagem: corpo.modo === 'sem-prazo' ? 'Sem prazo: a licença do dev.kit de Ana renova sem data-limite, no próximo login.'
        : 'Nova validade: 27/11/2026 (33 dias a partir de hoje). A licença do dev.kit de Ana renova no próximo login, sem precisar sair.',
    });
  }),
  http.put(`${API}/api/usuarios/:id/licenca`, async ({ params, request }) => {
    const corpo = await request.json();
    escritas.push({ metodo: 'PUT', caminho: `/api/usuarios/${params.id}/licenca`, corpo });
    return HttpResponse.json({ ...licencaDaAna, licenca: { ...licencaDaAna.licenca, situacao: 'valida', validaAte: '2026-11-27T23:59:59Z', diasRestantes: 33 } });
  }),
  http.post(`${API}/api/usuarios/:id/licenca/revogar`, async ({ params, request }) => {
    const corpo = await request.json();
    escritas.push({ metodo: 'POST', caminho: `/api/usuarios/${params.id}/licenca/revogar`, corpo });
    return HttpResponse.json({ ...licencaDaAna, licenca: { ...licencaDaAna.licenca, situacao: 'revogada', validaAte: null, diasRestantes: null } });
  }),
  http.put(`${API}/api/empresas/:id`, async ({ params, request }) => {
    const corpo = (await request.json()) as object;
    escritas.push({ metodo: 'PUT', caminho: `/api/empresas/${params.id}`, corpo });
    return HttpResponse.json({ ...empresa, ...corpo, id: Number(params.id) });
  }),
  http.get(`${API}/api/catalogos/itens`, ({ request }) => {
    requisicoes.push(new URL(request.url));
    return HttpResponse.json([itemDoBasico]);
  }),
  http.get(`${API}/api/catalogos/basico/itens/31`, () => HttpResponse.json({
    ...itemDoBasico,
    conteudo: JSON.stringify({ name: 'compilar-net-framework', description: 'Compilar projetos .NET Framework', content: '# Compilar\n\n1. Ache o MSBuild.' }),
  })),
  http.get(`${API}/api/catalogos/:slug/itens/:id/diferencas`, () => HttpResponse.json(diferencasDoItem)),
  http.get(`${API}/api/catalogos/:slug/itens/:id/historico`, () => HttpResponse.json(historicoDoItem)),
  http.get(`${API}/api/catalogos/:slug/itens/:id/anexos`, () => HttpResponse.json(anexosDoItem)),
  http.post(`${API}/api/catalogos/:slug/itens/:id/descartar`, ({ params }) => {
    escritas.push({ metodo: 'POST', caminho: `/api/catalogos/${params.slug}/itens/${params.id}/descartar`, corpo: null });
    return HttpResponse.json({ ...itemDoBasico, situacao: 'publicado', conteudo: JSON.stringify({ name: 'compilar-net-framework', description: 'x', content: 'v1' }) });
  }),
  http.get(`${API}/api/dashboard/qualidade`, ({ request }) => {
    requisicoes.push(new URL(request.url));
    return HttpResponse.json(qualidade);
  }),
  http.get(`${API}/api/dashboard/eventos`, ({ request }) => {
    requisicoes.push(new URL(request.url));
    return HttpResponse.json(eventos);
  }),
  http.post(`${API}/api/demonstracoes`, async ({ request }) => {
    pedidosRecebidos.push((await request.json()) as PedidoDeDemonstracao);
    return HttpResponse.json({ id: 8, recebidoEm: '2026-10-03T10:00:00Z' }, { status: 201 });
  }),
  http.get(`${API}/api/dashboard/demonstracoes`, () => HttpResponse.json(demonstracoes)),
  http.delete(`${API}/api/dashboard/demonstracoes/:id`, () => new HttpResponse(null, { status: 204 })),
  http.get(`${API}/api/dashboard/erros`, ({ request }) => {
    requisicoes.push(new URL(request.url));
    return HttpResponse.json(erros);
  }),
  http.get(`${API}/api/dashboard/erros/:id`, () => HttpResponse.json(erroDetalhe)),
  http.put(`${API}/api/dashboard/erros/:id/estado`, async ({ params, request }) => {
    const corpo = (await request.json()) as { estado: string; versao: string | null };
    reacoes.push({ id: String(params.id), ...corpo });
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${API}/api/dashboard/erros/:id/exportar`, () => new HttpResponse(JSON.stringify(erroDetalhe), {
    headers: { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename=excecao-abc123.json; filename*=UTF-8\'\'excecao-abc123.json' },
  })),
  http.get(`${API}/api/dashboard/roi`, ({ request }) => {
    requisicoes.push(new URL(request.url));
    return HttpResponse.json(roi);
  }),
  http.get(`${API}/api/dashboard/colaboradores`, () => HttpResponse.json(colaboradores)),
  http.get(`${API}/api/dashboard/exportar`, ({ request }) => {
    requisicoes.push(new URL(request.url));
    return new HttpResponse('colaborador;maquina\r\nAna Souza;máquina a1b2c3d4\r\n', {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename=uso-dos-colaboradores-20260904-20261003.csv' },
    });
  }),
  http.get(`${API}/api/empresas`, () => HttpResponse.json([empresa, outraEmpresa])),
  http.post(`${API}/api/empresas`, async ({ request }) => {
    const corpo = await request.json();
    cadastros.empresas.push(corpo);
    return HttpResponse.json({ ...empresa, id: 9, ...(corpo as object), codigoDeAdesao: 'DK-NOVA-0001', colaboradores: 0, assentosEmUso: 0 }, { status: 201 });
  }),
  http.post(`${API}/api/empresas/:id/gestores`, async ({ params, request }) => {
    const { login } = (await request.json()) as { login: string };
    cadastros.gestores.push({ empresa: String(params.id), login });
    return HttpResponse.json({ id: 12, login, senhaInicial: 'DkSENHA1234a1' }, { status: 201 });
  }),
  // US #405: a versão do dev.kit (anônima). O zip EXIGE o login desde o new-direction (item 8): sem o Bearer, 401 (guarda
  // o Authorization de cada pedido para o teste conferir o que foi mandado).
  http.get(`${API}/api/versoes/ultima`, () => HttpResponse.json(versao)),
  http.get(`${API}/api/versoes/:versao/download`, ({ request }) => {
    downloads.push(request.headers.get('Authorization'));
    if (!request.headers.get('Authorization')) return new HttpResponse(null, { status: 401 });
    return new HttpResponse(new Uint8Array([80, 75, 3, 4]), {
      headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename=devkit-136.zip' },
    });
  }),
  // assinaturas-e-leads: o link de download do e-mail. O token diz o caso; o padrão é o link que ainda vale.
  http.post(`${API}/api/versoes/link`, ({ request }) => {
    escritas.push({ metodo: 'POST', caminho: '/api/versoes/link', corpo: request.headers.get('Authorization') });
    return HttpResponse.json({ mensagem: 'Enviamos o link de download para bia@demo.com. Ele vale 24 horas.', enviado: true }, { status: 202 });
  }),
  http.post(`${API}/api/versoes/link/:acao`, async ({ request, params }) => {
    const corpo = (await request.json()) as { token: string };
    escritas.push({ metodo: 'POST', caminho: `/api/versoes/link/${params.acao}`, corpo });
    if (params.acao === 'reenviar') return HttpResponse.json({ mensagem: 'Se o link for do dev.kit, outro chega em instantes ao mesmo e-mail.' }, { status: 202 });
    if (corpo.token === 'vencido') return recusa(410, 'link-vencido', 'Este link venceu.');
    if (corpo.token === 'esgotado') return recusa(410, 'link-esgotado', 'O limite de downloads deste link acabou.');
    if (corpo.token !== 'bom') return recusa(404, 'link-invalido', 'Este link não é válido.');
    if (params.acao === 'abrir') return HttpResponse.json({ valeAte: '2026-12-24T03:36:00Z', downloadsRestantes: 5 });
    return new HttpResponse(new Uint8Array([80, 75, 3, 4]), {
      headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename=devkit-136.zip' },
    });
  }),
  // US #425: o catálogo, a conta, a empresa do gestor e a compra.
  http.get(`${API}/api/catalogo/base/vitrine`, () => HttpResponse.json(vitrine)),
  // US #461: os catálogos nomeados (o admin), as releases de cada um e o /meus.
  http.get(`${API}/api/catalogos`, () => HttpResponse.json([catalogoBasico, catalogoUau])),
  http.get(`${API}/api/catalogos/meus`, () => HttpResponse.json([
    { slug: 'basico', nome: 'Catálogo básico', basico: true, versao: 2, publicadaEm: '2026-10-08T12:00:00Z' },
  ])),
  http.post(`${API}/api/catalogos`, async ({ request }) => {
    const corpo = (await request.json()) as { slug: string; nome: string; descricao: string };
    escritas.push({ metodo: 'POST', caminho: '/api/catalogos', corpo });
    return HttpResponse.json({ ...catalogoUau, id: 3, ...corpo, itens: 0, pendentes: 0, empresas: [] }, { status: 201 });
  }),
  http.post(`${API}/api/catalogos/basico/importar`, () => {
    escritas.push({ metodo: 'POST', caminho: '/api/catalogos/basico/importar', corpo: null });
    return HttpResponse.json({ versao: 2, itens: 58, retirados: 0, importada: true, mensagem: 'Catálogo básico importado da catalogo-v2: 58 itens.' });
  }),
  http.put(`${API}/api/catalogos/:slug`, async ({ params, request }) => {
    const corpo = await request.json();
    escritas.push({ metodo: 'PUT', caminho: `/api/catalogos/${params.slug}`, corpo });
    return HttpResponse.json({ ...catalogoUau, ...(corpo as object) });
  }),
  http.delete(`${API}/api/catalogos/:slug`, ({ params }) => {
    escritas.push({ metodo: 'DELETE', caminho: `/api/catalogos/${params.slug}`, corpo: null });
    return new HttpResponse(null, { status: 204 });
  }),
  http.post(`${API}/api/catalogos/:slug/empresas`, async ({ params, request }) => {
    const corpo = (await request.json()) as { empresaId: number };
    escritas.push({ metodo: 'POST', caminho: `/api/catalogos/${params.slug}/empresas`, corpo });
    return HttpResponse.json({ ...catalogoUau, empresas: [...catalogoUau.empresas, { id: corpo.empresaId, nome: 'Empresa B', relacionadaEm: '2026-10-13T10:00:00Z' }] });
  }),
  http.delete(`${API}/api/catalogos/:slug/empresas/:empresa`, ({ params }) => {
    escritas.push({ metodo: 'DELETE', caminho: `/api/catalogos/${params.slug}/empresas/${params.empresa}`, corpo: null });
    return HttpResponse.json({ ...catalogoUau, empresas: [] });
  }),
  http.get(`${API}/api/catalogos/:slug/itens`, ({ params }) => HttpResponse.json(params.slug === 'basico' ? [] : itensDoCatalogo)),
  http.get(`${API}/api/catalogos/:slug/itens/:id`, ({ params }) => {
    const item = itensDoCatalogo.find((i) => String(i.id) === params.id)!;
    return HttpResponse.json({ ...item, conteudo: item.tipo === 'skill' ? conteudoDaSkill : JSON.stringify(fluxoDeExemplo) });
  }),
  http.post(`${API}/api/catalogos/:slug/itens`, async ({ params, request }) => {
    const corpo = (await request.json()) as { tipo: string; conteudo: string };
    escritas.push({ metodo: 'POST', caminho: `/api/catalogos/${params.slug}/itens`, corpo });
    const lido = JSON.parse(corpo.conteudo) as { name?: string; nome?: string; key?: string };
    return HttpResponse.json({ ...itensDoCatalogo[0], id: 23, tipo: corpo.tipo, nome: lido.name ?? lido.key ?? lido.nome ?? '', conteudo: corpo.conteudo }, { status: 201 });
  }),
  http.put(`${API}/api/catalogos/:slug/itens/:id`, async ({ params, request }) => {
    const corpo = await request.json();
    escritas.push({ metodo: 'PUT', caminho: `/api/catalogos/${params.slug}/itens/${params.id}`, corpo });
    return HttpResponse.json({ ...itensDoCatalogo.find((i) => String(i.id) === params.id)!, situacao: 'alterado' });
  }),
  http.delete(`${API}/api/catalogos/:slug/itens/:id`, ({ params }) => {
    escritas.push({ metodo: 'DELETE', caminho: `/api/catalogos/${params.slug}/itens/${params.id}`, corpo: null });
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${API}/api/catalogos/:slug/publicacao`, ({ request }) => {
    requisicoes.push(new URL(request.url));
    return HttpResponse.json(relatorioDePublicacao);
  }),
  http.post(`${API}/api/catalogos/:slug/publicar`, async ({ params, request }) => {
    const corpo = await request.json();
    escritas.push({ metodo: 'POST', caminho: `/api/catalogos/${params.slug}/publicar`, corpo });
    return HttpResponse.json({ release: releaseNova(String(params.slug)), relatorio: relatorioDePublicacao }, { status: 201 });
  }),
  // As releases: as do básico são as da US #425; um catálogo do admin só tem release depois de publicado.
  http.get(`${API}/api/catalogos/:slug/releases`, ({ params }) => HttpResponse.json(
    params.slug === 'basico' ? releasesDoCatalogo
      : escritas.some((e) => e.caminho === `/api/catalogos/${params.slug}/publicar`) ? [releaseNova(String(params.slug))] : [],
  )),
  http.get(`${API}/api/catalogos/:slug/releases/:versao/manifesto`, () => HttpResponse.json(manifestoDaRelease)),
  http.get(`${API}/api/catalogos/:slug/releases/:versao/download`, ({ params, request }) => {
    downloads.push(request.headers.get('Authorization'));
    return new HttpResponse(new Uint8Array([80, 75, 3, 4]), {
      headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename=catalogo-v${params.versao}.zip` },
    });
  }),
  http.get(`${API}/api/catalogo/empresa`, () => HttpResponse.json(itensDaEmpresa)),
  http.delete(`${API}/api/catalogo/empresa/:id`, ({ params }) => {
    escritas.push({ metodo: 'DELETE', caminho: `/api/catalogo/empresa/${params.id}`, corpo: null });
    return HttpResponse.json({ ...itensDaEmpresa.find((i) => String(i.id) === params.id)!, retirado: '2026-10-10T10:00:00Z' });
  }),
  http.post(`${API}/api/conta/adesao`, async ({ request }) => {
    const corpo = (await request.json()) as { codigo: string; email: string };
    escritas.push({ metodo: 'POST', caminho: '/api/conta/adesao', corpo });
    if (corpo.email === 'ana@outra.com') return HttpResponse.json({ detail: 'Este e-mail já está cadastrado em outra empresa. Fale com o gestor dela.' }, { status: 409 });
    return HttpResponse.json({ mensagem: `Pronto: enviamos para ${corpo.email} o link para definir a senha (vale 24 horas).` }, { status: 202 });
  }),
  // new-direction, item 8: o cadastro curto (a mesma resposta exista ou não o e-mail; o "recusado" simula o 429 do IP).
  http.post(`${API}/api/conta/cadastro`, async ({ request }) => {
    const corpo = (await request.json()) as { nome: string; email: string; aceite: boolean };
    escritas.push({ metodo: 'POST', caminho: '/api/conta/cadastro', corpo });
    if (corpo.email === 'recusado@x.com') return HttpResponse.json({ detail: 'Muitos pedidos deste endereço. Tente de novo em um minuto.' }, { status: 429 });
    return HttpResponse.json({ mensagem: `Enviamos o link de download para ${corpo.email}. Ele vale 24 horas.` }, { status: 202 });
  }),
  http.post(`${API}/api/conta/link`, async ({ request }) => {
    escritas.push({ metodo: 'POST', caminho: '/api/conta/link', corpo: await request.json() });
    return HttpResponse.json({ mensagem: 'Se o e-mail tiver uma conta, o link para definir a senha chega em instantes.' }, { status: 202 });
  }),
  http.post(`${API}/api/conta/definir-senha`, async ({ request }) => {
    const corpo = (await request.json()) as { token: string; novaSenha: string };
    escritas.push({ metodo: 'POST', caminho: '/api/conta/definir-senha', corpo });
    if (corpo.token === 'usado') return HttpResponse.json({ detail: 'Este link já foi usado. Peça um link novo.' }, { status: 400 });
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${API}/api/conta`, () => HttpResponse.json(conta)),
  http.get(`${API}/api/empresa`, () => HttpResponse.json(empresaDoGestor)),
  http.get(`${API}/api/empresa/usuarios`, () => HttpResponse.json(usuariosDaEmpresa)),
  http.put(`${API}/api/empresa/usuarios/:id/bloqueio`, async ({ params, request }) => {
    const corpo = (await request.json()) as { bloqueado: boolean };
    escritas.push({ metodo: 'PUT', caminho: `/api/empresa/usuarios/${params.id}/bloqueio`, corpo });
    return HttpResponse.json({ ...usuariosDaEmpresa.find((u) => String(u.id) === params.id)!, bloqueado: corpo.bloqueado });
  }),
  http.post(`${API}/api/empresa/codigo`, () => {
    escritas.push({ metodo: 'POST', caminho: '/api/empresa/codigo', corpo: null });
    return HttpResponse.json({ codigoDeAdesao: 'DK-NOVO-0002' });
  }),
  http.put(`${API}/api/empresa/politica`, async ({ request }) => {
    const corpo = (await request.json()) as { loginObrigatorio: boolean | null };
    escritas.push({ metodo: 'PUT', caminho: '/api/empresa/politica', corpo });
    return HttpResponse.json({ ...empresaDoGestor, loginObrigatorio: corpo.loginObrigatorio, loginObrigatorioEfetivo: corpo.loginObrigatorio ?? false });
  }),
  // US #491: o catálogo de repositórios e as convenções da empresa.
  http.get(`${API}/api/empresa/repositorios`, () => HttpResponse.json(repositoriosDaEmpresa)),
  // (funcionamento-workflow, item 7) Por padrão, a API ANTERIOR às capacidades novas: as telas ficam como antes. Quem as testa, serve.
  http.get(`${API}/api/repositorios/ci`, () => HttpResponse.json({ title: 'Not Found' }, { status: 404 })),
  http.get(`${API}/api/projetos/recursos`, () => HttpResponse.json({ title: 'Not Found' }, { status: 404 })),
  http.post(`${API}/api/empresa/repositorios`, async ({ request }) => {
    const corpo = (await request.json()) as { origem: string; descricao: string };
    escritas.push({ metodo: 'POST', caminho: '/api/empresa/repositorios', corpo });
    return HttpResponse.json({ ...corpo, autor: 'Gestor A', atualizadoEm: '2026-10-15T10:00:00Z' });
  }),
  http.delete(`${API}/api/empresa/repositorios`, ({ request }) => {
    const origem = new URL(request.url).searchParams.get('origem');
    escritas.push({ metodo: 'DELETE', caminho: `/api/empresa/repositorios?origem=${origem}`, corpo: null });
    return HttpResponse.json(repositoriosDaEmpresa.find((r) => r.origem === origem) ?? repositoriosDaEmpresa[0]);
  }),
  http.get(`${API}/api/empresa/convencoes/todas`, () => HttpResponse.json([...convencoesDaEmpresa, ...contextosDaEmpresa, ...sugestoesDaEmpresa])),
  http.put(`${API}/api/empresa/convencoes`, async ({ request }) => {
    const corpo = (await request.json()) as { nivel: string; chave: string; valor: string; time: string };
    escritas.push({ metodo: 'PUT', caminho: '/api/empresa/convencoes', corpo });
    return HttpResponse.json({ ...corpo, usuario: '', autor: 'Gestor A', atualizadoEm: '2026-10-15T10:00:00Z' });
  }),
  // US #550: o que o dev.kit lê sem time (a da empresa e a de quem consulta), as equipes conhecidas e as rotas do admin.
  // US #663: sem ?origem só as regras (o dev.kit antigo); com ?origem=todas, também as sugestões.
  http.get(`${API}/api/empresa/convencoes`, ({ request }) => {
    const todas = new URL(request.url).searchParams.get('origem') === 'todas';
    return HttpResponse.json([...convencoesDaEmpresa, ...contextosDaEmpresa, ...(todas ? sugestoesDaEmpresa : [])].filter((c) => c.nivel !== 'time'));
  }),
  // US #663: promover (a versão lida tem de ser a atual, senão 409) e descartar a sugestão do agente.
  http.post(`${API}/api/empresa/contexto/:id/promover`, async ({ params, request }) => {
    const corpo = (await request.json()) as { versaoEsperada: number | null };
    escritas.push({ metodo: 'POST', caminho: `/api/empresa/contexto/${params.id}/promover`, corpo });
    const sugestao = sugestoesDaEmpresa.find((s) => String(s.id) === params.id);
    if (!sugestao) return HttpResponse.json({ detail: 'A sugestão não existe mais (alguém a promoveu ou descartou).' }, { status: 404 });
    if (corpo.versaoEsperada !== null && corpo.versaoEsperada !== sugestao.versao)
      return HttpResponse.json({ detail: 'A sugestão mudou depois que você a leu (outro agente a reescreveu). Confira o texto novo e promova de novo.' }, { status: 409 });
    return HttpResponse.json({ ...sugestao, origem: 'usuario', autor: 'Gestor A' });
  }),
  http.delete(`${API}/api/empresa/contexto/:id`, ({ params }) => {
    escritas.push({ metodo: 'DELETE', caminho: `/api/empresa/contexto/${params.id}`, corpo: null });
    const sugestao = sugestoesDaEmpresa.find((s) => String(s.id) === params.id);
    return sugestao ? HttpResponse.json(sugestao) : HttpResponse.json({ detail: 'Só quem grava a regra desta camada, ou o autor da sugestão, a descarta.' }, { status: 403 });
  }),
  http.post(`${API}/api/empresas/:empresa/contexto/:id/promover`, async ({ params, request }) => {
    escritas.push({ metodo: 'POST', caminho: `/api/empresas/${params.empresa}/contexto/${params.id}/promover`, corpo: await request.json() });
    return HttpResponse.json({ ...sugestoesDaEmpresa[0], origem: 'usuario', autor: 'admin' });
  }),
  http.delete(`${API}/api/empresas/:empresa/contexto/:id`, ({ params }) => {
    escritas.push({ metodo: 'DELETE', caminho: `/api/empresas/${params.empresa}/contexto/${params.id}`, corpo: null });
    return HttpResponse.json(sugestoesDaEmpresa[0]);
  }),
  http.get(`${API}/api/empresa/equipes`, () => HttpResponse.json(['vendas'])),
  http.get(`${API}/api/empresas/:id/convencoes/todas`, ({ params }) => HttpResponse.json(params.id === '4' ? [...convencoesDaEmpresa, ...contextosDaEmpresa, ...sugestoesDaEmpresa] : [])),
  http.get(`${API}/api/empresas/:id/equipes`, ({ params }) => HttpResponse.json(params.id === '4' ? ['vendas'] : [])),
  http.put(`${API}/api/empresas/:id/convencoes`, async ({ params, request }) => {
    const corpo = (await request.json()) as { nivel: string; chave: string; valor: string; time: string; usuario: string };
    escritas.push({ metodo: 'PUT', caminho: `/api/empresas/${params.id}/convencoes`, corpo });
    return HttpResponse.json({ ...corpo, autor: 'admin', atualizadoEm: '2026-10-16T10:00:00Z' });
  }),
  http.post(`${API}/api/pagamentos/checkout`, async ({ request }) => {
    const corpo = (await request.json()) as { plano: string };
    escritas.push({ metodo: 'POST', caminho: '/api/pagamentos/checkout', corpo });
    return HttpResponse.json({ url: `/compra-concluida?simulado=1&plano=${corpo.plano}`, simulado: true });
  }),
  // (pagamento-asaas) Por padrão o gateway NÃO está configurado: o checkout é o simulado de antes. Os testes do Asaas trocam
  // estes handlers (servidor.use) pelos de handlersDoAsaas.
  http.get(`${API}/api/pagamentos/configuracao`, () => HttpResponse.json({ simulado: true, formas: ['pix', 'cartao'], exigeDocumento: false })),
  http.get(`${API}/api/pagamentos/compras/:codigo`, () => HttpResponse.json({ detail: 'Compra não encontrada.' }, { status: 404 })),
  http.post(`${API}/api/pagamentos/compras/:codigo/reenviar-email`, ({ request }) => {
    escritas.push({ metodo: 'POST', caminho: new URL(request.url).pathname, corpo: null });
    return HttpResponse.json({ mensagem: REENVIO_DA_COMPRA }, { status: 202 });
  }),
  http.get(`${API}/api/admin/pagamentos`, () => HttpResponse.json(ambienteSimulado)),
  http.get(`${API}/api/admin/pagamentos/compras`, () => HttpResponse.json([])),
  http.get(`${API}/api/admin/pagamentos/assinaturas`, () => HttpResponse.json([])),
  http.get(`${API}/api/admin/pagamentos/chaves-pix`, () =>
    HttpResponse.json({ detail: 'O Asaas não está configurado.', codigo: 'gateway-nao-configurado' }, { status: 503 })),
  // US #602: os relatos — a lista filtra por estado e categoria como a API (o escopo do gestor é da API, não daqui).
  http.get(`${API}/api/relatos`, ({ request }) => {
    const url = new URL(request.url);
    requisicoes.push(url);
    const estado = url.searchParams.get('estado');
    const categoria = url.searchParams.get('categoria');
    const empresaId = url.searchParams.get('empresa');
    const itens = relatosNoServidor
      .filter((r) => (!estado || r.estado === estado) && (!categoria || r.categoria === categoria) && (!empresaId || String(r.empresaId) === empresaId))
      .map(resumoDoRelato);
    return HttpResponse.json({ itens, total: itens.length, numeroDaPagina: Number(url.searchParams.get('pagina') ?? 1), tamanho: Number(url.searchParams.get('tamanho') ?? 20) });
  }),
  http.get(`${API}/api/relatos/meus`, () => HttpResponse.json([])),
  http.get(`${API}/api/relatos/:id`, ({ params }) => {
    const relato = relatosNoServidor.find((r) => String(r.id) === params.id);
    return relato ? HttpResponse.json(relato) : HttpResponse.json({ detail: 'Relato não encontrado.' }, { status: 404 });
  }),
  http.patch(`${API}/api/relatos/:id/estado`, async ({ params, request }) => {
    const corpo = (await request.json()) as { estado: EstadoDoRelato };
    escritas.push({ metodo: 'PATCH', caminho: `/api/relatos/${params.id}/estado`, corpo });
    const relato = relatosNoServidor.find((r) => String(r.id) === params.id)!;
    relato.estado = corpo.estado;
    relato.atualizadoEm = '2026-10-18T11:00:00Z';
    return HttpResponse.json(relato);
  }),
  http.post(`${API}/api/relatos/:id/resposta`, async ({ params, request }) => {
    const corpo = (await request.json()) as { texto: string };
    escritas.push({ metodo: 'POST', caminho: `/api/relatos/${params.id}/resposta`, corpo });
    const relato = relatosNoServidor.find((r) => String(r.id) === params.id)!;
    Object.assign(relato, {
      resposta: corpo.texto, respondidoPor: 'admin', respondidoEm: '2026-10-18T11:30:00Z', atualizadoEm: '2026-10-18T11:30:00Z',
      estado: relato.estado === 'novo' ? 'em-analise' : relato.estado,
    });
    return HttpResponse.json(relato);
  }),
  // US #669: o design compartilhado — os projetos, o uso do teto, a imagem pelo link estável e o apagar.
  http.get(`${API}/api/design/projetos`, () => HttpResponse.json(projetosDeDesign)),
  // (projeto visual · item 5) A rota leve das propostas: só a tela e a versão de cada referência, como a API devolve.
  http.post(`${API}/api/design/propostas`, async ({ request }) =>
    HttpResponse.json(propostasDoDesign(projetosDeDesign, ((await request.json()) as { referencias: ReferenciaDeProposta[] }).referencias))),
  http.get(`${API}/api/design/projetos/:id`, ({ params }) => {
    const projeto = projetosDeDesign.find((p) => String(p.id) === params.id);
    return projeto ? HttpResponse.json(projeto) : HttpResponse.json({ detail: 'Projeto de design não encontrado.' }, { status: 404 });
  }),
  // O acesso ao projeto de design: o GET do estado de cada projeto, e as escritas do dono devolvem o estado depois delas.
  http.get(`${API}/api/design/projetos/:id/acessos`, ({ params }) => HttpResponse.json(acessosDoDesign(Number(params.id)))),
  http.post(`${API}/api/design/projetos/:id/acessos`, async ({ request, params }) => {
    const corpo = await request.json() as { usuario: string; papel: PapelDeAcessoAoDesign };
    escritas.push({ metodo: 'POST', caminho: `/api/design/projetos/${params.id}/acessos`, corpo });
    const antes = acessosDoDesign(Number(params.id));
    const alvo = antes.candidatos.find((c) => c.login === corpo.usuario)!;
    return HttpResponse.json({
      ...antes, acessos: [...antes.acessos, { usuario: alvo, papel: corpo.papel, concedidoEm: '2026-11-05T10:00:00Z' }],
      candidatos: antes.candidatos.filter((c) => c.id !== alvo.id),
    } satisfies AcessosDoDesign);
  }),
  http.put(`${API}/api/design/projetos/:id/acessos/:usuario`, async ({ request, params }) => {
    const corpo = await request.json() as { papel: PapelDeAcessoAoDesign };
    escritas.push({ metodo: 'PUT', caminho: `/api/design/projetos/${params.id}/acessos/${params.usuario}`, corpo });
    const antes = acessosDoDesign(Number(params.id));
    return HttpResponse.json({ ...antes, acessos: antes.acessos.map((a) => String(a.usuario.id) === params.usuario ? { ...a, papel: corpo.papel } : a) });
  }),
  http.delete(`${API}/api/design/projetos/:id/acessos/:usuario`, ({ params }) => {
    escritas.push({ metodo: 'DELETE', caminho: `/api/design/projetos/${params.id}/acessos/${params.usuario}`, corpo: null });
    const antes = acessosDoDesign(Number(params.id));
    return HttpResponse.json({ ...antes, acessos: antes.acessos.filter((a) => String(a.usuario.id) !== params.usuario) });
  }),
  http.get(`${API}/api/design/uso`, () => HttpResponse.json(usoDoDesign)),
  http.get(`${API}/api/design/:projeto/:tela/:versao`, () =>
    new HttpResponse(Uint8Array.from(atob(CAPTURA_PNG), (c) => c.charCodeAt(0)), { headers: { 'Content-Type': 'image/png' } })),
  http.delete(`${API}/api/design/:projeto/:tela/:versao`, ({ params }) => {
    escritas.push({ metodo: 'DELETE', caminho: `/api/design/${params.projeto}/${params.tela}/${params.versao}`, corpo: null });
    return HttpResponse.json(projetosDeDesign[0].telas[0].versoes[1]);
  }),
  // US #405: a gestão de usuários.
  http.get(`${API}/api/usuarios`, () => HttpResponse.json(usuarios)),
  http.post(`${API}/api/usuarios`, async ({ request }) => {
    const corpo = (await request.json()) as UsuarioNovo;
    gestaoDeUsuarios.push({ metodo: 'POST', caminho: '/api/usuarios', corpo });
    const criado: UsuarioResumo = { ...usuarios[1], id: 3, ...corpo, empresa: corpo.empresaId ? 'Empresa A' : null, deveTrocarSenha: true };
    return HttpResponse.json({ usuario: criado, senhaTemporaria: 'DkTEMPORARIA99a1' }, { status: 201 });
  }),
  http.put(`${API}/api/usuarios/:id`, async ({ params, request }) => {
    const corpo = (await request.json()) as UsuarioEditado;
    gestaoDeUsuarios.push({ metodo: 'PUT', caminho: `/api/usuarios/${params.id}`, corpo });
    return HttpResponse.json({ ...usuarios.find((u) => String(u.id) === params.id)!, ...corpo });
  }),
  http.put(`${API}/api/usuarios/:id/bloqueio`, async ({ params, request }) => {
    const corpo = (await request.json()) as { bloqueado: boolean };
    gestaoDeUsuarios.push({ metodo: 'PUT', caminho: `/api/usuarios/${params.id}/bloqueio`, corpo });
    return HttpResponse.json({ ...usuarios.find((u) => String(u.id) === params.id)!, bloqueado: corpo.bloqueado });
  }),
  // Liberar pede a fila (remote-control-v3, item 5); retirar a deixa, a não ser com o removerFila (aí ela vai para a remoção).
  http.put(`${API}/api/usuarios/:id/recursos/:recurso`, async ({ params, request }) => {
    const corpo = (await request.json()) as { liberado: boolean; removerFila?: boolean };
    gestaoDeUsuarios.push({ metodo: 'PUT', caminho: `/api/usuarios/${params.id}/recursos/${params.recurso}`, corpo });
    const usuario = usuarios.find((u) => String(u.id) === params.id)!;
    const fila = corpo.liberado
      ? usuario.fila ?? filaPedidaNaLiberacao
      : usuario.fila && corpo.removerFila ? { ...usuario.fila, operacao: 'remover' as const, estado: 'pedido' as const } : usuario.fila;
    return HttpResponse.json({ ...usuario, recursosLiberados: corpo.liberado ? ['provisao'] : [], fila });
  }),
  // A provisão no Azure (controle remoto v2, item 4): sem a liberação, a permissão diz não e as rotas de recurso recusam.
  http.get(`${API}/api/provisao/permissao`, () => HttpResponse.json(provisao.permissao)),
  http.get(`${API}/api/provisao/recursos`, () => (provisao.permissao.liberada ? HttpResponse.json(provisao.recursos) : naoLiberada())),
  http.get(`${API}/api/provisao/recursos/:id`, ({ params }) => {
    const recurso = provisao.recursos.find((r) => String(r.id) === params.id);
    return recurso ? HttpResponse.json({ recurso, eventos: eventosDaFila }) : HttpResponse.json({ detail: 'Recurso não encontrado.' }, { status: 404 });
  }),
  http.post(`${API}/api/provisao/recursos/:id/repetir`, ({ params }) => {
    escritas.push({ metodo: 'POST', caminho: `/api/provisao/recursos/${params.id}/repetir`, corpo: null });
    const recurso = provisao.recursos.find((r) => String(r.id) === params.id)!;
    Object.assign(recurso, { estado: 'pedido', tentativas: 0, erro: '' });
    return HttpResponse.json(recurso, { status: 202 });
  }),
  // O catálogo dos atalhos do chat (remote-control-v3): sem catálogo, e o handshake aceito na fila — o cenário que testa o
  // catálogo responde por conta própria.
  http.get(`${API}/api/remoto/maquinas/:id/catalogo`, () => HttpResponse.json({ detail: 'Máquina sem catálogo, ou não é sua.' }, { status: 404 })),
  // O Board é o início do usuário (navegação por perfil): sem máquina cadastrada, por padrão; o Board.test responde as suas.
  http.get(`${API}/api/remoto/maquinas`, () => HttpResponse.json([])),
  // (controle-v4, item 2) Os últimos artefatos dos projetos do card: nenhum, por padrão; o cenário dos links responde os seus.
  http.get(`${API}/api/projetos/artefatos`, () => HttpResponse.json([])),
  // (new-sync, item 11) Os produtos do usuário: nenhum, por padrão; a página Produtos e o Novo projeto respondem os seus.
  http.get(`${API}/api/produtos`, () => HttpResponse.json([])),
  http.post(`${API}/api/remoto/comandos`, async ({ request }) => {
    const pedido = await request.json() as { id: string; maquinaId: string; tipo: string; texto: string; dispositivo: string };
    return HttpResponse.json({ ...pedido, estado: 'na-fila', criadoEm: new Date().toISOString(),
      expiraEm: new Date(Date.now() + 900_000).toISOString(), entregueEm: null, concluidoEm: null, erro: '' }, { status: 202 });
  }),
  http.get(`${API}/api/remoto/segundo-fator`, () => HttpResponse.json({ ativo: provisao.segundoFatorAtivo })),
  http.post(`${API}/api/remoto/segundo-fator/preparar`, async ({ request }) => {
    escritas.push({ metodo: 'POST', caminho: '/api/remoto/segundo-fator/preparar', corpo: await request.json() });
    return HttpResponse.json({ chave: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/dev.kit:2?secret=JBSWY3DPEHPK3PXP', expiraEm: '2026-11-05T18:10:00Z' });
  }),
  http.post(`${API}/api/remoto/segundo-fator/confirmar`, async ({ request }) => {
    escritas.push({ metodo: 'POST', caminho: '/api/remoto/segundo-fator/confirmar', corpo: await request.json() });
    provisao.segundoFatorAtivo = true;
    return HttpResponse.json({ ativo: true });
  }),
  http.post(`${API}/api/usuarios/:id/senha`, ({ params }) => {
    gestaoDeUsuarios.push({ metodo: 'POST', caminho: `/api/usuarios/${params.id}/senha`, corpo: null });
    return HttpResponse.json({ usuario: { ...usuarios.find((u) => String(u.id) === params.id)!, deveTrocarSenha: true }, senhaTemporaria: 'DkREDEFINIDA77a1' });
  }),
];

export const servidor = setupServer(...handlersPadrao);
