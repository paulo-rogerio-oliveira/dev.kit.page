using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// O CI de um repositório num espaço (projeto funcionamento-workflow, item 3): a última LEITURA e o AJUSTE da equipe. Uma linha
/// por (<see cref="Espaco"/>, <see cref="Chave"/>). As duas partes têm colunas próprias e cada gravação só toca nas suas: a
/// leitura que chega durante um ajuste não o apaga, e o contrário também não.
/// </summary>
public sealed class CiDoRepositorio
{
    public long Id { get; set; }

    /// <summary><c>empresa:N</c>, ou <c>usuario:N</c> sem empresa (<see cref="RegrasDeCompartilhamento.EspacoDe"/>): o isolamento.</summary>
    public string Espaco { get; set; } = string.Empty;

    /// <summary>A empresa do cadastro; nula no de quem não tem empresa.</summary>
    public int? EmpresaId { get; set; }

    public Empresa? Empresa { get; set; }

    /// <summary>A URL normalizada (<see cref="DesignV1.ChaveDoRepositorio"/>). A URL como veio não é guardada: ela pode levar usuário.</summary>
    public string Chave { get; set; } = string.Empty;

    /// <summary>A leitura (JSON de <see cref="ConteudoDaLeituraDoCi"/>); nula em quem só tem ajuste.</summary>
    public string? Leitura { get; set; }

    /// <summary>Quando o dev.kit leu: é por ela que a leitura atrasada perde.</summary>
    public DateTime? LidaEmUtc { get; set; }

    public DateTime? LeituraRecebidaEmUtc { get; set; }
    public int? LeituraAutorId { get; set; }
    public Usuario? LeituraAutor { get; set; }

    /// <summary>O ajuste (JSON de <see cref="ConteudoDoAjusteDoCi"/>); nulo em quem nunca foi ajustado.</summary>
    public string? Ajuste { get; set; }

    /// <summary>Sobe a cada ajuste, também no que volta ao automático; 0 é sem ajuste.</summary>
    public int AjusteVersao { get; set; }

    public int? AjusteAutorId { get; set; }
    public Usuario? AjusteAutor { get; set; }
    public DateTime? AjustadoEmUtc { get; set; }
}

/// <summary>O que da leitura vai em JSON na linha; a hora e o autor têm coluna.</summary>
public sealed record ConteudoDaLeituraDoCi(string Origem, IReadOnlyList<string> Workflows, string? RegressaoCompleta, IReadOnlyList<MudancaDoCiV1> Mudancas);

/// <summary>O que do ajuste vai em JSON na linha; a versão, a hora e o autor têm coluna.</summary>
public sealed record ConteudoDoAjusteDoCi(string Modo, IReadOnlyList<string> Workflows, string? RegressaoCompleta);

/// <summary>Como terminou um ajuste: gravado, ou o conflito com o que está gravado agora.</summary>
public sealed record ResultadoDoAjusteDoCi(bool Gravado, CiDoRepositorioV1 Atual);

/// <summary>
/// O cadastro do CI dos repositórios. Toda operação recebe o <see cref="EscopoDoDesign"/>, que existe também sem empresa, e só
/// alcança o espaço dele. Os envios chegam JÁ validados (<see cref="RegrasDoCi"/>).
/// </summary>
public interface ICiDosRepositorios
{
    /// <summary>O CI dos repositórios do espaço, pela URL normalizada; com <paramref name="repositorio"/>, só o dele.</summary>
    Task<IReadOnlyList<CiDoRepositorioV1>> ListarAsync(EscopoDoDesign escopo, string? repositorio, CancellationToken ct);

    /// <summary>Substitui a leitura do repositório, a não ser que a gravada seja mais nova.</summary>
    Task<LeituraDoCiRecebidaV1> GravarLeituraAsync(EscopoDoDesign escopo, EnvioDaLeituraDoCiV1 leitura, CancellationToken ct);

    /// <summary>
    /// Grava o ajuste quando a versão esperada é a gravada; senão, conflito. O reenvio do MESMO ajuste pelo mesmo autor (a
    /// resposta que se perdeu) devolve o que já está gravado, sem subir a versão.
    /// </summary>
    Task<ResultadoDoAjusteDoCi> GravarAjusteAsync(EscopoDoDesign escopo, EnvioDoAjusteDoCiV1 ajuste, CancellationToken ct);
}

/// <summary>As regras puras do CI dos repositórios: a forma dos envios, o que é sensível e qual CI vale. Sem banco.</summary>
public static partial class RegrasDoCi
{
    // O host tem ponto: "github.com/acme/app" vale; "c:/projetos/app", "/home/ana/app" e "projetos/app" são pasta.
    [GeneratedRegex(@"\A[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::[0-9]{1,5})?(?:/[\p{L}\p{N} ._~%+-]+)+\z", RegexOptions.CultureInvariant)]
    private static partial Regex ChaveRemota();

    [GeneratedRegex(@"\A\s*(?:[A-Za-z][A-Za-z0-9+.-]*://)?(?<usuario>[^/@]+)@", RegexOptions.CultureInvariant)]
    private static partial Regex UsuarioDaUrl();

    /// <summary>O problema da leitura, ou vazio quando ela vale.</summary>
    public static string Validar(EnvioDaLeituraDoCiV1? leitura)
    {
        if (leitura is null)
            return "Envie a leitura do CI.";
        if (ValidarRepositorio(leitura.Repositorio) is { Length: > 0 } repositorio)
            return repositorio;
        if (!CiDosRepositoriosV1.OrigensDaLeitura.Contains(leitura.Origem ?? string.Empty))
            return $"A origem da leitura é uma de: {string.Join(", ", CiDosRepositoriosV1.OrigensDaLeitura)}. O ajuste tem rota própria, e a leitura que falhou não é enviada.";
        if (leitura.LidaEm == default)
            return "Informe quando o CI foi lido (lidaEm).";
        return ValidarCi(leitura.Origem!, leitura.Workflows, leitura.RegressaoCompleta, leitura.Mudancas);
    }

    /// <summary>O problema do ajuste, ou vazio quando ele vale.</summary>
    public static string Validar(EnvioDoAjusteDoCiV1? ajuste)
    {
        if (ajuste is null)
            return "Envie o ajuste do CI.";
        if (ValidarRepositorio(ajuste.Repositorio) is { Length: > 0 } repositorio)
            return repositorio;
        if (!CiDosRepositoriosV1.Modos.Contains(ajuste.Modo ?? string.Empty))
            return $"O modo do ajuste é um de: {string.Join(", ", CiDosRepositoriosV1.Modos)}.";
        if (ajuste.VersaoEsperada is < 0)
            return "A versão esperada do ajuste não é negativa.";
        var workflows = ajuste.Workflows ?? [];
        if (ajuste.Modo == CiDosRepositoriosV1.ModoWorkflows && workflows.Count == 0)
            return "Informe ao menos um workflow no ajuste, ou use o modo sem-ci.";
        if (ajuste.Modo != CiDosRepositoriosV1.ModoWorkflows && (workflows.Count > 0 || ajuste.RegressaoCompleta is not null))
            return $"O modo {ajuste.Modo} não leva workflows nem o job da regressão completa.";
        return ValidarNomes(workflows, ajuste.RegressaoCompleta);
    }

    /// <summary>
    /// O problema do CI usado no projeto, ou vazio: uma entrada por repositório, e só dos repositórios do projeto. Nulo é o
    /// cliente antigo (preserva o gravado) e a lista vazia remove; os dois valem. Aqui o dado sensível também é recusa da forma.
    /// </summary>
    public static string ValidarNoProjeto(IReadOnlyList<CiNoProjetoV1>? cis, IReadOnlyList<string>? repositorios)
    {
        if (cis is null)
            return string.Empty;
        if (cis.Count > ProjetosV1.MaximoDeRepositorios)
            return $"O projeto leva o CI de até {ProjetosV1.MaximoDeRepositorios} repositórios.";
        var doProjeto = Chaves(repositorios);
        var vistos = new HashSet<string>(StringComparer.Ordinal);
        foreach (var (ci, i) in cis.Select((c, i) => (c, i)))
        {
            if (ci is null)
                return $"ciDosRepositorios[{i}]: informe o repositório e a origem.";
            var problema = ValidarRepositorio(ci.Repositorio);
            if (problema.Length == 0 && !doProjeto.Contains(DesignV1.ChaveDoRepositorio(ci.Repositorio)))
                problema = "o repositório não é do projeto.";
            if (problema.Length == 0 && !vistos.Add(DesignV1.ChaveDoRepositorio(ci.Repositorio)))
                problema = "o repositório se repete.";
            if (problema.Length == 0 && !CiDosRepositoriosV1.Origens.Contains(ci.Origem ?? string.Empty))
                problema = $"a origem é uma de: {string.Join(", ", CiDosRepositoriosV1.Origens)}.";
            if (problema.Length == 0 && ci.LidaEm is null or { Ticks: 0 }
                && ci.Origem is not (CiDosRepositoriosV1.SemLeitura or CiDosRepositoriosV1.Ajuste))
                problema = "informe quando o CI foi lido (lidaEm).";
            if (problema.Length == 0)
                problema = ValidarCi(ci.Origem!, ci.Workflows, ci.RegressaoCompleta, ci.Mudancas);
            if (problema.Length == 0 && Sensiveis(ci.Workflows, ci.RegressaoCompleta, ci.Mudancas) is { Count: > 0 } sensiveis)
                problema = $"{sensiveis[0].Campo} tem dado que não pode ser gravado ({sensiveis[0].Tipo}).";
            if (problema.Length > 0)
                return $"ciDosRepositorios[{i}]: {problema}";
        }
        return string.Empty;
    }

    /// <summary>
    /// O CI do projeto que fica gravado: o enviado; sem ele (o cliente antigo), o anterior, só dos repositórios que o projeto
    /// ainda tem — o de um repositório retirado não pode reprovar o envio de quem nem conhece o campo.
    /// </summary>
    public static IReadOnlyList<CiNoProjetoV1>? Preservar(EnvioDeProjetoV1 envio, ProjetoV1? anterior)
    {
        if (envio.CiDosRepositorios is not null || anterior?.CiDosRepositorios is not { } gravado)
            return envio.CiDosRepositorios;
        var doProjeto = Chaves(envio.Repositorios);
        return gravado.Where(c => doProjeto.Contains(DesignV1.ChaveDoRepositorio(c.Repositorio))).ToArray();
    }

    /// <summary>Os campos da leitura com dado sensível; vazio quando ela pode ser gravada.</summary>
    public static IReadOnlyList<CampoSensivelV1> CamposSensiveis(EnvioDaLeituraDoCiV1 leitura)
        => Sensiveis(leitura.Workflows, leitura.RegressaoCompleta, leitura.Mudancas);

    /// <summary>Os campos do ajuste com dado sensível; vazio quando ele pode ser gravado.</summary>
    public static IReadOnlyList<CampoSensivelV1> CamposSensiveis(EnvioDoAjusteDoCiV1 ajuste)
        => Sensiveis(ajuste.Workflows, ajuste.RegressaoCompleta, null);

    /// <summary>A leitura como a linha a guarda: os nomes sem espaço nas pontas e sem repetição.</summary>
    public static ConteudoDaLeituraDoCi Conteudo(EnvioDaLeituraDoCiV1 leitura)
        => new(leitura.Origem, Nomes(leitura.Workflows), leitura.RegressaoCompleta?.Trim(),
            (leitura.Mudancas ?? []).Select(m => new MudancaDoCiV1(m.Tipo, m.Workflow.Trim(), m.Anterior?.Trim())).ToArray());

    /// <summary>O ajuste como a linha o guarda.</summary>
    public static ConteudoDoAjusteDoCi Conteudo(EnvioDoAjusteDoCiV1 ajuste)
        => new(ajuste.Modo, Nomes(ajuste.Workflows), ajuste.RegressaoCompleta?.Trim());

    /// <summary>
    /// O CI que VALE, nesta ordem: o arquivo do repositório, o ajuste da equipe, o automático e o sem CI. Sem leitura e sem
    /// ajuste, a origem é <see cref="CiDosRepositoriosV1.SemLeitura"/>, e nunca "sem CI".
    /// </summary>
    public static CiDoRepositorioV1 Compor(string chave, LeituraDoCiV1? leitura, AjusteDoCiV1? ajuste)
    {
        if (ajuste is not null && ajuste.Modo != CiDosRepositoriosV1.ModoAutomatico && leitura?.Origem != CiDosRepositoriosV1.Arquivo)
            return new(chave, CiDosRepositoriosV1.Ajuste, ajuste.Workflows, ajuste.RegressaoCompleta, leitura, ajuste);
        return leitura is null
            ? new(chave, CiDosRepositoriosV1.SemLeitura, [], null, null, ajuste)
            : new(chave, leitura.Origem, leitura.Workflows, leitura.RegressaoCompleta, leitura, ajuste);
    }

    /// <summary>O problema da URL: um repositório remoto, sem senha nem token nela. A pasta da máquina do dev não sai dela.</summary>
    private static string ValidarRepositorio(string? repositorio)
    {
        var url = repositorio?.Trim() ?? string.Empty;
        if (url.Length is 0 or > DesignV1.TamanhoMaximoDoRepositorio)
            return $"Informe a URL do repositório (até {DesignV1.TamanhoMaximoDoRepositorio} caracteres).";
        var usuario = UsuarioDaUrl().Match(url).Groups["usuario"].Value;
        if (usuario.Contains(':', StringComparison.Ordinal) || RegrasDosRelatos.ContemSegredo(usuario) || RegrasDosRelatos.ContemSegredo(url))
            return "A URL do repositório não leva senha nem token.";
        return ChaveRemota().IsMatch(DesignV1.ChaveDoRepositorio(url))
            ? string.Empty
            : "O repositório é uma URL remota, como https://github.com/org/repo; caminho de pasta não é aceito.";
    }

    private static string ValidarCi(string origem, IReadOnlyList<string>? workflows, string? regressaoCompleta, IReadOnlyList<MudancaDoCiV1>? mudancas)
    {
        var nomes = workflows ?? [];
        if (origem == CiDosRepositoriosV1.Automatico && nomes.Count == 0)
            return "O CI automático tem ao menos um workflow; sem nenhum, a origem é sem-ci.";
        if (origem is CiDosRepositoriosV1.SemCi or CiDosRepositoriosV1.SemLeitura && nomes.Count > 0)
            return $"A origem {origem} não leva workflows.";
        if (ValidarNomes(nomes, regressaoCompleta) is { Length: > 0 } problema)
            return problema;
        var lista = mudancas ?? [];
        if (lista.Count > CiDosRepositoriosV1.MaximoDeMudancas)
            return $"O CI leva até {CiDosRepositoriosV1.MaximoDeMudancas} mudanças.";
        foreach (var (mudanca, i) in lista.Select((m, i) => (m, i)))
        {
            if (mudanca is null || !CiDosRepositoriosV1.TiposDeMudanca.Contains(mudanca.Tipo ?? string.Empty))
                return $"mudancas[{i}]: o tipo é um de: {string.Join(", ", CiDosRepositoriosV1.TiposDeMudanca)}.";
            if (!NomeValido(mudanca.Workflow))
                return $"mudancas[{i}].workflow: {NomeInvalido}";
            if ((mudanca.Tipo == CiDosRepositoriosV1.MudancaRenomeado) != (mudanca.Anterior is not null))
                return $"mudancas[{i}]: o nome anterior vai no renomeado, e só nele.";
            if (mudanca.Anterior is not null && !NomeValido(mudanca.Anterior))
                return $"mudancas[{i}].anterior: {NomeInvalido}";
        }
        return string.Empty;
    }

    private static string ValidarNomes(IReadOnlyList<string> workflows, string? regressaoCompleta)
    {
        if (workflows.Count > CiDosRepositoriosV1.MaximoDeWorkflows)
            return $"O CI leva até {CiDosRepositoriosV1.MaximoDeWorkflows} workflows.";
        foreach (var (nome, i) in workflows.Select((w, i) => (w, i)))
        {
            if (!NomeValido(nome))
                return $"workflows[{i}]: {NomeInvalido}";
        }
        if (regressaoCompleta is null)
            return string.Empty;
        if (workflows.Count == 0)
            return "O job da regressão completa precisa de um workflow.";
        return NomeValido(regressaoCompleta) ? string.Empty : $"regressaoCompleta: {NomeInvalido}";
    }

    private static string NomeInvalido { get; } = $"informe só o nome, numa linha de até {CiDosRepositoriosV1.TamanhoMaximoDoNome} caracteres e sem caminho de disco.";

    /// <summary>Um nome numa linha só: o conteúdo de um workflow ou de um log tem quebra de linha e não passa.</summary>
    private static bool NomeValido(string? nome)
        => !string.IsNullOrWhiteSpace(nome) && nome.Length <= CiDosRepositoriosV1.TamanhoMaximoDoNome
           && !nome.Any(c => char.IsControl(c) || c is '\u2028' or '\u2029') && !RegrasDoRemoto.CaminhoLocal(nome);

    private static IReadOnlyList<CampoSensivelV1> Sensiveis(IReadOnlyList<string>? workflows, string? regressaoCompleta, IReadOnlyList<MudancaDoCiV1>? mudancas)
        => RegrasDoRemoto.Sensiveis((workflows ?? []).Select((w, i) => ($"workflows[{i}]", (string?)w))
            .Append(("regressaoCompleta", regressaoCompleta))
            .Concat((mudancas ?? []).SelectMany((m, i) => new (string, string?)[] { ($"mudancas[{i}].workflow", m.Workflow), ($"mudancas[{i}].anterior", m.Anterior) })));

    private static string[] Nomes(IReadOnlyList<string>? nomes) => (nomes ?? []).Select(n => n.Trim()).Distinct(StringComparer.Ordinal).ToArray();

    private static HashSet<string> Chaves(IReadOnlyList<string>? repositorios)
        => (repositorios ?? []).Select(DesignV1.ChaveDoRepositorio).ToHashSet(StringComparer.Ordinal);
}
