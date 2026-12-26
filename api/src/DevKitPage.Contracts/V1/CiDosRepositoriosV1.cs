using System.Text.Json.Serialization;

namespace DevKitPage.Contracts.V1;

/// <summary>
/// O CI de cada repositório (projeto funcionamento-workflow, item 3): o que o dev.kit LEU no GitHub, o AJUSTE da equipe, que é
/// exceção, e o CI que vale entre os dois. O cadastro é da empresa do token; para quem não tem empresa, do próprio usuário.
/// A API não consulta o GitHub: guarda o que o dev.kit manda. Contrato em <c>docs/ci-dos-repositorios.md</c>.
/// <para>
/// Os corpos são FECHADOS (<see cref="JsonUnmappedMemberHandling.Disallow"/>) e com teto: só nomes de workflow e de job, datas e
/// valores de lista. Conteúdo de workflow, log, caminho de disco e segredo não têm campo onde entrar, e o campo a mais é 400.
/// </para>
/// </summary>
public static class CiDosRepositoriosV1
{
    /// <summary>O sinal do heartbeat: a API tem as rotas <c>/api/repositorios/ci</c>. Fora do plano Pro, como o catálogo de repositórios.</summary>
    public const string Recurso = "ci-dos-repositorios-v1";

    /// <summary>O sinal do heartbeat: <c>/api/projetos</c> aceita e devolve <see cref="EnvioDeProjetoV1.CiDosRepositorios"/>.</summary>
    public const string RecursoNoProjeto = "ci-do-projeto-v1";

    /// <summary>O arquivo <c>.devkit/ci-final.json</c> do repositório: prevalece sobre tudo.</summary>
    public const string Arquivo = "arquivo";

    /// <summary>O ajuste da equipe. Quem o calcula é a API; na leitura do repositório ele não é uma origem.</summary>
    public const string Ajuste = "ajuste";

    /// <summary>O CI descoberto nos workflows do GitHub.</summary>
    public const string Automatico = "automatico";

    /// <summary>O repositório foi lido e não tem CI a cobrar.</summary>
    public const string SemCi = "sem-ci";

    /// <summary>Ninguém conseguiu ler ainda: não é o mesmo que <see cref="SemCi"/>.</summary>
    public const string SemLeitura = "sem-leitura";

    /// <summary>As origens de uma LEITURA do repositório. A leitura que falhou não é enviada: ela apagaria a última boa.</summary>
    public static IReadOnlyList<string> OrigensDaLeitura { get; } = [Arquivo, Automatico, SemCi];

    /// <summary>As origens do CI que vale, na resposta e no projeto.</summary>
    public static IReadOnlyList<string> Origens { get; } = [Arquivo, Ajuste, Automatico, SemCi, SemLeitura];

    /// <summary>O ajuste escolhe os workflows cobrados.</summary>
    public const string ModoWorkflows = "workflows";

    /// <summary>O ajuste diz que o repositório não tem CI a cobrar.</summary>
    public const string ModoSemCi = "sem-ci";

    /// <summary>O ajuste foi desfeito: volta a valer o automático, e a versão continua subindo.</summary>
    public const string ModoAutomatico = "automatico";

    public static IReadOnlyList<string> Modos { get; } = [ModoWorkflows, ModoSemCi, ModoAutomatico];

    public const string MudancaNovo = "novo";
    public const string MudancaRemovido = "removido";
    public const string MudancaRenomeado = "renomeado";

    /// <summary>O que pode ter mudado num workflow desde a leitura anterior.</summary>
    public static IReadOnlyList<string> TiposDeMudanca { get; } = [MudancaNovo, MudancaRemovido, MudancaRenomeado];

    /// <summary>O maior nome de workflow ou de job, em caracteres.</summary>
    public const int TamanhoMaximoDoNome = 200;

    public const int MaximoDeWorkflows = 30;
    public const int MaximoDeMudancas = 60;

    /// <summary>O maior corpo da leitura ou do ajuste, em bytes; acima disto, 413.</summary>
    public const int TamanhoMaximoDoCorpo = 128 * 1024;
}

/// <summary>Um workflow que mudou desde a leitura anterior.</summary>
/// <param name="Tipo">Um de <see cref="CiDosRepositoriosV1.TiposDeMudanca"/>.</param>
/// <param name="Workflow">O nome do workflow; no renomeado, o nome novo.</param>
/// <param name="Anterior">O nome antigo, só no renomeado.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record MudancaDoCiV1(string Tipo, string Workflow, string? Anterior = null);

/// <summary>A leitura que o dev.kit fez de um repositório (<c>PUT /api/repositorios/ci/leitura</c>).</summary>
/// <param name="Repositorio">A URL do repositório, em qualquer forma (https, ssh, com ou sem <c>.git</c>).</param>
/// <param name="Origem">Uma de <see cref="CiDosRepositoriosV1.OrigensDaLeitura"/>.</param>
/// <param name="Workflows">Os nomes dos workflows cobrados; vazio só em <c>sem-ci</c> e no arquivo que não lista nenhum.</param>
/// <param name="LidaEm">Quando o dev.kit leu: a leitura mais velha que a gravada é descartada.</param>
/// <param name="RegressaoCompleta">O job que vale como a suíte inteira, quando há.</param>
/// <param name="Mudancas">O que mudou desde a leitura anterior.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record EnvioDaLeituraDoCiV1(
    string Repositorio, string Origem, IReadOnlyList<string>? Workflows, DateTimeOffset LidaEm, string? RegressaoCompleta = null,
    IReadOnlyList<MudancaDoCiV1>? Mudancas = null);

/// <summary>O ajuste da equipe (<c>PUT /api/repositorios/ci/ajuste</c>).</summary>
/// <param name="Modo">Um de <see cref="CiDosRepositoriosV1.Modos"/>; <c>automatico</c> desfaz o ajuste.</param>
/// <param name="VersaoEsperada">A versão do ajuste que quem ajusta leu; ausente ou 0 é o primeiro ajuste. Outra é 409.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record EnvioDoAjusteDoCiV1(
    string Repositorio, string Modo, IReadOnlyList<string>? Workflows = null, string? RegressaoCompleta = null, int? VersaoEsperada = null);

/// <summary>A última leitura gravada, com quem a enviou.</summary>
public sealed record LeituraDoCiV1(
    string Origem, IReadOnlyList<string> Workflows, string? RegressaoCompleta, DateTimeOffset LidaEm, IReadOnlyList<MudancaDoCiV1> Mudancas,
    string Autor, DateTimeOffset RecebidaEm);

/// <summary>O último ajuste, com a versão que o próximo tem de informar e quem o fez.</summary>
public sealed record AjusteDoCiV1(
    string Modo, IReadOnlyList<string> Workflows, string? RegressaoCompleta, int Versao, string Autor, DateTimeOffset AjustadoEm);

/// <summary>
/// O CI de um repositório: o que VALE (<paramref name="Origem"/>, <paramref name="Workflows"/> e
/// <paramref name="RegressaoCompleta"/>), calculado pela ordem arquivo, ajuste, automático e sem CI, e as duas fontes dele.
/// </summary>
/// <param name="Repositorio">A URL normalizada (<see cref="DesignV1.ChaveDoRepositorio"/>), como <c>github.com/acme/portal</c>.</param>
/// <param name="Origem">Uma de <see cref="CiDosRepositoriosV1.Origens"/>; <c>ajuste</c> sem workflow é o "sem CI" escolhido pela equipe.</param>
public sealed record CiDoRepositorioV1(
    string Repositorio, string Origem, IReadOnlyList<string> Workflows, string? RegressaoCompleta, LeituraDoCiV1? Leitura, AjusteDoCiV1? Ajuste);

/// <summary>A resposta da leitura. <see cref="Aplicada"/> falso é a leitura mais velha que a gravada: aceita, mas descartada.</summary>
public sealed record LeituraDoCiRecebidaV1(bool Aplicada, CiDoRepositorioV1 Ci);

/// <summary>
/// O CI USADO num projeto, por repositório: o retrato que explica com que CI o projeto encerra e o que mudou no caminho.
/// </summary>
/// <param name="Repositorio">Um dos repositórios do projeto.</param>
/// <param name="Origem">Uma de <see cref="CiDosRepositoriosV1.Origens"/>.</param>
/// <param name="LidaEm">A hora da leitura; ausente só em <c>sem-leitura</c> e no ajuste de um repositório ainda não lido.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CiNoProjetoV1(
    string Repositorio, string Origem, IReadOnlyList<string>? Workflows = null, DateTimeOffset? LidaEm = null, string? RegressaoCompleta = null,
    IReadOnlyList<MudancaDoCiV1>? Mudancas = null);
