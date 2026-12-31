using System.Text.Json;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// As regras dos comandos de CRIAÇÃO pelo site (remote-control-v3, item 4): o formulário que vai no <c>texto</c> de
/// <see cref="ConversaV1.ComandoProjeto"/> e <see cref="ConversaV1.ComandoDesign"/> é conferido ANTES da fila — o JSON, os campos
/// e os tetos —, para o dev.kit receber só o que pode executar. A decisão final é do dev.kit: ele confere os repositórios contra
/// os que conhece e aplica as regras do <c>devcli</c>, recusando com o motivo. Sem banco.
/// </summary>
public static class RegrasDaCriacaoRemota
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>O problema do formulário do comando de criação <paramref name="tipo"/>, ou vazio quando ele vale.</summary>
    public static string Validar(string tipo, string texto)
    {
        if (texto.Length == 0)
            return "Envie o formulário da criação no texto (JSON).";
        try
        {
            return tipo switch
            {
                ConversaV1.ComandoProjeto when DisparoDeProjetoRemoto.Ler(texto) is not null => string.Empty,
                // (controle-v4, item 2) Com "acao", o texto é uma ação no projeto que já existe; sem ela, a criação de sempre.
                ConversaV1.ComandoProjeto when EhAcao(texto) => RegrasDosArtefatos.ValidarAcao(JsonSerializer.Deserialize<AcaoNoProjetoRemotoV1>(texto, Json)),
                ConversaV1.ComandoProjeto => Validar(JsonSerializer.Deserialize<NovoProjetoRemotoV1>(texto, Json)),
                ConversaV1.ComandoDesign => Validar(JsonSerializer.Deserialize<NovoDesignRemotoV1>(texto, Json)),
                _ => string.Empty,
            };
        }
        catch (JsonException)
        {
            return "O formulário da criação não é um JSON válido.";
        }
        catch (ArgumentException ex) { return ex.Message; }
    }

    /// <summary>O problema do novo projeto, ou vazio quando ele vale.</summary>
    public static string Validar(NovoProjetoRemotoV1? projeto)
    {
        if (projeto is null)
            return "Envie o novo projeto.";
        if (Invalido(projeto.Nome))
            return $"Informe o nome do projeto (até {RemotoV1.TamanhoMaximoDoNome} caracteres).";
        var repositorios = projeto.Repositorios ?? [];
        // (repo-e-matriz, item 3) O repositório novo conta como um do projeto: só ele basta, e o teto vale para a soma.
        var novos = projeto.RepositoriosNovos ?? [];
        if (repositorios.Count + novos.Count == 0)
            return "Escolha ao menos um repositório do catálogo da máquina.";
        if (repositorios.Count + novos.Count > CriacaoRemotaV1.MaximoDeRepositorios)
            return $"O projeto leva até {CriacaoRemotaV1.MaximoDeRepositorios} repositórios.";
        if (repositorios.Any(Invalido))
            return $"Cada repositório é um nome do catálogo (até {RemotoV1.TamanhoMaximoDoNome} caracteres).";
        if (RegrasDoRepositorioNovo.Validar(novos) is { Length: > 0 } novo)
            return novo;
        if ((projeto.Definicao?.Length ?? 0) > CriacaoRemotaV1.TamanhoMaximoDaDefinicao)
            return $"A definição tem até {CriacaoRemotaV1.TamanhoMaximoDaDefinicao} caracteres.";
        var nivel = RegrasDoRemoto.Normalizar(projeto.Nivel);
        if (nivel.Length > 0 && !CriacaoRemotaV1.Niveis.Contains(nivel))
            return $"O nível é um de: {string.Join(", ", CriacaoRemotaV1.Niveis)}.";
        // (funcionamento-workflow, item 3) A mesma forma dos agentes do catálogo da máquina, de onde o site tira a escolha; o "$"
        // daquela regra aceita uma quebra de linha no fim, que aqui não passa.
        if (projeto.Modelo is { } modelo && (!RegrasDoCatalogo.AgenteValido(modelo) || modelo.EndsWith('\n')))
            return $"O modelo do projeto é cli ou cli:modelo (ex.: claude:opus), até {RemotoV1.TamanhoMaximoDoNome} caracteres.";
        // (new-direction, item 10) Os produtos passam pela lista branca do Produto da Rule (Rule 27).
        return EscolhasDosProjetos.ValidarProdutos(projeto.Produtos, CriacaoRemotaV1.MaximoDeProdutos);
    }

    /// <summary>O problema do novo projeto de design, ou vazio quando ele vale.</summary>
    public static string Validar(NovoDesignRemotoV1? design)
    {
        if (design is null)
            return "Envie o novo projeto de design.";
        return Invalido(design.Repositorio)
            ? $"Escolha o repositório do catálogo da máquina (até {RemotoV1.TamanhoMaximoDoNome} caracteres)."
            : string.Empty;
    }

    /// <summary>O texto do comando projeto é uma AÇÃO (tem a propriedade <c>acao</c>), e não o formulário de criação.</summary>
    public static bool EhAcao(string texto)
    {
        using var documento = JsonDocument.Parse(texto);
        return documento.RootElement.ValueKind == JsonValueKind.Object
            && documento.RootElement.EnumerateObject().Any(p => string.Equals(p.Name, "acao", StringComparison.OrdinalIgnoreCase));
    }

    private static bool Invalido(string? texto) => string.IsNullOrWhiteSpace(texto) || texto.Length > RemotoV1.TamanhoMaximoDoNome;
}

/// <summary>
/// (repo-e-matriz, item 3) As regras do GitHub para o repositório NOVO do Novo projeto pelo site — as mesmas do dev.kit
/// (<c>PedidoDeRepositorioNovo.Erro</c>), conferidas aqui ANTES da fila para o formulário fora da regra voltar ao diálogo com o
/// motivo, sem ir à máquina. O dev.kit confere de novo (e o gh, o nome que já existe e a permissão no dono). Sem banco.
/// </summary>
public static class RegrasDoRepositorioNovo
{
    private static readonly System.Text.RegularExpressions.Regex Dono =
        new(@"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$", System.Text.RegularExpressions.RegexOptions.CultureInvariant);
    private static readonly System.Text.RegularExpressions.Regex Nome =
        new(@"^[A-Za-z0-9._-]{1,100}$", System.Text.RegularExpressions.RegexOptions.CultureInvariant);

    /// <summary>O usuário ou a organização do GitHub: letras, dígitos e hífen, até 39, sem começar por hífen.</summary>
    public static bool DonoValido(string? dono) => dono is not null && Dono.IsMatch(dono);

    /// <summary>O nome do repositório: letras, dígitos, ponto, hífen e sublinhado, até 100, sem <c>.</c>, <c>..</c> nem <c>.git</c> no fim.</summary>
    public static bool NomeValido(string? nome)
        => nome is not null && Nome.IsMatch(nome) && nome is not "." and not ".." && !nome.EndsWith(".git", StringComparison.OrdinalIgnoreCase);

    /// <summary>O problema da lista de repositórios novos, ou vazio quando ela vale (a lista vazia vale).</summary>
    public static string Validar(IReadOnlyList<RepositorioNovoRemotoV1?> novos)
    {
        var vistos = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var (novo, i) in novos.Select((n, i) => (n, i)))
        {
            if (novo is null)
                return $"repositoriosNovos[{i}]: informe o dono e o nome.";
            if (!DonoValido(novo.Dono))
                return $"repositoriosNovos[{i}]: o dono é um usuário ou organização do GitHub (letras, números e hífen, até 39).";
            if (!NomeValido(novo.Nome))
                return $"repositoriosNovos[{i}]: o nome do repositório usa letras, números, ponto, hífen e sublinhado (até 100, sem .git).";
            if ((novo.Descricao?.Trim().Length ?? 0) > CriacaoRemotaV1.TamanhoMaximoDaDescricaoDoRepositorio)
                return $"repositoriosNovos[{i}]: a descrição tem até {CriacaoRemotaV1.TamanhoMaximoDaDescricaoDoRepositorio} caracteres.";
            if (!vistos.Add($"{novo.Dono}/{novo.Nome}"))
                return $"repositoriosNovos[{i}]: {novo.Dono}/{novo.Nome} está repetido.";
        }
        return string.Empty;
    }
}
