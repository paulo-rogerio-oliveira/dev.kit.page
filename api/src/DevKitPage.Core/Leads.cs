using System.Globalization;
using System.Linq.Expressions;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// Um possível cliente e até onde ele chegou (assinaturas-e-leads, item 5): um por e-mail, juntando o cadastro do teste, o pedido de
/// demonstração e o checkout. É uma CÓPIA para o acompanhamento, sem chave estrangeira: excluí-lo não toca na conta nem na compra.
/// A etapa que não aconteceu, ou que ninguém registrou, fica nula — nada é deduzido de outra etapa.
/// </summary>
public sealed class Lead
{
    public long Id { get; set; }

    /// <summary>O e-mail normalizado (<see cref="RegrasDaConta.Email"/>), único.</summary>
    public string Email { get; set; } = string.Empty;
    public string Nome { get; set; } = string.Empty;
    public string Empresa { get; set; } = string.Empty;

    /// <summary>O <c>utm_source</c>, o site que trouxe a visita ou <c>direto</c>, da primeira vez que foi informada; vazia quando nunca foi.</summary>
    public string Origem { get; set; } = string.Empty;
    public string Midia { get; set; } = string.Empty;
    public string Campanha { get; set; } = string.Empty;

    /// <summary>Só o domínio do site que trouxe a visita.</summary>
    public string Site { get; set; } = string.Empty;

    public DateTime? PediuDemonstracaoEmUtc { get; set; }
    public DateTime? PediuTesteEmUtc { get; set; }

    /// <summary>A última falha do e-mail do teste, enquanto nenhum saiu.</summary>
    public DateTime? EmailFalhouEmUtc { get; set; }
    public DateTime? EmailEnviadoEmUtc { get; set; }
    public DateTime? AbriuLinkEmUtc { get; set; }
    public DateTime? BaixouEmUtc { get; set; }
    public DateTime? EntrouEmUtc { get; set; }
    public DateTime? IniciouCompraEmUtc { get; set; }
    public DateTime? ComprouEmUtc { get; set; }

    /// <summary>O cancelamento da compra em vigor: uma compra nova o limpa.</summary>
    public DateTime? CancelouEmUtc { get; set; }

    public DateTime? AceiteDoTesteEmUtc { get; set; }
    public DateTime? AceiteDaDemonstracaoEmUtc { get; set; }

    /// <summary>Uma de <see cref="SituacoesDoLeadV1"/>: só o admin a muda, nem a compra a marca como ganha.</summary>
    public string Situacao { get; set; } = SituacoesDoLeadV1.Novo;
    public string Anotacao { get; set; } = string.Empty;

    /// <summary>Quando a pessoa pediu o teste, a demonstração ou a compra pela primeira vez: é por ela que o período filtra.</summary>
    public DateTime PrimeiroContatoEmUtc { get; set; }

    /// <summary>A última etapa ou o último pedido: a retenção conta daqui.</summary>
    public DateTime UltimaAtividadeEmUtc { get; set; }
}

/// <summary>
/// O e-mail de um lead excluído pelo admin ou vencido, só como hash: a carga dos dados existentes, que pode rodar de novo, não o traz de
/// volta. Um pedido NOVO da pessoa cria outro lead.
/// </summary>
public sealed class LeadExcluido
{
    public string EmailHash { get; set; } = string.Empty;
    public DateTime ExcluidoEmUtc { get; set; }
}

/// <summary>Uma etapa que acabou de acontecer.</summary>
/// <param name="Etapa">Uma de <see cref="EtapasDoLeadV1"/>.</param>
/// <param name="Aceite">A pessoa deu o aceite desta etapa (o do teste ou o da demonstração).</param>
public sealed record AtoDoLead(string Email, string Etapa, string? Nome = null, string? Empresa = null, OrigemDaVisitaV1? Origem = null, bool Aceite = false);

/// <summary>
/// O registro das etapas, chamado DEPOIS de a operação da pessoa ser gravada. Nunca lança e usa uma conexão própria: a falha dele vai
/// para o log, e o cadastro, o download e a compra concluem.
/// </summary>
public interface IRegistroDeLeads
{
    /// <summary>
    /// Registra a etapa. Só os pedidos da pessoa (<see cref="RegrasDosLeads.Cria"/>) criam o lead; as outras etapas atualizam o que já
    /// existe — assim o excluído não volta por um e-mail reenviado ou por uma renovação.
    /// </summary>
    Task RegistrarAsync(AtoDoLead ato);

    /// <summary>A etapa de uma conta: o lead é o do e-mail dela.</summary>
    Task RegistrarDaContaAsync(int usuarioId, string etapa);
}

/// <summary>O que o admin filtra. O período é o do primeiro contato, em dias UTC; nulo não filtra.</summary>
/// <param name="Etapa">A etapa mais avançada do lead, a que a lista mostra.</param>
public sealed record FiltroDeLeads(string? Etapa = null, string? Situacao = null, string? Origem = null, DateOnly? De = null, DateOnly? Ate = null);

/// <summary>Os leads para o admin.</summary>
public interface ILeads
{
    /// <summary>A página pedida, do lead com atividade mais recente para o mais antigo.</summary>
    Task<Pagina<LeadResumoV1>> ListarAsync(FiltroDeLeads filtro, int pagina, int tamanho, CancellationToken ct);

    /// <summary>Quantos chegaram a cada etapa, no mesmo filtro da lista menos o da etapa.</summary>
    Task<TotaisDosLeadsV1> TotaisAsync(FiltroDeLeads filtro, CancellationToken ct);

    Task<LeadV1?> LerAsync(long id, CancellationToken ct);

    /// <summary>Todos os do filtro, na ordem da lista.</summary>
    Task<IReadOnlyList<LeadV1>> ExportarAsync(FiltroDeLeads filtro, CancellationToken ct);

    Task<ResultadoDaGestao<LeadV1>> EditarAsync(long id, LeadEditadoV1 edicao, CancellationToken ct);

    /// <summary>Exclui só o lead: a conta, a compra e o pedido de demonstração ficam. Falso quando ele não existe.</summary>
    Task<bool> ExcluirAsync(long id, CancellationToken ct);
}

/// <summary>O expurgo dos leads sem atividade além da retenção (LGPD).</summary>
public interface IExpurgoDeLeads
{
    /// <summary>Apaga os vencidos e devolve quantos.</summary>
    Task<int> ExpurgarAsync(CancellationToken ct);
}

/// <summary>As regras puras do lead: as etapas, a origem e o que nunca entra nele.</summary>
public static partial class RegrasDosLeads
{
    public const int TamanhoMaximoDaAnotacao = 2000;
    public const int TamanhoMaximoDaOrigem = 100;

    /// <summary>O que fica no lugar de um CPF, um CNPJ ou um token escrito num campo livre.</summary>
    public const string Removido = "[removido]";

    private sealed record Passo(string Etapa, string Titulo, string Coluna)
    {
        public Func<Lead, DateTime?> Data { get; } = Seletor(Coluna).Compile();
    }

    /// <summary>As etapas na ordem do caminho, com a coluna de cada uma.</summary>
    private static readonly Passo[] Passos =
    [
        new(EtapasDoLeadV1.PediuDemonstracao, "Pediu demonstração", nameof(Lead.PediuDemonstracaoEmUtc)),
        new(EtapasDoLeadV1.PediuTeste, "Pediu o teste", nameof(Lead.PediuTesteEmUtc)),
        new(EtapasDoLeadV1.EmailFalhou, "E-mail falhou", nameof(Lead.EmailFalhouEmUtc)),
        new(EtapasDoLeadV1.EmailEnviado, "E-mail enviado", nameof(Lead.EmailEnviadoEmUtc)),
        new(EtapasDoLeadV1.AbriuLink, "Abriu o link", nameof(Lead.AbriuLinkEmUtc)),
        new(EtapasDoLeadV1.Baixou, "Baixou", nameof(Lead.BaixouEmUtc)),
        new(EtapasDoLeadV1.Entrou, "Entrou no dev.kit", nameof(Lead.EntrouEmUtc)),
        new(EtapasDoLeadV1.IniciouCompra, "Iniciou a compra", nameof(Lead.IniciouCompraEmUtc)),
        new(EtapasDoLeadV1.Comprou, "Comprou", nameof(Lead.ComprouEmUtc)),
        new(EtapasDoLeadV1.Cancelou, "Cancelou", nameof(Lead.CancelouEmUtc)),
    ];

    /// <summary>Os pedidos que a própria pessoa faz: só eles criam o lead.</summary>
    public static bool Cria(string etapa) => etapa is EtapasDoLeadV1.PediuTeste or EtapasDoLeadV1.PediuDemonstracao or EtapasDoLeadV1.IniciouCompra;

    public static string Titulo(string etapa) => Passos.Single(p => p.Etapa == etapa).Titulo;

    /// <summary>
    /// Aplica a etapa ao lead; falso quando nada mudou. Vale a PRIMEIRA vez de cada uma, com duas exceções: a falha do e-mail some
    /// quando um sai, e a compra depois de um cancelamento recomeça (a data nova, sem o cancelamento). O nome, a empresa e a origem
    /// são os primeiros informados.
    /// </summary>
    /// <param name="urlDoSite">O endereço do próprio site: a navegação dentro dele não é uma origem.</param>
    public static bool Aplicar(Lead lead, AtoDoLead ato, DateTime agora, string? urlDoSite = null)
    {
        switch (ato.Etapa)
        {
            case EtapasDoLeadV1.PediuDemonstracao:
                lead.PediuDemonstracaoEmUtc ??= agora;
                if (ato.Aceite)
                    lead.AceiteDaDemonstracaoEmUtc ??= agora;
                break;
            case EtapasDoLeadV1.PediuTeste:
                lead.PediuTesteEmUtc ??= agora;
                if (ato.Aceite)
                    lead.AceiteDoTesteEmUtc ??= agora;
                break;
            case EtapasDoLeadV1.EmailFalhou when lead.EmailEnviadoEmUtc is null:
                lead.EmailFalhouEmUtc = agora;
                break;
            case EtapasDoLeadV1.EmailEnviado when lead.EmailEnviadoEmUtc is null:
                lead.EmailEnviadoEmUtc = agora;
                lead.EmailFalhouEmUtc = null;
                break;
            case EtapasDoLeadV1.AbriuLink when lead.AbriuLinkEmUtc is null:
                lead.AbriuLinkEmUtc = agora;
                break;
            case EtapasDoLeadV1.Baixou when lead.BaixouEmUtc is null:
                lead.BaixouEmUtc = agora;
                break;
            case EtapasDoLeadV1.Entrou when lead.EntrouEmUtc is null:
                lead.EntrouEmUtc = agora;
                break;
            case EtapasDoLeadV1.IniciouCompra:
                lead.IniciouCompraEmUtc ??= agora;
                break;
            case EtapasDoLeadV1.Comprou when lead.ComprouEmUtc is null || lead.CancelouEmUtc is not null:
                lead.ComprouEmUtc = agora;
                lead.CancelouEmUtc = null;
                break;
            case EtapasDoLeadV1.Cancelou when lead.CancelouEmUtc is null:
                lead.CancelouEmUtc = agora;
                break;
            default:
                return false;
        }

        if (lead.PrimeiroContatoEmUtc == default)
            lead.PrimeiroContatoEmUtc = agora;
        lead.UltimaAtividadeEmUtc = agora;
        if (lead.Nome.Length == 0)
            lead.Nome = Limpar(ato.Nome, ValidadorDeDemonstracao.TamanhoMaximoDoNome);
        if (lead.Empresa.Length == 0)
            lead.Empresa = Limpar(ato.Empresa, ValidadorDeDemonstracao.TamanhoMaximoDaEmpresa);
        if (lead.Origem.Length == 0 && ato.Origem is { } origem)
            GravarOrigem(lead, origem, urlDoSite);
        return true;
    }

    private static void GravarOrigem(Lead lead, OrigemDaVisitaV1 origem, string? urlDoSite)
    {
        var fonte = Utm(origem.UtmSource).ToLowerInvariant();
        lead.Midia = Utm(origem.UtmMedium);
        lead.Campanha = Utm(origem.UtmCampaign);
        lead.Site = Dominio(origem.Site) is { Length: > 0 } site && site != Dominio(urlDoSite) ? site : string.Empty;
        lead.Origem = fonte.Length > 0 ? fonte : lead.Site.Length > 0 ? lead.Site : OrigensDoLeadV1.Direto;
    }

    /// <summary>Um valor da campanha; vazio quando traz um e-mail, que algumas ferramentas de envio põem no endereço.</summary>
    private static string Utm(string? texto) => texto?.Contains('@', StringComparison.Ordinal) == true ? string.Empty : Limpar(texto, TamanhoMaximoDaOrigem);

    /// <summary>O domínio de um endereço http(s), sem o <c>www.</c>; vazio no que não é um. O caminho e a query podem ter token ou dado pessoal.</summary>
    public static string Dominio(string? endereco)
    {
        if (!Uri.TryCreate((endereco ?? string.Empty).Trim(), UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
            return string.Empty;
        var host = uri.Host.ToLowerInvariant();
        host = host.StartsWith("www.", StringComparison.Ordinal) ? host[4..] : host;
        return host.Length <= TamanhoMaximoDaOrigem ? host : string.Empty;
    }

    /// <summary>O texto livre como entra no lead: numa linha, sem documento nem token, no tamanho da coluna.</summary>
    public static string Limpar(string? texto, int tamanho)
    {
        // O corte vem antes da troca só para um texto enorme não custar caro; o final garante a coluna.
        var limpo = (texto ?? string.Empty).Trim();
        limpo = SemSegredos(Espacos().Replace(limpo.Length <= 1000 ? limpo : limpo[..1000], " ")).Trim();
        return limpo.Length <= tamanho ? limpo : limpo[..tamanho].TrimEnd();
    }

    /// <summary>
    /// O texto sem CPF, CNPJ (também o alfanumérico) nem token. O documento só é reconhecido com os dígitos verificadores certos: o
    /// número de uma campanha ou um telefone não é confundido com ele.
    /// </summary>
    public static string SemSegredos(string? texto)
    {
        var limpo = Documento().Replace(texto ?? string.Empty, m => RegrasDosPagamentos.Documento(m.Value) is null ? m.Value : Removido);
        return Token().Replace(limpo, m => PareceToken(m.Value) ? Removido : m.Value);
    }

    /// <summary>Um texto longo sem espaço que mistura maiúscula, minúscula e número, ou só hexadecimal: a campanha legível não é assim.</summary>
    private static bool PareceToken(string texto)
        => texto.Any(char.IsAsciiLetterUpper) && texto.Any(char.IsAsciiLetterLower) && texto.Any(char.IsAsciiDigit) || texto.All(char.IsAsciiHexDigit);

    [GeneratedRegex(@"\s+|\p{Cc}+")]
    private static partial Regex Espacos();

    [GeneratedRegex(@"(?<![0-9A-Za-z])(?:\d{3}[ .]?\d{3}[ .]?\d{3}[ -]?\d{2}|\d{2}[ .]?\d{3}[ .]?\d{3}[ /]?\d{4}[ -]?\d{2}|[0-9A-Za-z]{2}\.?[0-9A-Za-z]{3}\.?[0-9A-Za-z]{3}/?[0-9A-Za-z]{4}-?\d{2})(?![0-9A-Za-z])")]
    private static partial Regex Documento();

    [GeneratedRegex(@"[A-Za-z0-9_\-]{32,}")]
    private static partial Regex Token();

    /// <summary>Por que a edição do admin não vale; vazia quando vale.</summary>
    public static string Validar(LeadEditadoV1? edicao)
    {
        if (edicao is null || edicao.Situacao is null && edicao.Anotacao is null)
            return "Informe a situação ou a anotação.";
        if (edicao.Situacao is { } situacao && !SituacoesDoLeadV1.Todas.Contains(situacao))
            return $"A situação é uma de: {string.Join(", ", SituacoesDoLeadV1.Todas)}.";
        var anotacao = (edicao.Anotacao ?? string.Empty).Trim();
        if (anotacao.Length > TamanhoMaximoDaAnotacao)
            return $"A anotação tem até {TamanhoMaximoDaAnotacao} caracteres.";
        return SemSegredos(anotacao) == anotacao ? string.Empty : "A anotação não pode ter CPF, CNPJ nem token. Tire-o e grave de novo.";
    }

    /// <summary>Por que o filtro não vale; vazia quando vale.</summary>
    public static string Validar(FiltroDeLeads filtro)
    {
        if (!string.IsNullOrEmpty(filtro.Etapa) && !EtapasDoLeadV1.Todas.Contains(filtro.Etapa))
            return $"A etapa é uma de: {string.Join(", ", EtapasDoLeadV1.Todas)}.";
        if (!string.IsNullOrEmpty(filtro.Situacao) && !SituacoesDoLeadV1.Todas.Contains(filtro.Situacao))
            return $"A situação é uma de: {string.Join(", ", SituacoesDoLeadV1.Todas)}.";
        return RegrasDeAvaliacao.ValidarPeriodo(filtro.De, filtro.Ate);
    }

    /// <summary>
    /// O hash do e-mail excluído. Sobre UTF-16, em hexadecimal maiúsculo, de propósito: é o que o <c>HASHBYTES</c> do SQL Server dá para
    /// um <c>nvarchar</c>, e a carga de <c>Leads.sql</c> compara os dois.
    /// </summary>
    public static string HashDoEmail(string email) => Convert.ToHexString(SHA256.HashData(Encoding.Unicode.GetBytes(RegrasDaConta.Email(email))));

    /// <summary>Os leads cuja etapa mais avançada é esta: ela aconteceu, e nenhuma depois dela.</summary>
    public static Expression<Func<Lead, bool>> NaEtapa(string etapa)
    {
        var indice = Array.FindIndex(Passos, p => p.Etapa == etapa);
        var lead = Expression.Parameter(typeof(Lead), "lead");
        var nula = Expression.Constant(null, typeof(DateTime?));
        Expression corpo = Expression.NotEqual(Expression.Property(lead, Passos[indice].Coluna), nula);
        foreach (var depois in Passos.Skip(indice + 1))
            corpo = Expression.AndAlso(corpo, Expression.Equal(Expression.Property(lead, depois.Coluna), nula));
        return Expression.Lambda<Func<Lead, bool>>(corpo, lead);
    }

    /// <summary>Os leads que já passaram pela etapa.</summary>
    public static Expression<Func<Lead, bool>> Chegou(string etapa)
    {
        var data = Seletor(Passos.Single(p => p.Etapa == etapa).Coluna);
        return Expression.Lambda<Func<Lead, bool>>(Expression.NotEqual(data.Body, Expression.Constant(null, typeof(DateTime?))), data.Parameters);
    }

    private static Expression<Func<Lead, DateTime?>> Seletor(string coluna)
    {
        var lead = Expression.Parameter(typeof(Lead), "lead");
        return Expression.Lambda<Func<Lead, DateTime?>>(Expression.Property(lead, coluna), lead);
    }

    /// <summary>A etapa mais avançada e a data dela.</summary>
    private static (Passo Passo, DateTime Em) Atual(Lead lead)
    {
        var passo = Passos.LastOrDefault(p => p.Data(lead) is not null) ?? Passos[0];
        return (passo, passo.Data(lead) ?? lead.PrimeiroContatoEmUtc);
    }

    public static LeadResumoV1 Resumo(Lead lead)
    {
        var (passo, em) = Atual(lead);
        return new LeadResumoV1(lead.Id, SemSegredos(lead.Nome), lead.Email, Vazio(lead.Empresa), passo.Etapa, passo.Titulo, Utc(em), Vazio(lead.Origem), Vazio(lead.Campanha),
            lead.Situacao, Utc(lead.PrimeiroContatoEmUtc));
    }

    /// <summary>O lead para o admin. Os campos livres são limpos de novo aqui: a carga dos dados antigos os copia como estavam.</summary>
    public static LeadV1 Detalhe(Lead lead)
    {
        var (passo, em) = Atual(lead);
        List<AceiteDoLeadV1> aceites = [];
        if (lead.AceiteDoTesteEmUtc is { } doTeste)
            aceites.Add(new(AceitesDoLeadV1.Teste, "Receber o link e os avisos do teste.", Utc(doTeste)));
        if (lead.AceiteDaDemonstracaoEmUtc is { } daDemonstracao)
            aceites.Add(new(AceitesDoLeadV1.Demonstracao, "Usar os dados para o contato sobre a demonstração.", Utc(daDemonstracao)));
        return new LeadV1(lead.Id, SemSegredos(lead.Nome), lead.Email, Vazio(lead.Empresa), passo.Etapa, passo.Titulo, Utc(em),
            Vazio(lead.Origem), Vazio(lead.Midia), Vazio(lead.Campanha), Vazio(lead.Site), lead.Situacao, SemSegredos(lead.Anotacao),
            Passos.Select(p => new EtapaDoLeadV1(p.Etapa, p.Titulo, p.Data(lead) is { } data ? Utc(data) : null)).ToArray(),
            aceites, AutorizaMarketing: false, Utc(lead.PrimeiroContatoEmUtc), Utc(lead.UltimaAtividadeEmUtc));
    }

    private static DateTimeOffset Utc(DateTime data) => new(DateTime.SpecifyKind(data, DateTimeKind.Utc));

    private static string? Vazio(string texto) => texto.Length == 0 ? null : SemSegredos(texto);
}

/// <summary>O CSV dos leads, com as regras da <see cref="ExportacaoCsv"/>: ponto e vírgula, aspas quando preciso e a fórmula neutralizada.</summary>
public static class ExportacaoDeLeads
{
    private static readonly string[] Antes = ["email", "nome", "empresa", "etapa", "etapa_em_utc", "situacao", "origem", "midia", "campanha", "site"];
    private static readonly string[] Depois = ["aceite_do_teste_em_utc", "aceite_da_demonstracao_em_utc", "autoriza_marketing", "anotacao"];

    public static string Gerar(IEnumerable<LeadV1> leads)
    {
        var texto = new StringBuilder();
        Linha(texto, [.. Antes, .. EtapasDoLeadV1.Todas.Select(e => e.Replace('-', '_') + "_em_utc"), .. Depois]);
        foreach (var l in leads)
        {
            Linha(texto,
            [
                l.Email, l.Nome, l.Empresa, l.EtapaTitulo, Data(l.EtapaEm), l.Situacao, l.Origem, l.Midia, l.Campanha, l.Site,
                .. l.Etapas.Select(e => Data(e.Em)),
                Data(Aceite(l, AceitesDoLeadV1.Teste)), Data(Aceite(l, AceitesDoLeadV1.Demonstracao)), l.AutorizaMarketing ? "sim" : "nao", l.Anotacao,
            ]);
        }

        return texto.ToString();
    }

    private static DateTimeOffset? Aceite(LeadV1 lead, string tipo) => lead.Aceites.FirstOrDefault(a => a.Tipo == tipo)?.Em;

    private static string Data(DateTimeOffset? em) => em?.UtcDateTime.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture) ?? string.Empty;

    private static void Linha(StringBuilder texto, IEnumerable<string?> celulas) => texto.Append(string.Join(';', celulas.Select(ExportacaoCsv.Celula))).Append("\r\n");
}
