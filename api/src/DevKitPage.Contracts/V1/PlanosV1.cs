namespace DevKitPage.Contracts.V1;

/// <summary>
/// Os planos do USUÁRIO (projeto sync, item 1): o Básico é o dev.kit na máquina, sem nada no site; o Pro abre o controle remoto
/// (o Board remoto, a conversa, as decisões, o push e o vínculo da máquina), os Projetos e o Design — e a sincronização deles.
/// O plano é do usuário, e não da empresa: o <c>Empresa.Plano</c> continua sendo o teto do design. O admin acessa tudo,
/// qualquer que seja o plano dele.
/// </summary>
public static class PlanosV1
{
    /// <summary>O padrão de todo usuário (o criado e o que já existia antes dos planos).</summary>
    public const string Basico = "basico";

    public const string Pro = "pro";

    /// <summary>Os planos, na ordem do seletor do admin.</summary>
    public static IReadOnlyList<string> Todos { get; } = [Basico, Pro];

    public const string Mensal = "mensal";
    public const string Anual = "anual";

    /// <summary>As periodicidades da compra (a de hoje: individual mensal e anual).</summary>
    public static IReadOnlyList<string> Periodicidades { get; } = [Mensal, Anual];

    /// <summary>A moeda dos preços: os valores são em reais.</summary>
    public const string Moeda = "BRL";

    /// <summary>O maior preço aceito (um valor fora disto é engano de digitação).</summary>
    public const decimal PrecoMaximo = 1_000_000m;

    /// <summary>O recurso do controle remoto: o Board remoto, a conversa, as decisões, o push e o vínculo da máquina.</summary>
    public const string RecursoControleRemoto = "controle-remoto";

    /// <summary>O recurso dos Projetos sincronizados (<c>/api/projetos</c>).</summary>
    public const string RecursoProjetos = "projetos";

    /// <summary>O recurso do Design sincronizado (<c>/api/design</c>).</summary>
    public const string RecursoDesign = "design";

    /// <summary>O que o Pro (e o admin) libera, na ordem do contrato.</summary>
    public static IReadOnlyList<string> RecursosDoPro { get; } = [RecursoControleRemoto, RecursoProjetos, RecursoDesign];

    /// <summary>O <c>codigo</c> do 403 de quem está no Básico numa rota do Pro (o ProblemDetails leva também <c>plano</c> e <c>recurso</c>).</summary>
    public const string CodigoPlanoBasico = "plano-basico";

    /// <summary>O <c>codigo</c> do 409 do checkout de um plano e periodicidade sem preço gravado pelo admin.</summary>
    public const string CodigoPrecoIndefinido = "preco-indefinido";

    /// <summary>Os recursos liberados: o admin e o Pro têm todos; o Básico, nenhum do site.</summary>
    public static IReadOnlyList<string> Recursos(string? plano, bool admin) => admin || plano == Pro ? RecursosDoPro : [];

    /// <summary>O plano conhecido, sem espaço e em minúsculas; nulo quando não é um de <see cref="Todos"/>.</summary>
    public static string? Normalizar(string? plano)
    {
        var limpo = (plano ?? string.Empty).Trim().ToLowerInvariant();
        return Todos.Contains(limpo) ? limpo : null;
    }

    /// <summary>A periodicidade conhecida, sem espaço e em minúsculas; nula quando não é uma de <see cref="Periodicidades"/>.</summary>
    public static string? NormalizarPeriodicidade(string? periodicidade)
    {
        var limpa = (periodicidade ?? string.Empty).Trim().ToLowerInvariant();
        return Periodicidades.Contains(limpa) ? limpa : null;
    }
}

/// <summary>Um usuário na aba Planos do admin (<c>GET /api/planos</c>).</summary>
/// <param name="Papel">Um de <see cref="Papeis"/>.</param>
/// <param name="Plano">O plano que vale agora, um de <see cref="PlanosV1.Todos"/>: o Pro comprado e vencido aparece como Básico.</param>
/// <param name="Recursos">O que o plano libera (<see cref="PlanosV1.Recursos"/>): o admin tem todos.</param>
/// <param name="AlteradoEm">A última troca de plano; nula em quem nunca trocou (o Básico do cadastro ou da migração).</param>
/// <param name="AlteradoPor">O login do admin que trocou, ou <c>pagamento</c>; nulo em quem nunca trocou.</param>
/// <param name="PagoAte">(campo novo, assinaturas-e-leads) O fim do período pago; nulo sem compra ou com a compra anterior ao campo.</param>
/// <param name="ProPagoAte">(campo novo, assinaturas-e-leads) O fim do Pro comprado; nulo no Pro dado pelo admin, que não vence.</param>
public sealed record UsuarioDoPlanoV1(
    int Id, string Login, string Nome, string Papel, int? EmpresaId, string? Empresa, string Plano, IReadOnlyList<string> Recursos,
    DateTimeOffset? AlteradoEm, string? AlteradoPor, DateTimeOffset? PagoAte = null, DateTimeOffset? ProPagoAte = null);

/// <summary>
/// Quem comprou antes de o fim do período ser gravado (<c>GET /api/planos/sem-periodo</c>, só o admin). O acesso continua como
/// estava até o admin decidir pelo plano (<c>PUT /api/usuarios/{id}/plano</c>) e pela licença (<c>PUT /api/usuarios/{id}/licenca</c>).
/// </summary>
/// <param name="Compras">As compras pagas dele, da mais nova; vazia quando o pagamento não veio pelo Asaas.</param>
/// <param name="PeriodoEstimadoAte">Até quando iria o período somado dessas compras; nulo sem nenhuma.</param>
public sealed record CompradorSemPeriodoV1(UsuarioDoPlanoV1 Usuario, IReadOnlyList<CompraDoAdminV1> Compras, DateTimeOffset? PeriodoEstimadoAte);

/// <summary>A troca de plano pelo admin (<c>PUT /api/usuarios/{id}/plano</c>).</summary>
public sealed record AlteracaoDePlanoV1(string Plano);

/// <summary>O preço de um plano numa periodicidade, em reais (<see cref="PlanosV1.Moeda"/>).</summary>
/// <param name="AlteradoEm">Quando o admin gravou este preço.</param>
/// <param name="AlteradoPor">O login do admin que gravou — só na resposta ao admin; nulo na leitura anônima.</param>
public sealed record PrecoDoPlanoV1(string Plano, string Periodicidade, decimal Valor, string Moeda, DateTimeOffset AlteradoEm, string? AlteradoPor = null);

/// <summary>Os preços gravados (<c>GET /api/planos/precos</c>): só os que o admin definiu; o que falta, a tela mostra sem valor.</summary>
public sealed record PrecosDosPlanosV1(IReadOnlyList<PrecoDoPlanoV1> Precos);

/// <summary>Um preço novo: o plano, a periodicidade e o valor positivo em reais (até duas casas).</summary>
public sealed record PrecoNovoV1(string Plano, string Periodicidade, decimal Valor);

/// <summary>A gravação dos preços pelo admin (<c>PUT /api/planos/precos</c>): os informados mudam, os outros ficam.</summary>
public sealed record AlteracaoDePrecosV1(IReadOnlyList<PrecoNovoV1>? Precos);
