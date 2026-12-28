using System.Text.Json;
using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// A documentação do produto por tópico (projeto new-direction, item 6): o índice e o conteúdo, lidos da cópia do dev.kit.docs
/// que a publicação embute (num commit fixo). Só leitura; a rota é que exige o login.
/// </summary>
public interface IDocumentacao
{
    /// <summary>O índice, na ordem do dev.kit.docs.</summary>
    IndiceDaDocumentacaoV1 Indice();

    /// <summary>O conteúdo do tópico; nulo quando o id não está no índice (a rota responde 404).</summary>
    ConteudoDaDocumentacaoV1? Topico(string? id);
}

/// <summary>O índice do dev.kit.docs como está no arquivo (contrato versão 1, <c>docs/topicos/indice.schema.json</c>).</summary>
public sealed record IndiceDoDevKitDocs(int Versao, IReadOnlyList<TopicoDoDevKitDocs> Topicos);

/// <summary>Uma entrada do índice do dev.kit.docs; o <see cref="Caminho"/> é relativo a <c>docs/topicos</c>.</summary>
public sealed record TopicoDoDevKitDocs(string Id, string Titulo, string Descricao, string Categoria, string Caminho, string? Identidade);

/// <summary>De onde saiu a cópia embutida: o repositório, o commit fixo e a data dele (<c>api/documentacao/fonte.json</c>).</summary>
public sealed record FonteDaDocumentacao(string Repositorio, string Commit, DateTimeOffset Data);

/// <summary>
/// O índice do Guia de uso (projeto doc-user-2, item 2), escrito no próprio dev.kit.page em <c>api/documentacao/guia/indice.json</c>
/// — separado da cópia do dev.kit.docs, para o <c>atualizar-topicos.mjs</c> não o sobrescrever. <see cref="AtualizadoEm"/> é a
/// data da última revisão do guia.
/// </summary>
public sealed record IndiceDoGuia(int Versao, DateTimeOffset AtualizadoEm, IReadOnlyList<TopicoDoGuia> Topicos);

/// <summary>Uma entrada do índice do guia; o <see cref="Caminho"/> é relativo a <c>api/documentacao/guia</c>. Sem <see cref="PublicadoEm"/>, sem selo NOVO.</summary>
public sealed record TopicoDoGuia(string Id, string Titulo, string Descricao, string Caminho, DateTimeOffset? PublicadoEm);

/// <summary>As regras puras da documentação: ler o índice, validar o id que chega na rota e o grupo de apresentação.</summary>
public static partial class RegrasDaDocumentacao
{
    /// <summary>A versão do contrato do índice que esta API entende.</summary>
    public const int VersaoDoIndice = 1;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [GeneratedRegex("^[a-z0-9]+(-[a-z0-9]+)*$", RegexOptions.CultureInvariant)]
    private static partial Regex PadraoDoId();

    [GeneratedRegex(@"^(recursos|fluxos)/[a-z0-9]+(-[a-z0-9]+)*\.md$", RegexOptions.CultureInvariant)]
    private static partial Regex PadraoDoCaminho();

    [GeneratedRegex(@"^[a-z0-9]+(-[a-z0-9]+)*\.md$", RegexOptions.CultureInvariant)]
    private static partial Regex PadraoDoCaminhoDoGuia();

    /// <summary>
    /// O id que chega na rota é aceito só no formato do índice (minúsculas e hífen, até 64): o resto nem é procurado. A rota
    /// nunca monta caminho com o que o cliente envia — o caminho sai sempre da entrada do índice.
    /// </summary>
    public static bool IdValido(string? id) => id is { Length: > 0 and <= 64 } && PadraoDoId().IsMatch(id);

    /// <summary>
    /// O grupo de apresentação: os recursos; os fluxos do chat; e os fluxos de projeto, que o dev.kit.docs marca com a descrição
    /// "Só em projeto" (o índice v1 não tem campo próprio para isso).
    /// </summary>
    public static string Grupo(string categoria, string descricao)
    {
        if (categoria == DocumentacaoV1.CategoriaGuia)
            return DocumentacaoV1.GrupoGuia;
        if (categoria == DocumentacaoV1.CategoriaRecurso)
            return DocumentacaoV1.GrupoRecursos;
        return descricao.StartsWith("Só em projeto", StringComparison.Ordinal) ? DocumentacaoV1.GrupoFluxosDeProjeto : DocumentacaoV1.GrupoFluxos;
    }

    /// <summary>A entrada do índice no contrato da API.</summary>
    public static TopicoDaDocumentacaoV1 ParaContrato(TopicoDoDevKitDocs t)
        => new(t.Id, t.Titulo, t.Descricao, t.Categoria, Grupo(t.Categoria, t.Descricao), t.Identidade);

    /// <summary>
    /// Lê e confere o índice do dev.kit.docs: a versão 1, ids e caminhos no formato do esquema, sem repetição, a categoria
    /// conhecida e a identidade só nos fluxos. O índice quebrado não sobe (a exceção diz o quê).
    /// </summary>
    public static IndiceDoDevKitDocs LerIndice(string json)
    {
        var indice = JsonSerializer.Deserialize<IndiceDoDevKitDocs>(json, Json)
                     ?? throw new InvalidDataException("O índice da documentação está vazio.");
        if (indice.Versao != VersaoDoIndice)
            throw new InvalidDataException($"O índice da documentação é da versão {indice.Versao}; esta API lê a {VersaoDoIndice}.");
        if (indice.Topicos is not { Count: > 0 })
            throw new InvalidDataException("O índice da documentação não tem tópicos.");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var caminhos = new HashSet<string>(StringComparer.Ordinal);
        foreach (var t in indice.Topicos)
        {
            if (!IdValido(t.Id) || !ids.Add(t.Id))
                throw new InvalidDataException($"Id de tópico inválido ou repetido: '{t.Id}'.");
            if (string.IsNullOrWhiteSpace(t.Titulo) || string.IsNullOrWhiteSpace(t.Descricao))
                throw new InvalidDataException($"O tópico '{t.Id}' sem título ou descrição.");
            if (t.Caminho is null || !PadraoDoCaminho().IsMatch(t.Caminho) || !caminhos.Add(t.Caminho))
                throw new InvalidDataException($"Caminho inválido ou repetido no tópico '{t.Id}': '{t.Caminho}'.");
            var fluxo = t.Categoria == DocumentacaoV1.CategoriaFluxo;
            if (!fluxo && t.Categoria != DocumentacaoV1.CategoriaRecurso)
                throw new InvalidDataException($"Categoria desconhecida no tópico '{t.Id}': '{t.Categoria}'.");
            if (fluxo != t.Caminho.StartsWith("fluxos/", StringComparison.Ordinal) || fluxo != !string.IsNullOrEmpty(t.Identidade))
                throw new InvalidDataException($"O tópico '{t.Id}' mistura categoria, caminho e identidade.");
        }
        return indice;
    }

    /// <summary>A entrada do índice do guia no contrato da API: categoria e grupo <c>guia</c>, sem identidade, com a data de publicação.</summary>
    public static TopicoDaDocumentacaoV1 ParaContrato(TopicoDoGuia t)
        => new(t.Id, t.Titulo, t.Descricao, DocumentacaoV1.CategoriaGuia, DocumentacaoV1.GrupoGuia, null, t.PublicadoEm);

    /// <summary>
    /// Lê e confere o índice do Guia de uso com o mesmo rigor do índice do dev.kit.docs: a versão 1, a data de atualização, ids e
    /// caminhos no formato (o caminho é um <c>.md</c> na própria pasta do guia), sem repetição e com título e descrição. O índice
    /// quebrado não sobe — e, com ele, a documentação inteira (a exceção diz o quê).
    /// </summary>
    public static IndiceDoGuia LerIndiceDoGuia(string json)
    {
        var indice = JsonSerializer.Deserialize<IndiceDoGuia>(json, Json)
                     ?? throw new InvalidDataException("O índice do guia está vazio.");
        if (indice.Versao != VersaoDoIndice)
            throw new InvalidDataException($"O índice do guia é da versão {indice.Versao}; esta API lê a {VersaoDoIndice}.");
        if (indice.AtualizadoEm == default)
            throw new InvalidDataException("O índice do guia não diz quando foi atualizado.");
        if (indice.Topicos is not { Count: > 0 })
            throw new InvalidDataException("O índice do guia não tem tópicos.");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var caminhos = new HashSet<string>(StringComparer.Ordinal);
        foreach (var t in indice.Topicos)
        {
            if (!IdValido(t.Id) || !ids.Add(t.Id))
                throw new InvalidDataException($"Id de tópico do guia inválido ou repetido: '{t.Id}'.");
            if (string.IsNullOrWhiteSpace(t.Titulo) || string.IsNullOrWhiteSpace(t.Descricao))
                throw new InvalidDataException($"O tópico do guia '{t.Id}' sem título ou descrição.");
            if (t.Caminho is null || !PadraoDoCaminhoDoGuia().IsMatch(t.Caminho) || !caminhos.Add(t.Caminho))
                throw new InvalidDataException($"Caminho inválido ou repetido no tópico do guia '{t.Id}': '{t.Caminho}'.");
        }
        return indice;
    }

    /// <summary>Lê o <c>fonte.json</c>: o commit tem de ser um SHA completo (um branch muda; o commit fixo não).</summary>
    public static FonteDaDocumentacao LerFonte(string json)
    {
        var fonte = JsonSerializer.Deserialize<FonteDaDocumentacao>(json, Json)
                    ?? throw new InvalidDataException("O fonte.json da documentação está vazio.");
        if (fonte.Commit is not { Length: 40 } || !fonte.Commit.All(Uri.IsHexDigit))
            throw new InvalidDataException($"O fonte.json da documentação não fixa um commit: '{fonte.Commit}'.");
        return fonte;
    }
}
