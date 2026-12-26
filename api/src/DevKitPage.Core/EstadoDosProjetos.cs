using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// O ESTADO de um projeto compartilhado (new-sync, item 8): o que falta para continuá-lo em outra máquina. Um por projeto, inteiro em
/// JSON, com versão própria para não disputar a do plano (<see cref="ProjetoCompartilhado.Versao"/>).
/// </summary>
public sealed class EstadoDoProjeto
{
    public long ProjetoId { get; set; }
    public ProjetoCompartilhado? Projeto { get; set; }

    /// <summary>O conteúdo gravado, em JSON (<see cref="EstadoGravado"/>).</summary>
    public string Documento { get; set; } = string.Empty;

    public int Versao { get; set; }
    public int AtualizadoPorId { get; set; }
    public DateTime AtualizadoEmUtc { get; set; }
}

/// <summary>O que identifica um item do plano quando o número dele muda.</summary>
public sealed record IdentidadeDoItem(int Numero, string Titulo, int WorkItemId);

/// <summary>
/// O documento do estado: o conteúdo (<see cref="EnvioDoEstadoV1"/> sem a versão) e os itens do plano no momento da gravação. Os números
/// do conteúdo são os desse plano; <see cref="RegrasDoEstadoDoProjeto.NoPlanoAtual"/> os leva ao plano de agora.
/// </summary>
public sealed record EstadoGravado(EnvioDoEstadoV1 Conteudo, IReadOnlyList<IdentidadeDoItem> Plano);

/// <summary>
/// A máquina que abre os itens do projeto. Uma linha por projeto, separada do estado: assumir a execução não disputa a versão com
/// quem envia o andamento. Liberada, a linha fica com a máquina vazia, e a versão segue contando.
/// </summary>
public sealed class ExecucaoDoProjeto
{
    public long ProjetoId { get; set; }
    public ProjetoCompartilhado? Projeto { get; set; }
    public string MaquinaId { get; set; } = string.Empty;
    public string Apelido { get; set; } = string.Empty;
    public int Versao { get; set; }

    /// <summary>Quem assumiu; sem FK, como o autor do projeto.</summary>
    public int UsuarioId { get; set; }

    public DateTime DesdeEmUtc { get; set; }
}

/// <summary>O resultado de uma gravação com versão: o valor, ou a falha com a mensagem e, no conflito, o que está gravado agora.</summary>
public sealed record ResultadoVersionado<T>(T? Valor, FalhaNaGestao Falha = FalhaNaGestao.Nenhuma, string Mensagem = "", T? Atual = null, bool Novo = false)
    where T : class
{
    public static ResultadoVersionado<T> Falhou(FalhaNaGestao falha, string mensagem, T? atual = null) => new(null, falha, mensagem, atual);
}

/// <summary>
/// O estado e a execução dos projetos no banco, com o acesso do projeto: quem o vê lê; editor e dono gravam; para os outros o projeto
/// não existe. Os envios chegam JÁ validados (<see cref="RegrasDoEstadoDoProjeto"/>).
/// </summary>
public interface IEstadoDosProjetos
{
    /// <summary>O estado com a execução; nulo quando o projeto não existe ou não é visível.</summary>
    Task<EstadoDoProjetoV1?> LerAsync(EscopoDoDesign escopo, long projeto, CancellationToken ct);

    /// <summary>Grava sobre a versão lida, preservando o que o envio não traz.</summary>
    Task<ResultadoVersionado<EstadoDoProjetoV1>> GravarAsync(EscopoDoDesign escopo, long projeto, EnvioDoEstadoV1 envio, CancellationToken ct);

    /// <summary>
    /// Passa a execução à máquina do pedido se a versão for a gravada. O pedido repetido pela máquina que já está com ela devolve o
    /// que está gravado, para a resposta perdida não virar conflito.
    /// </summary>
    Task<ResultadoVersionado<ExecucaoDoProjetoV1>> AssumirAsync(EscopoDoDesign escopo, long projeto, PedidoDeExecucaoV1 pedido, CancellationToken ct);

    /// <summary>Deixa o projeto sem máquina, se a versão for a gravada.</summary>
    Task<ResultadoVersionado<ExecucaoDoProjetoV1>> LiberarAsync(EscopoDoDesign escopo, long projeto, int versao, CancellationToken ct);
}

/// <summary>As regras puras do estado do projeto: os campos, os tamanhos e o que não sai da máquina. Sem banco.</summary>
public static partial class RegrasDoEstadoDoProjeto
{
    /// <summary>O problema do envio, ou vazio quando ele vale (o papel, a versão e os itens do plano dependem do banco).</summary>
    public static string Validar(EnvioDoEstadoV1? envio)
    {
        if (envio is null)
            return "Envie o estado do projeto.";
        if (envio.Versao is < 0)
            return "versao: é a versão lida do estado (0 para criar).";
        if (envio.Fase is { Length: > 0 } fase && !FaseValida().IsMatch(fase))
            return $"fase: use minúsculas, dígitos e hífen, até {EstadoDoProjetoContratoV1.TamanhoMaximoDaFase} caracteres (vazia é fora do encerramento).";
        if (Texto("fase", envio.Fase, EstadoDoProjetoContratoV1.TamanhoMaximoDaFase) is { Length: > 0 } daFase)
            return daFase;
        return Primeiro(ValidarBases(envio.Bases ?? []), ValidarPrs(envio.PullRequests ?? []), ValidarItens(envio.Itens ?? []));
    }

    /// <summary>O problema do pedido de execução, ou vazio quando ele vale.</summary>
    public static string Validar(PedidoDeExecucaoV1? pedido)
    {
        if (pedido is null)
            return "Envie a máquina que assume a execução.";
        if (!RegrasDoRemoto.MaquinaIdValido(pedido.MaquinaId))
            return $"maquinaId: use letras, dígitos e hífen, até {RemotoV1.TamanhoMaximoDoId} caracteres.";
        if (pedido.Versao < 0)
            return "versao: é a versão lida da execução (0 quando ninguém a assumiu ainda).";
        return Texto("apelido", pedido.Apelido, EstadoDoProjetoContratoV1.TamanhoMaximoDoApelido, obrigatorio: true);
    }

    /// <summary>O conteúdo a gravar: o enviado por cima do gravado. O campo nulo e o item ausente ficam como estavam.</summary>
    public static EnvioDoEstadoV1 Mesclar(EnvioDoEstadoV1? gravado, EnvioDoEstadoV1 envio)
    {
        var itens = (gravado?.Itens ?? []).ToDictionary(i => i.Numero);
        foreach (var item in envio.Itens ?? [])
        {
            var anterior = itens.GetValueOrDefault(item.Numero);
            itens[item.Numero] = new EstadoDoItemV1(item.Numero, item.Branch?.Trim() ?? anterior?.Branch,
                item.Commits?.Select(c => new CommitsDoItemV1(c.Repositorio.Trim(), Sha(c.ShaEnviado), Sha(c.ShaIntegrado))).ToArray() ?? anterior?.Commits,
                item.Nota ?? anterior?.Nota, item.Resumo?.Trim() ?? anterior?.Resumo, item.TrabalhoNaoEnviado ?? anterior?.TrabalhoNaoEnviado);
        }

        return new EnvioDoEstadoV1(null,
            envio.Bases?.Select(b => new BaseDoRepositorioV1(b.Repositorio.Trim(), b.Branch.Trim(), Sha(b.Sha)!)).ToArray() ?? gravado?.Bases,
            envio.Priorizado ?? gravado?.Priorizado, envio.Fase ?? gravado?.Fase,
            envio.PullRequests?.Select(p => p with { Repositorio = p.Repositorio.Trim(), Url = p.Url.Trim(), Destino = p.Destino?.Trim(), Sha = Sha(p.Sha) }).ToArray()
                ?? gravado?.PullRequests,
            itens.Values.OrderBy(i => i.Numero).ToArray());
    }

    /// <summary>
    /// O conteúdo gravado com os números do plano de agora. O andamento acompanha o item que mudou de número (pelo work item e, sem ele,
    /// pelo título) e é descartado quando o item não está mais no plano: o número reaproveitado não herda a nota nem os commits de outro.
    /// </summary>
    public static EnvioDoEstadoV1 NoPlanoAtual(EstadoGravado gravado, IReadOnlyList<IdentidadeDoItem> plano)
    {
        var itens = new Dictionary<int, EstadoDoItemV1>();
        foreach (var item in gravado.Conteudo.Itens ?? [])
        {
            if (gravado.Plano.FirstOrDefault(i => i.Numero == item.Numero) is { } era && NumeroAtual(era, gravado.Plano, plano) is { } numero)
                itens.TryAdd(numero, item with { Numero = numero });
        }
        return gravado.Conteudo with { Itens = itens.Values.OrderBy(i => i.Numero).ToArray() };
    }

    private static int? NumeroAtual(IdentidadeDoItem era, IReadOnlyList<IdentidadeDoItem> antes, IReadOnlyList<IdentidadeDoItem> agora)
    {
        return (era.WorkItemId > 0 ? Correspondente(i => i.WorkItemId == era.WorkItemId) : null)
            ?? Correspondente(i => string.Equals(i.Titulo.Trim(), era.Titulo.Trim(), StringComparison.OrdinalIgnoreCase) && !TemOutroWorkItem(i));

        // Work item diferente é outro item, mesmo com o título igual. O que o item ainda não tinha pode ter sido criado depois.
        bool TemOutroWorkItem(IdentidadeDoItem i) => i.WorkItemId > 0 && i.WorkItemId != era.WorkItemId
            && (era.WorkItemId > 0 || antes.Any(a => a.WorkItemId == i.WorkItemId));

        // Repetido no plano, o work item ou o título só identifica enquanto os números dele forem os mesmos.
        int? Correspondente(Func<IdentidadeDoItem, bool> igual)
        {
            var eram = antes.Where(igual).Select(i => i.Numero).Order().ToArray();
            var sao = agora.Where(igual).Select(i => i.Numero).Order().ToArray();
            return eram.Length == 1 && sao.Length == 1 ? sao[0] : eram.SequenceEqual(sao) ? era.Numero : null;
        }
    }

    /// <summary>
    /// O texto tem um caminho de disco: a unidade do Windows (também na forma do Git Bash, <c>/c/</c>), a pasta de rede, o <c>file:</c> ou
    /// uma raiz do Linux e do macOS.
    /// </summary>
    public static bool TemCaminhoDeDisco(string? texto) => !string.IsNullOrEmpty(texto) && CaminhoDeDisco().IsMatch(texto);

    private static string ValidarBases(IReadOnlyList<BaseDoRepositorioV1> bases)
    {
        if (bases.Count > ProjetosV1.MaximoDeRepositorios)
            return $"bases: até {ProjetosV1.MaximoDeRepositorios} repositórios.";
        foreach (var (b, i) in bases.Select((b, i) => (b, i)))
        {
            var campo = $"bases[{i}]";
            if (b is null)
                return $"{campo}: informe o repositório, o branch e o SHA.";
            if (Primeiro(Repositorio($"{campo}.repositorio", b.Repositorio), Branch($"{campo}.branch", b.Branch, obrigatorio: true),
                    ShaCompleto($"{campo}.sha", b.Sha, obrigatorio: true)) is { Length: > 0 } erro)
                return erro;
        }
        return Repetido(bases.Select(b => b.Repositorio)) ? "bases: cada repositório aparece uma vez." : string.Empty;
    }

    private static string ValidarPrs(IReadOnlyList<PullRequestDoProjetoV1> prs)
    {
        if (prs.Count > EstadoDoProjetoContratoV1.MaximoDePullRequests)
            return $"pullRequests: até {EstadoDoProjetoContratoV1.MaximoDePullRequests}.";
        foreach (var (p, i) in prs.Select((p, i) => (p, i)))
        {
            var campo = $"pullRequests[{i}]";
            if (p is null || p.Numero <= 0)
                return $"{campo}.numero: informe o número da PR.";
            if (!EstadoDoProjetoContratoV1.SituacoesDaPr.Contains(p.Situacao))
                return $"{campo}.situacao: é uma de {string.Join(", ", EstadoDoProjetoContratoV1.SituacoesDaPr)}.";
            if (Primeiro(Repositorio($"{campo}.repositorio", p.Repositorio), Url($"{campo}.url", p.Url),
                    Branch($"{campo}.destino", p.Destino, obrigatorio: false), ShaCompleto($"{campo}.sha", p.Sha, obrigatorio: false)) is { Length: > 0 } erro)
                return erro;
        }
        return Repetido(prs.Select(p => $"{p.Repositorio.Trim()}#{p.Numero}")) ? "pullRequests: cada PR aparece uma vez." : string.Empty;
    }

    private static string ValidarItens(IReadOnlyList<EstadoDoItemV1> itens)
    {
        if (itens.Count > ProjetosV1.MaximoDeItens)
            return $"itens: até {ProjetosV1.MaximoDeItens}.";
        if (itens.Any(i => i is null || i.Numero <= 0))
            return "itens: informe o número de cada item.";
        if (itens.Select(i => i.Numero).Distinct().Count() != itens.Count)
            return "itens: cada item aparece uma vez.";
        foreach (var item in itens)
        {
            var campo = $"item {item.Numero}, ";
            if (item.Nota is < 0 or > EstadoDoProjetoContratoV1.NotaMaxima)
                return $"{campo}nota: vai de 0 a {EstadoDoProjetoContratoV1.NotaMaxima}.";
            if (Primeiro(Branch($"{campo}branch", item.Branch, obrigatorio: false),
                    Texto($"{campo}resumo", item.Resumo, EstadoDoProjetoContratoV1.TamanhoMaximoDoResumo, variasLinhas: true)) is { Length: > 0 } erro)
                return erro;
            var commits = item.Commits ?? [];
            if (commits.Count > ProjetosV1.MaximoDeRepositorios)
                return $"{campo}commits: até {ProjetosV1.MaximoDeRepositorios} repositórios.";
            foreach (var c in commits)
            {
                if (Primeiro(Repositorio($"{campo}commits.repositorio", c?.Repositorio), ShaCompleto($"{campo}commits.shaEnviado", c?.ShaEnviado, obrigatorio: false),
                        ShaCompleto($"{campo}commits.shaIntegrado", c?.ShaIntegrado, obrigatorio: false)) is { Length: > 0 } doCommit)
                    return doCommit;
            }
            if (Repetido(commits.Select(c => c.Repositorio)))
                return $"{campo}commits: cada repositório aparece uma vez.";
        }
        return string.Empty;
    }

    /// <summary>O problema de um texto: vazio, longo, com caminho de disco, id de sessão ou credencial. O texto não volta na mensagem.</summary>
    private static string Texto(string campo, string? texto, int limite, bool obrigatorio = false, bool variasLinhas = false)
    {
        if (string.IsNullOrWhiteSpace(texto))
            return obrigatorio ? $"{campo}: é obrigatório." : string.Empty;
        if (texto.Length > limite)
            return $"{campo}: tem {texto.Length} caracteres; o limite é {limite}.";
        if (texto.Any(c => char.IsControl(c) && !(variasLinhas && c is '\r' or '\n' or '\t')))
            return $"{campo}: tem caractere de controle.";
        if (TemCaminhoDeDisco(texto))
            return $"{campo}: tem caminho de disco, que não vale em outra máquina. Tire-o e envie de novo.";
        if (IdDeSessao().IsMatch(texto))
            return $"{campo}: tem id de sessão, que não sai da máquina. Tire-o e envie de novo.";
        return RegrasDoContexto.ContemSegredo(texto) ? $"{campo}: tem senha, token ou chave. Tire a credencial e envie de novo." : string.Empty;
    }

    private static string Repositorio(string campo, string? repositorio)
    {
        if (Texto(campo, repositorio, EstadoDoProjetoContratoV1.TamanhoMaximoDoRepositorio, obrigatorio: true) is { Length: > 0 } erro)
            return erro;
        // O usuário sozinho é comum na URL do Azure DevOps (org@dev.azure.com); com senha é credencial.
        return Uri.TryCreate(repositorio!.Trim(), UriKind.Absolute, out var url) && url.UserInfo.Contains(':', StringComparison.Ordinal)
            ? $"{campo}: tem senha na URL. Tire a credencial e envie de novo." : string.Empty;
    }

    private static string Branch(string campo, string? branch, bool obrigatorio)
    {
        if (Texto(campo, branch, ProjetosV1.TamanhoMaximoDoBranch, obrigatorio) is { Length: > 0 } erro)
            return erro;
        return branch is not null && (branch.Trim().Contains(' ', StringComparison.Ordinal) || branch.Contains("..", StringComparison.Ordinal))
            ? $"{campo}: não é um nome de branch válido." : string.Empty;
    }

    private static string Url(string campo, string? url)
    {
        if (Texto(campo, url, EstadoDoProjetoContratoV1.TamanhoMaximoDaUrl, obrigatorio: true) is { Length: > 0 } erro)
            return erro;
        return Uri.TryCreate(url!.Trim(), UriKind.Absolute, out var endereco) && endereco.Scheme == Uri.UriSchemeHttps
            && endereco.UserInfo.Length == 0 && endereco.Query.Length == 0 && endereco.Fragment.Length == 0
            ? string.Empty : $"{campo}: é um endereço https, sem usuário, consulta nem fragmento.";
    }

    private static string ShaCompleto(string campo, string? sha, bool obrigatorio)
        => string.IsNullOrEmpty(sha) ? obrigatorio ? $"{campo}: é obrigatório." : string.Empty
            : ShaValido().IsMatch(sha) ? string.Empty : $"{campo}: é o SHA completo do commit (40 ou 64 caracteres hexadecimais).";

    private static string? Sha(string? sha) => string.IsNullOrEmpty(sha) ? null : sha.ToLowerInvariant();

    private static bool Repetido(IEnumerable<string> valores)
        => valores.GroupBy(v => v.Trim(), StringComparer.OrdinalIgnoreCase).Any(g => g.Count() > 1);

    private static string Primeiro(params ReadOnlySpan<string> erros)
    {
        foreach (var erro in erros)
        {
            if (erro.Length > 0)
                return erro;
        }
        return string.Empty;
    }

    [GeneratedRegex(@"^[a-z0-9][a-z0-9-]{0,39}\z", RegexOptions.CultureInvariant)]
    private static partial Regex FaseValida();

    [GeneratedRegex(@"^(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})\z", RegexOptions.CultureInvariant)]
    private static partial Regex ShaValido();

    /// <summary>A letra antes dos dois-pontos não pode continuar uma palavra: <c>https://</c> não é unidade de disco. A pasta de uma letra só é unidade no começo do caminho.</summary>
    [GeneratedRegex(@"(?<![A-Za-z0-9])[A-Za-z]:[\\/]|\\\\[^\\\s]+\\|(?<![\w.~/-])/(?:cygdrive/)?[A-Za-z]/|\bfile:/|(?<![\w.~:/-])~[\\/]|%(?:USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|HOMEPATH)%|\$(?:HOME|\{HOME\}|env:)|(?<![\w.~:/-])/(?:home|Users|root|tmp|var|etc|opt|mnt|usr|srv|private|Volumes)/",
        RegexOptions.CultureInvariant)]
    private static partial Regex CaminhoDeDisco();

    /// <summary>O GUID, com ou sem hífens: é a forma do id de sessão do dev.kit. O SHA tem 40 ou 64 e não casa.</summary>
    [GeneratedRegex(@"(?<![0-9a-fA-F-])(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})(?![0-9a-fA-F-])", RegexOptions.CultureInvariant)]
    private static partial Regex IdDeSessao();
}
