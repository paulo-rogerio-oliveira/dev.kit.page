namespace DevKitPage.Contracts.V1;

/// <summary>
/// A documentação do produto por tópico (projeto new-direction, item 6): <c>GET /api/docs/indice</c> e
/// <c>GET /api/docs/{topico}</c>, SÓ com login (o anônimo recebe 401). A fonte é o índice versionado do dev.kit.docs, num commit
/// fixo embutido na publicação (<see cref="IndiceDaDocumentacaoV1.Revisao"/>); o app e o devcli guardam só o índice, e o Orquestrador envia o
/// <see cref="TopicoDaDocumentacaoV1.Id"/> para ler o conteúdo com o login do usuário.
/// </summary>
public static class DocumentacaoV1
{
    /// <summary>A rota do índice.</summary>
    public const string RotaDoIndice = "/api/docs/indice";

    /// <summary>A rota base do tópico: <c>/api/docs/{topico}</c>.</summary>
    public const string RotaDoTopico = "/api/docs";

    /// <summary>A categoria do tópico de um recurso do produto.</summary>
    public const string CategoriaRecurso = "recurso";

    /// <summary>A categoria do tópico de um fluxo básico do catálogo.</summary>
    public const string CategoriaFluxo = "fluxo";

    /// <summary>
    /// A categoria do tópico do Guia de uso (projeto doc-user-2, item 2): o texto de uso escrito no dev.kit.page
    /// (<c>api/documentacao/guia</c>), separado da cópia do dev.kit.docs. O cliente que não a conhece a trata como texto livre.
    /// </summary>
    public const string CategoriaGuia = "guia";

    /// <summary>O grupo do Guia de uso (o "Guia de uso" no topo da aba).</summary>
    public const string GrupoGuia = "guia";

    /// <summary>O grupo do índice dos recursos (o "Recursos do dev.kit" da aba).</summary>
    public const string GrupoRecursos = "recursos";

    /// <summary>O grupo dos fluxos que o chat oferece (o "Fluxos" da aba).</summary>
    public const string GrupoFluxos = "fluxos";

    /// <summary>O grupo dos fluxos que só um projeto usa (o "Fluxos de projeto" da aba).</summary>
    public const string GrupoFluxosDeProjeto = "fluxos-de-projeto";
}

/// <summary>Um tópico do índice: o que o app guarda e mostra na lista, sem o conteúdo.</summary>
/// <param name="Id">A chave estável do tópico, a que se envia a <c>GET /api/docs/{topico}</c>.</param>
/// <param name="Titulo">O título para pessoas.</param>
/// <param name="Descricao">A descrição breve.</param>
/// <param name="Categoria"><see cref="DocumentacaoV1.CategoriaRecurso"/>, <see cref="DocumentacaoV1.CategoriaFluxo"/> ou <see cref="DocumentacaoV1.CategoriaGuia"/>.</param>
/// <param name="Grupo">O grupo de apresentação (<see cref="DocumentacaoV1.GrupoGuia"/>, <see cref="DocumentacaoV1.GrupoRecursos"/>, <see cref="DocumentacaoV1.GrupoFluxos"/> ou <see cref="DocumentacaoV1.GrupoFluxosDeProjeto"/>).</param>
/// <param name="Identidade">Só nos fluxos: a identidade estável do fluxo básico (<c>basico:&lt;arquivo&gt;</c>).</param>
/// <param name="PublicadoEm">Só no Guia de uso: a data de publicação do tópico (a aba mostra o selo NOVO nos primeiros 30 dias); nulo nos demais e sem data.</param>
public sealed record TopicoDaDocumentacaoV1(string Id, string Titulo, string Descricao, string Categoria, string Grupo, string? Identidade, DateTimeOffset? PublicadoEm = null);

/// <summary>O índice da documentação, na ordem de apresentação do dev.kit.docs.</summary>
/// <param name="Versao">A versão do contrato do índice no dev.kit.docs (hoje 1).</param>
/// <param name="Revisao">O commit do dev.kit.docs de onde saiu a cópia embutida.</param>
/// <param name="AtualizadoEm">A data desse commit.</param>
public sealed record IndiceDaDocumentacaoV1(int Versao, string Revisao, DateTimeOffset AtualizadoEm, IReadOnlyList<TopicoDaDocumentacaoV1> Topicos);

/// <summary>O conteúdo de um tópico: o markdown do dev.kit.docs, como está no arquivo, com os dados do índice.</summary>
/// <param name="Topico">O tópico, como no índice.</param>
/// <param name="Markdown">O markdown do tópico (UTF-8, quebra de linha LF); a primeira linha é o título (<c># ...</c>).</param>
/// <param name="Revisao">O commit do dev.kit.docs.</param>
/// <param name="AtualizadoEm">A data desse commit.</param>
public sealed record ConteudoDaDocumentacaoV1(TopicoDaDocumentacaoV1 Topico, string Markdown, string Revisao, DateTimeOffset AtualizadoEm);
