using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

public sealed record ResultadoDoContexto(ContextoV1? Valor, FalhaNaGestao Falha = FalhaNaGestao.Nenhuma,
    string Mensagem = "", ContextoV1? Atual = null);

/// <summary>Contrato de contexto com os mesmos dados e permissões das convenções atuais.</summary>
public interface IContextoDaEmpresa
{
    Task<ContextoCompostoV1> ComporAsync(EscopoDaEmpresa escopo, string? equipe, CancellationToken ct);
    Task<VisaoDoContextoV1> VisaoAsync(EscopoDaEmpresa escopo, CancellationToken ct);
    Task<ResultadoDoContexto> GravarAsync(EscopoDaEmpresa escopo, GravacaoDeContextoV1 gravacao, CancellationToken ct);
    Task<ResultadoDoContexto> ExcluirAsync(EscopoDaEmpresa escopo, long id, int? versaoEsperada, CancellationToken ct);
    Task<ResultadoDoContexto> PromoverAsync(EscopoDaEmpresa escopo, long id, int? versaoEsperada, CancellationToken ct);
}

public static partial class RegrasDoContexto
{
    // A US556 também barrava chaves aleatórias sem um prefixo conhecido. Mantém os reconhecedores atuais
    // de credenciais e acrescenta essa contribuição, sem classificar hashes hexadecimais como segredo.
    public static bool ContemSegredo(string? valor)
        => RegrasDosRelatos.ContemSegredo(valor) || (!string.IsNullOrWhiteSpace(valor)
            && Candidatas().Matches(valor).Any(m => AltaEntropia(m.Value)));

    private static bool AltaEntropia(string trecho)
        => trecho.Any(char.IsUpper) && trecho.Any(char.IsLower) && trecho.Any(char.IsDigit)
            && trecho.GroupBy(c => c).Select(g => (double)g.Count() / trecho.Length).Sum(p => -p * Math.Log2(p)) >= 4.0;

    [GeneratedRegex("[A-Za-z0-9+_=]{32,}", RegexOptions.CultureInvariant)]
    private static partial Regex Candidatas();

    public static string Nivel(string? nivel)
    {
        var valor = (nivel ?? "").Trim().ToLowerInvariant();
        return valor == "equipe" ? NiveisDeConvencao.Time : valor;
    }

    public static string Origem(string? origem)
        => string.IsNullOrWhiteSpace(origem) ? OrigensDeConvencao.Usuario : origem.Trim().ToLowerInvariant();

    public static string Validar(GravacaoDeContextoV1? pedido)
    {
        if (pedido is null) return "Informe o contexto.";
        if (pedido.VersaoEsperada is <= 0) return "A versão esperada começa em 1.";
        if (string.IsNullOrWhiteSpace(pedido.Valor)) return "Informe o texto do contexto (para excluir, use a exclusão).";
        if (Origem(pedido.Origem) is not (OrigensDeConvencao.Usuario or OrigensDeConvencao.Agente))
            return "A origem é usuario (instrução) ou agente (sugestão).";
        return Origem(pedido.Origem) == OrigensDeConvencao.Agente
            ? RegrasDoConhecimentoDaEmpresa.ValidarSugestao(new(Nivel(pedido.Nivel), pedido.Chave, pedido.Valor, pedido.Equipe))
            : RegrasDoConhecimentoDaEmpresa.ValidarConvencao(new(Nivel(pedido.Nivel), pedido.Chave, pedido.Valor, pedido.Equipe));
    }
}
