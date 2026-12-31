using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Core.Tests;

/// <summary>
/// (projeto new-direction · item 9) O PRODUTO da Rule nas regras puras do catálogo: o arquivo idêntico ao do
/// <c>TechPlanJson.Export</c> do git.kit (o mesmo texto está travado em <c>TechPlanJsonProdutoTests</c> de lá), a Rule
/// comum byte a byte como antes, a lista branca e a conferência do item que recusa o produto fora dela.
/// </summary>
public sealed class ProdutoDaRuleTests
{
    /// <summary>O arquivo da Rule de produto como o git.kit o exporta (ordem dos campos, o produto por último).</summary>
    private const string ArquivoDoApp = """
        {
          "key": "nfse",
          "description": "Integração NFS-e",
          "content": "Confira o XmlNfse.",
          "repository": "",
          "onlyWithWorkItem": false,
          "isRequired": false,
          "isAgentInstruction": false,
          "produto": "UAU 2.0 — Fiscal"
        }
        """;

    [Fact]
    public void A_Rule_de_produto_sai_como_o_app_a_exporta_e_volta_igual()
    {
        var plano = FormatosDoCatalogo.LerPlan(ArquivoDoApp);

        Assert.Equal("UAU 2.0 — Fiscal", plano.Produto);
        Assert.Equal(ArquivoDoApp.ReplaceLineEndings("\n"), FormatosDoCatalogo.ExportarPlan(plano).ReplaceLineEndings("\n"));
        Assert.Equal(plano, FormatosDoCatalogo.LerPlan(FormatosDoCatalogo.ExportarPlan(plano)));
    }

    [Fact]
    public void A_Rule_comum_nao_leva_o_campo_e_o_hash_dela_nao_muda()
    {
        var comum = new PlanDoCatalogo("build", "Build", "Compile só o que mudou.", "", false, true, false);
        var comProdutoVazio = FormatosDoCatalogo.LerPlan(FormatosDoCatalogo.ExportarPlan(comum).Replace("\"isAgentInstruction\": false", "\"isAgentInstruction\": false, \"produto\": \"  \"", StringComparison.Ordinal));

        Assert.DoesNotContain("produto", FormatosDoCatalogo.ExportarPlan(comum));
        Assert.Null(comProdutoVazio.Produto);
        Assert.Equal(FormatosDoCatalogo.HashDoPlan(comum), FormatosDoCatalogo.HashDoPlan(comProdutoVazio));
        Assert.NotEqual(FormatosDoCatalogo.HashDoPlan(comum), FormatosDoCatalogo.HashDoPlan(comum with { Produto = "dev.kit" }));
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData("dev.kit", true)]
    [InlineData("UAU 2.0 — Fiscal e NFS-e Nacional", true)]
    [InlineData("Financeiro & Contas a Pagar (v2)", true)]
    [InlineData("Produção/Gestão: d'Água", true)]
    [InlineData("UAU <script>", false)]
    [InlineData("UAU\t2.0", false)]
    [InlineData("UAU; DROP", false)]
    [InlineData("\"aspas\"", false)]
    [InlineData("", false)]
    public void A_lista_branca_do_produto(string? produto, bool valido)
        => Assert.Equal(valido, RegrasDosCatalogos.ProdutoValido(produto));

    [Fact]
    public void O_teto_do_produto_e_80()
    {
        Assert.True(RegrasDosCatalogos.ProdutoValido(new string('a', RegrasDosCatalogos.TamanhoMaximoDoProduto)));
        Assert.False(RegrasDosCatalogos.ProdutoValido(new string('a', RegrasDosCatalogos.TamanhoMaximoDoProduto + 1)));
    }

    [Fact]
    public void A_conferencia_recusa_o_produto_fora_da_lista_e_aceita_o_valido()
    {
        var invalido = ArquivoDoApp.Replace("UAU 2.0 — Fiscal", "UAU <b>", StringComparison.Ordinal);

        var (recusado, erro) = RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Plan, invalido));
        var (aceito, semErro) = RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Plan, ArquivoDoApp));

        Assert.Null(recusado);
        Assert.Equal(RegrasDosCatalogos.ProdutoInvalido, erro);
        Assert.Equal(string.Empty, semErro);
        Assert.Equal("UAU 2.0 — Fiscal", FormatosDoCatalogo.LerPlan(aceito!.Conteudo).Produto);
        Assert.Equal("UAU 2.0 — Fiscal", RegrasDosCatalogos.Produto(TiposDeItem.Plan, aceito.Conteudo));
        Assert.Equal(string.Empty, RegrasDosCatalogos.Produto(TiposDeItem.Skill, aceito.Conteudo));
    }
}
