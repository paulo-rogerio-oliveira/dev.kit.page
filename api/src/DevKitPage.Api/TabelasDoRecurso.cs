using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;

namespace DevKitPage.Api;

/// <summary>
/// As tabelas de cada recurso que entrou depois da base em produção (new-sync, item 8). A API publicada antes do script do Azure SQL
/// continua atendendo o que já existia: só a rota do recurso novo responde 503, dizendo o que falta, e o heartbeat não o anuncia.
/// </summary>
public static class TabelasDoRecurso
{
    /// <summary>O <c>codigo</c> do 503 do recurso sem as tabelas.</summary>
    public const string CodigoIndisponivel = "recurso-indisponivel";

    private static readonly Dictionary<string, string[]> Tabelas = new(StringComparer.Ordinal)
    {
        [EstadoDoProjetoContratoV1.Recurso] = ["EstadosDosProjetos", "ExecucoesDosProjetos"],
        [ProdutosV1.Recurso] = ["ProdutosDosUsuarios", "RulesDosProdutos"],
        [CiDosRepositoriosV1.Recurso] = [CiDosRepositorios.Tabela],
        [NovidadesV1.Recurso] = [Novidades.Tabela],
    };

    /// <summary>A base tem o que o recurso usa; o recurso sem tabela registrada aqui está sempre disponível.</summary>
    public static bool Disponivel(EsquemaDoBanco esquema, string recurso)
        => !Tabelas.TryGetValue(recurso, out var tabelas) || esquema.FaltasDe(tabelas).Count == 0;

    /// <summary>Responde 503 nas rotas do grupo enquanto a base não tiver as tabelas do recurso.</summary>
    public static RouteGroupBuilder ExigirTabelas(this RouteGroupBuilder grupo, string recurso)
    {
        var tabelas = Tabelas[recurso];
        return grupo.AddEndpointFilter(async (contexto, proximo) =>
        {
            var faltas = contexto.HttpContext.RequestServices.GetRequiredService<EsquemaDoBanco>().FaltasDe(tabelas);
            if (faltas.Count == 0)
                return await proximo(contexto);
            // Como no 500 da API, só quem administra o site vê o que falta no banco.
            return Results.Problem(contexto.HttpContext.User.IsInRole("admin")
                    ? $"O banco não tem {string.Join("; ", faltas)}. Aplique o que falta e reinicie a API."
                    : "Este recurso ainda não está disponível nesta API: falta atualizar o banco dela. Avise o administrador.",
                statusCode: StatusCodes.Status503ServiceUnavailable,
                extensions: new Dictionary<string, object?> { ["codigo"] = CodigoIndisponivel, ["recurso"] = recurso });
        });
    }

    /// <summary>O resultado no HTTP: 201 na criação, 200 no resto; na falha, a mensagem e, no conflito, o <c>atual</c> gravado.</summary>
    internal static IResult Resposta<T>(ResultadoVersionado<T> resultado, Func<T, string>? endereco = null) where T : class
    {
        if (resultado.Valor is { } valor)
            return resultado.Novo && endereco is not null ? Results.Created(endereco(valor), valor) : Results.Ok(valor);
        return Results.Problem(resultado.Mensagem, statusCode: resultado.Falha switch
        {
            FalhaNaGestao.NaoEncontrado => StatusCodes.Status404NotFound,
            FalhaNaGestao.Conflito => StatusCodes.Status409Conflict,
            FalhaNaGestao.Proibida => StatusCodes.Status403Forbidden,
            _ => StatusCodes.Status400BadRequest,
        }, extensions: resultado.Atual is { } atual ? new Dictionary<string, object?> { ["atual"] = atual } : null);
    }

    internal static IResult Invalido(string mensagem) => Results.Problem(mensagem, statusCode: StatusCodes.Status400BadRequest);
}
