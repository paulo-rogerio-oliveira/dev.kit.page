namespace DevKitPage.Contracts.V1;

/// <summary>
/// Uma Rule do produto de um usuário, com os campos da Rule do dev.kit. A identidade na API é o <see cref="Id"/>; na máquina, a
/// <see cref="Chave"/>, que não muda. Na lista o <see cref="Conteudo"/> vem nulo; no detalhe, inteiro. A excluída fica só com a marca.
/// </summary>
/// <param name="Ativa">Falso na Rule guardada só no site (new-sync, item 11). Quem não pede as inativas a recebe como excluída, com a marca:
/// é assim que ela sai das máquinas, também no dev.kit que não conhece este campo.</param>
public sealed record RuleDoProdutoV1(
    long Id, string Chave, string Descricao, string? Conteudo, string Stack, string Repositorio, bool Obrigatoria,
    bool SomenteComWorkItem, bool InstrucaoDoAgente, int Versao, DateTimeOffset AlteradaEm, DateTimeOffset? ExcluidaEm = null,
    bool Ativa = true);

/// <summary>Um produto do usuário e as Rules dele. <see cref="ExcluidoEm"/> é a marca que diz à outra máquina que ele saiu.</summary>
public sealed record ProdutoDoUsuarioV1(
    long Id, string Nome, string Descricao, int Versao, DateTimeOffset AlteradoEm, DateTimeOffset? ExcluidoEm, IReadOnlyList<RuleDoProdutoV1> Rules);

/// <summary>A criação (sem versão) ou a alteração (com a versão lida) de um produto; na alteração, a descrição nula preserva a gravada.</summary>
public sealed record EnvioDoProdutoV1(string? Nome, string? Descricao = null, int? Versao = null);

/// <summary>
/// A criação (sem versão) ou a alteração (com a versão lida) de uma Rule do produto. Na alteração, o campo nulo preserva o gravado.
/// </summary>
/// <param name="Chave">A chave fixa da Rule no dev.kit; sem ela, a API a deriva da descrição. Só vale na criação.</param>
public sealed record EnvioDaRuleDoProdutoV1(
    string? Descricao, string? Conteudo, int? Versao = null, string? Chave = null, string? Stack = null, string? Repositorio = null,
    bool? Obrigatoria = null, bool? SomenteComWorkItem = null, bool? InstrucaoDoAgente = null, bool? Ativa = null);

/// <summary>Um projeto que o usuário vê e que cita o produto pelo nome.</summary>
public sealed record ProjetoComProdutoV1(long Id, string Slug, string Nome);

/// <summary>Um produto vigente do usuário e os projetos que ele vê e que o citam.</summary>
public sealed record UsoDoProdutoV1(long Produto, IReadOnlyList<ProjetoComProdutoV1> Projetos);

/// <summary>O produto excluído e os projetos que o citavam: eles continuam como estavam, sem as Rules dele.</summary>
public sealed record ExclusaoDoProdutoV1(ProdutoDoUsuarioV1 Produto, IReadOnlyList<ProjetoComProdutoV1> Projetos);

/// <summary>Os limites e os nomes do contrato dos produtos do usuário (<c>docs/contrato-projeto-em-outra-maquina.md</c>).</summary>
public static class ProdutosV1
{
    /// <summary>O recurso do heartbeat: esta API guarda os produtos e as Rules do usuário em <c>/api/produtos</c>.</summary>
    public const string Recurso = "produtos-do-usuario-v1";

    /// <summary>O <c>codigo</c> do 409 de excluir, sem <c>confirmar=true</c>, um produto que projetos usam (o ProblemDetails leva <c>projetos</c>).</summary>
    public const string CodigoEmUso = "produto-em-uso";

    public const int MaximoDeProdutos = 100;
    public const int MaximoDeRules = 100;
    public const int TamanhoMaximoDaDescricao = 500;
    public const int TamanhoMaximoDaDescricaoDaRule = 200;
    public const int TamanhoMaximoDaChave = 200;
    public const int TamanhoMaximoDaStack = 200;
    public const int TamanhoMaximoDoRepositorio = 300;
}
