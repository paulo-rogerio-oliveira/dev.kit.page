using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api.Tests;

/// <summary>
/// (projeto login-sinc, item 1) A sincronia dos produtos do usuário e das Rules deles: o envio e a leitura entre máquinas, o
/// <c>desde</c> incremental com a remoção, o conflito de versão, o isolamento por usuário e as recusas. O plano é conferido em
/// <see cref="PlanosApiTests"/>.
/// </summary>
public sealed class ProdutosDoUsuarioApiTests : IDisposable
{
    private readonly ApiDeTeste _api = new();
    public void Dispose() => _api.Dispose();

    /// <summary>O arquivo da Rule com um campo que esta API não conhece: ele tem de voltar na leitura.</summary>
    private static string Rule(string produto, string chave, string conteudo = "Siga o padrão.")
        => JsonSerializer.Serialize(new { key = chave, description = $"Rule {chave}", content = conteudo, repository = "", produto, campoNovo = 7 });

    internal static EnvioDeProdutoV1 Envio(string nome, int? versao = null, params string[] chaves)
        => new(nome, chaves.Select(c => new RuleDoProdutoV1(Rule(nome, c))).ToArray(), versao);

    private static async Task<ProdutoV1> GravarAsync(HttpClient cliente, EnvioDeProdutoV1 envio, HttpStatusCode esperado)
    {
        var resposta = await cliente.PutAsJsonAsync("/api/produtos", envio);
        Assert.True(resposta.StatusCode == esperado, $"{(int)resposta.StatusCode}: {await resposta.Content.ReadAsStringAsync()}");
        return (await resposta.Content.ReadFromJsonAsync<ProdutoV1>())!;
    }

    private static async Task<ProdutoV1[]> LerAsync(HttpClient cliente, DateTimeOffset? desde = null)
        => (await cliente.GetFromJsonAsync<ProdutoV1[]>("/api/produtos" + (desde is { } d ? $"?desde={Uri.EscapeDataString(d.ToString("O"))}" : "")))!;

    [Fact]
    public async Task O_produto_e_as_rules_voltam_como_enviados_e_o_reenvio_substitui_pela_versao()
    {
        var (ana, _) = await _api.UsuarioAsync(await _api.AdminAsync(), "ana.dev", Papeis.Dev);
        var envio = Envio("UAU 2.0 — Fiscal", null, "fiscal-nfse", "fiscal-icms");

        var criado = await GravarAsync(ana, envio, HttpStatusCode.Created);
        Assert.Equal(("UAU 2.0 — Fiscal", 1, false), (criado.Nome, criado.Versao, criado.Removido));
        var lido = Assert.Single(await LerAsync(ana));
        Assert.Equal(envio.Rules!.Select(r => r.Conteudo), lido.Rules.Select(r => r.Conteudo));
        Assert.Equal(["fiscal-nfse", "fiscal-icms"], lido.Rules.Select(r => r.Chave));
        Assert.Equal(FormatosDoCatalogo.HashDoPlan(FormatosDoCatalogo.LerPlan(envio.Rules![0].Conteudo)), lido.Rules[0].Hash);

        // O reenvio com a versão lida substitui o produto inteiro; o nome em outra caixa é o mesmo produto.
        var trocado = await GravarAsync(ana, Envio("uau 2.0 — fiscal", 1, "fiscal-icms"), HttpStatusCode.OK);
        Assert.Equal((criado.Id, 2), (trocado.Id, trocado.Versao));
        Assert.Equal("fiscal-icms", Assert.Single(Assert.Single(await LerAsync(ana)).Rules).Chave);
    }

    [Fact]
    public async Task O_desde_traz_so_o_que_mudou_e_leva_a_remocao_as_outras_maquinas()
    {
        var (ana, _) = await _api.UsuarioAsync(await _api.AdminAsync(), "ana.dev", Papeis.Dev);
        await GravarAsync(ana, Envio("Alfa", null, "a"), HttpStatusCode.Created);
        var beta = await GravarAsync(ana, Envio("Beta", null, "b"), HttpStatusCode.Created);
        var marco = (await LerAsync(ana)).Max(p => p.AtualizadoEm);
        Assert.Empty(await LerAsync(ana, marco));

        await GravarAsync(ana, Envio("Gama", null, "g"), HttpStatusCode.Created);
        Assert.Equal("Gama", Assert.Single(await LerAsync(ana, marco)).Nome);
        var alterado = await GravarAsync(ana, Envio("Beta", beta.Versao, "b", "b2"), HttpStatusCode.OK);
        Assert.Equal(["Beta", "Gama"], (await LerAsync(ana, marco)).Select(p => p.Nome));

        // A remoção: some da leitura inteira, e vai na incremental como marca, sem as Rules.
        marco = alterado.AtualizadoEm;
        await GravarAsync(ana, new EnvioDeProdutoV1("Beta", null, alterado.Versao, Removido: true), HttpStatusCode.OK);
        Assert.Equal(["Alfa", "Gama"], (await LerAsync(ana)).Select(p => p.Nome));
        var marca = Assert.Single(await LerAsync(ana, marco));
        Assert.Equal(("Beta", true, 0, 3), (marca.Nome, marca.Removido, marca.Rules.Count, marca.Versao));

        // A máquina atrasada não o ressuscita com a versão antiga; quem o cria de novo, sem versão, sim.
        Assert.Equal(HttpStatusCode.Conflict, (await ana.PutAsJsonAsync("/api/produtos", Envio("Beta", alterado.Versao, "b"))).StatusCode);
        Assert.DoesNotContain(await LerAsync(ana), p => p.Nome == "Beta");
        var recriado = await GravarAsync(ana, Envio("Beta", null, "b"), HttpStatusCode.Created);
        Assert.Equal((beta.Id, 4, false), (recriado.Id, recriado.Versao, recriado.Removido));
    }

    [Fact]
    public async Task A_versao_velha_e_conflito_com_o_gravado_e_nao_muda_nada()
    {
        var (ana, _) = await _api.UsuarioAsync(await _api.AdminAsync(), "ana.dev", Papeis.Dev);
        await GravarAsync(ana, Envio("Alfa", null, "a"), HttpStatusCode.Created);
        await GravarAsync(ana, Envio("Alfa", 1, "a", "a2"), HttpStatusCode.OK);

        foreach (var envio in new[] { Envio("Alfa", null, "x"), Envio("Alfa", 1, "x"), new EnvioDeProdutoV1("Alfa", null, 1, Removido: true) })
        {
            var recusa = await ana.PutAsJsonAsync("/api/produtos", envio);
            Assert.Equal(HttpStatusCode.Conflict, recusa.StatusCode);
            using var corpo = JsonDocument.Parse(await recusa.Content.ReadAsStringAsync());
            Assert.Equal(2, corpo.RootElement.GetProperty("atual").GetProperty("versao").GetInt32());
        }

        var gravado = Assert.Single(await LerAsync(ana));
        Assert.Equal((2, 2), (gravado.Versao, gravado.Rules.Count));
        // O que não existe não se altera nem se remove.
        Assert.Equal(HttpStatusCode.NotFound, (await ana.PutAsJsonAsync("/api/produtos", Envio("Outro", 3, "x"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await ana.PutAsJsonAsync("/api/produtos", new EnvioDeProdutoV1("Outro", null, Removido: true))).StatusCode);
    }

    [Fact]
    public async Task Cada_um_le_so_os_proprios_produtos_nem_o_gestor_da_empresa_nem_o_admin_veem_os_do_dev()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (ana, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@a.com");
        var (bia, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "bia@a.com");
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestor.a");
        var daAna = await GravarAsync(ana, Envio("Alfa", null, "a"), HttpStatusCode.Created);

        foreach (var outro in new[] { bia, gestor, admin })
        {
            Assert.Empty(await LerAsync(outro));
            Assert.Empty(await LerAsync(outro, DateTimeOffset.UnixEpoch));
            // A versão do produto da Ana não o alcança: para o outro, ele não existe.
            Assert.Equal(HttpStatusCode.NotFound, (await outro.PutAsJsonAsync("/api/produtos", Envio("Alfa", daAna.Versao, "x"))).StatusCode);
        }

        // O mesmo nome em outra conta é outro produto, e o da Ana não muda.
        Assert.NotEqual(daAna.Id, (await GravarAsync(bia, Envio("Alfa", null, "b"), HttpStatusCode.Created)).Id);
        Assert.Equal("a", Assert.Single(Assert.Single(await LerAsync(ana)).Rules).Chave);

        var anonimo = _api.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonimo.GetAsync("/api/produtos")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonimo.PutAsJsonAsync("/api/produtos", Envio("Alfa"))).StatusCode);
    }

    [Fact]
    public async Task O_envio_fora_do_contrato_e_400_e_nada_e_gravado()
    {
        var (ana, _) = await _api.UsuarioAsync(await _api.AdminAsync(), "ana.dev", Papeis.Dev);
        static RuleDoProdutoV1 R(string conteudo) => new(conteudo);
        EnvioDeProdutoV1[] errados =
        [
            Envio(" "), Envio("<script>"), Envio(new string('a', RegrasDosCatalogos.TamanhoMaximoDoProduto + 1)),
            new("Alfa", null), // a lista ausente não é a vazia
            new("Alfa", [R("não é json")]), new("Alfa", [R("{}")]), new("Alfa", [null!]),
            new("Alfa", [R(Rule("Beta", "b"))]), new("Alfa", [R(Rule("", "geral"))]), // de outro produto, e a Rule comum
            Envio("Alfa", null, "a", "A"), // a chave repetida
            new("Alfa", [R(Rule("Alfa", "grande", new string('x', RegrasDoCatalogoDaEmpresa.TamanhoMaximoDoConteudo)))]),
            Envio("Alfa", null, Enumerable.Range(1, ProdutosV1.MaximoDeRules + 1).Select(i => $"r{i}").ToArray()),
        ];
        foreach (var (envio, i) in errados.Select((e, i) => (e, i)))
            Assert.Equal((i, HttpStatusCode.BadRequest), (i, (await ana.PutAsJsonAsync("/api/produtos", envio)).StatusCode));
        Assert.Empty(await LerAsync(ana, DateTimeOffset.UnixEpoch));
    }
}
