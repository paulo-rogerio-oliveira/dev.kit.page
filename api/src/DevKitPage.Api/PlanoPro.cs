using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api;

/// <summary>A marca da rota que exige o plano Pro (ou o admin): o teste do <c>EndpointDataSource</c> a confere por grupo.</summary>
/// <param name="Recurso">Um de <see cref="PlanosV1.RecursosDoPro"/>.</param>
public sealed record ExigePlanoPro(string Recurso);

/// <summary>
/// A política ÚNICA do plano Pro (projeto sync, item 1): um filtro de endpoint aplicado aos grupos do controle remoto
/// (<c>/api/remoto</c>, a conversa, as decisões, o push e o vínculo da máquina), dos Projetos (<c>/api/projetos</c>), do Design
/// (<c>/api/design</c>) e dos Produtos (<c>/api/produtos</c>). Confere o plano NO BANCO a cada requisição — a troca pelo admin vale na chamada seguinte, e o token
/// não carrega o plano —, inclusive com o token da máquina, que fala pelo dono (o <c>sub</c> é o usuário). O admin passa
/// sempre; o Básico recebe 403 com o <c>codigo</c> <see cref="PlanosV1.CodigoPlanoBasico"/>, o <c>plano</c> e o <c>recurso</c>.
/// O que já foi gravado no Básico fica guardado: a rota só não abre, e volta a abrir no Pro.
/// </summary>
public static class PlanoPro
{
    /// <summary>A mensagem do 403 do Básico: o recurso é do Pro.</summary>
    public static string Mensagem(string recurso) => recurso switch
    {
        PlanosV1.RecursoControleRemoto => "O controle remoto (Remote control) é do plano Pro. O seu plano é o Básico: fale com o administrador para passar ao Pro.",
        PlanosV1.RecursoProjetos => "Os Projetos sincronizados são do plano Pro. O seu plano é o Básico: o que já foi enviado fica guardado e volta a abrir no Pro.",
        PlanosV1.RecursoDesign => "O Design sincronizado é do plano Pro. O seu plano é o Básico: o que já foi enviado fica guardado e volta a abrir no Pro.",
        PlanosV1.RecursoProdutos => "Os Produtos sincronizados são do plano Pro. O seu plano é o Básico: o que já foi enviado fica guardado e volta a abrir no Pro.",
        _ => "Este recurso é do plano Pro.",
    };

    /// <summary>Exige o plano Pro (ou o admin) em todas as rotas do grupo ou na rota.</summary>
    public static TBuilder ExigirPlanoPro<TBuilder>(this TBuilder builder, string recurso) where TBuilder : IEndpointConventionBuilder
    {
        if (!PlanosV1.RecursosDoPro.Contains(recurso))
            throw new ArgumentOutOfRangeException(nameof(recurso), recurso, "O recurso é um dos do Pro.");
        builder.WithMetadata(new ExigePlanoPro(recurso));
        builder.AddEndpointFilter(async (contexto, proximo) =>
            await RecusaAsync(contexto.HttpContext, recurso) is { } recusa ? recusa : await proximo(contexto));
        return builder;
    }

    /// <summary>
    /// A recusa do plano para quem fez a requisição; nula quando pode seguir (o admin, ou o Pro). O token sem usuário, ou de um
    /// usuário que não existe mais, é 403 sem o motivo do plano.
    /// </summary>
    public static async Task<IResult?> RecusaAsync(HttpContext http, string recurso)
    {
        if (Seguranca.UsuarioId(http.User) is not { } id)
            return Results.Forbid();
        var plano = await http.RequestServices.GetRequiredService<IPlanos>().DoUsuarioAsync(id, http.RequestAborted);
        if (plano is null)
            return Results.Forbid();
        if (plano.Libera(recurso))
            return null;
        return Results.Problem(Mensagem(recurso), statusCode: StatusCodes.Status403Forbidden,
            extensions: new Dictionary<string, object?> { ["codigo"] = PlanosV1.CodigoPlanoBasico, ["plano"] = plano.Plano, ["recurso"] = recurso });
    }
}
