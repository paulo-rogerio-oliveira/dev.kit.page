namespace DevKitPage.Contracts.V1;

/// <summary>
/// De onde a visita veio (assinaturas-e-leads, item 5): o site a manda junto com o cadastro do teste, o pedido de demonstração ou o
/// checkout — sem cookie de terceiro nem ferramenta externa. Nenhum campo é obrigatório, e um valor torto é limpo, nunca recusado:
/// a origem não impede o pedido. O objeto presente e vazio diz que a visita foi direta; ausente, que a origem não foi informada.
/// </summary>
/// <param name="UtmSource">O <c>utm_source</c> do endereço (ex.: <c>google</c>).</param>
/// <param name="UtmMedium">O <c>utm_medium</c> (ex.: <c>cpc</c>).</param>
/// <param name="UtmCampaign">O <c>utm_campaign</c> (ex.: <c>lancamento</c>).</param>
/// <param name="Site">O site que trouxe a visita (o <c>document.referrer</c>): só o domínio é guardado, nunca o endereço inteiro.</param>
public sealed record OrigemDaVisitaV1(string? UtmSource = null, string? UtmMedium = null, string? UtmCampaign = null, string? Site = null);

/// <summary>As etapas de um lead, na ordem do caminho até a compra.</summary>
public static class EtapasDoLeadV1
{
    public const string PediuDemonstracao = "pediu-demonstracao";
    public const string PediuTeste = "pediu-teste";
    public const string EmailFalhou = "email-falhou";
    public const string EmailEnviado = "email-enviado";
    public const string AbriuLink = "abriu-link";
    public const string Baixou = "baixou";

    /// <summary>O dev.kit instalado se identificou com a conta. O login só no site não conta.</summary>
    public const string Entrou = "entrou";

    public const string IniciouCompra = "iniciou-compra";
    public const string Comprou = "comprou";
    public const string Cancelou = "cancelou";

    public static readonly IReadOnlyList<string> Todas =
        [PediuDemonstracao, PediuTeste, EmailFalhou, EmailEnviado, AbriuLink, Baixou, Entrou, IniciouCompra, Comprou, Cancelou];
}

/// <summary>A situação do contato, que só o admin muda.</summary>
public static class SituacoesDoLeadV1
{
    public const string Novo = "novo";
    public const string EmContato = "em-contato";
    public const string Ganho = "ganho";
    public const string Perdido = "perdido";

    public static readonly IReadOnlyList<string> Todas = [Novo, EmContato, Ganho, Perdido];
}

/// <summary>Os valores da origem que não vêm do endereço da visita.</summary>
public static class OrigensDoLeadV1
{
    /// <summary>O site informou a origem, e a visita não tinha campanha nem veio de outro site.</summary>
    public const string Direto = "direto";

    /// <summary>Só no filtro: os leads sem origem registrada (os anteriores a esta versão, por exemplo).</summary>
    public const string SemRegistro = "sem-registro";
}

/// <summary>Os aceites que a pessoa pode ter dado.</summary>
public static class AceitesDoLeadV1
{
    public const string Teste = "teste";
    public const string Demonstracao = "demonstracao";
}

/// <summary>Uma etapa do lead; <paramref name="Em"/> nulo quando ela não aconteceu, ou não foi registrada.</summary>
public sealed record EtapaDoLeadV1(string Etapa, string Titulo, DateTimeOffset? Em);

/// <summary>Um aceite dado: o que ele cobre e quando.</summary>
/// <param name="Tipo">Um de <see cref="AceitesDoLeadV1"/>.</param>
public sealed record AceiteDoLeadV1(string Tipo, string Cobre, DateTimeOffset Em);

/// <summary>Um lead na lista do admin.</summary>
/// <param name="Empresa">Nula quando a pessoa não a informou.</param>
/// <param name="Etapa">A etapa mais avançada (<see cref="EtapasDoLeadV1"/>), que aconteceu em <paramref name="EtapaEm"/>.</param>
/// <param name="Origem">O <c>utm_source</c>, o site que trouxe a visita ou <c>direto</c>; nula quando não foi registrada.</param>
/// <param name="Situacao">Uma de <see cref="SituacoesDoLeadV1"/>.</param>
public sealed record LeadResumoV1(
    long Id, string Nome, string Email, string? Empresa, string Etapa, string EtapaTitulo, DateTimeOffset EtapaEm, string? Origem, string? Campanha,
    string Situacao, DateTimeOffset PrimeiroContatoEm);

/// <summary>O lead inteiro. Nunca leva CPF, CNPJ, token nem senha.</summary>
/// <param name="Etapas">Todas as etapas, na ordem do caminho; a que não aconteceu vem com a data nula.</param>
/// <param name="Aceites">Os aceites dados; vazio no checkout abandonado por quem nunca deu nenhum.</param>
/// <param name="AutorizaMarketing">
/// Se algum aceite cobre contato de marketing. Hoje é sempre falso: o do teste cobre o link e os avisos dele, e o da demonstração, o
/// contato sobre ela.
/// </param>
public sealed record LeadV1(
    long Id, string Nome, string Email, string? Empresa, string Etapa, string EtapaTitulo, DateTimeOffset EtapaEm,
    string? Origem, string? Midia, string? Campanha, string? Site, string Situacao, string Anotacao,
    IReadOnlyList<EtapaDoLeadV1> Etapas, IReadOnlyList<AceiteDoLeadV1> Aceites, bool AutorizaMarketing,
    DateTimeOffset PrimeiroContatoEm, DateTimeOffset UltimaAtividadeEm);

/// <summary>Quantos leads chegaram a uma etapa (e não quantos estão parados nela).</summary>
public sealed record TotalDaEtapaV1(string Etapa, string Titulo, int Total);

/// <summary>Os totais do período e as origens que existem, para o filtro.</summary>
public sealed record TotaisDosLeadsV1(int Total, IReadOnlyList<TotalDaEtapaV1> Etapas, IReadOnlyList<string> Origens);

/// <summary>O que o admin muda no lead; o campo nulo fica como está.</summary>
/// <param name="Situacao">Uma de <see cref="SituacoesDoLeadV1"/>.</param>
/// <param name="Anotacao">Até 2000 caracteres; vazia apaga a anterior. Com CPF, CNPJ ou token, 400.</param>
public sealed record LeadEditadoV1(string? Situacao = null, string? Anotacao = null);
