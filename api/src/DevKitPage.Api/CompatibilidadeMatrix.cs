using System.Text.Json;
using System.Text.Json.Nodes;
using DevKit.Matrix;

namespace DevKitPage.Api;

/// <summary>
/// Clientes matrix-v1 continuam recebendo somente o que conhecem. Sem <see cref="VersoesDaMatrix.CabecalhoDeObrigacoes"/> (matrix-v2),
/// a resposta é a projeção v1: a primeira obrigação nos campos da célula, o registro sem os campos do v2, nenhuma revisão de aceite e
/// <c>contrato</c> 1. Sem <c>X-DevKit-Matrix-Avaliacao</c>, também sem o stream <c>evento</c>, os campos da avaliação e <c>coberturas</c>.
/// Sem <see cref="VersoesDaMatrix.CabecalhoDeDesenho"/> (matrix-desenho-v1), os eixos vão sem o cadastro (descrição, autor, papel,
/// referência visual e rótulo) e a rota do desenho não responde.
/// </summary>
internal static class CompatibilidadeMatrix
{
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);
    public static bool Avaliacao(HttpRequest request) => request.Headers["X-DevKit-Matrix-Avaliacao"] == "1";
    public static bool Obrigacoes(HttpRequest request) => request.Headers[VersoesDaMatrix.CabecalhoDeObrigacoes] == "1";
    public static bool Desenho(HttpRequest request) => request.Headers[VersoesDaMatrix.CabecalhoDeDesenho] == "1";

    public static IResult Responder(HttpRequest request, object? valor)
    {
        // O cliente sem o cabeçalho do desenho recusaria o campo que não conhece: os eixos vão só com id, nome e orientação.
        if (!Desenho(request)) valor = SemCadastro(valor);
        if (Obrigacoes(request)) return Results.Ok(valor);
        var json = JsonSerializer.SerializeToNode(ProjecaoV1(valor), Web);
        if (!Avaliacao(request)) Limpar(json);
        return Results.Json(json);
    }

    private static object? ProjecaoV1(object? valor) => valor switch
    {
        ResultadoMatrix r => r with { Revisao = Projecao(r.Revisao), Mudancas = r.Mudancas },
        RevisaoMatrix revisao => Projecao(revisao),
        IReadOnlyList<RevisaoMatrix> lista => lista.Where(r => r.Documento.Registro?.Resultado != VersoesDaMatrix.Aceito).Select(Projecao).ToArray(),
        _ => valor
    };

    private static RevisaoMatrix Projecao(RevisaoMatrix revisao) => revisao with { Documento = revisao.Documento.ParaV1()! };

    private static object? SemCadastro(object? valor) => valor switch
    {
        ResultadoMatrix r => r with { Revisao = RevisaoSemCadastro(r.Revisao) },
        RevisaoMatrix revisao => RevisaoSemCadastro(revisao),
        IReadOnlyList<RevisaoMatrix> lista => lista.Select(RevisaoSemCadastro).ToArray(),
        _ => valor
    };

    private static RevisaoMatrix RevisaoSemCadastro(RevisaoMatrix revisao) => revisao with { Documento = revisao.Documento.SemCadastro() };

    private static void Limpar(JsonNode? node)
    {
        if (node is JsonArray lista)
        {
            foreach (var item in lista.ToArray())
            {
                if (item is JsonObject o && o["tipo"]?.GetValue<string>() == "evento") lista.Remove(item);
                else Limpar(item);
            }
        }
        else if (node is JsonObject objeto)
        {
            if (objeto["registro"] is JsonObject registro)
                foreach (var campo in new[] { "evento", "sessaoAvaliada", "avaliador", "revisaoEfetiva", "revisaoDoContexto", "revisaoDaEntrega" }) registro.Remove(campo);
            if (objeto["matriz"] is JsonObject matriz) matriz.Remove("coberturas");
            objeto.Remove("evento");
            foreach (var item in objeto.ToArray()) Limpar(item.Value);
        }
    }
}
