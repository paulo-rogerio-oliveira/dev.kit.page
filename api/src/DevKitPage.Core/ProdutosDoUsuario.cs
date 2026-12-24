using System.Text;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// Um PRODUTO do usuário (projeto login-sinc, item 1) e as Rules dele. É só do dono: único por (<see cref="UsuarioId"/>,
/// <see cref="Chave"/>). As Rules vão num documento — são lidas e gravadas inteiras, como o plano do projeto.
/// </summary>
public sealed class ProdutoDoUsuario
{
    public long Id { get; set; }
    public int UsuarioId { get; set; }

    /// <summary>O nome em minúsculas (<see cref="RegrasDosProdutos.Chave"/>): a unicidade não depende da caixa nem do banco.</summary>
    public string Chave { get; set; } = string.Empty;

    /// <summary>O nome na grafia do último envio.</summary>
    public string Nome { get; set; } = string.Empty;

    /// <summary>As Rules (<see cref="RuleDoProdutoV1"/>), em JSON.</summary>
    public string Rules { get; set; } = "[]";

    /// <summary>O produto removido fica como marca, sem as Rules: é o que leva a remoção às outras máquinas.</summary>
    public bool Removido { get; set; }

    /// <summary>Cada gravação soma um, e o envio com a versão velha é conflito.</summary>
    public int Versao { get; set; }

    public DateTime CriadoEmUtc { get; set; }
    public DateTime AtualizadoEmUtc { get; set; }
}

/// <summary>Como terminou o envio: o produto gravado ou, no conflito, o que está no banco com a falha.</summary>
/// <param name="Novo">Criado agora (201); falso, substituído ou removido (200).</param>
public sealed record ResultadoDoProduto(ProdutoV1? Produto, bool Novo = false, FalhaNaGestao Falha = FalhaNaGestao.Nenhuma, string Mensagem = "");

/// <summary>A sincronia dos produtos do usuário: toda operação recebe o dono e só alcança os produtos dele.</summary>
public interface IProdutosDoUsuario
{
    /// <summary>
    /// Os produtos do usuário, pelo nome. Com <paramref name="desde"/>, só os gravados depois, inclusive os removidos; sem ele,
    /// os que existem.
    /// </summary>
    Task<IReadOnlyList<ProdutoV1>> ListarAsync(int usuarioId, DateTimeOffset? desde, CancellationToken ct);

    /// <summary>Cria, substitui pela versão lida ou remove o produto; valida o envio (<see cref="RegrasDosProdutos.Validar"/>).</summary>
    Task<ResultadoDoProduto> GravarAsync(int usuarioId, EnvioDeProdutoV1? envio, CancellationToken ct);
}

/// <summary>As regras puras dos produtos do usuário, sem banco.</summary>
public static class RegrasDosProdutos
{
    /// <summary>A identidade do produto no usuário: o nome aparado, em minúsculas.</summary>
    public static string Chave(string nome) => nome.Trim().ToLowerInvariant();

    /// <summary>
    /// O erro do envio, ou vazio com as Rules prontas para gravar. O nome passa pela lista branca do Produto da Rule e cada Rule
    /// tem de ser DESTE produto: a Rule comum e a de outro produto não entram por aqui.
    /// </summary>
    public static string Validar(EnvioDeProdutoV1? envio, out IReadOnlyList<RuleDoProdutoV1> rules)
    {
        rules = [];
        if (envio is null)
            return "Envie o produto.";
        var nome = envio.Nome?.Trim() ?? string.Empty;
        if (nome.Length == 0)
            return "Informe o nome do produto.";
        if (!RegrasDosCatalogos.ProdutoValido(nome))
            return RegrasDosCatalogos.ProdutoInvalido;
        if (envio.Removido)
            return string.Empty;
        // A lista ausente não é a vazia: um cliente que a esqueça não apaga as Rules gravadas.
        if (envio.Rules is null)
            return "Envie as Rules do produto (a lista vazia é o produto sem Rules).";
        if (envio.Rules.Count > ProdutosV1.MaximoDeRules)
            return $"O produto leva até {ProdutosV1.MaximoDeRules} Rules.";

        var lidas = new List<RuleDoProdutoV1>(envio.Rules.Count);
        var chaves = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        for (var i = 0; i < envio.Rules.Count; i++)
        {
            var conteudo = envio.Rules[i]?.Conteudo ?? string.Empty;
            if (Encoding.UTF8.GetByteCount(conteudo) > RegrasDoCatalogoDaEmpresa.TamanhoMaximoDoConteudo)
                return $"rules[{i}]: o conteúdo passa de {RegrasDoCatalogoDaEmpresa.TamanhoMaximoDoConteudo / 1024} KB.";
            PlanDoCatalogo rule;
            try
            {
                rule = FormatosDoCatalogo.LerPlan(conteudo);
            }
            catch (FormatException ex)
            {
                return $"rules[{i}]: {ex.Message}";
            }

            if (rule.Produto is null || Chave(rule.Produto) != Chave(nome))
                return $"rules[{i}]: a Rule \"{rule.Description}\" não é do produto {nome}.";
            var chave = FormatosDoCatalogo.Chave(rule);
            if (!chaves.Add(chave))
                return $"rules[{i}]: a chave {chave} se repete no produto.";
            lidas.Add(new RuleDoProdutoV1(conteudo, chave, FormatosDoCatalogo.HashDoPlan(rule)));
        }

        rules = lidas;
        return string.Empty;
    }
}
