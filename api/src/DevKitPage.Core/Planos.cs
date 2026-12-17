using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>O plano que vale para um usuário agora: o do cadastro, e se ele é o admin (que acessa tudo).</summary>
public sealed record PlanoDoUsuario(int UsuarioId, string Plano, bool EhAdmin)
{
    /// <summary>Os recursos liberados (<see cref="PlanosV1.Recursos"/>).</summary>
    public IReadOnlyList<string> Recursos => PlanosV1.Recursos(Plano, EhAdmin);

    /// <summary>O recurso está liberado: o admin sempre; os outros, pelo plano.</summary>
    public bool Libera(string recurso) => Recursos.Contains(recurso);
}

/// <summary>
/// Os planos Básico e Pro do usuário e os preços (projeto sync, item 1). O plano é conferido a CADA requisição das rotas do
/// Pro (<see cref="DoUsuarioAsync"/>), inclusive com o token da máquina — vale o plano do dono. Só o admin troca o plano e grava
/// os preços; a leitura dos preços é anônima (a landing e a compra).
/// </summary>
public interface IPlanos
{
    /// <summary>O plano de agora do usuário; nulo quando ele não existe mais.</summary>
    Task<PlanoDoUsuario?> DoUsuarioAsync(int usuarioId, CancellationToken ct);

    /// <summary>Os usuários com o papel, a empresa, o plano e a última troca — a aba Planos do admin.</summary>
    Task<IReadOnlyList<UsuarioDoPlanoV1>> ListarAsync(CancellationToken ct);

    /// <summary>Troca o plano de um usuário, com a auditoria (quando e quem); o admin não troca o próprio.</summary>
    Task<ResultadoDaGestao<UsuarioDoPlanoV1>> AlterarAsync(int usuarioId, string? plano, int quem, string autor, CancellationToken ct);

    /// <summary>Os preços gravados; <paramref name="comAutor"/> traz o login de quem gravou (só para o admin).</summary>
    Task<PrecosDosPlanosV1> PrecosAsync(bool comAutor, CancellationToken ct);

    /// <summary>O preço gravado de um plano numa periodicidade; nulo quando o admin ainda não o definiu.</summary>
    Task<PrecoDoPlanoV1?> PrecoAsync(string plano, string periodicidade, CancellationToken ct);

    /// <summary>Grava os preços informados (os outros ficam), com a auditoria; a validação é a de <see cref="RegrasDosPlanos.ValidarPrecos"/>.</summary>
    Task<ResultadoDaGestao<PrecosDosPlanosV1>> AlterarPrecosAsync(AlteracaoDePrecosV1? alteracao, string autor, CancellationToken ct);
}

/// <summary>As regras puras dos planos e dos preços.</summary>
public static class RegrasDosPlanos
{
    /// <summary>O problema da gravação de preços; vazio quando ela pode ser gravada.</summary>
    public static string ValidarPrecos(AlteracaoDePrecosV1? alteracao)
    {
        if (alteracao?.Precos is not { Count: > 0 } precos)
            return "Informe ao menos um preço (plano, periodicidade e valor).";
        if (precos.Count > PlanosV1.Todos.Count * PlanosV1.Periodicidades.Count)
            return "Há mais preços do que planos e periodicidades.";
        var vistos = new HashSet<(string, string)>();
        foreach (var preco in precos)
        {
            if (preco is null || PlanosV1.Normalizar(preco.Plano) is not { } plano)
                return $"O plano é um de: {string.Join(", ", PlanosV1.Todos)}.";
            if (PlanosV1.NormalizarPeriodicidade(preco.Periodicidade) is not { } periodicidade)
                return $"A periodicidade é uma de: {string.Join(", ", PlanosV1.Periodicidades)}.";
            if (preco.Valor <= 0 || preco.Valor > PlanosV1.PrecoMaximo)
                return $"O valor de {plano} {periodicidade} é positivo e até {PlanosV1.PrecoMaximo:N0} reais.";
            if (decimal.Round(preco.Valor, 2) != preco.Valor)
                return $"O valor de {plano} {periodicidade} tem no máximo duas casas decimais.";
            if (!vistos.Add((plano, periodicidade)))
                return $"O preço de {plano} {periodicidade} foi informado duas vezes.";
        }

        return string.Empty;
    }

    /// <summary>
    /// O plano e a periodicidade do checkout: um de <see cref="PlanosV1.Todos"/> com a periodicidade (ausente, a mensal), ou o
    /// valor antigo do site (<c>individual-mensal</c>, <c>individual-anual</c>), que é o Básico — o dev.kit na máquina — na
    /// periodicidade dele. Nulo quando não é nenhum dos dois.
    /// </summary>
    public static (string Plano, string Periodicidade)? DoCheckout(string? plano, string? periodicidade)
    {
        var limpo = (plano ?? string.Empty).Trim().ToLowerInvariant();
        if (limpo.StartsWith("individual-", StringComparison.Ordinal))
            return PlanosV1.NormalizarPeriodicidade(limpo["individual-".Length..]) is { } antiga ? (PlanosV1.Basico, antiga) : null;
        if (PlanosV1.Normalizar(limpo) is not { } conhecido)
            return null;
        if (string.IsNullOrWhiteSpace(periodicidade))
            return (conhecido, PlanosV1.Mensal);
        return PlanosV1.NormalizarPeriodicidade(periodicidade) is { } p ? (conhecido, p) : null;
    }

    /// <summary>O plano que a compra aprovada dá ao usuário novo: o do aviso do gateway quando conhecido; senão, o Básico.</summary>
    public static string DaCompra(string? planoDoAviso)
        => DoCheckout(planoDoAviso, null)?.Plano ?? PlanosV1.Basico;

    /// <summary>
    /// O plano que a RECOMPRA aprovada dá a quem já tem conta: só o plano NOMEADO no aviso (<c>basico</c>, <c>pro</c>) — o valor
    /// antigo <c>individual-*</c> e o aviso sem plano não mexem no atual —, e nunca um rebaixamento: quem está no Pro (dado pelo
    /// admin ou comprado) continua no Pro; rebaixar é só do admin. Nulo quando o plano atual fica.
    /// </summary>
    public static string? DaRecompra(string? planoDoAviso, string planoAtual)
    {
        if (PlanosV1.Normalizar(planoDoAviso) is not { } nomeado)
            return null;
        return nomeado == PlanosV1.Pro || planoAtual != PlanosV1.Pro ? nomeado : null;
    }
}
