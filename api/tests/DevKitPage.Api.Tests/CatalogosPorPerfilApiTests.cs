using System.Net;
using System.Net.Http.Json;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Api.Tests;

/// <summary>
/// A revisão das rotas ANÔNIMAS de <c>/api/catalogos</c> que mudam a resposta para o admin (projeto sync, item 1): o contrato
/// público do catálogo básico — a delta, a vitrine, o download e o manifesto — é o MESMO para o anônimo, o dev, o gestor e o
/// admin (o caminho por onde o básico chega às máquinas não muda); só o conteúdo de admin (os catálogos de todas as empresas)
/// fica separado, e o dev e o gestor nunca o alcançam.
/// </summary>
public sealed class CatalogosPorPerfilApiTests : IDisposable
{
    private readonly ApiDeTeste _api = new();

    public void Dispose() => _api.Dispose();

    private static async Task<(HttpStatusCode Status, string? ETag, byte[] Corpo)> LerAsync(HttpClient cliente, string rota)
    {
        var resposta = await cliente.GetAsync(rota);
        return (resposta.StatusCode, resposta.Headers.ETag?.Tag, await resposta.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task O_basico_e_o_mesmo_para_anonimo_dev_gestor_e_admin_e_so_o_admin_ve_o_catalogo_privado()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (dev, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@a.com");
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestor.a");
        var anonimo = _api.CreateClient();
        // Um catálogo publicado e SEM vínculo com a empresa: conteúdo só do admin.
        await CatalogosApiTests.PublicadoAsync(admin, "ferramentas-uau");

        var perfis = new[] { ("anônimo", anonimo), ("dev", dev), ("gestor", gestor), ("admin", admin) };
        foreach (var rota in new[]
                 {
                     "/api/catalogo/base?desde=0", "/api/catalogo/base/vitrine", "/api/catalogo/base/download",
                     "/api/catalogos/basico?desde=0", "/api/catalogos/basico/vitrine", "/api/catalogos/basico/download",
                     "/api/catalogos/basico/releases/2/manifesto", "/api/catalogos/basico/releases/2/download",
                 })
        {
            var doAnonimo = await LerAsync(anonimo, rota);
            foreach (var (perfil, cliente) in perfis)
            {
                var lida = await LerAsync(cliente, rota);
                Assert.Equal((rota, perfil, doAnonimo.Status, doAnonimo.ETag), (rota, perfil, lida.Status, lida.ETag));
                Assert.Equal(doAnonimo.Corpo, lida.Corpo);
            }
        }

        // /api/catalogos/meus: o básico para todos; o privado só para o admin.
        foreach (var (perfil, cliente) in perfis[..3])
            Assert.Equal([Catalogos.Basico], (await cliente.GetFromJsonAsync<CatalogoDisponivelV1[]>("/api/catalogos/meus"))!.Select(c => c.Slug));
        Assert.Contains("ferramentas-uau", (await admin.GetFromJsonAsync<CatalogoDisponivelV1[]>("/api/catalogos/meus"))!.Select(c => c.Slug));

        // O manifesto, a delta e o zip do privado: o admin lê; o anônimo, o dev e o gestor recebem 404 (nem sabem que existe).
        foreach (var rota in new[] { "/api/catalogos/ferramentas-uau/releases/1/manifesto", "/api/catalogos/ferramentas-uau?desde=0", "/api/catalogos/ferramentas-uau/download" })
        {
            Assert.Equal((rota, HttpStatusCode.OK), (rota, (await admin.GetAsync(rota)).StatusCode));
            foreach (var (perfil, cliente) in perfis[..3])
                Assert.Equal((rota, perfil, HttpStatusCode.NotFound), (rota, perfil, (await cliente.GetAsync(rota)).StatusCode));
        }
    }
}
