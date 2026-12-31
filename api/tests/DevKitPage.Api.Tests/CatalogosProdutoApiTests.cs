using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api.Tests;

/// <summary>
/// (projeto new-direction · item 9) O PRODUTO da Rule no catálogo de Rules do site: a Rule de produto vai e volta pelo
/// catálogo (o item editável, a release e o zip que a máquina baixa) com o campo; a Rule comum segue sem ele; e o produto
/// fora da lista branca é recusado com 400 (o negativo HTTP), sem gravar nada.
/// </summary>
public sealed partial class CatalogosApiTests
{
    private static string Rule(string chave, string? produto)
        => FormatosDoCatalogo.ExportarPlan(new PlanDoCatalogo(chave, $"Regra {chave}", "Confira o XmlNfse.", "", false, false, false, Produto: produto));

    [Fact]
    public async Task A_Rule_de_produto_vai_e_volta_pelo_catalogo_com_o_campo_e_a_comum_sem_ele()
    {
        var admin = await _api.AdminAsync();
        (await admin.PostAsJsonAsync("/api/catalogos", new CatalogoNovoV1("regras-uau", "Regras UAU", null))).EnsureSuccessStatusCode();
        const string produto = "UAU 2.0 — Fiscal e NFS-e Nacional";

        var criada = await admin.PostAsJsonAsync("/api/catalogos/regras-uau/itens", new ItemEditadoV1(TiposDeItem.Plan, Rule("nfse", produto)));
        var comum = await admin.PostAsJsonAsync("/api/catalogos/regras-uau/itens", new ItemEditadoV1(TiposDeItem.Plan, Rule("build", null)));
        Assert.Equal(HttpStatusCode.Created, criada.StatusCode);
        Assert.Equal(HttpStatusCode.Created, comum.StatusCode);

        // O item editável (a lista e o detalhe) traz o produto; a comum, vazio.
        var itens = (await admin.GetFromJsonAsync<ItemEditavelV1[]>("/api/catalogos/regras-uau/itens"))!;
        Assert.Equal(produto, itens.Single(i => i.Nome == "nfse").Produto);
        Assert.Equal(string.Empty, itens.Single(i => i.Nome == "build").Produto);
        var detalhe = (await admin.GetFromJsonAsync<ItemEditavelV1>($"/api/catalogos/regras-uau/itens/{itens.Single(i => i.Nome == "nfse").Id}"))!;
        Assert.Equal(produto, FormatosDoCatalogo.LerPlan(detalhe.Conteudo!).Produto);

        // A release: o zip que a máquina baixa leva o campo na Rule de produto, e a comum sai sem ele (hash de antes).
        var a = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        (await admin.PostAsJsonAsync("/api/catalogos/regras-uau/empresas", new VinculoV1(a.Id))).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Created, (await admin.PostAsJsonAsync("/api/catalogos/regras-uau/publicar", new PublicarCatalogoV1(160))).StatusCode);
        var (ana, _) = await _api.DevPorAdesaoAsync(a.CodigoDeAdesao, "ana@a.com");
        var zip = await ana.GetByteArrayAsync("/api/catalogos/regras-uau/download");
        using var pacote = new ZipArchive(new MemoryStream(zip));
        string Ler(string caminho)
        {
            using var leitor = new StreamReader(pacote.GetEntry(caminho)!.Open());
            return leitor.ReadToEnd();
        }

        var deProduto = Ler("plans/nfse.json");
        var semProduto = Ler("plans/build.json");
        using (var json = JsonDocument.Parse(deProduto))
            Assert.Equal(produto, json.RootElement.GetProperty("produto").GetString());
        Assert.DoesNotContain("\"produto\"", semProduto);
        Assert.Equal(FormatosDoCatalogo.HashDoPlan(new PlanDoCatalogo("build", "Regra build", "Confira o XmlNfse.", "", false, false, false)),
            FormatosDoCatalogo.HashDoPlan(FormatosDoCatalogo.LerPlan(semProduto)));
    }

    [Theory]
    [InlineData("UAU <script>")]
    [InlineData("UAU\n2.0")]
    [InlineData("UAU; DROP")]
    [InlineData("{produto}")]
    public async Task O_produto_fora_da_lista_branca_e_400_e_nada_e_gravado(string produto)
    {
        var admin = await _api.AdminAsync();
        (await admin.PostAsJsonAsync("/api/catalogos", new CatalogoNovoV1("regras-uau", "Regras UAU", null))).EnsureSuccessStatusCode();

        var recusa = await admin.PostAsJsonAsync("/api/catalogos/regras-uau/itens", new ItemEditadoV1(TiposDeItem.Plan, Rule("nfse", produto)));

        Assert.Equal(HttpStatusCode.BadRequest, recusa.StatusCode);
        using var problema = JsonDocument.Parse(await recusa.Content.ReadAsStringAsync());
        Assert.Equal(RegrasDosCatalogos.ProdutoInvalido, problema.RootElement.GetProperty("detail").GetString());
        Assert.Empty((await admin.GetFromJsonAsync<ItemEditavelV1[]>("/api/catalogos/regras-uau/itens"))!);
    }

    /// <summary>
    /// A publicação do dev.kit no catálogo da EMPRESA (POST /api/catalogo/empresa) passa pela mesma lista branca: a Rule com
    /// produto fora dela é 400 e não entra na lista; a de produto válido é publicada com o campo.
    /// </summary>
    [Fact]
    public async Task A_publicacao_no_catalogo_da_empresa_recusa_o_produto_fora_da_lista_branca()
    {
        var admin = await _api.AdminAsync();
        var a = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (ana, _) = await _api.DevPorAdesaoAsync(a.CodigoDeAdesao, "ana@a.com");

        var recusa = await ana.PostAsJsonAsync("/api/catalogo/empresa", new PublicacaoV1(TiposDeItem.Plan, "regra-csharp", "Regra", Rule("regra-csharp", "C#")));
        var aceita = await ana.PostAsJsonAsync("/api/catalogo/empresa", new PublicacaoV1(TiposDeItem.Plan, "regra-uau", "Regra", Rule("regra-uau", "UAU 2.0 — Fiscal")));

        Assert.Equal(HttpStatusCode.BadRequest, recusa.StatusCode);
        using (var problema = JsonDocument.Parse(await recusa.Content.ReadAsStringAsync()))
            Assert.Equal(RegrasDosCatalogos.ProdutoInvalido, problema.RootElement.GetProperty("detail").GetString());
        Assert.Equal(HttpStatusCode.Created, aceita.StatusCode);
        var lista = (await ana.GetFromJsonAsync<ItemDaEmpresaV1[]>("/api/catalogo/empresa"))!;
        Assert.Equal(new[] { "regra-uau" }, lista.Select(i => i.Nome));
    }

    [Fact]
    public async Task O_produto_longo_demais_na_edicao_e_400_e_o_item_fica_como_estava()
    {
        var admin = await _api.AdminAsync();
        (await admin.PostAsJsonAsync("/api/catalogos", new CatalogoNovoV1("regras-uau", "Regras UAU", null))).EnsureSuccessStatusCode();
        var criada = (await (await admin.PostAsJsonAsync("/api/catalogos/regras-uau/itens",
            new ItemEditadoV1(TiposDeItem.Plan, Rule("nfse", "dev.kit")))).Content.ReadFromJsonAsync<ItemEditavelV1>())!;

        var recusa = await admin.PutAsJsonAsync($"/api/catalogos/regras-uau/itens/{criada.Id}",
            new ItemEditadoV1(TiposDeItem.Plan, Rule("nfse", new string('x', RegrasDosCatalogos.TamanhoMaximoDoProduto + 1))));

        Assert.Equal(HttpStatusCode.BadRequest, recusa.StatusCode);
        var item = (await admin.GetFromJsonAsync<ItemEditavelV1>($"/api/catalogos/regras-uau/itens/{criada.Id}"))!;
        Assert.Equal("dev.kit", item.Produto);
    }
}
