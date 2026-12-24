using System.Security.Claims;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api;

/// <summary>
/// A assinatura de quem está logado e a renovação pelo link do e-mail (assinaturas-e-leads, item 3). As rotas da conta não recebem
/// o número da assinatura: ela é sempre a do usuário do token, e ninguém cancela ou renova a de outro. A leitura está em
/// <c>GET /api/conta</c> (<see cref="ContaV1.Assinatura"/>).
/// </summary>
public static class EndpointsDaAssinatura
{
    public static void MapearAssinatura(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/conta/assinatura").WithTags("Assinatura");

        // Repetir é inofensivo: a já cancelada devolve o mesmo 200. A falha do Asaas (502) não cancela nada aqui.
        grupo.MapPost("/cancelar", async (CancelamentoDaAssinaturaV1? pedido, ClaimsPrincipal quem, IAssinaturas assinaturas, CancellationToken ct)
            => Seguranca.UsuarioId(quem) is { } id
                ? EndpointsDosPagamentos.Resultado(await assinaturas.CancelarAsync(id, pedido?.Motivo, ct))
                : Results.Unauthorized()).RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        // O "Renovar agora" do Pix: a mesma cobrança do período, enquanto ela valer.
        grupo.MapPost("/renovar", async (ClaimsPrincipal quem, IAssinaturas assinaturas, CancellationToken ct)
            => Seguranca.UsuarioId(quem) is { } id
                ? EndpointsDosPagamentos.Resultado(await assinaturas.RenovarAsync(id, ct))
                : Results.Unauthorized()).RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        // A troca da forma de pagamento (item 11): para o cartão, a resposta traz a página do Asaas; para o Pix, já volta trocada.
        grupo.MapPost("/troca", async (PedidoDeTrocaV1? pedido, ClaimsPrincipal quem, IAssinaturas assinaturas, CancellationToken ct)
            => Seguranca.UsuarioId(quem) is { } id
                ? EndpointsDosPagamentos.Resultado(await assinaturas.TrocarAsync(id, pedido?.Forma, ct))
                : Results.Unauthorized()).RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        // Sem a política da conta: a volta da página do cartão consulta até o Asaas confirmar.
        grupo.MapGet("/troca", async (ClaimsPrincipal quem, IAssinaturas assinaturas, CancellationToken ct)
            => Seguranca.UsuarioId(quem) is { } id
                ? EndpointsDosPagamentos.Resultado(await assinaturas.TrocaAsync(id, ct))
                : Results.Unauthorized());

        // Repetir, ou desistir sem troca aberta, é inofensivo.
        grupo.MapPost("/troca/desistir", async (ClaimsPrincipal quem, IAssinaturas assinaturas, CancellationToken ct)
            => Seguranca.UsuarioId(quem) is { } id
                ? EndpointsDosPagamentos.Resultado(await assinaturas.DesistirDaTrocaAsync(id, ct))
                : Results.Unauthorized()).RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        // Sem login: o token do e-mail vai no CORPO de um POST. O leitor de e-mail que segue o link não gera cobrança, e o endereço
        // que chega ao log não leva o token.
        app.MapPost("/api/pagamentos/renovacao/abrir", async (TokenDaRenovacaoV1? pedido, IAssinaturas assinaturas, CancellationToken ct) =>
        {
            var (resultado, recusa) = await assinaturas.AbrirAsync(pedido?.Token, ct);
            if (resultado is not null)
                return EndpointsDosPagamentos.Resultado(resultado);
            var (codigo, mensagem) = RegrasDaAssinatura.Descrever(recusa);
            return Results.Problem(mensagem, statusCode: recusa == RecusaDaRenovacaoDoPlano.Invalido ? StatusCodes.Status404NotFound : StatusCodes.Status410Gone,
                extensions: new Dictionary<string, object?> { ["codigo"] = codigo });
        }).WithTags("Assinatura").AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);
    }
}
