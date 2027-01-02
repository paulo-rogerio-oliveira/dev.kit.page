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

    /// <summary>
    /// (ajuste-fluxos, item 3) A lista de id, caminho, categoria e identidade de ANTES da troca de nome (o índice do develop f195e1d):
    /// o devcli docs, o índice local do dev.kit e a skill documentacao procuram o tópico pelo id, e a troca de título não a muda.
    /// </summary>
    private static readonly (string Id, string Caminho, string Categoria, string? Identidade)[] TopicosDeAntes =
    [
        ("projetos-e-ondas", "recursos/projetos-e-ondas.md", "recurso", null),
        ("matriz-de-impacto", "recursos/matriz-de-impacto.md", "recurso", null),
        ("design-e-propostas", "recursos/design-e-propostas.md", "recurso", null),
        ("com-voce", "recursos/com-voce.md", "recurso", null),
        ("cherry-pick", "recursos/cherry-pick.md", "recurso", null),
        ("automacao", "recursos/automacao.md", "recurso", null),
        ("horas", "recursos/horas.md", "recurso", null),
        ("rules", "recursos/rules.md", "recurso", null),
        ("artefatos-e-previa", "recursos/artefatos-e-previa.md", "recurso", null),
        ("devcli", "recursos/devcli.md", "recurso", null),
        ("orquestrador", "recursos/orquestrador.md", "recurso", null),
        ("fluxo-simples", "fluxos/fluxo-simples.md", "fluxo", "basico:fluxo-simples"),
        ("fluxo-dev", "fluxos/dev.md", "fluxo", "basico:dev"),
        ("fluxo-tarefa-avaliada", "fluxos/tarefa-avaliada.md", "fluxo", "basico:tarefa-avulsa"),
        ("fluxo-design", "fluxos/design.md", "fluxo", "basico:design"),
        ("fluxo-tela", "fluxos/tela.md", "fluxo", "basico:tela"),
        ("fluxo-implementar-item-de-projeto", "fluxos/implementar-item-de-projeto.md", "fluxo", "basico:implementar-item-de-projeto"),
        ("fluxo-implementar-tela-de-projeto", "fluxos/implementar-tela-de-projeto.md", "fluxo", "basico:implementar-tela-de-projeto"),
        ("fluxo-fechamento-do-projeto", "fluxos/fechamento-do-projeto.md", "fluxo", "basico:fechamento-do-projeto"),
    ];

    /// <summary>Os quatro fluxos renomeados no catálogo: id, título de hoje e o nome de antes, citado uma vez na nota "(antes ...)".</summary>
    private static readonly (string Id, string Titulo, string Antes)[] Renomeados =
    [
        ("fluxo-simples", "Tarefa simples", "Fluxo simples"),
        ("fluxo-dev", "Tarefa conduzida", "Dev"),
        ("fluxo-design", "Tela com aprovação", "design"),
        ("fluxo-tela", "Tela avaliada", "Tela"),
    ];

    /// <summary>O índice embutido como o dev.kit.docs o escreve, com o caminho de cada tópico (que a API não devolve).</summary>
    private static IndiceDoDevKitDocs IndiceEmbutido()
    {
        var assembly = typeof(DocumentacaoEmbutida).Assembly;
        var nome = assembly.GetManifestResourceNames().Single(n => n.Replace('\\', '/') == DocumentacaoEmbutida.Prefixo + "topicos/indice.json");
        using var leitor = new StreamReader(assembly.GetManifestResourceStream(nome)!, System.Text.Encoding.UTF8);
        return RegrasDaDocumentacao.LerIndice(leitor.ReadToEnd());
    }

    [Fact]
    public void Os_fluxos_renomeados_tem_o_titulo_de_hoje_com_o_mesmo_id_caminho_categoria_e_identidade()
    {
        var indice = IndiceEmbutido();

        Assert.Equal(TopicosDeAntes, indice.Topicos.Select(t => (t.Id, t.Caminho, t.Categoria, t.Identidade)).ToArray());
        var documentacao = new DocumentacaoEmbutida();
        foreach (var (id, titulo, antes) in Renomeados)
        {
            var topico = documentacao.Topico(id)!;
            Assert.Equal(titulo, topico.Topico.Titulo);
            Assert.StartsWith($"# {titulo}\n", topico.Markdown, StringComparison.Ordinal);
            // O nome antigo fica uma vez, na nota, para quem procura por ele.
            Assert.Single(Regex.Matches(topico.Markdown, $@"\(antes \*\*{Regex.Escape(antes)}\*\*"));
            Assert.EndsWith($"(antes {antes})", topico.Topico.Descricao, StringComparison.Ordinal);
        }
        Assert.Equal(DocumentacaoV1.GrupoFluxos, documentacao.Topico("fluxo-dev")!.Topico.Grupo);
    }

    /// <summary>A nota "(antes ...)" é o único lugar em que o nome antigo de um fluxo pode aparecer.</summary>
    private static readonly Regex NotaDeAntes = new(@"\(antes [^)]*\)", RegexOptions.CultureInvariant);

    /// <summary>Os nomes antigos dos fluxos do chat como nome de fluxo: no título, no link, no menu, em destaque e no --fluxo.</summary>
    private static readonly Regex NomeAntigo = new(
        @"(?i:fluxo simples)|--fluxo ""?(?:Dev|design|Tela)\b(?!""? ?(?:avaliada|com aprovação|conduzida))|\[(?:Dev|design|Tela)\]\(|\*\*(?:Dev|design|Tela)\*\*"
        + @"|""(?:Dev|design|Tela)""|\bfluxo \[?(?:Dev|design|Tela)\b(?! (?:avaliada|com aprovação))",
        RegexOptions.CultureInvariant);

    [Fact]
    public void Nenhum_topico_cita_os_fluxos_pelo_nome_antigo_fora_da_nota_antes()
    {
        // O padrão acusa os nomes antigos e deixa passar os de hoje e a nota.
        foreach (var antigo in new[] { "o [Dev](dev.md)", "o fluxo [design](design.md)", "`--fluxo Tela`", "**Fluxo simples**", "menu `/` → **Dev**", "chamado \"Dev\"" })
            Assert.Matches(NomeAntigo, antigo);
        foreach (var atual in new[] { "a [Tarefa conduzida](dev.md)", "o fluxo [Tela com aprovação](design.md)", "`--fluxo \"Tela avaliada\"`", "o projeto de design", "`FlowExamples.Tela`" })
            Assert.DoesNotMatch(NomeAntigo, atual);
        Assert.DoesNotMatch(NomeAntigo, NotaDeAntes.Replace("(antes **Fluxo simples**; a identidade não mudou)", ""));

        var documentacao = new DocumentacaoEmbutida();
        foreach (var topico in documentacao.Indice().Topicos)
        {
            var texto = string.Join('\n', topico.Titulo, topico.Descricao, documentacao.Topico(topico.Id)!.Markdown);
            var achado = NomeAntigo.Match(NotaDeAntes.Replace(texto, ""));
            Assert.False(achado.Success, $"{topico.Id}: cita '{achado.Value}' pelo nome antigo.");
        }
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

    [Fact]
    public void Fonte_sem_commit_fixo_nao_sobe()
    {
        var arquivos = Arquivos(IndiceDeUmTopico, ("recursos/horas.md", "# Horas"));
        arquivos["fonte.json"] = """{ "repositorio": "x/dev.kit.docs", "commit": "develop", "data": "2026-12-21T15:49:40Z" }""";
        Assert.Throws<InvalidDataException>(() => new DocumentacaoEmbutida(arquivos).Indice());
    }
}
