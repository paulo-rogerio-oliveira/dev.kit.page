using System.Security.Claims;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.Extensions.Options;

namespace DevKitPage.Api;

/// <summary>
/// O download do teste pelo link do e-mail (assinaturas-e-leads, item 4). O link abre a página <c>/baixar</c> do site, e o token
/// vai no CORPO de um POST: o leitor de e-mail que segue o link não baixa nada, e o endereço que chega ao log não leva o token.
/// </summary>
public static class EndpointsDoLinkDeDownload
{
    public static void MapearLinkDeDownload(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/versoes/link").WithTags("Versões");

        // A conta logada pede o link para o próprio e-mail. A troca de senha pendente não impede, como no download.
        grupo.MapPost("/", async (ClaimsPrincipal quem, IDownloadsDoTeste downloads, CancellationToken ct) =>
        {
            if (Seguranca.UsuarioId(quem) is not { } id)
                return Results.Unauthorized();
            var pedido = await downloads.EnviarAsync(id, ct);
            return pedido.Valor is { } valor ? Results.Accepted(value: valor) : EndpointsDaUs425.Resultado(pedido);
        }).RequireAuthorization(Seguranca.PoliticaAutenticado).RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        grupo.MapPost("/abrir", async (TokenDoDownloadV1? pedido, IDownloadsDoTeste downloads, IOptions<OpcoesDaConta> conta, CancellationToken ct) =>
        {
            var (link, recusa) = await downloads.AbrirAsync(pedido?.Token, ct);
            return link is null ? Recusa(recusa, conta.Value) : Results.Ok(link);
        }).AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        grupo.MapPost("/download", async (
            TokenDoDownloadV1? pedido, HttpContext http, IDownloadsDoTeste downloads, IReleasesDoDevKit releases, IOptions<OpcoesDaConta> conta, CancellationToken ct) =>
        {
            var (link, recusa) = await downloads.ConferirAsync(pedido?.Token, ct);
            if (link is null)
                return Recusa(recusa, conta.Value);

            // O link só é gasto com o pacote já aberto: o GitHub fora do ar (503) não tira um download de ninguém.
            var consumido = false;
            var resposta = await Endpoints.BaixarVersaoAsync(null, http, releases, ct, async () =>
            {
                var agora = await downloads.ConsumirAsync(link.Id, ct);
                consumido = agora == RecusaDoLink.Nenhuma;
                return consumido ? null : Recusa(agora, conta.Value);
            });
            if (consumido)
                await downloads.ConcluirAsync(link.Id);
            return resposta;
        }).AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDoDownload);

        // A mesma resposta para qualquer token: a rota não serve para descobrir quem tem conta.
        grupo.MapPost("/reenviar", async (TokenDoDownloadV1? pedido, IDownloadsDoTeste downloads, CancellationToken ct) =>
        {
            await downloads.ReenviarAsync(pedido?.Token, ct);
            return Results.Accepted(value: new AdesaoFeitaV1("Se o link for do dev.kit, outro chega em instantes ao mesmo e-mail."));
        }).AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);
    }

    /// <summary>A recusa da conta de teste que tenta o download logado do site: o site oferece o envio do link pelo código.</summary>
    public static IResult SoPeloLink()
        => Problema(StatusCodes.Status403Forbidden, CodigosDoDownloadV1.TestePeloEmail,
            "O teste do dev.kit é baixado pelo link enviado ao seu e-mail. Abra o link mais recente, ou peça outro.");

    private static IResult Recusa(RecusaDoLink recusa, OpcoesDaConta conta)
    {
        var (codigo, mensagem) = RegrasDoDownload.Descrever(recusa, conta.HorasDoLink);
        return Problema(recusa == RecusaDoLink.Invalido ? StatusCodes.Status404NotFound : StatusCodes.Status410Gone, codigo, mensagem);
    }

    private static IResult Problema(int status, string codigo, string mensagem)
        => Results.Problem(mensagem, statusCode: status, extensions: new Dictionary<string, object?> { ["codigo"] = codigo });
}
