using System.Security.Claims;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api;

/// <summary>
/// Os produtos do usuário e as Rules deles (new-sync, item 8), com o mesmo plano dos projetos. Cada um só alcança os seus: o de outra
/// pessoa é 404, também para o admin e o gestor. O catálogo da empresa é outro cadastro, e nada aqui o muda.
/// <list type="bullet">
/// <item><c>GET /?desde=&amp;excluidos=&amp;inativas=</c>: a lista, com as Rules sem o conteúdo; <c>GET /{id}?inativas=</c>: um, com o conteúdo;</item>
/// <item><c>POST /</c> e <c>PUT /{id}</c>: cria e altera com a versão lida;</item>
/// <item><c>GET /{id}/projetos</c>: os projetos que usam o produto; <c>GET /projetos</c>: os de cada produto;</item>
/// <item><c>DELETE /{id}?versao=&amp;confirmar=</c>: em uso e sem <c>confirmar=true</c>, 409 com os projetos;</item>
/// <item><c>POST /{id}/rules</c>, <c>PUT</c> e <c>DELETE /{id}/rules/{rule}</c>: as Rules do produto.</item>
/// </list>
/// </summary>
public static class EndpointsDosProdutos
{
    private const int TetoDoProduto = 16 * 1024;

    /// <summary>O conteúdo no limite cabe também quando o JSON escapa os acentos.</summary>
    private const int TetoDaRule = 2 * 1024 * 1024;

    private const string SemProduto = "Produto não encontrado.";

    public static void MapearProdutos(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/produtos").WithTags("Produtos").ExigirPlanoPro(PlanosV1.RecursoProjetos).ExigirTabelas(ProdutosV1.Recurso);

        grupo.MapGet("", (DateTimeOffset? desde, bool? excluidos, bool? inativas, ClaimsPrincipal quem, IProdutosDosUsuarios produtos, CancellationToken ct)
            => ComUsuario(quem, async usuario => Results.Ok(await produtos.ListarAsync(usuario, desde, excluidos ?? false, ct, inativas ?? false))));

        grupo.MapGet("/projetos", (ClaimsPrincipal quem, IProdutosDosUsuarios produtos, CancellationToken ct)
            => ComEscopo(quem, async escopo => Results.Ok(await produtos.UsosAsync(escopo, ct))));

        grupo.MapGet("/{id:long}", (long id, bool? inativas, ClaimsPrincipal quem, IProdutosDosUsuarios produtos, CancellationToken ct)
            => ComUsuario(quem, async usuario => await produtos.ObterAsync(usuario, id, ct, inativas ?? false) is { } produto ? Results.Ok(produto) : NaoEncontrado()));

        grupo.MapPost("", (HttpRequest pedido, ClaimsPrincipal quem, IProdutosDosUsuarios produtos, CancellationToken ct)
            => ComUsuario(quem, async usuario =>
            {
                var (envio, recusa) = await CorpoJson.LerAsync<EnvioDoProdutoV1>(pedido, TetoDoProduto, ct);
                if (recusa is not null)
                    return recusa;
                return RegrasDosProdutos.Validar(envio, novo: true) is { Length: > 0 } erro ? TabelasDoRecurso.Invalido(erro)
                    : TabelasDoRecurso.Resposta(await produtos.CriarAsync(usuario, envio!, ct), p => $"/api/produtos/{p.Id}");
            }));

        grupo.MapPut("/{id:long}", (long id, HttpRequest pedido, ClaimsPrincipal quem, IProdutosDosUsuarios produtos, CancellationToken ct)
            => ComUsuario(quem, async usuario =>
            {
                var (envio, recusa) = await CorpoJson.LerAsync<EnvioDoProdutoV1>(pedido, TetoDoProduto, ct);
                if (recusa is not null)
                    return recusa;
                return RegrasDosProdutos.Validar(envio, novo: false) is { Length: > 0 } erro
                    ? TabelasDoRecurso.Invalido(erro) : TabelasDoRecurso.Resposta(await produtos.AlterarAsync(usuario, id, envio!, ct));
            }));

        grupo.MapGet("/{id:long}/projetos", (long id, ClaimsPrincipal quem, IProdutosDosUsuarios produtos, CancellationToken ct)
            => ComEscopo(quem, async escopo => await produtos.ProjetosAsync(escopo, id, ct) is { } projetos ? Results.Ok(projetos) : NaoEncontrado()));

        grupo.MapDelete("/{id:long}", (long id, int? versao, bool? confirmar, ClaimsPrincipal quem, IProdutosDosUsuarios produtos, CancellationToken ct)
            => ComEscopo(quem, async escopo =>
            {
                if (versao is not { } lida)
                    return SemVersao();
                if (await produtos.ObterAsync(escopo.UsuarioId, id, ct) is not { ExcluidoEm: null } atual)
                    return NaoEncontrado();
                var projetos = await produtos.ProjetosAsync(escopo, id, ct) ?? [];
                if (projetos.Count > 0 && atual.Versao == lida && confirmar != true)
                    return Results.Problem($"O produto {atual.Nome} é usado por {string.Join(", ", projetos.Select(p => p.Nome))}. Excluído, esses projetos "
                        + "continuam como estão, sem as Rules dele. Para excluir, envie de novo com confirmar=true.", statusCode: StatusCodes.Status409Conflict,
                        extensions: new Dictionary<string, object?> { ["codigo"] = ProdutosV1.CodigoEmUso, ["projetos"] = projetos });
                var resultado = await produtos.ExcluirAsync(escopo.UsuarioId, id, lida, ct);
                return resultado.Valor is { } excluido ? Results.Ok(new ExclusaoDoProdutoV1(excluido, projetos)) : TabelasDoRecurso.Resposta(resultado);
            }));

        grupo.MapPost("/{id:long}/rules", (long id, HttpRequest pedido, ClaimsPrincipal quem, IProdutosDosUsuarios produtos, CancellationToken ct)
            => ComUsuario(quem, async usuario =>
            {
                var (envio, recusa) = await CorpoJson.LerAsync<EnvioDaRuleDoProdutoV1>(pedido, TetoDaRule, ct);
                if (recusa is not null)
                    return recusa;
                return RegrasDosProdutos.Validar(envio, nova: true) is { Length: > 0 } erro ? TabelasDoRecurso.Invalido(erro)
                    : TabelasDoRecurso.Resposta(await produtos.CriarRuleAsync(usuario, id, envio!, ct), r => $"/api/produtos/{id}/rules/{r.Id}");
            }));

        grupo.MapPut("/{id:long}/rules/{rule:long}", (long id, long rule, HttpRequest pedido, ClaimsPrincipal quem, IProdutosDosUsuarios produtos, CancellationToken ct)
            => ComUsuario(quem, async usuario =>
            {
                var (envio, recusa) = await CorpoJson.LerAsync<EnvioDaRuleDoProdutoV1>(pedido, TetoDaRule, ct);
                if (recusa is not null)
                    return recusa;
                return RegrasDosProdutos.Validar(envio, nova: false) is { Length: > 0 } erro
                    ? TabelasDoRecurso.Invalido(erro) : TabelasDoRecurso.Resposta(await produtos.AlterarRuleAsync(usuario, id, rule, envio!, ct));
            }));

        grupo.MapDelete("/{id:long}/rules/{rule:long}", (long id, long rule, int? versao, ClaimsPrincipal quem, IProdutosDosUsuarios produtos, CancellationToken ct)
            => ComUsuario(quem, async usuario => versao is { } lida
                ? TabelasDoRecurso.Resposta(await produtos.ExcluirRuleAsync(usuario, id, rule, lida, ct)) : SemVersao()));
    }

    private static IResult NaoEncontrado() => Results.Problem(SemProduto, statusCode: StatusCodes.Status404NotFound);

    private static IResult SemVersao() => TabelasDoRecurso.Invalido("versao: informe a versão lida.");

    private static Task<IResult> ComUsuario(ClaimsPrincipal quem, Func<int, Task<IResult>> acao)
        => Seguranca.UsuarioId(quem) is { } usuario ? acao(usuario) : Task.FromResult(Results.Forbid());

    private static Task<IResult> ComEscopo(ClaimsPrincipal quem, Func<EscopoDoDesign, Task<IResult>> acao)
        => Seguranca.EscopoDoDesign(quem) is { } escopo ? acao(escopo) : Task.FromResult(Results.Forbid());
}
