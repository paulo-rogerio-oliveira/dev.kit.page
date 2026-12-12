using DevKitPage.Contracts.V1;

namespace DevKitPage.Core.Tests;

/// <summary>
/// (projeto visual, item 1) A marcação de PACOTE da skill no formato do site — o porte do <c>PacoteDaSkill</c> do git.kit, com a
/// mesma regra da de compilação: o campo só vai ao arquivo da skill marcada (a desmarcada sai byte a byte como antes, com o hash
/// de antes), a leitura distingue o não declarado do <c>false</c>, a marcação só vale na somente comando e é EXCLUSIVA com a de
/// compilação, e a EDIÇÃO pelo editor anterior a ela preserva a marcação do item gravado. A fixture de paridade é a mesma do
/// git.kit, com o mesmo hash.
/// </summary>
public sealed class FormatosDoCatalogoPacoteTests
{
    /// <summary>O hash da fixture — o MESMO número do <c>PacoteDaSkillTests</c> do git.kit, que lê a cópia de lá.</summary>
    private const string HashDaFixture = "a11ea5c79c74e18c05c61d2f2028c0bc285f6a3a8dee01db426cf354ebd01e7e";

    private static string Fixture()
        => FormatosDoCatalogo.Normalizar(File.ReadAllText(Path.Combine(Fixtures.Pasta("skill-de-pacote"), "empacotar-produto.json"))).TrimEnd();

    /// <summary>A skill do editor ANTIGO do Board: os campos que ele conhece, sem a marcação de pacote.</summary>
    private const string DoEditorAntigo = """
        { "name": "empacotar-produto", "description": "Gera o pacote do produto pela ferramenta da empresa.", "content": "pacote.exe",
          "arguments": [], "repositories": ["produto"], "isCommand": true, "isBackground": false, "isPinned": false }
        """;

    [Fact]
    public void A_fixture_de_paridade_e_o_json_canonico_com_o_hash_do_git_kit()
    {
        var texto = Fixture();

        var skill = FormatosDoCatalogo.LerSkill(texto);
        var (item, erro) = RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Skill, texto));

        Assert.True(skill.MarcadaParaPacote);
        Assert.False(skill.MarcadaParaCompilacao);
        Assert.Equal(texto, FormatosDoCatalogo.Normalizar(FormatosDoCatalogo.ExportarSkill(skill)));
        Assert.Equal(HashDaFixture, FormatosDoCatalogo.HashDaSkill(skill));
        Assert.True(item is not null, erro);
        Assert.Equal(HashDaFixture, item.Hash);
        Assert.False(item.PacoteOmitido);
        Assert.True(item.CompilacaoOmitida);
        Assert.Equal(new[] { "produto" }, RegrasDosCatalogos.RepositoriosDoPacote(TiposDeItem.Skill, texto));
    }

    /// <summary>
    /// A skill SEM a marcação de pacote (o <c>false</c> declarado ou o campo ausente) sai como antes, com o hash de antes; a
    /// marcada fecha o arquivo com o campo, na ordem do app.
    /// </summary>
    [Fact]
    public void A_skill_desmarcada_sai_como_antes_e_a_marcada_fecha_o_arquivo_com_o_campo()
    {
        var antes = FormatosDoCatalogo.ExportarSkill(new SkillDoCatalogo("x", "d", "c", [], [], true, false, false));

        Assert.DoesNotContain(FormatosDoCatalogo.CampoDoPacote, antes, StringComparison.Ordinal);
        Assert.Equal(antes, FormatosDoCatalogo.ExportarSkill(new SkillDoCatalogo("x", "d", "c", [], [], true, false, false, IsPackage: false)));
        Assert.Equal(antes, FormatosDoCatalogo.ExportarSkill(FormatosDoCatalogo.LerSkill(antes)));

        var marcada = FormatosDoCatalogo.ExportarSkill(new SkillDoCatalogo("x", "d", "c", [], [], true, false, false, IsPackage: true));
        Assert.EndsWith("\"isPinned\": false,\n  \"isPackage\": true\n}", FormatosDoCatalogo.Normalizar(marcada), StringComparison.Ordinal);
        Assert.NotEqual(FormatosDoCatalogo.Sha256(antes), FormatosDoCatalogo.Sha256(marcada));
        Assert.Null(RegrasDosCatalogos.RepositoriosDoPacote(TiposDeItem.Skill, antes));
        Assert.Empty(RegrasDosCatalogos.RepositoriosDoPacote(TiposDeItem.Skill, marcada)!);
        Assert.Null(RegrasDosCatalogos.RepositoriosDoPacote(TiposDeItem.Plan, marcada));
    }

    [Theory]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true }""", null)]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isPackage": null }""", null)]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isPackage": true }""", true)]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isPackage": false }""", false)]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isPackage": "True" }""", true)]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isPackage": 0 }""", false)]
    public void A_leitura_distingue_o_nao_declarado_do_false(string json, bool? esperado)
        => Assert.Equal(esperado, FormatosDoCatalogo.LerSkill(json).IsPackage);

    /// <summary>As recusas têm o TEXTO do app (<c>PacoteDaSkill</c>): o admin lê no site o que o dev leria no dev.kit.</summary>
    [Theory]
    [InlineData("""{ "name": "x", "content": "Empacote.", "isPackage": true }""",
        "A skill \"x\" está marcada como a do pacote (campo \"isPackage\"), mas não é somente comando: o Gerar pacote roda o comando no executor, sem agente. Marque \"somente comando\" ou desmarque o pacote.")]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isCompilation": true, "isPackage": true }""",
        "A skill \"x\" está marcada para a compilação e para o pacote (campos \"isCompilation\" e \"isPackage\"): uma marcação por skill. Desmarque uma das duas.")]
    [InlineData("""{ "name": "x", "content": "c", "isCommand": true, "isPackage": "talvez" }""",
        "O campo \"isPackage\" da skill \"x\" tem de ser true ou false.")]
    public void A_leitura_recusa_com_a_mensagem_do_app(string json, string mensagem)
        => Assert.Equal(mensagem, RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Skill, json)).Erro);

    /// <summary>
    /// O EDITOR ANTIGO do Board salva a skill de pacote sem o campo: a marcação do item gravado fica, com o hash da marcada. O
    /// <c>false</c> declarado desmarca; a de compilação declarada por cima da de pacote preservada é recusada (uma por skill); e a
    /// que tira o "somente comando" também, dizendo como desmarcar.
    /// </summary>
    [Fact]
    public void A_edicao_sem_o_campo_preserva_a_marcacao_de_pacote_e_recusa_a_combinacao_invalida()
    {
        var gravada = Fixture();
        var (conferido, _) = RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Skill, DoEditorAntigo));
        Assert.True(conferido!.PacoteOmitido);

        var (preservado, erro) = RegrasDosCatalogos.PreservarMarcacoes(conferido, gravada);
        Assert.True(preservado is not null, erro);
        Assert.True(FormatosDoCatalogo.LerSkill(preservado.Conteudo).MarcadaParaPacote);
        Assert.Equal(FormatosDoCatalogo.HashDaSkill(FormatosDoCatalogo.LerSkill(preservado.Conteudo)), preservado.Hash);

        var explicita = DoEditorAntigo.Replace("\"isPinned\": false", "\"isPinned\": false, \"isPackage\": false", StringComparison.Ordinal);
        var (desmarcado, _) = RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Skill, explicita));
        Assert.Same(desmarcado, RegrasDosCatalogos.PreservarMarcacoes(desmarcado!, gravada).Item);
        Assert.False(FormatosDoCatalogo.LerSkill(desmarcado!.Conteudo).MarcadaParaPacote);

        var comCompilacao = DoEditorAntigo.Replace("\"isPinned\": false", "\"isPinned\": false, \"isCompilation\": true", StringComparison.Ordinal);
        var (deCompilacao, _) = RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Skill, comCompilacao));
        var (recusado, motivo) = RegrasDosCatalogos.PreservarMarcacoes(deCompilacao!, gravada);
        Assert.Null(recusado);
        Assert.Equal(FormatosDoCatalogo.ExclusivaComACompilacao("empacotar-produto"), motivo);

        var semComando = DoEditorAntigo.Replace("\"isCommand\": true", "\"isCommand\": false", StringComparison.Ordinal);
        var semComandoErro = Assert.Throws<FormatException>(() => FormatosDoCatalogo.PreservarMarcacoes(semComando, gravada, true, true));
        Assert.StartsWith(FormatosDoCatalogo.SoSomenteComandoNoPacote("empacotar-produto"), semComandoErro.Message, StringComparison.Ordinal);
        Assert.Contains("\"isPackage\": false", semComandoErro.Message, StringComparison.Ordinal);
    }
}
