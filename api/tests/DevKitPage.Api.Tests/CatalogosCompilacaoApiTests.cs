using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api.Tests;

public sealed partial class CatalogosApiTests
{
    [Fact]
    public async Task Finalidade_preservada_por_cliente_antigo_e_removida_so_explicitamente()
    {
        var admin = await _api.AdminAsync();
        (await admin.PostAsJsonAsync("/api/catalogos", new CatalogoNovoV1("build-tools", "Build", null))).EnsureSuccessStatusCode();
        var original = new SkillDoCatalogo("custom-build", "Escolhida", "\"{BUILD_EXE}\" build {ARGUMENTO}",
            ["Debug", "Release"], ["repo-a", "repo-b"], true, true, true, Purpose: "compilation");
        var created = await admin.PostAsJsonAsync("/api/catalogos/build-tools/itens",
            new ItemEditadoV1(TiposDeItem.Skill, FormatosDoCatalogo.ExportarSkill(original), "Custom"));
        created.EnsureSuccessStatusCode();
        var item = (await created.Content.ReadFromJsonAsync<ItemEditavelV1>())!;
        var route = $"/api/catalogos/build-tools/itens/{item.Id}";
        async Task<ItemEditavelV1> Save(SkillDoCatalogo skill)
        {
            var response = await admin.PutAsJsonAsync(route, new ItemEditadoV1(TiposDeItem.Skill, FormatosDoCatalogo.ExportarSkill(skill), "Custom"));
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<ItemEditavelV1>())!;
        }
        var old = original with { Purpose = null, Description = "cliente antigo" };
        var updated = await Save(old);
        Assert.Equal("compilation", FormatosDoCatalogo.LerSkill(updated.Conteudo!).Purpose);
        Assert.Equal("Custom", updated.Categoria);
        var invalid = await admin.PutAsJsonAsync(route, new ItemEditadoV1(TiposDeItem.Skill,
            FormatosDoCatalogo.ExportarSkill(old with { IsCommand = false }), "Custom"));
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        var afterFailure = (await admin.GetFromJsonAsync<ItemEditavelV1>(route))!;
        Assert.Equal(updated.Hash, afterFailure.Hash);
        var cleared = await Save(old with { Purpose = "" });
        Assert.Null(FormatosDoCatalogo.LerSkill(cleared.Conteudo!).Purpose);
        Assert.Equal(FormatosDoCatalogo.HashDaSkill(old), cleared.Hash);

        // A remoção deve sair também no pacote distribuído, como snapshot sem finalidade.
        (await admin.PostAsJsonAsync("/api/catalogos/build-tools/publicar", new PublicarCatalogoV1(277))).EnsureSuccessStatusCode();
        var clearedBytes = await admin.GetByteArrayAsync("/api/catalogos/build-tools/download");
        using (var clearedZip = new ZipArchive(new MemoryStream(clearedBytes)))
        using (var clearedReader = new StreamReader(clearedZip.GetEntry("skills/custom-build.json")!.Open()))
        {
            var clearedSnapshot = await clearedReader.ReadToEndAsync();
            var published = FormatosDoCatalogo.LerSkill(clearedSnapshot);
            Assert.Null(published.Purpose);
            Assert.Equal(FormatosDoCatalogo.ExportarSkill(old), clearedSnapshot);
            Assert.Equal(cleared.Hash, FormatosDoCatalogo.HashDaSkill(published));
        }
        await Save(original);

        // A publicação é somente a implementação fake da API de teste, sem GitHub/rede externa.
        (await admin.PostAsJsonAsync("/api/catalogos/build-tools/publicar", new PublicarCatalogoV1(277))).EnsureSuccessStatusCode();
        var bytes = await admin.GetByteArrayAsync("/api/catalogos/build-tools/download");
        using var zip = new ZipArchive(new MemoryStream(bytes));
        using var reader = new StreamReader(zip.GetEntry("skills/custom-build.json")!.Open());
        var exported = FormatosDoCatalogo.LerSkill(await reader.ReadToEndAsync());
        Assert.Equal(FormatosDoCatalogo.ExportarSkill(original), FormatosDoCatalogo.ExportarSkill(exported));
    }
}
