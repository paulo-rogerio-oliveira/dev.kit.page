using System.Reflection;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Infrastructure;

/// <summary>
/// A documentação por tópico EMBUTIDA na publicação (projeto new-direction, item 6): a cópia do dev.kit.docs num commit fixo
/// (<c>api/documentacao</c>, atualizada por <c>api/scripts/documentacao/atualizar-topicos.mjs</c>) vai como recurso do assembly.
/// É lida e conferida UMA vez, na primeira consulta: o índice quebrado, o tópico sem arquivo ou o arquivo fora do índice não
/// servem nada pela metade — a exceção diz o quê. O caminho de cada tópico sai SEMPRE do índice, nunca do que o cliente envia.
/// </summary>
public sealed class DocumentacaoEmbutida : IDocumentacao
{
    /// <summary>O prefixo dos recursos embutidos (o <c>LogicalName</c> do csproj).</summary>
    public const string Prefixo = "documentacao/";

    private readonly Lazy<Carregada> _carregada;

    public DocumentacaoEmbutida() : this(Ler(typeof(DocumentacaoEmbutida).Assembly))
    {
    }

    /// <summary>Com os arquivos já lidos (relativos a <c>api/documentacao</c>, com barra normal): o que os testes usam.</summary>
    public DocumentacaoEmbutida(IReadOnlyDictionary<string, string> arquivos)
        => _carregada = new Lazy<Carregada>(() => Carregar(arquivos));

    public IndiceDaDocumentacaoV1 Indice() => _carregada.Value.Indice;

    public ConteudoDaDocumentacaoV1? Topico(string? id)
    {
        if (!RegrasDaDocumentacao.IdValido(id))
            return null;
        var carregada = _carregada.Value;
        return carregada.Conteudos.TryGetValue(id!, out var conteudo) ? conteudo : null;
    }

    private sealed record Carregada(IndiceDaDocumentacaoV1 Indice, IReadOnlyDictionary<string, ConteudoDaDocumentacaoV1> Conteudos);

    private static Carregada Carregar(IReadOnlyDictionary<string, string> arquivos)
    {
        string Arquivo(string relativo) => arquivos.TryGetValue(relativo, out var texto)
            ? texto
            : throw new InvalidDataException($"A documentação embutida não tem {relativo}.");

        var fonte = RegrasDaDocumentacao.LerFonte(Arquivo("fonte.json"));
        var indice = RegrasDaDocumentacao.LerIndice(Arquivo("topicos/indice.json"));
        var conteudos = new Dictionary<string, ConteudoDaDocumentacaoV1>(StringComparer.Ordinal);
        var topicos = new List<TopicoDaDocumentacaoV1>(indice.Topicos.Count);
        foreach (var t in indice.Topicos)
        {
            var topico = RegrasDaDocumentacao.ParaContrato(t);
            topicos.Add(topico);
            conteudos[t.Id] = new ConteudoDaDocumentacaoV1(topico, Arquivo("topicos/" + t.Caminho), fonte.Commit, fonte.Data);
        }

        // O markdown fora do índice é um tópico que ninguém acha: a cópia está incompleta ou velha.
        var doIndice = indice.Topicos.Select(t => "topicos/" + t.Caminho).ToHashSet(StringComparer.Ordinal);
        var orfaos = arquivos.Keys.Where(k => k.EndsWith(".md", StringComparison.Ordinal) && !doIndice.Contains(k)).ToArray();
        if (orfaos.Length > 0)
            throw new InvalidDataException("Markdown da documentação fora do índice: " + string.Join(", ", orfaos));

        return new Carregada(new IndiceDaDocumentacaoV1(indice.Versao, fonte.Commit, fonte.Data, topicos), conteudos);
    }

    /// <summary>Os recursos embutidos, com a barra normal (o <c>RecursiveDir</c> do Windows vem com contrabarra) e quebra LF.</summary>
    private static Dictionary<string, string> Ler(Assembly assembly)
    {
        var arquivos = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var nome in assembly.GetManifestResourceNames())
        {
            var relativo = nome.Replace('\\', '/');
            if (!relativo.StartsWith(Prefixo, StringComparison.Ordinal))
                continue;
            using var fluxo = assembly.GetManifestResourceStream(nome)!;
            using var leitor = new StreamReader(fluxo, System.Text.Encoding.UTF8);
            arquivos[relativo[Prefixo.Length..]] = leitor.ReadToEnd().Replace("\r\n", "\n", StringComparison.Ordinal);
        }
        return arquivos;
    }
}
