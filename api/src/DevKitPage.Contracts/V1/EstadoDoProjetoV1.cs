namespace DevKitPage.Contracts.V1;

/// <summary>A base congelada do projeto num repositório: o branch de onde ele saiu e o commit em que ficou.</summary>
public sealed record BaseDoRepositorioV1(string Repositorio, string Branch, string Sha);

/// <summary>Uma Pull Request do projeto: a situação é uma de <see cref="EstadoDoProjetoContratoV1.SituacoesDaPr"/>.</summary>
public sealed record PullRequestDoProjetoV1(string Repositorio, int Numero, string Url, string Situacao, string? Destino = null, string? Sha = null);

/// <summary>Os commits de um item num repositório: o enviado ao branch do item e o integrado ao branch do projeto.</summary>
public sealed record CommitsDoItemV1(string Repositorio, string? ShaEnviado = null, string? ShaIntegrado = null);

/// <summary>
/// O andamento de um item do plano, pelo número dele. Só o que vale em outra máquina: sem caminho de disco, id de sessão, log,
/// conversa nem credencial. No envio, o campo nulo preserva o gravado. Replanejado o projeto, o andamento acompanha o item que mudou de
/// número e sai com o que deixou o plano.
/// </summary>
/// <param name="Nota">A última nota do avaliador, de 0 a 100.</param>
/// <param name="TrabalhoNaoEnviado">A máquina tem commit ou alteração do item que não está no servidor.</param>
public sealed record EstadoDoItemV1(
    int Numero, string? Branch = null, IReadOnlyList<CommitsDoItemV1>? Commits = null, int? Nota = null, string? Resumo = null,
    bool? TrabalhoNaoEnviado = null);

/// <summary>
/// O envio do estado (<c>PUT /api/projetos/{id}/estado</c>). O campo nulo e o item ausente preservam o gravado; a lista enviada
/// substitui a gravada (vazia remove). A versão é a do estado, e não a do plano: zero ou nula cria.
/// </summary>
/// <param name="Priorizado">O projeto tem a vaga garantida na máquina que o executa.</param>
/// <param name="Fase">A fase do encerramento, no nome do dev.kit (minúsculas, dígitos e hífen); vazia é fora do encerramento.</param>
public sealed record EnvioDoEstadoV1(
    int? Versao, IReadOnlyList<BaseDoRepositorioV1>? Bases = null, bool? Priorizado = null, string? Fase = null,
    IReadOnlyList<PullRequestDoProjetoV1>? PullRequests = null, IReadOnlyList<EstadoDoItemV1>? Itens = null);

/// <summary>
/// Qual máquina abre os itens do projeto. Uma por vez: a troca exige a versão lida. <see cref="MaquinaId"/> vazio é ninguém.
/// </summary>
/// <param name="MaquinaId">O id anônimo da máquina (o do heartbeat), nunca o hostname.</param>
/// <param name="Usuario">O nome de quem assumiu por essa máquina.</param>
public sealed record ExecucaoDoProjetoV1(string MaquinaId, string Apelido, int Versao, DateTimeOffset? DesdeEm = null, string Usuario = "");

/// <summary>O pedido da execução para uma máquina (<c>PUT /api/projetos/{id}/execucao</c>); <paramref name="Versao"/> é a lida (0 sem nenhuma).</summary>
public sealed record PedidoDeExecucaoV1(string MaquinaId, string Apelido, int Versao);

/// <summary>O estado do projeto como a API o guarda. Sem estado gravado, a versão é 0 e as listas vêm vazias.</summary>
public sealed record EstadoDoProjetoV1(
    long ProjetoId, int Versao, IReadOnlyList<BaseDoRepositorioV1> Bases, bool Priorizado, string Fase,
    IReadOnlyList<PullRequestDoProjetoV1> PullRequests, IReadOnlyList<EstadoDoItemV1> Itens, ExecucaoDoProjetoV1 Execucao,
    DateTimeOffset? AtualizadoEm = null);

/// <summary>Os limites e os nomes do contrato do estado do projeto (<c>docs/contrato-projeto-em-outra-maquina.md</c>).</summary>
public static class EstadoDoProjetoContratoV1
{
    /// <summary>
    /// O recurso do heartbeat: esta API guarda o estado e a execução do projeto, e aceita a descrição do item de até
    /// <see cref="ProjetosV1.TamanhoMaximoDaDescricaoDoItem"/> caracteres.
    /// </summary>
    public const string Recurso = "estado-do-projeto-v1";

    public const int TamanhoMaximoDoCorpo = 1024 * 1024;
    public const int TamanhoMaximoDoRepositorio = 300;
    public const int TamanhoMaximoDaUrl = 500;
    public const int TamanhoMaximoDaFase = 40;
    public const int TamanhoMaximoDoResumo = 1000;
    public const int TamanhoMaximoDoApelido = 80;
    public const int MaximoDePullRequests = 50;
    public const int NotaMaxima = 100;

    public const string PrCriada = "criada";
    public const string PrEmConflito = "conflito";
    public const string PrAjustando = "ajustando";
    public const string PrMesclada = "mesclada";
    public const string PrFechada = "fechada";

    /// <summary>As situações de uma PR do projeto; fechada é a que terminou sem merge.</summary>
    public static IReadOnlyList<string> SituacoesDaPr { get; } = [PrCriada, PrEmConflito, PrAjustando, PrMesclada, PrFechada];
}
