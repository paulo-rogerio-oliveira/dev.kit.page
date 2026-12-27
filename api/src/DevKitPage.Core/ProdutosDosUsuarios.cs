using System.Text;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// Um PRODUTO cadastrado por um usuário (new-sync, item 8), com as Rules dele. É só do dono: não há concessão, e o catálogo da empresa
/// é outra coisa. O nome é único entre os vigentes do usuário, sem diferença de caixa.
/// </summary>
public sealed class ProdutoDoUsuario
{
    public long Id { get; set; }
    public int UsuarioId { get; set; }
    public Usuario? Usuario { get; set; }
    public string Nome { get; set; } = string.Empty;

    /// <summary>O nome em minúsculas (<see cref="RegrasDosProdutos.NomeNormalizado"/>): a unicidade e a comparação com os projetos.</summary>
    public string NomeNormalizado { get; set; } = string.Empty;

    public string Descricao { get; set; } = string.Empty;
    public int Versao { get; set; }
    public DateTime CriadoEmUtc { get; set; }
    public DateTime AlteradoEmUtc { get; set; }

    /// <summary>A marca de exclusão: a linha fica, para a outra máquina saber que o produto saiu.</summary>
    public DateTime? ExcluidoEmUtc { get; set; }

    public List<RuleDoProduto> Rules { get; set; } = [];
}

/// <summary>Uma Rule do produto. A excluída perde o conteúdo e fica só com a marca.</summary>
public sealed class RuleDoProduto
{
    public long Id { get; set; }
    public long ProdutoId { get; set; }
    public ProdutoDoUsuario? Produto { get; set; }
    public string Chave { get; set; } = string.Empty;
    public string Descricao { get; set; } = string.Empty;
    public string Conteudo { get; set; } = string.Empty;
    public string Stack { get; set; } = string.Empty;
    public string Repositorio { get; set; } = string.Empty;
    public bool Obrigatoria { get; set; }
    public bool SomenteComWorkItem { get; set; }
    public bool InstrucaoDoAgente { get; set; }

    /// <summary>Falso na Rule que o dono guardou só no site (new-sync, item 11): ela sai das máquinas e volta quando for ativada.</summary>
    public bool Ativa { get; set; } = true;

    public int Versao { get; set; }
    public DateTime AlteradaEmUtc { get; set; }
    public DateTime? ExcluidaEmUtc { get; set; }
}

/// <summary>
/// Os produtos do usuário no banco. Toda operação leva o dono: o produto de outra pessoa é inexistente. Os envios chegam JÁ
/// validados (<see cref="RegrasDosProdutos"/>).
/// </summary>
public interface IProdutosDosUsuarios
{
    /// <summary>Os produtos do usuário, com as Rules sem o conteúdo.</summary>
    /// <param name="desde">Só os alterados depois, ou com Rule alterada depois.</param>
    /// <param name="excluidos">Traz também os produtos e as Rules excluídos, com a marca.</param>
    /// <param name="inativas">Traz a Rule inativa como inativa; sem isto ela conta como excluída, que é como a máquina a trata.</param>
    Task<IReadOnlyList<ProdutoDoUsuarioV1>> ListarAsync(int usuario, DateTimeOffset? desde, bool excluidos, CancellationToken ct, bool inativas = false);

    /// <summary>Um produto com o conteúdo das Rules, também o excluído (com a marca); nulo quando não é do usuário.</summary>
    /// <param name="inativas">Como em <see cref="ListarAsync"/>.</param>
    Task<ProdutoDoUsuarioV1?> ObterAsync(int usuario, long id, CancellationToken ct, bool inativas = false);

    Task<ResultadoVersionado<ProdutoDoUsuarioV1>> CriarAsync(int usuario, EnvioDoProdutoV1 envio, CancellationToken ct);
    Task<ResultadoVersionado<ProdutoDoUsuarioV1>> AlterarAsync(int usuario, long id, EnvioDoProdutoV1 envio, CancellationToken ct);

    /// <summary>Exclui o produto e as Rules dele. Os projetos que o citam não mudam.</summary>
    Task<ResultadoVersionado<ProdutoDoUsuarioV1>> ExcluirAsync(int usuario, long id, int versao, CancellationToken ct);

    /// <summary>Os projetos que o usuário vê e que citam o produto; nulo quando o produto não é dele.</summary>
    Task<IReadOnlyList<ProjetoComProdutoV1>?> ProjetosAsync(EscopoDoDesign escopo, long id, CancellationToken ct);

    /// <summary>Os projetos de cada produto vigente do usuário, numa leitura só; o produto sem projeto vem com a lista vazia.</summary>
    Task<IReadOnlyList<UsoDoProdutoV1>> UsosAsync(EscopoDoDesign escopo, CancellationToken ct);

    Task<ResultadoVersionado<RuleDoProdutoV1>> CriarRuleAsync(int usuario, long produto, EnvioDaRuleDoProdutoV1 envio, CancellationToken ct);
    Task<ResultadoVersionado<RuleDoProdutoV1>> AlterarRuleAsync(int usuario, long produto, long rule, EnvioDaRuleDoProdutoV1 envio, CancellationToken ct);
    Task<ResultadoVersionado<RuleDoProdutoV1>> ExcluirRuleAsync(int usuario, long produto, long rule, int versao, CancellationToken ct);
}

/// <summary>As regras puras dos produtos do usuário e das Rules deles. Sem banco.</summary>
public static class RegrasDosProdutos
{
    /// <summary>O nome para comparar: sem espaço nas pontas e em minúsculas, como o dev.kit compara o produto da Rule.</summary>
    public static string NomeNormalizado(string? nome) => (nome ?? string.Empty).Trim().ToLowerInvariant();

    /// <summary>O problema do produto, ou vazio quando ele vale.</summary>
    public static string Validar(EnvioDoProdutoV1? envio, bool novo)
    {
        if (envio is null)
            return "Envie o produto.";
        if (string.IsNullOrWhiteSpace(envio.Nome))
            return "nome: informe o nome do produto.";
        if (!RegrasDosCatalogos.ProdutoValido(envio.Nome.Trim()))
            return $"nome: {RegrasDosCatalogos.ProdutoInvalido}";
        return Primeiro(Versao(envio.Versao, novo), Texto("descricao", envio.Descricao, ProdutosV1.TamanhoMaximoDaDescricao));
    }

    /// <summary>O problema da Rule, ou vazio quando ela vale.</summary>
    public static string Validar(EnvioDaRuleDoProdutoV1? envio, bool nova)
    {
        if (envio is null)
            return "Envie a Rule.";
        if (nova && string.IsNullOrWhiteSpace(envio.Descricao) || envio.Descricao is not null && string.IsNullOrWhiteSpace(envio.Descricao))
            return "descricao: informe a descrição da Rule.";
        if (nova && string.IsNullOrWhiteSpace(envio.Conteudo) || envio.Conteudo is not null && string.IsNullOrWhiteSpace(envio.Conteudo))
            return "conteudo: informe o texto da Rule.";
        if (Encoding.UTF8.GetByteCount(envio.Conteudo ?? string.Empty) > RegrasDoCatalogoDaEmpresa.TamanhoMaximoDoConteudo)
            return $"conteudo: passa de {RegrasDoCatalogoDaEmpresa.TamanhoMaximoDoConteudo / 1024} KB, o limite de uma Rule.";
        if (RegrasDosRelatos.ContemSegredo(envio.Conteudo))
            return "conteudo: tem senha, token ou chave. Tire a credencial e envie de novo.";
        return Primeiro(Versao(envio.Versao, nova), Texto("descricao", envio.Descricao, ProdutosV1.TamanhoMaximoDaDescricaoDaRule),
            Texto("chave", envio.Chave, ProdutosV1.TamanhoMaximoDaChave), Texto("stack", envio.Stack, ProdutosV1.TamanhoMaximoDaStack),
            Texto("repositorio", envio.Repositorio, ProdutosV1.TamanhoMaximoDoRepositorio));
    }

    /// <summary>
    /// Aplica o envio à Rule, com a normalização que o dev.kit faz ao importar uma Rule (<see cref="FormatosDoCatalogo.LerPlan"/>): a
    /// chave derivada da descrição, a stack em minúsculas e o conteúdo com LF. O campo nulo preserva o gravado, e a chave só entra na criação.
    /// </summary>
    public static void Aplicar(RuleDoProduto rule, EnvioDaRuleDoProdutoV1 envio)
    {
        var lida = FormatosDoCatalogo.LerPlan(FormatosDoCatalogo.ExportarPlan(new PlanDoCatalogo(
            rule.Chave.Length > 0 ? rule.Chave : envio.Chave ?? string.Empty, envio.Descricao ?? rule.Descricao, envio.Conteudo ?? rule.Conteudo,
            envio.Repositorio ?? rule.Repositorio, envio.SomenteComWorkItem ?? rule.SomenteComWorkItem, envio.Obrigatoria ?? rule.Obrigatoria,
            envio.InstrucaoDoAgente ?? rule.InstrucaoDoAgente, envio.Stack ?? rule.Stack)));
        rule.Chave = lida.Key;
        rule.Descricao = lida.Description;
        rule.Conteudo = lida.Content;
        rule.Repositorio = lida.Repository;
        rule.Stack = lida.Stack ?? string.Empty;
        rule.Obrigatoria = lida.IsRequired;
        rule.SomenteComWorkItem = lida.OnlyWithWorkItem;
        rule.InstrucaoDoAgente = lida.IsAgentInstruction;
        rule.Ativa = envio.Ativa ?? rule.Ativa;
    }

    private static string Versao(int? versao, bool novo)
        => novo ? versao is null or 0 ? string.Empty : "versao: a criação vai sem versão."
            : versao is > 0 ? string.Empty : "versao: informe a versão lida.";

    private static string Texto(string campo, string? texto, int limite)
    {
        if (string.IsNullOrEmpty(texto))
            return string.Empty;
        if (texto.Length > limite)
            return $"{campo}: tem {texto.Length} caracteres; o limite é {limite}.";
        if (texto.Any(char.IsControl))
            return $"{campo}: é um texto de uma linha.";
        return RegrasDosRelatos.ContemSegredo(texto) ? $"{campo}: tem senha, token ou chave. Tire a credencial e envie de novo." : string.Empty;
    }

    private static string Primeiro(params ReadOnlySpan<string> erros)
    {
        foreach (var erro in erros)
        {
            if (erro.Length > 0)
                return erro;
        }
        return string.Empty;
    }
}
