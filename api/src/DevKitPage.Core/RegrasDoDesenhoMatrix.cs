using DevKit.Matrix;

namespace DevKitPage.Core;

/// <summary>
/// O documento de desenho (matrix-desenho-v1), com as mesmas regras no host (git.kit) e na API: pertence a uma matriz da aplicação,
/// cada cartão é um componente da revisão atual dela (uma vez só) e a posição é finita. O desenho não toca a definição: prontidão,
/// cobertura, resultados e recortes não mudam com ele.
/// </summary>
public static class RegrasDoDesenhoMatrix
{
    /// <summary>O stream do desenho na API: o mesmo journal da matriz, com tipo próprio, fora da listagem e da rota genérica.</summary>
    public const string Tipo = "desenho";
    public const double LimiteDaPosicao = 1_000_000;
    public const int MaximoDeCartoes = 2000;

    public static void Validar(DesenhoMatrix d)
    {
        ArgumentNullException.ThrowIfNull(d);
        RegrasMatrix.Exigir(RegrasMatrix.Identificador(d.Aplicacao) && RegrasMatrix.Identificador(d.Matriz), "Desenho: informe aplicação e matriz estáveis.");
        RegrasMatrix.Exigir(d.Cartoes is not null && d.Cartoes.All(c => c is not null), "Desenho: informe os cartões (lista vazia quando não houver).");
        RegrasMatrix.Exigir(d.Cartoes!.Length <= MaximoDeCartoes, $"Desenho: até {MaximoDeCartoes} cartões.");
        RegrasMatrix.Exigir(d.Cartoes.All(c => RegrasMatrix.Identificador(c.Componente))
            && d.Cartoes.Select(c => c.Componente).Distinct(StringComparer.Ordinal).Count() == d.Cartoes.Length,
            "Desenho: um cartão por componente, pelo id estável.");
        RegrasMatrix.Exigir(d.Cartoes.All(c => double.IsFinite(c.X) && double.IsFinite(c.Y)
            && Math.Abs(c.X) <= LimiteDaPosicao && Math.Abs(c.Y) <= LimiteDaPosicao), "Desenho: posição finita do cartão (até 1.000.000 em cada eixo).");
    }

    /// <summary>O desenho contra a revisão atual da matriz: a matriz existe na aplicação e cada cartão é um componente dela.</summary>
    public static void ValidarContra(DesenhoMatrix d, DocumentoMatrix? matriz)
    {
        Validar(d);
        RegrasMatrix.Exigir(matriz?.Matriz is not null && matriz.Aplicacao == d.Aplicacao && matriz.Id == d.Matriz,
            "Desenho: a matriz não existe nesta aplicação.");
        var fora = d.Cartoes.Where(c => !matriz!.Matriz!.Componentes.Any(e => e.Id == c.Componente)).Select(c => c.Componente).ToArray();
        RegrasMatrix.Exigir(fora.Length == 0, $"Desenho: {string.Join(", ", fora)} não é componente da revisão atual da matriz; releia a matriz.");
    }
}
