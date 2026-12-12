using System.Security.Claims;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api;

/// <summary>Rotas compatíveis da US556, servidas pelas permissões e dados atuais de US550/663.</summary>
public static class EndpointsDoContexto
{
    public static void MapearContexto(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/contexto").WithTags("Contexto");
        grupo.MapGet("/", (string? equipe, ClaimsPrincipal quem, IContextoDaEmpresa contexto, CancellationToken ct)
            => EndpointsDaUs425.ComEmpresa(quem, async e => Results.Ok(await contexto.ComporAsync(e, equipe, ct))));
        grupo.MapGet("/visao", (ClaimsPrincipal quem, IContextoDaEmpresa contexto, CancellationToken ct)
            => EndpointsDaUs425.ComEmpresa(quem, async e => Results.Ok(await contexto.VisaoAsync(e, ct))));
        grupo.MapGet("/equipes/{equipe}", (string equipe, ClaimsPrincipal quem, IContextoDaEmpresa contexto, CancellationToken ct)
            => EndpointsDaUs425.ComEmpresa(quem, async e => Results.Ok((await contexto.ComporAsync(e, equipe, ct)).Itens.Where(i => i.Nivel == "equipe"))));
        grupo.MapPut("/", (GravacaoDeContextoV1? pedido, ClaimsPrincipal quem, IContextoDaEmpresa contexto, CancellationToken ct)
            => EndpointsDaUs425.ComEmpresa(quem, e => GravarAsync(e, pedido is null ? null : pedido with { UsuarioId = null }, contexto, ct)))
            .RequireRateLimiting(LimiteDeTaxa.PoliticaDaExportacao);
        grupo.MapDelete("/{id:long}", (long id, int? versaoEsperada, ClaimsPrincipal quem, IContextoDaEmpresa contexto, CancellationToken ct)
            => EndpointsDaUs425.ComEmpresa(quem, async e => Resultado(await contexto.ExcluirAsync(e, id, versaoEsperada, ct))));
        grupo.MapPost("/{id:long}/promover", (long id, PromocaoDeContextoV1? pedido, ClaimsPrincipal quem, IContextoDaEmpresa contexto, CancellationToken ct)
            => EndpointsDaUs425.ComEmpresa(quem, async e => Resultado(await contexto.PromoverAsync(e, id, pedido?.VersaoEsperada, ct))));

        var admin = app.MapGroup("/api/admin/empresas/{empresa:int}/contexto").WithTags("Contexto (admin)")
            .RequireAuthorization(Seguranca.PoliticaAdmin);
        admin.MapGet("/", (int empresa, ClaimsPrincipal quem, IEmpresas empresas, IContextoDaEmpresa contexto, CancellationToken ct)
            => EndpointsDaUs550.ComoAdmin(empresa, quem, empresas, ct, async e => Results.Ok(await contexto.VisaoAsync(e, ct))));
        admin.MapPut("/", (int empresa, GravacaoDeContextoV1? pedido, ClaimsPrincipal quem, IEmpresas empresas, IContextoDaEmpresa contexto, CancellationToken ct)
            => EndpointsDaUs550.ComoAdmin(empresa, quem, empresas, ct, e => GravarAsync(e, pedido, contexto, ct)))
            .RequireRateLimiting(LimiteDeTaxa.PoliticaDaExportacao);
        admin.MapDelete("/{id:long}", (int empresa, long id, int? versaoEsperada, ClaimsPrincipal quem, IEmpresas empresas, IContextoDaEmpresa contexto, CancellationToken ct)
            => EndpointsDaUs550.ComoAdmin(empresa, quem, empresas, ct, async e => Resultado(await contexto.ExcluirAsync(e, id, versaoEsperada, ct))));
        admin.MapPost("/{id:long}/promover", (int empresa, long id, PromocaoDeContextoV1? pedido, ClaimsPrincipal quem, IEmpresas empresas, IContextoDaEmpresa contexto, CancellationToken ct)
            => EndpointsDaUs550.ComoAdmin(empresa, quem, empresas, ct, async e => Resultado(await contexto.PromoverAsync(e, id, pedido?.VersaoEsperada, ct))));
    }

    private static async Task<IResult> GravarAsync(EscopoDaEmpresa escopo, GravacaoDeContextoV1? pedido, IContextoDaEmpresa contexto, CancellationToken ct)
    {
        var problema = RegrasDoContexto.Validar(pedido);
        if (problema.Length > 0) return Results.Problem(problema, statusCode: StatusCodes.Status400BadRequest);
        // Barreira atual mais a detecção de chaves aleatórias da US556, sem ecoar o valor recusado.
        if (RegrasDoContexto.ContemSegredo(pedido!.Valor))
            return Results.Problem(EndpointsDaUs663.MensagemDeSegredo, statusCode: StatusCodes.Status422UnprocessableEntity);
        return Resultado(await contexto.GravarAsync(escopo, pedido, ct));
    }

    private static IResult Resultado(ResultadoDoContexto resultado)
        => resultado.Valor is { } item ? Results.Ok(item)
            : resultado.Falha == FalhaNaGestao.Conflito ? Results.Conflict(new ConflitoDeContextoV1(resultado.Mensagem, resultado.Atual))
            : EndpointsDaUs425.Resultado(ResultadoDaGestao<ContextoV1>.Falhou(resultado.Falha, resultado.Mensagem));
}
