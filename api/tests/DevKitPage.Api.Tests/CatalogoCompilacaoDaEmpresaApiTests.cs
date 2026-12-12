using System.Net;
using System.Net.Http.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api.Tests;

public sealed partial class CatalogoApiTests
{
    [Fact]
    public async Task Empresa_preserva_finalidade_em_republicacao_legada_e_valida_antes_de_gravar()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa de teste");
        var (dev, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "build@test.com");
        var skill = new SkillDoCatalogo("custom-build", "d", "cmd {ARGUMENTO}", ["Debug", "Release"], ["repo-a", "repo-b"], true, false, false, Purpose: "compilation");
        async Task<PublicacaoFeitaV1> Publish(SkillDoCatalogo value)
        {
            var response = await dev.PostAsJsonAsync("/api/catalogo/empresa", Skill("custom-build", FormatosDoCatalogo.ExportarSkill(value)));
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<PublicacaoFeitaV1>())!;
        }
        var first = await Publish(skill);
        (await dev.PostAsync($"/api/catalogo/empresa/{first.Id}/assinatura", null)).EnsureSuccessStatusCode();
        var old = skill with { Purpose = null, Description = "cliente antigo" };
        var changed = await Publish(old);
        Assert.True(changed.Nova);
        var received = Assert.Single((await dev.GetFromJsonAsync<ItemAssinadoV1[]>("/api/catalogo/empresa/assinados"))!);
        Assert.Equal("compilation", FormatosDoCatalogo.LerSkill(received.Conteudo).Purpose);
        var invalid = await dev.PostAsJsonAsync("/api/catalogo/empresa", Skill("custom-build", FormatosDoCatalogo.ExportarSkill(old with { IsCommand = false })));
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal(changed.Versao, Assert.Single((await dev.GetFromJsonAsync<ItemAssinadoV1[]>("/api/catalogo/empresa/assinados"))!).Versao);
        await Publish(old with { Purpose = "" });
        received = Assert.Single((await dev.GetFromJsonAsync<ItemAssinadoV1[]>("/api/catalogo/empresa/assinados"))!);
        Assert.Null(FormatosDoCatalogo.LerSkill(received.Conteudo).Purpose);
        Assert.Equal(FormatosDoCatalogo.HashDaSkill(old), received.Hash);
        Assert.Equal(old.Arguments, FormatosDoCatalogo.LerSkill(received.Conteudo).Arguments);
        var invalidNew = FormatosDoCatalogo.ExportarSkill(skill).Replace("\"compilation\"", "\"unknown\"");
        Assert.Equal(HttpStatusCode.BadRequest, (await dev.PostAsJsonAsync("/api/catalogo/empresa", Skill("invalid-build", invalidNew))).StatusCode);
    }
}
