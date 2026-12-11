using DevKitPage.Contracts.V1;

namespace DevKitPage.Core.Tests;

/// <summary>
/// (US #878, projeto skill-compilacao, item 1) A marcação de compilação da skill no formato do site — o porte do
/// <c>CompilacaoDaSkill</c> do git.kit: o campo só vai ao arquivo da skill marcada (a desmarcada sai byte a byte como antes,
/// com o hash de antes), a leitura distingue o não declarado do <c>false</c>, a marcação só vale na somente comando, e a
/// EDIÇÃO pelo editor anterior a ela (que recompõe o JSON sem o campo) preserva a marcação do item gravado. A fixture de
/// paridade é a mesma do git.kit, com o mesmo hash.
/// </summary>
public sealed class FormatosDoCatalogoCompilacaoTests
{
    /// <summary>O hash da fixture — o MESMO número do <c>CompilacaoDaSkillTests</c> do git.kit, que lê a cópia de lá.</summary>
    private const string HashDaFixture = "45e9c127a486add79b20cfe0b4fbe265fdb38f277d63f9943ed0622cc6a7dfeb";

    private static string Fixture()
        => FormatosDoCatalogo.Normalizar(File.ReadAllText(Path.Combine(Fixtures.Pasta("skill-de-compilacao"), "compilar-produto.json"))).TrimEnd();

    /// <summary>A skill do editor ANTIGO do Board: os campos que ele conhece, sem a marcação.</summary>
    private const string DoEditorAntigo = """
        { "name": "compilar-produto", "description": "Compila o produto pela ferramenta da empresa.", "content": "uau.exe -todos",
          "arguments": [], "repositories": ["produto"], "isCommand": true, "isBackground": false, "isPinned": false }
        """;

    [Fact]
    public void A_fixture_de_paridade_e_o_json_canonico_com_o_hash_do_git_kit()
    {
        var texto = Fixture();

        var skill = FormatosDoCatalogo.LerSkill(texto);
        var (item, erro) = RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Skill, texto));

        Assert.True(skill.MarcadaParaCompilacao);
        Assert.Equal(texto, FormatosDoCatalogo.Normalizar(FormatosDoCatalogo.ExportarSkill(skill)));
        Assert.Equal(HashDaFixture, FormatosDoCatalogo.HashDaSkill(skill));
        Assert.True(item is not null, erro);
        Assert.Equal(HashDaFixture, item.Hash);
        Assert.False(item.CompilacaoOmitida);
    }

    /// <summary>
    /// O GERADOR DO MANIFESTO (o <c>GeradorDoManifesto.Ler</c>/<c>Gerar</c> que a publicação usa): marcar a skill é versão nova
    /// do item, com o hash do git.kit; publicar de novo a mesma marcação não muda nada; desmarcar também é versão nova, e o
    /// hash volta ao da desmarcada — a versão do item nunca anda para trás, e o histórico de hashes guarda os dois estados.
    /// </summary>
    [Fact]
    public void O_manifesto_da_versao_nova_ao_marcar_e_ao_desmarcar_com_o_hash_de_cada_estado()
    {
        var marcada = Fixture();
        var desmarcada = FormatosDoCatalogo.ExportarSkill(FormatosDoCatalogo.LerSkill(marcada) with { IsCompilation = false });
        static GeradorDoManifesto.ItemLido Lido(string texto)
            => GeradorDoManifesto.Ler(TiposDeItem.Skill, "compilar-produto", "skills/compilar-produto.json", texto);

        var v1 = GeradorDoManifesto.Gerar(GeradorDoManifesto.Vazio, [Lido(desmarcada)], 160).Manifesto;
        var v2 = GeradorDoManifesto.Gerar(v1, [Lido(marcada)], 160);
        var semMudanca = GeradorDoManifesto.Gerar(v2.Manifesto, [Lido(marcada)], 160);
        var v3 = GeradorDoManifesto.Gerar(v2.Manifesto, [Lido(desmarcada)], 160).Manifesto;

        var antes = Assert.Single(v1.Itens);
        var aoMarcar = Assert.Single(v2.Manifesto.Itens);
        var aoDesmarcar = Assert.Single(v3.Itens);
        Assert.Equal((1, FormatosDoCatalogo.HashDaSkill(FormatosDoCatalogo.LerSkill(desmarcada))), (antes.Versao, antes.Hash));
        Assert.Equal((2, HashDaFixture), (aoMarcar.Versao, aoMarcar.Hash));
        Assert.Equal(new[] { antes.Hash, HashDaFixture }, aoMarcar.Hashes);
        Assert.False(semMudanca.Mudou);
        Assert.Equal((3, antes.Hash), (aoDesmarcar.Versao, aoDesmarcar.Hash));
        Assert.Equal(new[] { HashDaFixture, antes.Hash }, aoDesmarcar.Hashes);
    }

    /// <summary>
    /// A skill DESMARCADA (o <c>false</c> declarado ou o campo ausente) sai como antes da marcação, com o hash de antes — o
    /// arquivo das skills já publicadas não muda —, e a ordem dos campos é a do app, com a marcação fechando o arquivo.
    /// </summary>
    [Fact]
    public void A_skill_desmarcada_sai_como_antes_e_a_marcada_fecha_o_arquivo_com_o_campo()
    {
        var antes = FormatosDoCatalogo.ExportarSkill(new SkillDoCatalogo("x", "d", "c", [], [], true, false, false));

        Assert.DoesNotContain(FormatosDoCatalogo.CampoDaCompilacao, antes, StringComparison.Ordinal);
        Assert.Equal(antes, FormatosDoCatalogo.ExportarSkill(new SkillDoCatalogo("x", "d", "c", [], [], true, false, false, false)));
        Assert.Equal(antes, FormatosDoCatalogo.ExportarSkill(FormatosDoCatalogo.LerSkill(antes)));

        var marcada = FormatosDoCatalogo.ExportarSkill(new SkillDoCatalogo("x", "d", "c", [], [], true, false, false, true));
        Assert.EndsWith("\"isPinned\": false,\n  \"isCompilation\": true\n}", FormatosDoCatalogo.Normalizar(marcada), StringComparison.Ordinal);
        Assert.NotEqual(FormatosDoCatalogo.Sha256(antes), FormatosDoCatalogo.Sha256(marcada));
    }

    [Theory]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true }""", null)]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isCompilation": null }""", null)]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isCompilation": true }""", true)]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isCompilation": false }""", false)]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isCompilation": "True" }""", true)]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isCompilation": 0 }""", false)]
    public void A_leitura_distingue_o_nao_declarado_do_false(string json, bool? esperado)
        => Assert.Equal(esperado, FormatosDoCatalogo.LerSkill(json).IsCompilation);

    /// <summary>As recusas têm o TEXTO do app (<c>CompilacaoDaSkill</c>): o admin lê no site o que o dev leria no dev.kit.</summary>
    [Theory]
    [InlineData("""{ "name": "x", "content": "Compile.", "isCompilation": true }""",
        "A skill \"x\" está marcada como de compilação (campo \"isCompilation\"), mas não é somente comando: a compilação roda no host, sem agente. Marque \"somente comando\" ou desmarque a compilação.")]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isCompilation": "talvez" }""",
        "O campo \"isCompilation\" da skill \"x\" tem de ser true ou false.")]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isCompilation": 2 }""",
        "O campo \"isCompilation\" da skill \"x\" tem de ser true ou false.")]
    public void A_leitura_recusa_com_a_mensagem_do_app(string json, string mensagem)
        => Assert.Equal(mensagem, RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Skill, json)).Erro);

    /// <summary>
    /// O EDITOR ANTIGO do Board salva a skill marcada sem o campo: a marcação do item gravado fica — e o hash é o da marcada.
    /// O <c>false</c> declarado desmarca; o <c>true</c> declarado marca a que não estava; o não declarado sobre a desmarcada
    /// não muda nada.
    /// </summary>
    [Fact]
    public void A_edicao_sem_o_campo_preserva_a_marcacao_e_so_a_declaracao_muda()
    {
        var gravada = Fixture();
        var desmarcada = FormatosDoCatalogo.ExportarSkill(FormatosDoCatalogo.LerSkill(gravada) with { IsCompilation = false });

        var preservada = FormatosDoCatalogo.LerSkill(FormatosDoCatalogo.PreservarCompilacao(DoEditorAntigo, gravada));
        Assert.True(preservada.MarcadaParaCompilacao);
        Assert.Equal("uau.exe -todos", preservada.Content);

        var explicita = DoEditorAntigo.Replace("\"isPinned\": false", "\"isPinned\": false, \"isCompilation\": false", StringComparison.Ordinal);
        Assert.Same(explicita, FormatosDoCatalogo.PreservarCompilacao(explicita, gravada));
        Assert.False(FormatosDoCatalogo.LerSkill(explicita).MarcadaParaCompilacao);

        Assert.Same(DoEditorAntigo, FormatosDoCatalogo.PreservarCompilacao(DoEditorAntigo, desmarcada));
        Assert.Same(DoEditorAntigo, FormatosDoCatalogo.PreservarCompilacao(DoEditorAntigo, null));
        Assert.Same(DoEditorAntigo, FormatosDoCatalogo.PreservarCompilacao(DoEditorAntigo, "não é json"));
    }

    /// <summary>
    /// O editor antigo que TIRA o "somente comando" da skill marcada deixaria a marcação preservada numa skill de
    /// instruções: a gravação é recusada, dizendo como desmarcar.
    /// </summary>
    [Fact]
    public void A_edicao_sem_o_campo_que_tira_o_somente_comando_da_marcada_e_recusada()
    {
        var semComando = DoEditorAntigo.Replace("\"isCommand\": true", "\"isCommand\": false", StringComparison.Ordinal);

        var erro = Assert.Throws<FormatException>(() => FormatosDoCatalogo.PreservarCompilacao(semComando, Fixture()));

        Assert.StartsWith(FormatosDoCatalogo.SoSomenteComando("compilar-produto"), erro.Message, StringComparison.Ordinal);
        Assert.Contains("\"isCompilation\": false", erro.Message, StringComparison.Ordinal);
    }

    /// <summary>
    /// A conferência marca a skill que não declarou a marcação, e a preservação do item conferido devolve outro item, com o
    /// conteúdo e o hash da marcada — ou a recusa. Plan e fluxo passam como vieram.
    /// </summary>
    [Fact]
    public void O_item_conferido_sem_o_campo_sai_preservado_com_o_hash_da_marcada()
    {
        var (conferido, _) = RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Skill, DoEditorAntigo));
        Assert.True(conferido!.CompilacaoOmitida);

        var (preservado, erro) = RegrasDosCatalogos.PreservarCompilacao(conferido, Fixture());

        Assert.True(preservado is not null, erro);
        Assert.False(preservado.CompilacaoOmitida);
        Assert.Contains("\"isCompilation\": true", preservado.Conteudo, StringComparison.Ordinal);
        Assert.Equal(FormatosDoCatalogo.HashDaSkill(FormatosDoCatalogo.LerSkill(preservado.Conteudo)), preservado.Hash);
        Assert.NotEqual(conferido.Hash, preservado.Hash);
        Assert.Same(conferido, RegrasDosCatalogos.PreservarCompilacao(conferido, null).Item);

        var (plano, _) = RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Plan, """{ "description": "Regra", "content": "x" }"""));
        Assert.Same(plano, RegrasDosCatalogos.PreservarCompilacao(plano!, Fixture()).Item);

        var semComando = DoEditorAntigo.Replace("\"isCommand\": true", "\"isCommand\": false", StringComparison.Ordinal);
        var (deInstrucoes, _) = RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Skill, semComando));
        var (recusado, motivo) = RegrasDosCatalogos.PreservarCompilacao(deInstrucoes!, Fixture());
        Assert.Null(recusado);
        Assert.Contains("somente comando", motivo, StringComparison.Ordinal);
    }
}
