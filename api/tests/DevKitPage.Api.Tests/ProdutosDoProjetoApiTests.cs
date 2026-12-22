using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Api.Tests;

/// <summary>
/// (new-direction, item 10) Os PRODUTOS do projeto no envio (<c>PUT /api/projetos</c>): gravam e voltam na leitura; o envio sem
/// o campo (o cliente antigo) preserva o gravado; a lista vazia remove; o produto fora da lista branca é 400 (Rule 27).
/// </summary>
public sealed class ProdutosDoProjetoApiTests : IDisposable
{
    private const string Fiscal = "UAU 2.0 — Fiscal e NFS-e Nacional (Reforma Tributária)";
    private readonly ApiDeTeste _api = new();
    public void Dispose() => _api.Dispose();

    [Fact]
    public async Task Os_produtos_gravam_voltam_sao_preservados_sem_o_campo_e_removidos_com_lista_vazia()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Produtos do projeto");
        var (dono, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "dono@produtos.test");
        var envio = new EnvioDeProjetoV1("produtos", "Produtos", "empresa", "", ["https://github.com/acme/app"],
            "feature/produtos", false, "Definição", [], true, 1, "main", "rascunho", null,
            [new(1, "Implementar", "", "", [], [], [], 1, 0, "planejado")], Produtos: [Fiscal, "dev.kit"]);

        // Negativo HTTP antes de gravar: fora da lista branca, longo e acima do teto.
        foreach (var errado in new IReadOnlyList<string>[]
                 {
                     ["<script>"], [new string('a', 81)], Enumerable.Range(1, ProjetosV1.MaximoDeProdutos + 1).Select(i => $"Produto {i}").ToArray(),
                 })
        {
            var recusa = await dono.PutAsJsonAsync("/api/projetos", envio with { Produtos = errado });
            Assert.Equal(HttpStatusCode.BadRequest, recusa.StatusCode);
        }

        var criada = await dono.PutAsJsonAsync("/api/projetos", envio);
        Assert.Equal(HttpStatusCode.Created, criada.StatusCode);
        var projeto = (await criada.Content.ReadFromJsonAsync<ProjetoV1>())!;
        Assert.Equal([Fiscal, "dev.kit"], projeto.Produtos);
        var rota = $"/api/projetos/{projeto.Id}";
        Assert.Equal([Fiscal, "dev.kit"], (await dono.GetFromJsonAsync<ProjetoV1>(rota))!.Produtos);

        // O cliente antigo não manda o campo: o gravado fica.
        var legado = JsonSerializer.SerializeToNode(envio with { Versao = projeto.Versao, Definicao = "Nova definição" },
            new JsonSerializerOptions(JsonSerializerDefaults.Web))!.AsObject();
        legado.Remove("produtos");
        var regravada = await dono.PutAsJsonAsync(rota, legado);
        Assert.Equal(HttpStatusCode.OK, regravada.StatusCode);
        projeto = (await regravada.Content.ReadFromJsonAsync<ProjetoV1>())!;
        Assert.Equal([Fiscal, "dev.kit"], projeto.Produtos);

        // O envio com o produto inválido na edição também é 400, e o gravado não muda.
        Assert.Equal(HttpStatusCode.BadRequest, (await dono.PutAsJsonAsync(rota, envio with { Versao = projeto.Versao, Produtos = ["a;b"] })).StatusCode);
        Assert.Equal([Fiscal, "dev.kit"], (await dono.GetFromJsonAsync<ProjetoV1>(rota))!.Produtos);

        // A lista vazia remove.
        var limpa = await dono.PutAsJsonAsync(rota, envio with { Versao = projeto.Versao, Produtos = [] });
        Assert.Equal(HttpStatusCode.OK, limpa.StatusCode);
        Assert.Empty((await limpa.Content.ReadFromJsonAsync<ProjetoV1>())!.Produtos!);
        Assert.Empty((await dono.GetFromJsonAsync<ProjetoV1>(rota))!.Produtos!);
    }
}
