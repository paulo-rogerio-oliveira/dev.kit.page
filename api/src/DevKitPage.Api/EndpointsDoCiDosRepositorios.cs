using System.Security.Claims;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;

namespace DevKitPage.Api;

/// <summary>
/// As rotas do CI dos repositórios (projeto funcionamento-workflow, item 3, <c>docs/ci-dos-repositorios.md</c>), no espaço do
/// token: a empresa dele ou, sem empresa, o próprio usuário. Como o catálogo de repositórios, são de quem trabalha, e não só do
/// gestor nem do plano Pro. Os envios recusam com 415, 413, 400 (JSON, campo a mais, forma) e 422 (dado sensível).
/// <list type="bullet">
/// <item><c>GET /api/repositorios/ci?repositorio=</c>: o CI que vale em cada repositório, a leitura e o ajuste;</item>
/// <item><c>PUT /api/repositorios/ci/leitura</c>: 200, com <c>aplicada</c> falso para a leitura mais velha que a gravada;</item>
/// <item><c>PUT /api/repositorios/ci/ajuste</c>: 200, ou 409 com o <c>atual</c> quando a versão esperada não é a gravada.</item>
/// </list>
/// </summary>
public static class EndpointsDoCiDosRepositorios
{
    public static void MapearCiDosRepositorios(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/repositorios/ci").WithTags("CI dos repositórios");

        // A API publicada antes do script do Azure SQL: só estas rotas ficam de fora, com o motivo, e o heartbeat não as anuncia.
        grupo.AddEndpointFilter(async (contexto, seguir) =>
            contexto.HttpContext.RequestServices.GetRequiredService<EsquemaDoBanco>().TemATabela(CiDosRepositorios.Tabela)
                ? await seguir(contexto)
                : Results.Problem("O CI dos repositórios ainda não está disponível: falta aplicar CiDosRepositorios.sql na base e reiniciar a API.",
                    statusCode: StatusCodes.Status503ServiceUnavailable));

        grupo.MapGet("", (string? repositorio, ClaimsPrincipal quem, ICiDosRepositorios cis, CancellationToken ct)
            => ComEscopo(quem, async escopo => Results.Ok(await cis.ListarAsync(escopo, repositorio, ct))));

        grupo.MapPut("/leitura", (HttpContext http, ClaimsPrincipal quem, ICiDosRepositorios cis, CancellationToken ct)
            => ComEscopo(quem, async escopo =>
            {
                var (leitura, recusa) = await CorpoJson.LerAsync<EnvioDaLeituraDoCiV1>(http.Request, CiDosRepositoriosV1.TamanhoMaximoDoCorpo, ct);
                return recusa ?? EndpointsDoRemoto.Recusar(RegrasDoCi.Validar(leitura), () => RegrasDoCi.CamposSensiveis(leitura!))
                    ?? Results.Ok(await cis.GravarLeituraAsync(escopo, leitura!, ct));
            })).RequireRateLimiting(LimiteDeTaxa.PoliticaDoDesign);

        grupo.MapPut("/ajuste", (HttpContext http, ClaimsPrincipal quem, ICiDosRepositorios cis, CancellationToken ct)
            => ComEscopo(quem, async escopo =>
            {
                var (ajuste, recusa) = await CorpoJson.LerAsync<EnvioDoAjusteDoCiV1>(http.Request, CiDosRepositoriosV1.TamanhoMaximoDoCorpo, ct);
                if ((recusa ?? EndpointsDoRemoto.Recusar(RegrasDoCi.Validar(ajuste), () => RegrasDoCi.CamposSensiveis(ajuste!))) is { } problema)
                    return problema;
                var resultado = await cis.GravarAjusteAsync(escopo, ajuste!, ct);
                return resultado.Gravado
                    ? Results.Ok(resultado.Atual)
                    : Results.Problem("O ajuste do CI mudou depois que você o leu. Confira o atual e ajuste de novo.",
                        statusCode: StatusCodes.Status409Conflict, extensions: new Dictionary<string, object?> { ["atual"] = resultado.Atual });
            })).RequireRateLimiting(LimiteDeTaxa.PoliticaDoDesign);
    }

    private static Task<IResult> ComEscopo(ClaimsPrincipal quem, Func<EscopoDoDesign, Task<IResult>> acao)
        => Seguranca.EscopoDoDesign(quem) is { } escopo ? acao(escopo) : Task.FromResult(Results.Forbid());
}
