using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api;

/// <summary>
/// A documentação do produto por tópico (projeto new-direction, item 6), SÓ com login (<see cref="Seguranca.PoliticaAutenticado"/>;
/// o anônimo recebe 401), para qualquer papel e plano:
/// <list type="bullet">
/// <item><c>GET /api/docs/indice</c>: os tópicos com id, título, descrição, categoria e grupo — o que o app e o devcli guardam;</item>
/// <item><c>GET /api/docs/{topico}</c>: o markdown do tópico; o id fora do índice (ou fora do formato) é 404.</item>
/// </list>
/// A fonte é a cópia do dev.kit.docs num commit fixo, embutida na publicação (<see cref="IDocumentacao"/>); a decisão está em
/// <c>docs/documentacao-por-topico.md</c>.
/// </summary>
public static class EndpointsDaDocumentacao
{
    public static void MapearDocumentacao(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup(DocumentacaoV1.RotaDoTopico).WithTags("Documentação").RequireAuthorization(Seguranca.PoliticaAutenticado);

        grupo.MapGet("/indice", (IDocumentacao documentacao) => Results.Ok(documentacao.Indice()))
            .Produces<IndiceDaDocumentacaoV1>()
            .ProducesProblem(StatusCodes.Status401Unauthorized);

        grupo.MapGet("/{topico}", (string topico, IDocumentacao documentacao)
                => documentacao.Topico(topico) is { } conteudo
                    ? Results.Ok(conteudo)
                    : Results.Problem("Tópico da documentação não encontrado.", statusCode: StatusCodes.Status404NotFound))
            .Produces<ConteudoDaDocumentacaoV1>()
            .ProducesProblem(StatusCodes.Status401Unauthorized)
            .ProducesProblem(StatusCodes.Status404NotFound);
    }
}
