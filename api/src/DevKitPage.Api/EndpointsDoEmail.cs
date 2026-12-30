using System.Security.Claims;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api;

/// <summary>
/// O envio de e-mail para o admin (assinaturas-e-leads, item 1):
/// <list type="bullet">
/// <item><c>GET /api/admin/email</c>: o que está configurado (nunca os valores), o último teste e os envios, por página e por
/// situação (<c>?situacao=pendente|enviado|falhou</c>);</item>
/// <item><c>POST /api/admin/email/teste</c>: o e-mail de teste ao próprio admin — 200 com a situação e o motivo da falha;</item>
/// <item><c>POST /api/admin/email/envios/{id}/reenviar</c>: tenta agora um envio que falhou, com um link novo — 409 quando ele já
/// saiu, está em andamento ou tem um pedido mais novo.</item>
/// </list>
/// </summary>
public static class EndpointsDoEmail
{
    public static void MapearEmail(this IEndpointRouteBuilder app)
    {
        var admin = app.MapGroup("/api/admin/email").WithTags("E-mail (admin)").RequireAuthorization(Seguranca.PoliticaAdmin);

        admin.MapGet("/", async (string? situacao, int? pagina, int? tamanho, IEnviosDeEmail envios, CancellationToken ct)
            => string.IsNullOrEmpty(situacao) || SituacoesDoEmailV1.Todas.Contains(situacao)
                ? Results.Ok(await envios.EstadoAsync(situacao, pagina ?? 1, tamanho ?? 20, ct))
                : Results.Problem($"A situação é uma de: {string.Join(", ", SituacoesDoEmailV1.Todas)}.", statusCode: StatusCodes.Status400BadRequest));

        admin.MapPost("/teste", async (TesteDeEmailV1? pedido, ClaimsPrincipal quem, IEnviosDeEmail envios, CancellationToken ct)
            => EndpointsDaUs425.Resultado(await envios.TestarAsync(Seguranca.UsuarioId(quem) ?? 0, pedido?.Para, ct)));

        admin.MapPost("/envios/{id:long}/reenviar", async (long id, IEnviosDeEmail envios, CancellationToken ct)
            => EndpointsDaUs425.Resultado(await envios.ReenviarAsync(id, ct)));
    }
}
