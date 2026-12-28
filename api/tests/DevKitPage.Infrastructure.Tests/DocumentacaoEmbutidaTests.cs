using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>
/// A cópia do dev.kit.docs embutida na publicação (projeto new-direction, item 6): o índice confere com o esquema v1, todo tópico
/// tem o markdown com o título do índice, nenhum markdown fica fora do índice e o fonte.json fixa um commit. Os casos negativos
/// provam que a cópia quebrada não serve nada pela metade.
/// </summary>
public sealed class DocumentacaoEmbutidaTests
{
    [Fact]
    public void A_copia_embutida_tem_o_indice_e_o_markdown_de_cada_topico()
    {
        var documentacao = new DocumentacaoEmbutida();

        var indice = documentacao.Indice();

        Assert.Equal(1, indice.Versao);
        Assert.Matches("^[0-9a-f]{40}$", indice.Revisao);
        Assert.NotEmpty(indice.Topicos);
        Assert.All(indice.Topicos, t =>
        {
            var conteudo = documentacao.Topico(t.Id);
            Assert.NotNull(conteudo);
            Assert.StartsWith($"# {t.Titulo}\n", conteudo.Markdown, StringComparison.Ordinal);
            Assert.DoesNotContain('\r', conteudo.Markdown);
        });
        // (doc-user-2, item 2) Os quatro tópicos do Guia de uso vêm primeiro, na categoria e no grupo guia, com a data de publicação.
        Assert.Equal(["primeiros-passos", "orquestrador-no-dia-a-dia", "escolher-o-fluxo", "trabalhar-com-projetos"],
            indice.Topicos.Take(4).Select(t => t.Id));
        Assert.All(indice.Topicos.Take(4), t =>
            Assert.Equal((DocumentacaoV1.CategoriaGuia, DocumentacaoV1.GrupoGuia, (string?)null), (t.Categoria, t.Grupo, t.Identidade)));
        // Como na proposta v12, só o Primeiros passos leva a data de publicação (e o selo NOVO); os demais vão sem data.
        Assert.Equal([true, false, false, false], indice.Topicos.Take(4).Select(t => t.PublicadoEm is not null));
        Assert.Equal("Conversando com o Orquestrador", indice.Topicos[1].Titulo);
        // Os tópicos de referência do dev.kit.docs não ganham data de publicação nem mudam de categoria.
        Assert.All(indice.Topicos.Skip(4), t =>
        {
            Assert.Null(t.PublicadoEm);
            Assert.Contains(t.Categoria, new[] { DocumentacaoV1.CategoriaRecurso, DocumentacaoV1.CategoriaFluxo });
        });
        // Os recursos e os fluxos pedidos pelo projeto (os do chat e os de projeto) estão no índice.
        foreach (var id in new[] { "orquestrador", "cherry-pick", "automacao", "horas", "rules", "fluxo-simples", "fluxo-dev",
                     "fluxo-tarefa-avaliada", "fluxo-design", "fluxo-tela", "fluxo-implementar-item-de-projeto" })
            Assert.Contains(id, indice.Topicos.Select(t => t.Id));
    }

    /// <summary>
    /// (funcionamento-workflow, item 9) O que o `devcli docs` responde sobre projetos: um modelo só, o CI descoberto na ordem do serviço e o
    /// arquivo opcional. Os textos ainda não estão no dev.kit.docs: atualizar a cópia sem levá-los para lá os perderia, e este teste acusa.
    /// </summary>
    [Fact]
    public void Os_topicos_do_projeto_explicam_a_configuracao_minima()
    {
        var documentacao = new DocumentacaoEmbutida();
        var projetos = documentacao.Topico("projetos-e-ondas")!.Markdown;
        var fechamento = documentacao.Topico("fluxo-fechamento-do-projeto")!.Markdown;

        Assert.Contains("**O modelo é uma escolha só**", projetos, StringComparison.Ordinal);
        Assert.Contains("Não há nada a confirmar nem a configurar.", projetos, StringComparison.Ordinal);
        var ordem = new[] { "| 1 | Arquivo do repositório |", "| 2 | Ajustado |", "| 3 | Automático |", "| 4 | Sem CI |" }
            .Select(linha => projetos.IndexOf(linha, StringComparison.Ordinal)).ToArray();
        Assert.All(ordem, p => Assert.True(p > 0));
        Assert.Equal(ordem.Order(), ordem);
        Assert.Contains("O `.devkit/ci-final.json` é **opcional**", projetos, StringComparison.Ordinal);
        foreach (var opcao in new[] { "--ci", "--workflow <nome>", "--sem-ci", "--automatico" })
            Assert.Contains($"devcli repositorios --url <url> {opcao}", projetos, StringComparison.Ordinal);

        Assert.Contains("ninguém os confirma", fechamento, StringComparison.Ordinal);
        Assert.Contains("Sem execução no SHA, vale a regressão completa local.", fechamento, StringComparison.Ordinal);
        Assert.DoesNotContain("ou ausente **impede**", fechamento, StringComparison.Ordinal);
    }

    /// <summary>A forma do link entre tópicos que o site abre: a mesma de destinoDoLink (web/src/paginas/Documentacao.tsx). Fora dela, vira texto.</summary>
    private static readonly Regex LinkQueOSiteAbre =
        new(@"^(?:\.\./)?(?:(recursos|fluxos)/)?([a-z0-9]+(?:-[a-z0-9]+)*)\.md(?:#[A-Za-z0-9_-]*)?$", RegexOptions.CultureInvariant);

    [Fact]
    public void Todo_link_entre_topicos_abre_no_site()
    {
        Assert.DoesNotMatch(LinkQueOSiteAbre, "../recursos/projetos-e-ondas.md#o-ci-de-cada-repositório"); // o acento na âncora

        var documentacao = new DocumentacaoEmbutida();
        var topicos = documentacao.Indice().Topicos;
        var ids = topicos.Select(t => t.Id).ToHashSet(StringComparer.Ordinal);
        var conferidos = 0;
        foreach (var topico in topicos)
            foreach (Match link in Regex.Matches(documentacao.Topico(topico.Id)!.Markdown, @"\]\(([^)\s]+\.md[^)\s]*)\)"))
            {
                var href = link.Groups[1].Value;
                if (href.StartsWith("https://", StringComparison.Ordinal)) continue;
                var partes = LinkQueOSiteAbre.Match(href);
                Assert.True(partes.Success, $"{topico.Id}: o site mostra '{href}' como texto.");
                var arquivo = partes.Groups[2].Value;
                Assert.True(ids.Contains(arquivo) || ids.Contains("fluxo-" + arquivo), $"{topico.Id}: '{href}' não leva a um tópico do índice.");
                conferidos++;
            }
        Assert.True(conferidos > 0);
    }

    private static Dictionary<string, string> Arquivos(string indice, params (string Caminho, string Texto)[] markdowns)
    {
        var arquivos = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["fonte.json"] = """{ "repositorio": "x/dev.kit.docs", "commit": "358a2ae4d7a8d9ba3616ad930b86e4f6c90508ed", "data": "2026-12-21T15:49:40Z" }""",
            ["topicos/indice.json"] = indice,
            ["guia/indice.json"] = IndiceDoGuiaDeUmTopico,
            ["guia/primeiros-passos.md"] = "# Primeiros passos\n\nInstalar.",
        };
        foreach (var (caminho, texto) in markdowns)
            arquivos["topicos/" + caminho] = texto;
        return arquivos;
    }

    private const string IndiceDeUmTopico = """
        { "versao": 1, "topicos": [
          { "id": "horas", "titulo": "Horas", "descricao": "Lançamento das horas nos work items.", "categoria": "recurso", "caminho": "recursos/horas.md" } ] }
        """;

    [Fact]
    public void O_topico_e_lido_pelo_indice_e_o_id_fora_dele_e_nulo()
    {
        var documentacao = new DocumentacaoEmbutida(Arquivos(IndiceDeUmTopico, ("recursos/horas.md", "# Horas\n\nTexto.")));

        Assert.Equal("# Horas\n\nTexto.", documentacao.Topico("horas")!.Markdown);
        Assert.Equal(DocumentacaoV1.GrupoRecursos, documentacao.Topico("horas")!.Topico.Grupo);
        Assert.Null(documentacao.Topico("recursos/horas.md"));
        Assert.Null(documentacao.Topico("../fonte"));
        Assert.Null(documentacao.Topico(null));
        Assert.Null(documentacao.Topico("outro"));
    }

    [Fact]
    public void Topico_sem_markdown_nao_sobe()
    {
        var documentacao = new DocumentacaoEmbutida(Arquivos(IndiceDeUmTopico));
        var erro = Assert.Throws<InvalidDataException>(() => documentacao.Indice());
        Assert.Contains("topicos/recursos/horas.md", erro.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Markdown_fora_do_indice_nao_sobe()
    {
        var documentacao = new DocumentacaoEmbutida(Arquivos(IndiceDeUmTopico, ("recursos/horas.md", "# Horas"), ("recursos/orfao.md", "# Órfão")));
        var erro = Assert.Throws<InvalidDataException>(() => documentacao.Topico("horas"));
        Assert.Contains("recursos/orfao.md", erro.Message, StringComparison.Ordinal);
    }

    private const string IndiceDoGuiaDeUmTopico = """
        { "versao": 1, "atualizadoEm": "2026-12-27T00:00:00Z", "topicos": [
          { "id": "primeiros-passos", "titulo": "Primeiros passos", "descricao": "Instalar e entrar.", "caminho": "primeiros-passos.md",
            "publicadoEm": "2026-12-27T00:00:00Z" } ] }
        """;

    [Fact]
    public void O_guia_entra_no_topo_do_indice_com_a_data_do_guia_e_a_revisao_da_publicacao()
    {
        var documentacao = new DocumentacaoEmbutida(Arquivos(IndiceDeUmTopico, ("recursos/horas.md", "# Horas")));

        var indice = documentacao.Indice();
        Assert.Equal(["primeiros-passos", "horas"], indice.Topicos.Select(t => t.Id));
        var guia = documentacao.Topico("primeiros-passos")!;
        Assert.Equal(DocumentacaoV1.GrupoGuia, guia.Topico.Grupo);
        Assert.Equal(DateTimeOffset.Parse("2026-12-27T00:00:00Z"), guia.Topico.PublicadoEm);
        Assert.Equal(DateTimeOffset.Parse("2026-12-27T00:00:00Z"), guia.AtualizadoEm);
        Assert.Equal(indice.Revisao, guia.Revisao);
        Assert.Equal("# Primeiros passos\n\nInstalar.", guia.Markdown);
        // O tópico do dev.kit.docs continua com a data do commit dele.
        Assert.Equal(DateTimeOffset.Parse("2026-12-21T15:49:40Z"), documentacao.Topico("horas")!.AtualizadoEm);
    }

    [Fact]
    public void Topico_do_guia_sem_data_de_publicacao_sobe_sem_data()
    {
        var arquivos = Arquivos(IndiceDeUmTopico, ("recursos/horas.md", "# Horas"));
        arquivos["guia/indice.json"] = """
            { "versao": 1, "atualizadoEm": "2026-12-27T00:00:00Z", "topicos": [
              { "id": "primeiros-passos", "titulo": "Primeiros passos", "descricao": "Instalar.", "caminho": "primeiros-passos.md" } ] }
            """;
        Assert.Null(new DocumentacaoEmbutida(arquivos).Topico("primeiros-passos")!.Topico.PublicadoEm);
    }

    [Theory]
    [InlineData("não é json")]
    [InlineData("""{ "versao": 2, "atualizadoEm": "2026-12-27T00:00:00Z", "topicos": [ { "id": "primeiros-passos", "titulo": "P", "descricao": "D", "caminho": "primeiros-passos.md" } ] }""")]
    [InlineData("""{ "versao": 1, "topicos": [ { "id": "primeiros-passos", "titulo": "P", "descricao": "D", "caminho": "primeiros-passos.md" } ] }""")]
    [InlineData("""{ "versao": 1, "atualizadoEm": "2026-12-27T00:00:00Z", "topicos": [] }""")]
    [InlineData("""{ "versao": 1, "atualizadoEm": "2026-12-27T00:00:00Z", "topicos": [ { "id": "Primeiros", "titulo": "P", "descricao": "D", "caminho": "primeiros-passos.md" } ] }""")]
    [InlineData("""{ "versao": 1, "atualizadoEm": "2026-12-27T00:00:00Z", "topicos": [ { "id": "primeiros-passos", "titulo": "", "descricao": "D", "caminho": "primeiros-passos.md" } ] }""")]
    [InlineData("""{ "versao": 1, "atualizadoEm": "2026-12-27T00:00:00Z", "topicos": [ { "id": "primeiros-passos", "titulo": "P", "descricao": "D", "caminho": "../topicos/recursos/horas.md" } ] }""")]
    [InlineData("""{ "versao": 1, "atualizadoEm": "2026-12-27T00:00:00Z", "topicos": [ { "id": "primeiros-passos", "titulo": "P", "descricao": "D", "caminho": "primeiros-passos.md" }, { "id": "primeiros-passos", "titulo": "P", "descricao": "D", "caminho": "outro.md" } ] }""")]
    public void Guia_com_indice_quebrado_derruba_a_documentacao_inteira(string indiceDoGuia)
    {
        var arquivos = Arquivos(IndiceDeUmTopico, ("recursos/horas.md", "# Horas"));
        arquivos["guia/indice.json"] = indiceDoGuia;
        var documentacao = new DocumentacaoEmbutida(arquivos);

        // Nada pela metade: nem o índice, nem o tópico do dev.kit.docs que estava certo.
        Assert.ThrowsAny<Exception>(() => documentacao.Indice());
        Assert.ThrowsAny<Exception>(() => documentacao.Topico("horas"));
    }

    [Fact]
    public void Guia_sem_indice_ou_sem_markdown_ou_com_orfao_nao_sobe()
    {
        var semIndice = Arquivos(IndiceDeUmTopico, ("recursos/horas.md", "# Horas"));
        semIndice.Remove("guia/indice.json");
        semIndice.Remove("guia/primeiros-passos.md");
        Assert.Contains("guia/indice.json", Assert.Throws<InvalidDataException>(() => new DocumentacaoEmbutida(semIndice).Indice()).Message, StringComparison.Ordinal);

        var semMarkdown = Arquivos(IndiceDeUmTopico, ("recursos/horas.md", "# Horas"));
        semMarkdown.Remove("guia/primeiros-passos.md");
        Assert.Contains("guia/primeiros-passos.md", Assert.Throws<InvalidDataException>(() => new DocumentacaoEmbutida(semMarkdown).Indice()).Message, StringComparison.Ordinal);

        var comOrfao = Arquivos(IndiceDeUmTopico, ("recursos/horas.md", "# Horas"));
        comOrfao["guia/rascunho.md"] = "# Rascunho";
        Assert.Contains("guia/rascunho.md", Assert.Throws<InvalidDataException>(() => new DocumentacaoEmbutida(comOrfao).Indice()).Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Id_no_guia_e_no_dev_kit_docs_ao_mesmo_tempo_nao_sobe()
    {
        var arquivos = Arquivos(IndiceDeUmTopico, ("recursos/horas.md", "# Horas"));
        arquivos["guia/indice.json"] = """
            { "versao": 1, "atualizadoEm": "2026-12-27T00:00:00Z", "topicos": [
              { "id": "horas", "titulo": "Horas", "descricao": "Duplicado.", "caminho": "primeiros-passos.md" } ] }
            """;
        var erro = Assert.Throws<InvalidDataException>(() => new DocumentacaoEmbutida(arquivos).Indice());
        Assert.Contains("'horas'", erro.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Fonte_sem_commit_fixo_nao_sobe()
    {
        var arquivos = Arquivos(IndiceDeUmTopico, ("recursos/horas.md", "# Horas"));
        arquivos["fonte.json"] = """{ "repositorio": "x/dev.kit.docs", "commit": "develop", "data": "2026-12-21T15:49:40Z" }""";
        Assert.Throws<InvalidDataException>(() => new DocumentacaoEmbutida(arquivos).Indice());
    }
}
