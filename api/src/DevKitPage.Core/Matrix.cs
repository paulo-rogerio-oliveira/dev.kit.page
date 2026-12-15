using DevKit.Matrix;

namespace DevKitPage.Core;

/// <summary>Journal aditivo. ProjetoId fixa o ACL; sem projeto somente o dono da demanda/aplicação.</summary>
public sealed class RevisaoMatrixNoBanco
{
    public long Id { get; set; }
    public string Espaco { get; set; } = "";
    public string Aplicacao { get; set; } = "";
    public string Tipo { get; set; } = "";
    public string DocumentoId { get; set; } = "";
    public int Versao { get; set; }
    public int DonoId { get; set; }
    public long? ProjetoId { get; set; }
    public int AutorId { get; set; }
    public DateTime EmUtc { get; set; }
    public string Documento { get; set; } = "";
}
public sealed record RespostaMatrix<T>(int Status, T? Valor = default, string Erro = "");
public interface IMatrizes
{
    /// <summary>Os documentos normativos (mapa, matriz, registro, vínculo, evento); o desenho fica de fora (<see cref="ListarDesenhosAsync"/>).</summary>
    Task<RespostaMatrix<CabecalhoMatrix[]>> ListarAsync(EscopoDoDesign escopo, CancellationToken ct);
    Task<RespostaMatrix<RevisaoMatrix[]>> HistoricoAsync(EscopoDoDesign escopo, string aplicacao, string tipo, string id, CancellationToken ct);
    /// <param name="autor">O login do token: é em nome dele que o aceite (matrix-v2) fica registrado, independentemente do que o corpo diga.</param>
    /// <param name="conheceCadastro">
    /// O cliente manda o cabeçalho do desenho (matrix-desenho-v1). Sem ele, o eixo que voltou sem cadastro recebe o da revisão anterior
    /// (<see cref="CadastroDosEixosMatrix.PreservarCadastro"/>): o cliente antigo não apaga o que não conhece.
    /// </param>
    Task<RespostaMatrix<ResultadoMatrix>> EditarAsync(EscopoDoDesign escopo, EdicaoMatrix edicao, bool aplicar, CancellationToken ct, string? autor = null,
        bool conheceCadastro = true);
    /// <summary>
    /// (projeto visual · item 9) O gesto composto do desenho (<see cref="VersoesDaMatrix.RecursoGesto"/>): o mapa, quando o gesto o traz, e a
    /// matriz gravados NUMA operação, cada um com a sua versão esperada — as duas revisões entram juntas ou nenhuma entra. As validações são
    /// as de <see cref="EditarAsync"/> para cada documento, e a matriz é conferida contra o mapa do gesto, a revisão que nasce dele.
    /// </summary>
    Task<RespostaMatrix<ResultadoCompostoMatrix>> EditarJuntasAsync(EscopoDoDesign escopo, EdicaoCompostaMatrix gesto, bool aplicar, CancellationToken ct, string? autor = null);
    /// <summary>matrix-desenho-v1: os cabeçalhos (tipo <c>desenho</c>) dos desenhos das matrizes visíveis, para a sincronização do host.</summary>
    Task<RespostaMatrix<CabecalhoMatrix[]>> ListarDesenhosAsync(EscopoDoDesign escopo, CancellationToken ct);
    /// <summary>O histórico do desenho da matriz, pelo ACL dela; vazio quando a matriz existe e ainda não tem desenho.</summary>
    Task<RespostaMatrix<RevisaoDoDesenhoMatrix[]>> HistoricoDoDesenhoAsync(EscopoDoDesign escopo, string aplicacao, string matriz, CancellationToken ct);
    /// <summary>Grava (ou simula) uma revisão do desenho com versão esperada própria; exige editor ou dono da matriz.</summary>
    Task<RespostaMatrix<ResultadoDoDesenhoMatrix>> EditarDesenhoAsync(EscopoDoDesign escopo, EdicaoDoDesenhoMatrix edicao, bool aplicar, CancellationToken ct);
}
