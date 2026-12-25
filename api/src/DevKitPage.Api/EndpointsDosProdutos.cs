using System.Security.Claims;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api;

/// <summary>
/// A sincronia dos PRODUTOS do usuário e das Rules de produto dele (projeto login-sinc, item 1), só no Pro, no molde de
/// <c>/api/projetos</c>:
/// <list type="bullet">
/// <item><c>GET /api/produtos?desde=</c>: os do próprio usuário — o <c>desde</c> é a sincronização incremental, e traz também os
/// removidos;</item>
/// <item><c>PUT /api/produtos</c> (<see cref="EnvioDeProdutoV1"/>): cria — 201 —, substitui ou remove com a versão lida — 200;
/// outra versão, 409 com o gravado em <c>atual</c>.</item>
/// </list>
/// </summary>
public static class EndpointsDosProdutos
{
    public static void MapearProdutos(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/produtos").WithTags("Produtos").ExigirPlanoPro(PlanosV1.RecursoProdutos);

        grupo.MapGet("", (DateTimeOffset? desde, ClaimsPrincipal quem, IProdutosDoUsuario produtos, CancellationToken ct)
            => ComUsuario(quem, async usuario => Results.Ok(await produtos.ListarAsync(usuario, desde, ct))));

        grupo.MapPut("", (EnvioDeProdutoV1 envio, ClaimsPrincipal quem, IProdutosDoUsuario produtos, CancellationToken ct)
            => ComUsuario(quem, async usuario =>
            {
                var r = await produtos.GravarAsync(usuario, envio, ct);
                return r.Falha switch
                {
                    FalhaNaGestao.Nenhuma => r.Novo ? Results.Created("/api/produtos", r.Produto) : Results.Ok(r.Produto),
                    FalhaNaGestao.Conflito => Results.Problem(r.Mensagem, statusCode: StatusCodes.Status409Conflict,
                        extensions: new Dictionary<string, object?> { ["atual"] = r.Produto }),
                    FalhaNaGestao.NaoEncontrado => Results.Problem(r.Mensagem, statusCode: StatusCodes.Status404NotFound),
                    _ => Results.Problem(r.Mensagem, statusCode: StatusCodes.Status400BadRequest),
                };
            }));
    }

    private static Task<IResult> ComUsuario(ClaimsPrincipal quem, Func<int, Task<IResult>> acao)
        => Seguranca.UsuarioId(quem) is { } usuario ? acao(usuario) : Task.FromResult(Results.Forbid());
}
