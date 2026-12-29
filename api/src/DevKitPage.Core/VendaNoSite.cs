using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// Um plano ou uma forma de pagamento que o admin tirou ou devolveu à venda no site (bugs-v9, item 3). Só existe a linha do que o
/// admin já gravou: o que não tem linha está À VENDA, como antes deste recurso.
/// </summary>
public sealed class ItemDaVenda
{
    public int Id { get; set; }

    /// <summary>Um de <see cref="RegrasDaVenda.Plano"/> ou <see cref="RegrasDaVenda.Forma"/>.</summary>
    public string Tipo { get; set; } = string.Empty;

    /// <summary>Um de <c>PlanosV1.Todos</c> (no plano) ou de <c>FormasDePagamentoV1.AVenda</c> (na forma).</summary>
    public string Chave { get; set; } = string.Empty;

    /// <summary>À venda (o admin devolveu) ou fora da venda (o admin desligou).</summary>
    public bool Ligado { get; set; }

    public DateTime AlteradoEmUtc { get; set; }

    /// <summary>O login do admin que gravou.</summary>
    public string AlteradoPor { get; set; } = string.Empty;
}

/// <summary>
/// O que está à venda agora: os planos e as formas que a compra NOVA aceita. A forma já vem cortada pelo teto da configuração
/// (<c>Pagamentos:Asaas:Formas</c>). A renovação, a troca de forma e o acesso de quem já assina não passam por aqui.
/// </summary>
public sealed record OfertaDoSite(IReadOnlyList<string> Planos, IReadOnlyList<string> Formas)
{
    public bool VendePlano(string plano) => Planos.Contains(plano);

    public bool VendeForma(string forma) => Formas.Contains(forma);
}

/// <summary>
/// A Venda no site (bugs-v9, item 3): o admin liga e desliga cada plano e cada forma da compra nova. Desligar não cancela nem muda
/// nenhuma assinatura: a renovação, a troca de forma e o acesso continuam.
/// </summary>
public interface IVendaNoSite
{
    /// <summary>Os planos e as formas com a escolha do admin, o teto e quem mudou cada um e quando — a tela do admin.</summary>
    Task<VendaDoSiteV1> LerAsync(CancellationToken ct);

    /// <summary>O que a compra nova aceita agora (a landing, o <c>/comprar</c> e o checkout).</summary>
    Task<OfertaDoSite> OfertaAsync(CancellationToken ct);

    /// <summary>Grava os planos e as formas ligados (os outros saem da venda), com a auditoria; a validação é a de <see cref="RegrasDaVenda.Validar"/>.</summary>
    Task<ResultadoDaGestao<VendaDoSiteV1>> AlterarAsync(AlteracaoDaVendaV1? alteracao, string autor, CancellationToken ct);
}

/// <summary>As regras puras da Venda no site.</summary>
public static class RegrasDaVenda
{
    /// <summary>O tipo da linha de um plano.</summary>
    public const string Plano = "plano";

    /// <summary>O tipo da linha de uma forma de pagamento.</summary>
    public const string Forma = "forma";

    /// <summary>O nome da forma nas mensagens para o admin e o comprador.</summary>
    public static string NomeDaForma(string forma) => forma switch
    {
        FormasDePagamentoV1.Pix => "Pix",
        FormasDePagamentoV1.Cartao => "Cartão de crédito",
        FormasDePagamentoV1.Boleto => "Boleto",
        _ => forma,
    };

    /// <summary>
    /// O problema da gravação, com o código do ProblemDetails; vazio quando ela pode ser gravada. Os nomes vêm normalizados (sem
    /// espaço, minúsculas); o desconhecido e o repetido são recusados; ao menos um plano e uma forma do <paramref name="teto"/>
    /// ficam à venda; a forma fora do teto não liga.
    /// </summary>
    public static (string Mensagem, string Codigo) Validar(AlteracaoDaVendaV1? alteracao, IReadOnlyCollection<string> teto)
    {
        if (alteracao?.Planos is null || alteracao.Formas is null)
            return ("Informe os planos e as formas de pagamento à venda.", string.Empty);
        if (alteracao.Planos.Count > PlanosV1.Todos.Count || alteracao.Formas.Count > FormasDePagamentoV1.AVenda.Count)
            return ("Há mais planos ou formas do que o site vende.", string.Empty);

        var planos = new HashSet<string>(StringComparer.Ordinal);
        foreach (var texto in alteracao.Planos)
        {
            if (PlanosV1.Normalizar(texto) is not { } plano)
                return ($"O plano é um de: {string.Join(", ", PlanosV1.Todos)}.", string.Empty);
            if (!planos.Add(plano))
                return ($"O plano {RegrasDosPlanos.Titulo(plano)} foi informado duas vezes.", string.Empty);
        }

        var formas = new HashSet<string>(StringComparer.Ordinal);
        foreach (var texto in alteracao.Formas)
        {
            if (NormalizarForma(texto) is not { } forma)
                return ($"A forma de pagamento é uma de: {string.Join(", ", FormasDePagamentoV1.AVenda)}.", string.Empty);
            if (!formas.Add(forma))
                return ($"A forma {NomeDaForma(forma)} foi informada duas vezes.", string.Empty);
            if (!teto.Contains(forma))
                return ($"O {NomeDaForma(forma)} não está habilitado na configuração do gateway (Pagamentos:Asaas:Formas): ele não liga pelo admin.",
                    VendaNoSiteV1.CodigoFormaForaDaConfiguracao);
        }

        if (planos.Count == 0)
            return ("Deixe ao menos um plano à venda: sem nenhum, o site não teria o que vender.", VendaNoSiteV1.CodigoNadaAVenda);
        if (formas.Count == 0)
            return ("Deixe ao menos uma forma de pagamento à venda: sem nenhuma, ninguém conseguiria pagar.", VendaNoSiteV1.CodigoNadaAVenda);
        return (string.Empty, string.Empty);
    }

    /// <summary>
    /// O que a compra nova aceita: os planos que o admin não desligou e as formas do teto que ele não desligou. Se o teto mudou
    /// depois da gravação e não sobrou nenhuma forma, vale o teto inteiro — a configuração de quem publica não pode deixar o site
    /// sem pagamento sem o admin saber.
    /// </summary>
    public static OfertaDoSite Oferta(IReadOnlyCollection<ItemDaVenda> gravados, IReadOnlyList<string> teto)
    {
        bool Ligado(string tipo, string chave) => gravados.FirstOrDefault(g => g.Tipo == tipo && g.Chave == chave)?.Ligado ?? true;
        var planos = PlanosV1.Todos.Where(p => Ligado(Plano, p)).ToArray();
        var formas = teto.Where(f => Ligado(Forma, f)).ToArray();
        return new OfertaDoSite(planos.Length > 0 ? planos : PlanosV1.Todos, formas.Length > 0 ? formas : teto);
    }

    /// <summary>A forma de uma compra nova, normalizada, quando é uma de <see cref="FormasDePagamentoV1.AVenda"/>; senão nula.</summary>
    public static string? NormalizarForma(string? texto)
    {
        var forma = (texto ?? string.Empty).Trim().ToLowerInvariant();
        return FormasDePagamentoV1.AVenda.Contains(forma) ? forma : null;
    }
}
