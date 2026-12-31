using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace DevKitPage.Api.Tests;

/// <summary>
/// As novidades por versão (termos, item 4), pelas rotas reais e com o GitHub simulado: quem grava, o que o site recebe, a situação que
/// vem da publicação e não regride, a edição ao mesmo tempo e a base sem a tabela.
/// </summary>
public sealed class NovidadesApiTests : IDisposable
{
    private const string Admin = "/api/admin/novidades";
    private const string Publica = "/api/novidades";

    private readonly ApiDeTeste _api = new();

    public NovidadesApiTests() => Publicar();

    public void Dispose() => _api.Dispose();

    private static EnvioDaNovidadeV1 Envio(string versao, bool noSite = true, int? revisao = null, string titulo = "Mais perto de quem usa")
        => new(versao, titulo, "janeiro de 2027", [new(NovidadesV1.Novo, "Relatos na sua conta"), new(NovidadesV1.Correcao, "A digitação não trava mais")], noSite, revisao);

    /// <summary>As releases estáveis do GitHub passam a ser estas (dia 1, 2, 3… de janeiro), e a API as lê de novo.</summary>
    private void Publicar(params string[] tags)
    {
        _api.GitHub.Releases = JsonSerializer.Serialize(tags.Select((tag, i) => new
        {
            tag_name = tag, name = tag, draft = false, prerelease = false, published_at = $"2027-01-{i + 1:00}T12:00:00Z", body = "",
            assets = new[] { new { id = 100 + i, name = $"devkit-{tag}.zip", size = 10, digest = "sha256:" + new string('a', 64) } },
        }));
        EsquecerAsReleases();
    }

    /// <summary>O cache das releases vence (na API, em minutos).</summary>
    private void EsquecerAsReleases() => ((MemoryCache)_api.Services.GetRequiredService<IMemoryCache>()).Clear();

    private static async Task<NovidadeV1> CriarAsync(HttpClient admin, EnvioDaNovidadeV1 envio)
    {
        var resposta = await admin.PostAsJsonAsync(Admin, envio);
        Assert.True(resposta.StatusCode == HttpStatusCode.Created, await resposta.Content.ReadAsStringAsync());
        return (await resposta.Content.ReadFromJsonAsync<NovidadeV1>())!;
    }

    private static async Task<string[]> SituacoesAsync(HttpClient admin)
        => (await admin.GetFromJsonAsync<NovidadeV1[]>(Admin))!.Select(n => $"{n.Versao} {n.Situacao}").ToArray();

    private static async Task<JsonNode> CorpoAsync(HttpResponseMessage resposta) => JsonNode.Parse(await resposta.Content.ReadAsStringAsync())!;

    [Fact]
    public async Task So_o_admin_lista_cria_altera_e_exclui()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Acme");
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestora");
        var (dev, _) = await _api.UsuarioAsync(admin, "dev", Papeis.Dev, empresa.Id);
        var criada = await CriarAsync(admin, Envio("9"));

        foreach (var (quem, cliente, esperado) in new[] { ("gestor", gestor, HttpStatusCode.Forbidden), ("dev", dev, HttpStatusCode.Forbidden), ("anônimo", _api.CreateClient(), HttpStatusCode.Unauthorized) })
        {
            Assert.Equal((quem, esperado), (quem, (await cliente.GetAsync(Admin)).StatusCode));
            Assert.Equal((quem, esperado), (quem, (await cliente.PostAsJsonAsync(Admin, Envio("10"))).StatusCode));
            Assert.Equal((quem, esperado), (quem, (await cliente.PutAsJsonAsync($"{Admin}/{criada.Id}", Envio("9", revisao: 1, titulo: "Outro"))).StatusCode));
            Assert.Equal((quem, esperado), (quem, (await cliente.DeleteAsync($"{Admin}/{criada.Id}?revisao=1")).StatusCode));
        }

        var intacta = Assert.Single((await admin.GetFromJsonAsync<NovidadeV1[]>(Admin))!);
        Assert.Equal(("9", "Mais perto de quem usa", 1, "admin", NovidadesV1.VaiSair), (intacta.Versao, intacta.Titulo, intacta.Revisao, intacta.AlteradaPor, intacta.Situacao));

        var alterada = await (await admin.PutAsJsonAsync($"{Admin}/{criada.Id}", Envio("9.1", revisao: 1, titulo: " Outro "))).EnsureSuccessStatusCode().Content.ReadFromJsonAsync<NovidadeV1>();
        Assert.Equal(("9.1", "Outro", 2), (alterada!.Versao, alterada.Titulo, alterada.Revisao));
        Assert.Equal(["novo", "correcao"], alterada.Itens.Select(i => i.Tipo));

        Assert.Equal(HttpStatusCode.BadRequest, (await admin.DeleteAsync($"{Admin}/{criada.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.DeleteAsync($"{Admin}/{criada.Id}?revisao=2")).StatusCode);
        Assert.Empty((await admin.GetFromJsonAsync<NovidadeV1[]>(Admin))!);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.DeleteAsync($"{Admin}/{criada.Id}?revisao=2")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PutAsJsonAsync($"{Admin}/{criada.Id}", Envio("9", revisao: 2))).StatusCode);
    }

    [Fact]
    public async Task A_rota_publica_so_devolve_as_visiveis_sem_dizer_quem_alterou()
    {
        var admin = await _api.AdminAsync();
        await CriarAsync(admin, Envio("8"));
        var rascunho = await CriarAsync(admin, Envio("9", noSite: false, titulo: "Segredo da nove"));

        var visitante = _api.CreateClient();
        var texto = await visitante.GetStringAsync(Publica);
        Assert.DoesNotContain("Segredo da nove", texto, StringComparison.Ordinal);
        Assert.DoesNotContain("admin", texto, StringComparison.Ordinal);
        Assert.Equal("8", Assert.Single((await visitante.GetFromJsonAsync<NovidadePublicaV1[]>(Publica))!).Versao);

        (await admin.PutAsJsonAsync($"{Admin}/{rascunho.Id}", Envio("9", noSite: true, revisao: 1))).EnsureSuccessStatusCode();
        Assert.Equal(["9", "8"], (await visitante.GetFromJsonAsync<NovidadePublicaV1[]>(Publica))!.Select(n => n.Versao));
        (await admin.PutAsJsonAsync($"{Admin}/{rascunho.Id}", Envio("9", noSite: false, revisao: 2))).EnsureSuccessStatusCode();
        Assert.Equal(["8"], (await visitante.GetFromJsonAsync<NovidadePublicaV1[]>(Publica))!.Select(n => n.Versao));
    }

    [Fact]
    public async Task Publicar_muda_a_situacao_sem_editar_o_cadastro_e_com_o_github_fora_do_ar_nada_regride()
    {
        Publicar("v7", "v8");
        var admin = await _api.AdminAsync();
        foreach (var versao in new[] { "9", "7", "8" })
            await CriarAsync(admin, Envio(versao));
        Assert.Equal(["9 vai-sair", "8 em-producao", "7 ja-saiu"], await SituacoesAsync(admin));
        var visitante = _api.CreateClient();
        Assert.Equal("janeiro de 2027", (await visitante.GetFromJsonAsync<NovidadePublicaV1[]>(Publica))![0].Previsao);

        // A 9 sai: quem descobre é a rota pública, sem ninguém editar nada.
        Publicar("v7", "v8", "v9");
        string[] depois = ["9 em-producao", "8 ja-saiu", "7 ja-saiu"];
        var publicas = (await visitante.GetFromJsonAsync<NovidadePublicaV1[]>(Publica))!;
        Assert.Equal(depois, publicas.Select(n => $"{n.Versao} {n.Situacao}"));
        Assert.Equal((new DateTimeOffset(2027, 1, 3, 12, 0, 0, TimeSpan.Zero), null), (publicas[0].SaiuEm, publicas[0].Previsao));

        _api.GitHub.ForaDoAr = true;
        EsquecerAsReleases();
        Assert.Equal(depois, await SituacoesAsync(admin));
        Assert.Equal(depois, (await visitante.GetFromJsonAsync<NovidadePublicaV1[]>(Publica))!.Select(n => $"{n.Versao} {n.Situacao}"));

        // De volta, e com a release da 9 retirada: ela já tinha saído.
        _api.GitHub.ForaDoAr = false;
        Publicar("v7", "v8");
        Assert.Equal(depois, await SituacoesAsync(admin));
        // O cadastro continua na revisão em que o admin o deixou.
        Assert.All((await admin.GetFromJsonAsync<NovidadeV1[]>(Admin))!, n => Assert.Equal(1, n.Revisao));
    }

    [Fact]
    public async Task A_versao_publicada_sem_novidade_tira_a_anterior_da_producao_tambem_sem_o_github()
    {
        Publicar("v8");
        var admin = await _api.AdminAsync();
        await CriarAsync(admin, Envio("8"));
        Assert.Equal(["8 em-producao"], await SituacoesAsync(admin));

        Publicar("v8", "v8.1");
        Assert.Equal(["8 ja-saiu"], await SituacoesAsync(admin));
        _api.GitHub.ForaDoAr = true;
        EsquecerAsReleases();
        Assert.Equal(["8 ja-saiu"], await SituacoesAsync(admin));
    }

    [Fact]
    public async Task O_rascunho_em_producao_nao_aparece_nem_devolve_o_posto_a_anterior()
    {
        Publicar("v8", "v9");
        var admin = await _api.AdminAsync();
        await CriarAsync(admin, Envio("8"));
        await CriarAsync(admin, Envio("9", noSite: false));

        var visivel = Assert.Single((await _api.CreateClient().GetFromJsonAsync<NovidadePublicaV1[]>(Publica))!);
        Assert.Equal(("8", NovidadesV1.JaSaiu), (visivel.Versao, visivel.Situacao));
    }

    [Fact]
    public async Task As_versoes_9_e_9_1_valem_em_ordem_de_numero_e_sem_repetir()
    {
        Publicar("v9", "v9.1");
        var admin = await _api.AdminAsync();
        foreach (var versao in new[] { "9.9", "9", "9.10", "9.1" })
            await CriarAsync(admin, Envio(versao));
        Assert.Equal(["9.10 vai-sair", "9.9 vai-sair", "9.1 em-producao", "9 ja-saiu"], await SituacoesAsync(admin));

        // A 9.0 é a 9: nem criar, nem renomear outra para ela.
        var repetida = await admin.PostAsJsonAsync(Admin, Envio("9.0"));
        Assert.Equal(HttpStatusCode.Conflict, repetida.StatusCode);
        var corpo = await CorpoAsync(repetida);
        Assert.Equal("A versão 9 já tem novidade: altere a que existe.", corpo["detail"]!.GetValue<string>());
        Assert.Equal("9", corpo["atual"]!["versao"]!.GetValue<string>());
        var dez = (await admin.GetFromJsonAsync<NovidadeV1[]>(Admin))![0];
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutAsJsonAsync($"{Admin}/{dez.Id}", Envio("9.9", revisao: 1))).StatusCode);

        // Quatro criações da mesma versão ao mesmo tempo: uma entra.
        var juntas = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => admin.PostAsJsonAsync(Admin, Envio("10"))));
        Assert.Single(juntas, r => r.StatusCode == HttpStatusCode.Created);
        Assert.Equal(3, juntas.Count(r => r.StatusCode == HttpStatusCode.Conflict));
        Assert.Equal(5, (await SituacoesAsync(admin)).Length);
    }

    [Fact]
    public async Task O_numero_da_versao_que_ja_saiu_nao_muda_mas_o_texto_sim()
    {
        var admin = await _api.AdminAsync();
        var nove = await CriarAsync(admin, Envio("9"));
        // Saiu depois de a tela ser aberta: a alteração confere de novo.
        Publicar("v9");

        var recusa = await admin.PutAsJsonAsync($"{Admin}/{nove.Id}", Envio("10", revisao: 1));
        Assert.Equal(HttpStatusCode.BadRequest, recusa.StatusCode);
        Assert.Contains("a 9 já saiu", (await CorpoAsync(recusa))["detail"]!.GetValue<string>(), StringComparison.Ordinal);
        (await admin.PutAsJsonAsync($"{Admin}/{nove.Id}", Envio("9", revisao: 1, titulo: "Título novo"))).EnsureSuccessStatusCode();
        var lida = Assert.Single((await admin.GetFromJsonAsync<NovidadeV1[]>(Admin))!);
        Assert.Equal(("9", "Título novo", NovidadesV1.EmProducao), (lida.Versao, lida.Titulo, lida.Situacao));
    }

    [Fact]
    public async Task A_segunda_edicao_recebe_conflito_e_nao_apaga_a_primeira()
    {
        var admin = await _api.AdminAsync();
        var criada = await CriarAsync(admin, Envio("9"));
        var rota = $"{Admin}/{criada.Id}";
        // As duas abriram a tela na mesma revisão; a versão sair no meio não atrapalha nenhuma.
        Publicar("v9");
        (await admin.PutAsJsonAsync(rota, Envio("9", revisao: 1, titulo: "A primeira"))).EnsureSuccessStatusCode();

        var segunda = await admin.PutAsJsonAsync(rota, Envio("9", revisao: 1, titulo: "A segunda"));
        Assert.Equal(HttpStatusCode.Conflict, segunda.StatusCode);
        var atual = (await CorpoAsync(segunda))["atual"]!;
        Assert.Equal(("A primeira", 2), (atual["titulo"]!.GetValue<string>(), atual["revisao"]!.GetValue<int>()));
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"{rota}?revisao=1")).StatusCode);
        Assert.Equal("A primeira", Assert.Single((await admin.GetFromJsonAsync<NovidadeV1[]>(Admin))!).Titulo);

        var juntas = await Task.WhenAll(Enumerable.Range(0, 4).Select(i => admin.PutAsJsonAsync(rota, Envio("9", revisao: 2, titulo: $"Junta {i}"))));
        Assert.Single(juntas, r => r.StatusCode == HttpStatusCode.OK);
        Assert.Equal(3, juntas.Count(r => r.StatusCode == HttpStatusCode.Conflict));
    }

    [Fact]
    public async Task O_corpo_com_html_ou_campo_desconhecido_e_recusado()
    {
        var admin = await _api.AdminAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync(Admin, Envio("9", titulo: "<b>Forte</b>"))).StatusCode);
        // A situação não se grava: quem a manda não fica achando que gravou.
        var corpo = new StringContent("""{ "versao": "9", "titulo": "Nove", "situacao": "em-producao" }""", Encoding.UTF8, "application/json");
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync(Admin, corpo)).StatusCode);
        Assert.Empty(await SituacoesAsync(admin));
    }

    /// <summary>A API publicada antes do <c>Novidades.sql</c>: só as rotas de Novidades respondem 503, e só o admin lê o que falta no banco.</summary>
    [Fact]
    public async Task Sem_a_tabela_so_as_rotas_de_novidades_respondem_503()
    {
        var admin = await _api.AdminAsync();
        using (var escopo = _api.Services.CreateScope())
        {
            var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
            await db.Database.ExecuteSqlRawAsync("DROP TABLE Novidades");
            await _api.Services.GetRequiredService<EsquemaDoBanco>().VerificarAsync(db, NullLogger.Instance);
        }

        var recusa = await admin.GetAsync(Admin);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, recusa.StatusCode);
        Assert.Contains("a tabela Novidades", await recusa.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await admin.PostAsJsonAsync(Admin, Envio("9"))).StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await admin.PutAsJsonAsync($"{Admin}/1", Envio("9", revisao: 1))).StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await admin.DeleteAsync($"{Admin}/1?revisao=1")).StatusCode);
        var publica = await _api.CreateClient().GetAsync(Publica);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, publica.StatusCode);
        Assert.DoesNotContain("a tabela Novidades", await publica.Content.ReadAsStringAsync(), StringComparison.Ordinal);

        foreach (var rota in new[] { "/api/planos/precos", "/api/planos/venda", "/api/admin/leads", "/api/relatos", "/api/empresas", "/api/usuarios" })
            Assert.Equal((rota, HttpStatusCode.OK), (rota, (await admin.GetAsync(rota)).StatusCode));
    }

    /// <summary>O GitHub que não responde não segura a página: passado o limite, vale o gravado.</summary>
    [Fact]
    public async Task O_github_que_nao_responde_nao_segura_a_pagina()
    {
        using var api = new ApiDeTeste(configurarServicos: s => s.AddHttpClient(ReleasesDoDevKit.NomeDoCliente).ConfigurePrimaryHttpMessageHandler(() => new GitHubParado()));
        var admin = await api.AdminAsync();
        await CriarAsync(admin, Envio("9"));

        var leitura = api.CreateClient().GetFromJsonAsync<NovidadePublicaV1[]>(Publica);
        Assert.Same(leitura, await Task.WhenAny(leitura, Task.Delay(TimeSpan.FromSeconds(30))));
        Assert.Equal(NovidadesV1.VaiSair, Assert.Single((await leitura)!).Situacao);
    }

    private sealed class GitHubParado : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            await Task.Delay(Timeout.Infinite, cancellationToken);
            throw new InvalidOperationException("nunca responde");
        }
    }
}
