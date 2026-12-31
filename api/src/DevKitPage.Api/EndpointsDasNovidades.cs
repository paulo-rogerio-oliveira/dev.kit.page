using System.Security.Claims;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.IdentityModel.JsonWebTokens;

namespace DevKitPage.Api;

/// <summary>
/// As novidades por versão (termos, item 4):
/// <list type="bullet">
/// <item><c>GET /api/novidades</c> (anônima): só as marcadas para o site, com a situação;</item>
/// <item><c>GET /api/admin/novidades</c> (admin): todas, com os rascunhos;</item>
/// <item><c>POST /</c> e <c>PUT /{id}</c> (admin, <see cref="EnvioDaNovidadeV1"/>): cria e altera com a revisão lida;</item>
/// <item><c>DELETE /{id}?revisao=</c> (admin): exclui com a revisão lida.</item>
/// </list>
/// Sem a tabela, só estas rotas respondem 503 (<see cref="TabelasDoRecurso"/>).
/// </summary>
public static class EndpointsDasNovidades
{
    /// <summary>Os itens no limite cabem também quando o JSON escapa os acentos.</summary>
    private const int TetoDoCorpo = 128 * 1024;

    public static void MapearNovidades(this IEndpointRouteBuilder app)
    {
        app.MapGroup("/api/novidades").WithTags("Novidades").AllowAnonymous().ExigirTabelas(NovidadesV1.Recurso)
            .MapGet("", (INovidades novidades, CancellationToken ct) => novidades.PublicasAsync(ct));

        var admin = app.MapGroup("/api/admin/novidades").WithTags("Novidades (admin)").RequireAuthorization(Seguranca.PoliticaAdmin)
            .ExigirTabelas(NovidadesV1.Recurso);

        admin.MapGet("", (INovidades novidades, CancellationToken ct) => novidades.ListarAsync(ct));

        admin.MapPost("", (HttpRequest pedido, ClaimsPrincipal quem, INovidades novidades, CancellationToken ct)
            => ComEnvioAsync(pedido, nova: true, async envio
                => TabelasDoRecurso.Resposta(await novidades.CriarAsync(envio, Autor(quem), ct), n => $"/api/admin/novidades/{n.Id}"), ct));

        admin.MapPut("/{id:int}", (int id, HttpRequest pedido, ClaimsPrincipal quem, INovidades novidades, CancellationToken ct)
            => ComEnvioAsync(pedido, nova: false, async envio => TabelasDoRecurso.Resposta(await novidades.AlterarAsync(id, envio, Autor(quem), ct)), ct));

        admin.MapDelete("/{id:int}", async (int id, int? revisao, INovidades novidades, CancellationToken ct) => revisao is { } lida
            ? TabelasDoRecurso.Resposta(await novidades.ExcluirAsync(id, lida, ct)) : TabelasDoRecurso.Invalido("revisao: informe a revisão lida."));
    }

    /// <summary>O corpo lido e validado, ou a recusa. O campo desconhecido é recusado: ninguém acha que gravou o que não se guarda.</summary>
    private static async Task<IResult> ComEnvioAsync(HttpRequest pedido, bool nova, Func<EnvioDaNovidadeV1, Task<IResult>> gravar, CancellationToken ct)
    {
        var (envio, recusa) = await CorpoJson.LerAsync<EnvioDaNovidadeV1>(pedido, TetoDoCorpo, ct, estrito: true);
        if (recusa is not null)
            return recusa;
        return RegrasDasNovidades.Validar(envio, nova) is { Length: > 0 } problema ? TabelasDoRecurso.Invalido(problema) : await gravar(envio!);
    }

    private static string Autor(ClaimsPrincipal quem) => quem.FindFirstValue(JwtRegisteredClaimNames.Name) ?? Papeis.Admin;
}
