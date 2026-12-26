using System.Security.Claims;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api;

/// <summary>
/// O estado do projeto e a máquina que o executa (new-sync, item 8), sob <c>/api/projetos/{id}</c> e com o acesso do projeto: quem o vê
/// lê, editor e dono gravam. O corpo é ESTRITO: o campo fora do contrato (sessão, log, conversa, caminho) é recusado, e não ignorado.
/// <list type="bullet">
/// <item><c>GET /estado</c>: o estado com a execução;</item>
/// <item><c>PUT /estado</c>: grava sobre a versão lida; outra versão, 409 com o <c>atual</c>;</item>
/// <item><c>PUT /execucao</c>: passa a execução à máquina; se outra ganhou, 409 com quem está com ela;</item>
/// <item><c>DELETE /execucao?versao=</c>: deixa o projeto sem máquina.</item>
/// </list>
/// </summary>
public static class EndpointsDoEstadoDosProjetos
{
    private const int TetoDoPedido = 8 * 1024;

    public static void MapearEstadoDosProjetos(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/projetos/{id:long}").WithTags("Projetos").ExigirPlanoPro(PlanosV1.RecursoProjetos)
            .ExigirTabelas(EstadoDoProjetoContratoV1.Recurso);

        grupo.MapGet("/estado", (long id, ClaimsPrincipal quem, IEstadoDosProjetos estados, CancellationToken ct)
            => ComEscopo(quem, async e => await estados.LerAsync(e, id, ct) is { } estado
                ? Results.Ok(estado) : Results.Problem("Projeto não encontrado.", statusCode: StatusCodes.Status404NotFound)));

        grupo.MapPut("/estado", (long id, HttpRequest pedido, ClaimsPrincipal quem, IEstadoDosProjetos estados, CancellationToken ct)
            => ComEscopo(quem, async e =>
            {
                var (envio, recusa) = await CorpoJson.LerAsync<EnvioDoEstadoV1>(pedido, EstadoDoProjetoContratoV1.TamanhoMaximoDoCorpo, ct, estrito: true);
                if (recusa is not null)
                    return recusa;
                return RegrasDoEstadoDoProjeto.Validar(envio) is { Length: > 0 } erro
                    ? TabelasDoRecurso.Invalido(erro) : TabelasDoRecurso.Resposta(await estados.GravarAsync(e, id, envio!, ct));
            }));

        grupo.MapPut("/execucao", (long id, HttpRequest pedido, ClaimsPrincipal quem, IEstadoDosProjetos estados, CancellationToken ct)
            => ComEscopo(quem, async e =>
            {
                var (execucao, recusa) = await CorpoJson.LerAsync<PedidoDeExecucaoV1>(pedido, TetoDoPedido, ct, estrito: true);
                if (recusa is not null)
                    return recusa;
                return RegrasDoEstadoDoProjeto.Validar(execucao) is { Length: > 0 } erro
                    ? TabelasDoRecurso.Invalido(erro) : TabelasDoRecurso.Resposta(await estados.AssumirAsync(e, id, execucao!, ct));
            }));

        grupo.MapDelete("/execucao", (long id, int? versao, ClaimsPrincipal quem, IEstadoDosProjetos estados, CancellationToken ct)
            => ComEscopo(quem, async e => versao is { } lida and >= 0
                ? TabelasDoRecurso.Resposta(await estados.LiberarAsync(e, id, lida, ct))
                : TabelasDoRecurso.Invalido("versao: informe a versão lida da execução.")));
    }

    private static Task<IResult> ComEscopo(ClaimsPrincipal quem, Func<EscopoDoDesign, Task<IResult>> acao)
        => Seguranca.EscopoDoDesign(quem) is { } escopo ? acao(escopo) : Task.FromResult(Results.Forbid());
}
