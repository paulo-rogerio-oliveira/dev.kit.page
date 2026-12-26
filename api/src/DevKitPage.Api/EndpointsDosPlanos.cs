using System.Security.Claims;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.IdentityModel.JsonWebTokens;

namespace DevKitPage.Api;

/// <summary>
/// Os planos Básico e Pro do usuário e os preços (projeto sync, item 1):
/// <list type="bullet">
/// <item><c>GET /api/planos</c> (admin): os usuários com o papel, a empresa, o plano e a última troca — a aba Planos;</item>
/// <item><c>PUT /api/usuarios/{id}/plano</c> (admin, <see cref="AlteracaoDePlanoV1"/>): Básico ou Pro, com a auditoria; o
/// Pro dado não vence, nem sobre um Pro comprado (<c>proPagoAte</c> nulo na resposta); o admin não troca o próprio (400);</item>
/// <item><c>GET /api/planos/precos</c> (anônimo): os preços gravados — a landing e a compra leem; o login de quem gravou só
/// vai para o admin;</item>
/// <item><c>PUT /api/planos/precos</c> (admin, <see cref="AlteracaoDePrecosV1"/>): valor positivo em reais, com a auditoria.</item>
/// </list>
/// </summary>
public static class EndpointsDosPlanos
{
    public static void MapearPlanos(this IEndpointRouteBuilder app)
    {
        var admin = app.MapGroup("/api/planos").WithTags("Planos (admin)").RequireAuthorization(Seguranca.PoliticaAdmin);

        admin.MapGet("/", (IPlanos planos, CancellationToken ct) => planos.ListarAsync(ct));

        // Quem comprou antes de o fim do período ser gravado: o acesso não muda até o admin decidir (assinaturas-e-leads, item 2).
        admin.MapGet("/sem-periodo", (IPlanos planos, CancellationToken ct) => planos.SemPeriodoAsync(ct));

        admin.MapPut("/precos", async (AlteracaoDePrecosV1? alteracao, ClaimsPrincipal quem, IPlanos planos, CancellationToken ct)
            => EndpointsDaUs425.Resultado(await planos.AlterarPrecosAsync(alteracao, Autor(quem), ct)));

        // Anônimo: os preços são públicos (a landing e a página Comprar); o autor só para o admin autenticado.
        app.MapGet("/api/planos/precos", async (ClaimsPrincipal quem, IPlanos planos, CancellationToken ct)
                => Results.Ok(await planos.PrecosAsync(Seguranca.EhAdmin(quem), ct)))
            .AllowAnonymous().WithTags("Planos");

        app.MapPut("/api/usuarios/{id:int}/plano", async (int id, AlteracaoDePlanoV1? alteracao, ClaimsPrincipal quem, IPlanos planos, CancellationToken ct)
                => EndpointsDaUs425.Resultado(await planos.AlterarAsync(id, alteracao?.Plano, Seguranca.UsuarioId(quem) ?? 0, Autor(quem), ct)))
            .RequireAuthorization(Seguranca.PoliticaAdmin).WithTags("Usuários");
    }

    private static string Autor(ClaimsPrincipal quem) => quem.FindFirstValue(JwtRegisteredClaimNames.Name) ?? Papeis.Admin;
}
