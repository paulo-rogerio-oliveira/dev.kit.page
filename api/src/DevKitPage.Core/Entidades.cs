namespace DevKitPage.Core;

/// <summary>Um usuário do dashboard. A senha só existe como hash (PasswordHasher do Identity).</summary>
public sealed class Usuario
{
    public int Id { get; set; }
    public string Login { get; set; } = string.Empty;
    public string SenhaHash { get; set; } = string.Empty;
    public bool EhAdmin { get; set; }

    /// <summary>O nome de exibição que o admin informa na gestão de usuários (US #405); vazio no usuário anterior a ela.</summary>
    public string Nome { get; set; } = string.Empty;

    /// <summary>
    /// O e-mail (US #425): o dev que aderiu pelo código entra com ele, e é para ele que vai o link de definir a
    /// senha. Vazio no usuário anterior à adesão (o admin semeado, o gestor convidado). Um e-mail é de UMA empresa.
    /// </summary>
    public string Email { get; set; } = string.Empty;

    /// <summary>
    /// Um de <c>Papeis</c> (US #381, US #405): <c>admin</c> (o semeado; <see cref="EhAdmin"/> ligado),
    /// <c>gestor</c> (de UMA empresa, <see cref="EmpresaId"/>) ou <c>dev</c> (o usuário do dev.kit, sem
    /// acesso ao painel). É a claim <c>role</c> do token.
    /// </summary>
    public string Papel { get; set; } = "admin";

    /// <summary>A empresa do gestor (obrigatória) ou do dev (opcional); nula para o admin.</summary>
    public int? EmpresaId { get; set; }

    /// <summary>
    /// Bloqueado pelo admin (US #405) — diferente do <see cref="BloqueadoAteUtc"/>, que é o bloqueio
    /// TEMPORÁRIO por falhas seguidas e vence sozinho: este só sai quando o admin desbloqueia.
    /// </summary>
    public bool BloqueadoPeloAdmin { get; set; }

    public Empresa? Empresa { get; set; }

    /// <summary>O admin semeado nasce com isto ligado: só a troca de senha é acessível até ele trocar.</summary>
    public bool DeveTrocarSenha { get; set; }

    /// <summary>Falhas de login seguidas — o bloqueio vem depois de <see cref="OpcoesDeAutenticacao.MaxFalhas"/>.</summary>
    public int FalhasSeguidas { get; set; }

    public DateTime? BloqueadoAteUtc { get; set; }
    public DateTime CriadoEmUtc { get; set; }

    /// <summary>
    /// O último login com a senha certa, pelo site ou pelo dev.kit; nulo em quem nunca entrou (ou não entrou desde esta
    /// coluna). A renovação do token não conta: ela é o "último uso" da licença, lido da trilha das licenças emitidas.
    /// </summary>
    public DateTime? UltimoLoginEmUtc { get; set; }

    /// <summary>
    /// A validade da licença DEFINIDA PELO ADMIN (US #687): a renovação do dev.kit não passa dela. Nula com
    /// <see cref="LicencaSemPrazo"/>, ou quando o admin nunca definiu (vale o contrato da empresa).
    /// </summary>
    public DateTime? LicencaValidaAteUtc { get; set; }

    /// <summary>O admin tirou o prazo da licença (US #687): a renovação segue sem data-limite.</summary>
    public bool LicencaSemPrazo { get; set; }

    /// <summary>O tipo que o admin escolheu (<c>TiposDaLicencaDoUsuario</c>); vazio é o derivado da empresa.</summary>
    public string LicencaTipo { get; set; } = string.Empty;

    /// <summary>Quando o admin REVOGOU a licença (US #687): a renovação para até ele definir uma validade nova.</summary>
    public DateTime? LicencaRevogadaEmUtc { get; set; }

    /// <summary>
    /// A última alteração da licença pelo admin (US #687) ou por um pagamento (assinaturas-e-leads): abre a janela de renovação
    /// — a licença emitida ANTES dela renova já no próximo pedido do dev.kit, sem esperar o 7º dia.
    /// </summary>
    public DateTime? LicencaAlteradaEmUtc { get; set; }

    /// <summary>
    /// O plano do usuário (projeto sync): <c>basico</c> (o padrão do cadastro e da migração dos existentes) ou <c>pro</c>
    /// (<c>PlanosV1</c>), dado pelo admin ou comprado. É o plano GRAVADO: o que vale agora sai de
    /// <see cref="RegrasDoPeriodoPago.Vigente"/>, conferido a cada requisição das rotas do Pro — o token não o carrega.
    /// </summary>
    public string Plano { get; set; } = "basico";

    /// <summary>
    /// O fim do período pago, de qualquer plano (assinaturas-e-leads, item 2): a validade que a renovação da licença respeita
    /// quando o admin não definiu outra. Nulo em quem nunca comprou ou comprou antes desta coluna.
    /// </summary>
    public DateTime? PagoAteUtc { get; set; }

    /// <summary>O fim do Pro COMPRADO; nulo no Pro dado pelo admin, que não vence, e em quem não tem Pro.</summary>
    public DateTime? ProPagoAteUtc { get; set; }

    /// <summary>
    /// A assinatura foi cancelada ou estornada (assinaturas-e-leads, item 3): não há pagamento a esperar, e o acesso para no fim do
    /// período pago, sem a tolerância do atraso. O próximo pagamento a desliga.
    /// </summary>
    public bool RenovacaoEncerrada { get; set; }

    /// <summary>Quando a pessoa definiu ou trocou a senha; nulo em quem ainda não o fez desde esta coluna.</summary>
    public DateTime? SenhaDefinidaEmUtc { get; set; }

    /// <summary>A última troca de plano pelo admin; nula em quem nunca trocou.</summary>
    public DateTime? PlanoAlteradoEmUtc { get; set; }

    /// <summary>O login do admin da última troca de plano; vazio em quem nunca trocou.</summary>
    public string PlanoAlteradoPor { get; set; } = string.Empty;
}

/// <summary>
/// O preço de um plano numa periodicidade (projeto sync), em reais, gravado pelo admin. O checkout lê daqui — nunca do cliente
/// —, e a mudança vale só para as compras novas: a assinatura renova pelo valor contratado (<see cref="Assinatura.Valor"/>).
/// </summary>
public sealed class PrecoDePlano
{
    public int Id { get; set; }

    /// <summary>Um de <c>PlanosV1.Todos</c>.</summary>
    public string Plano { get; set; } = string.Empty;

    /// <summary>Uma de <c>PlanosV1.Periodicidades</c>.</summary>
    public string Periodicidade { get; set; } = string.Empty;

    /// <summary>O valor positivo em reais, com até duas casas.</summary>
    public decimal Valor { get; set; }

    public DateTime AlteradoEmUtc { get; set; }

    /// <summary>O login do admin que gravou.</summary>
    public string AlteradoPor { get; set; } = string.Empty;
}

/// <summary>Uma máquina com o dev.kit que envia telemetria. A chave só existe como hash.</summary>
public sealed class Maquina
{
    public int Id { get; set; }

    /// <summary>O id ANÔNIMO que o dev.kit gerou (um GUID) — nunca o hostname.</summary>
    public string MaquinaId { get; set; } = string.Empty;

    public string Apelido { get; set; } = string.Empty;
    public string ChaveHash { get; set; } = string.Empty;
    public string VersaoDevKit { get; set; } = string.Empty;
    public DateTime RegistradaEmUtc { get; set; }
    public DateTime? UltimoEnvioEmUtc { get; set; }

    /// <summary>
    /// A impressão da instalação do Windows que o dev.kit mandou no registro (US #425) — a chave do
    /// <see cref="TrialDeMaquina"/>. Vazia no dev.kit antigo.
    /// </summary>
    public string Impressao { get; set; } = string.Empty;

    /// <summary>
    /// A empresa a que o colaborador aderiu NO DEV.KIT (US #381), com o código de adesão e o aceite do
    /// aviso de coleta. Nula: a máquina é anônima e não aparece para gestor nenhum.
    /// </summary>
    public int? EmpresaId { get; set; }

    public Empresa? Empresa { get; set; }

    /// <summary>O nome que o próprio colaborador informou no dev.kit (o que o gestor vê).</summary>
    public string Colaborador { get; set; } = string.Empty;

    /// <summary>
    /// Quando o colaborador consentiu. Sem ele, NADA da máquina aparece para o gestor — nem nos totais:
    /// o consentimento é a condição de todo dado que a empresa vê (US #381).
    /// </summary>
    public DateTime? ConsentiuEmUtc { get; set; }

    /// <summary>
    /// O primeiro dia cujos totais o gestor vê (o dia do consentimento): o uso ANTERIOR à adesão é da
    /// pessoa, e não da empresa. O log bruto e as ocorrências de erro usam o instante exato
    /// (<see cref="ConsentiuEmUtc"/>); os totais, que são por dia, partem daqui. Nulo: nada visível.
    /// </summary>
    public DateOnly? DadosDesde { get; set; }
}

/// <summary>
/// Uma empresa do plano empresarial (US #381): o gestor dela vê e exporta o uso dos colaboradores
/// que aderiram com o <see cref="CodigoDeAdesao"/> e consentiram.
/// </summary>
public sealed class Empresa
{
    public int Id { get; set; }
    public string Nome { get; set; } = string.Empty;
    public string Plano { get; set; } = string.Empty;

    /// <summary>
    /// Os assentos contratados. Desde a US #425 o assento conta por USUÁRIO: os devs da empresa que o gestor não
    /// bloqueou (bloquear libera o assento). A adesão da máquina à telemetria continua com o seu teto próprio.
    /// </summary>
    public int Assentos { get; set; }

    /// <summary>Único: o que o colaborador informa no dev.kit para aderir.</summary>
    public string CodigoDeAdesao { get; set; } = string.Empty;

    public DateTime CriadaEmUtc { get; set; }

    /// <summary>
    /// O login obrigatório DESTA empresa (US #425): nulo segue o padrão global (<c>DEVKIT_LOGIN_OBRIGATORIO</c>),
    /// que deixou de ser a única regra.
    /// </summary>
    public bool? LoginObrigatorio { get; set; }

    /// <summary>A empresa de um assento só, criada pela compra individual no site (US #425, fase 5).</summary>
    public bool Individual { get; set; }

    /// <summary>O id da assinatura no gateway de pagamento (a compra individual); vazio na empresa do admin.</summary>
    public string AssinaturaExterna { get; set; } = string.Empty;

    /// <summary>Quando o gateway avisou o cancelamento: daí em diante a licença não renova.</summary>
    public DateTime? AssinaturaCanceladaEmUtc { get; set; }

    // ----- US #687: os dados básicos e o contrato que o admin edita -----

    /// <summary>O CNPJ só com os dígitos (14); vazio quando não foi cadastrado.</summary>
    public string Cnpj { get; set; } = string.Empty;

    public string Segmento { get; set; } = string.Empty;
    public string Cidade { get; set; } = string.Empty;

    /// <summary>A sigla da UF (2 letras); vazia quando não foi cadastrada.</summary>
    public string Uf { get; set; } = string.Empty;

    /// <summary>O contato responsável (o e-mail ou o nome de quem responde pela empresa).</summary>
    public string Contato { get; set; } = string.Empty;

    public string Telefone { get; set; } = string.Empty;
    public string Site { get; set; } = string.Empty;

    /// <summary>
    /// Até quando vai o contrato (US #687): é a validade da licença dos usuários dela que o admin não definiu um a um —
    /// a renovação do dev.kit não passa dela. Nulo: sem data-limite (a renovação segue como antes).
    /// </summary>
    public DateTime? ContratoAteUtc { get; set; }

    /// <summary>A última edição pelo admin (o rodapé do painel): quando e quem.</summary>
    public DateTime? AlteradaEmUtc { get; set; }

    public string AlteradaPor { get; set; } = string.Empty;
}

/// <summary>
/// A trilha de auditoria do acesso aos dados dos colaboradores (US #381): quem exportou o quê, e
/// quando. Expurgada com <see cref="OpcoesDeTelemetria.RetencaoDias"/>, como os eventos brutos.
/// </summary>
public sealed class AcessoAosDados
{
    public long Id { get; set; }
    public int UsuarioId { get; set; }
    public string Login { get; set; } = string.Empty;

    /// <summary>A empresa do escopo de quem acessou; nula é o admin (todas).</summary>
    public int? EmpresaId { get; set; }

    /// <summary>O que foi acessado: a rota, o formato, o período e o filtro.</summary>
    public string OQue { get; set; } = string.Empty;

    /// <summary>Quantas linhas saíram.</summary>
    public int Linhas { get; set; }

    public DateTime EmUtc { get; set; }
}

/// <summary>
/// Um evento de uso BRUTO — a linha do log do dashboard. Guardado por
/// <see cref="OpcoesDeTelemetria.RetencaoDias"/> e depois expurgado; os números do dashboard não
/// dependem dele (vêm do <see cref="TotalDiario"/>).
/// </summary>
public sealed class EventoDeUso
{
    public long Id { get; set; }

    /// <summary>Único: é ele que torna o reenvio inofensivo.</summary>
    public string EventId { get; set; } = string.Empty;

    public int MaquinaId { get; set; }
    public Maquina? Maquina { get; set; }
    public string Tipo { get; set; } = string.Empty;
    public string SessaoId { get; set; } = string.Empty;
    public int Quantidade { get; set; }
    public long? Valor { get; set; }
    public string Detalhe { get; set; } = string.Empty;
    public DateTime EmUtc { get; set; }

    /// <summary>O dia (UTC) do evento — a chave da consolidação diária.</summary>
    public DateOnly Dia { get; set; }

    public DateTime RecebidoEmUtc { get; set; }
}

/// <summary>
/// Um pedido de demonstração vindo do formulário da landing. Guardado por
/// <see cref="OpcoesDeDemonstracao.RetencaoDias"/> e depois expurgado (LGPD); lido e excluído só
/// pelo usuário autenticado do dashboard.
/// </summary>
public sealed class PedidoDeDemonstracao
{
    public long Id { get; set; }
    public string Nome { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Empresa { get; set; } = string.Empty;
    public string Mensagem { get; set; } = string.Empty;

    /// <summary>Quando o visitante deu o consentimento — o mesmo instante do envio.</summary>
    public DateTime ConsentimentoEmUtc { get; set; }

    public DateTime RecebidoEmUtc { get; set; }
}

/// <summary>
/// Um GRUPO de exceção não classificada (US #381): todas as ocorrências com a mesma assinatura.
/// Criado (ou atualizado) na ingestão, na MESMA transação do evento, e nunca expurgado — é ele que
/// guarda o estado da reação. As contagens por período e máquina não ficam aqui: saem dos
/// <see cref="TotalDiario"/> (tipo <c>ExcecaoNaoClassificada</c>, recorte = a assinatura).
/// </summary>
public sealed class GrupoDeErro
{
    public long Id { get; set; }

    /// <summary>Única: é a chave do agrupamento.</summary>
    public string Assinatura { get; set; } = string.Empty;

    /// <summary>O tipo da exceção (a primeira linha do trace).</summary>
    public string Tipo { get; set; } = string.Empty;

    /// <summary>Um dos <c>EstadosDoGrupo</c>.</summary>
    public string Estado { get; set; } = string.Empty;

    /// <summary>A versão em que se espera que pare; a ocorrência numa versão igual ou maior é regressão.</summary>
    public string? ResolvidoNaVersao { get; set; }

    public string PrimeiraVersao { get; set; } = string.Empty;
    public string UltimaVersao { get; set; } = string.Empty;
    public DateTime PrimeiroVistoEmUtc { get; set; }
    public DateTime UltimoVistoEmUtc { get; set; }
}

/// <summary>
/// Uma ocorrência GUARDADA de um grupo, com o trace dela. Só as últimas
/// <see cref="RegrasDeErro.OcorrenciasGuardadasPorGrupo"/> de cada grupo ficam, e o expurgo diário
/// apaga as que passaram de <see cref="OpcoesDeTelemetria.RetencaoDias"/> — o grupo fica.
/// </summary>
public sealed class OcorrenciaDeErro
{
    public long Id { get; set; }
    public long GrupoId { get; set; }
    public GrupoDeErro? Grupo { get; set; }
    public int MaquinaId { get; set; }
    public Maquina? Maquina { get; set; }
    public string EventId { get; set; } = string.Empty;
    public string VersaoDevKit { get; set; } = string.Empty;
    public string Trace { get; set; } = string.Empty;
    public DateTime EmUtc { get; set; }
}

/// <summary>
/// A FOTO do ROI de um work item numa máquina (US #387): uma linha por (<see cref="MaquinaId"/>,
/// <see cref="WorkItemId"/>), substituída na ingestão só por um <c>RoiCalculado</c> MAIS NOVO
/// (<see cref="EmUtc"/>) — o reenvio ou um evento antigo que chegue atrasado não a volta para trás.
/// Não é expurgada com os brutos: é o estado atual do item, e não um histórico.
/// </summary>
public sealed class RoiDeWorkItem
{
    public long Id { get; set; }
    public int MaquinaId { get; set; }
    public Maquina? Maquina { get; set; }
    public int WorkItemId { get; set; }
    public string Tipo { get; set; } = string.Empty;
    public string Estado { get; set; } = string.Empty;
    public DateOnly De { get; set; }
    public DateOnly Ate { get; set; }
    public int TurnosDoAgente { get; set; }
    public int Sessoes { get; set; }
    public decimal Horas { get; set; }
    public decimal HorasNoBoard { get; set; }
    public decimal? HorasNoTimesheet { get; set; }
    public double? LeadTimeDias { get; set; }
    public bool Aberto { get; set; }
    public int PullRequests { get; set; }
    public int PullRequestsMergeadas { get; set; }

    /// <summary>O <c>em</c> do evento que trouxe a foto: é por ele que "o mais recente vence".</summary>
    public DateTime EmUtc { get; set; }

    /// <summary>O evento que trouxe a foto (para conferir de onde ela veio).</summary>
    public string EventId { get; set; } = string.Empty;
}

/// <summary>
/// A avaliação (o joinha) de um turno do agente (US #417): uma linha por (<see cref="MaquinaId"/>,
/// <see cref="SessaoId"/>, <see cref="Turno"/>), substituída na ingestão só por um <c>EntregaAvaliada</c>
/// igual ou MAIS NOVO (<see cref="EmUtc"/>) — avaliar de novo o mesmo turno troca a nota, não soma outra.
/// Não é expurgada com os brutos: é o dado das métricas de feedback.
/// </summary>
public sealed class AvaliacaoDeEntrega
{
    public long Id { get; set; }
    public int MaquinaId { get; set; }
    public Maquina? Maquina { get; set; }
    public string SessaoId { get; set; } = string.Empty;
    public int Turno { get; set; }
    public bool Boa { get; set; }
    public string Motivo { get; set; } = string.Empty;
    public string Agente { get; set; } = string.Empty;
    public string Modelo { get; set; } = string.Empty;
    public string Fluxo { get; set; } = string.Empty;
    public int? WorkItemId { get; set; }

    /// <summary>O <c>em</c> do evento que trouxe a avaliação: é por ele que "o mais recente vence".</summary>
    public DateTime EmUtc { get; set; }

    /// <summary>O dia (UTC) do <see cref="EmUtc"/> — a chave da série por dia.</summary>
    public DateOnly Dia { get; set; }

    /// <summary>O evento que trouxe a avaliação (para conferir de onde ela veio).</summary>
    public string EventId { get; set; } = string.Empty;
}

/// <summary>
/// O total CONSOLIDADO de um tipo (e recorte) por máquina e dia. Atualizado na ingestão, junto com
/// o evento bruto, e nunca tocado pelo expurgo: é por isso que o histórico do dashboard sobrevive à
/// retenção dos eventos.
/// </summary>
public sealed class TotalDiario
{
    public long Id { get; set; }
    public int MaquinaId { get; set; }
    public DateOnly Dia { get; set; }
    public string Tipo { get; set; } = string.Empty;
    public string Detalhe { get; set; } = string.Empty;

    /// <summary>A soma das quantidades.</summary>
    public long Quantidade { get; set; }

    /// <summary>Quantos eventos entraram na soma.</summary>
    public long Eventos { get; set; }

    /// <summary>A soma das medidas (duração, nota) — a média é ela sobre <see cref="Eventos"/>.</summary>
    public long Valor { get; set; }
}
