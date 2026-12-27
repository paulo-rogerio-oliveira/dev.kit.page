using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Api.Tests;

/// <summary>Os produtos do usuário e as Rules deles (new-sync, item 8), pelas rotas reais: cada um só alcança os seus.</summary>
public sealed class ProdutosApiTests : IDisposable
{
    private const string Fiscal = "UAU 2.0 — Fiscal e NFS-e (Reforma Tributária)";
    private readonly ApiDeTeste _api = new();
    public void Dispose() => _api.Dispose();

    private static async Task<T> LerAsync<T>(Task<HttpResponseMessage> chamada, HttpStatusCode esperado = HttpStatusCode.OK)
    {
        var resposta = await chamada;
        Assert.True(resposta.StatusCode == esperado, $"{(int)resposta.StatusCode}: {await resposta.Content.ReadAsStringAsync()}");
        return (await resposta.Content.ReadFromJsonAsync<T>())!;
    }

    private static Task<ProdutoDoUsuarioV1> CriarAsync(HttpClient quem, string nome)
        => LerAsync<ProdutoDoUsuarioV1>(quem.PostAsJsonAsync("/api/produtos", new EnvioDoProdutoV1(nome, "Descrição")), HttpStatusCode.Created);

    private static Task<RuleDoProdutoV1> CriarRuleAsync(HttpClient quem, long produto, string descricao = "Nomes das rotas")
        => LerAsync<RuleDoProdutoV1>(quem.PostAsJsonAsync($"/api/produtos/{produto}/rules", new EnvioDaRuleDoProdutoV1(descricao, "Use minúsculas.", Obrigatoria: true)), HttpStatusCode.Created);

    [Fact]
    public async Task O_dono_cria_le_altera_e_exclui_com_a_versao_lida()
    {
        var admin = await _api.AdminAsync();
        var produto = await CriarAsync(admin, Fiscal);
        Assert.Equal((Fiscal, 1), (produto.Nome, produto.Versao));
        var rule = await CriarRuleAsync(admin, produto.Id);
        Assert.Equal((1, true, "Use minúsculas."), (rule.Versao, rule.Obrigatoria, rule.Conteudo));

        // O mesmo nome, com outra caixa, é conflito e devolve o que existe; a mesma chave também.
        var repetido = await admin.PostAsJsonAsync("/api/produtos", new EnvioDoProdutoV1(Fiscal.ToUpperInvariant()));
        Assert.Equal(HttpStatusCode.Conflict, repetido.StatusCode);
        Assert.Equal(produto.Id, JsonNode.Parse(await repetido.Content.ReadAsStringAsync())!["atual"]!["id"]!.GetValue<long>());
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync($"/api/produtos/{produto.Id}/rules", new EnvioDaRuleDoProdutoV1("Nomes das rotas", "Outra."))).StatusCode);

        // Na lista a Rule vem sem o conteúdo; no detalhe, com ele.
        Assert.Null(Assert.Single(Assert.Single((await admin.GetFromJsonAsync<ProdutoDoUsuarioV1[]>("/api/produtos"))!).Rules).Conteudo);
        Assert.Equal("Use minúsculas.", Assert.Single((await admin.GetFromJsonAsync<ProdutoDoUsuarioV1>($"/api/produtos/{produto.Id}"))!.Rules).Conteudo);

        // Alterar: o campo nulo preserva, e a versão velha é conflito com o gravado.
        var alterado = await LerAsync<ProdutoDoUsuarioV1>(admin.PutAsJsonAsync($"/api/produtos/{produto.Id}", new EnvioDoProdutoV1("Fiscal", null, 1)));
        Assert.Equal(("Fiscal", "Descrição", 2), (alterado.Nome, alterado.Descricao, alterado.Versao));
        var velho = await admin.PutAsJsonAsync($"/api/produtos/{produto.Id}", new EnvioDoProdutoV1("Outro", null, 1));
        Assert.Equal(HttpStatusCode.Conflict, velho.StatusCode);
        Assert.Equal(2, JsonNode.Parse(await velho.Content.ReadAsStringAsync())!["atual"]!["versao"]!.GetValue<int>());
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync($"/api/produtos/{produto.Id}", new EnvioDoProdutoV1("Outro"))).StatusCode);

        var rota = $"/api/produtos/{produto.Id}/rules/{rule.Id}";
        var mudada = await LerAsync<RuleDoProdutoV1>(admin.PutAsJsonAsync(rota, new EnvioDaRuleDoProdutoV1(null, "Novo texto.", 1)));
        Assert.Equal((2, rule.Chave, "Nomes das rotas", "Novo texto.", true), (mudada.Versao, mudada.Chave, mudada.Descricao, mudada.Conteudo, mudada.Obrigatoria));
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutAsJsonAsync(rota, new EnvioDaRuleDoProdutoV1(null, "Atrasado.", 1))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync(rota + "?versao=1")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.DeleteAsync(rota)).StatusCode);

        // Duas alterações ao mesmo tempo com a mesma versão: uma grava.
        var juntas = await Task.WhenAll(Enumerable.Range(0, 4).Select(i => admin.PutAsJsonAsync(rota, new EnvioDaRuleDoProdutoV1(null, $"Texto {i}", 2))));
        Assert.Single(juntas, r => r.StatusCode == HttpStatusCode.OK);
        Assert.Equal(3, juntas.Count(r => r.StatusCode == HttpStatusCode.Conflict));

        var excluida = await LerAsync<RuleDoProdutoV1>(admin.DeleteAsync(rota + "?versao=3"));
        Assert.NotNull(excluida.ExcluidaEm);
        Assert.Null(excluida.Conteudo);
        Assert.Empty(Assert.Single((await admin.GetFromJsonAsync<ProdutoDoUsuarioV1[]>("/api/produtos"))!).Rules);
        Assert.NotNull(Assert.Single(Assert.Single((await admin.GetFromJsonAsync<ProdutoDoUsuarioV1[]>("/api/produtos?excluidos=true"))!).Rules).ExcluidaEm);
    }

    [Fact]
    public async Task A_marca_de_exclusao_chega_a_outra_maquina_e_o_nome_volta_a_ficar_livre()
    {
        var admin = await _api.AdminAsync();
        var produto = await CriarAsync(admin, "Portal");
        await CriarRuleAsync(admin, produto.Id);
        var marco = Uri.EscapeDataString(DateTimeOffset.UtcNow.ToString("O"));
        Assert.Empty((await admin.GetFromJsonAsync<ProdutoDoUsuarioV1[]>($"/api/produtos?desde={marco}&excluidos=true"))!);

        var exclusao = await LerAsync<ExclusaoDoProdutoV1>(admin.DeleteAsync($"/api/produtos/{produto.Id}?versao=1"));
        Assert.Empty(exclusao.Projetos);
        Assert.Empty((await admin.GetFromJsonAsync<ProdutoDoUsuarioV1[]>("/api/produtos"))!);
        var marcado = Assert.Single((await admin.GetFromJsonAsync<ProdutoDoUsuarioV1[]>($"/api/produtos?desde={marco}&excluidos=true"))!);
        Assert.NotNull(marcado.ExcluidoEm);
        Assert.NotNull(Assert.Single(marcado.Rules).ExcluidaEm);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.DeleteAsync($"/api/produtos/{produto.Id}?versao=2")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PutAsJsonAsync($"/api/produtos/{produto.Id}", new EnvioDoProdutoV1("Volta", null, 2))).StatusCode);

        // O texto da Rule excluída não fica no banco.
        await using (var escopo = _api.Services.CreateAsyncScope())
            Assert.Empty((await escopo.ServiceProvider.GetRequiredService<DevKitPageDb>().RulesDosProdutos.SingleAsync()).Conteudo);
        Assert.NotEqual(produto.Id, (await CriarAsync(admin, "portal")).Id);
    }

    [Fact]
    public async Task Excluir_o_produto_em_uso_avisa_os_projetos_e_nao_os_quebra()
    {
        var admin = await _api.AdminAsync();
        var (ana, _) = await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);
        var produto = await CriarAsync(ana, Fiscal);
        static EnvioDeProjetoV1 Projeto(string slug, params string[] produtos) => new(slug, $"Projeto {slug}", "usuario", "", ["https://github.com/acme/portal"],
            $"feature/dev/projeto-{slug}", false, "O que fazer", [], true, 1, "main", "rascunho", null, [], Produtos: produtos);
        var usa = await LerAsync<ProjetoV1>(ana.PutAsJsonAsync("/api/projetos", Projeto("usa", "Outro", Fiscal)), HttpStatusCode.Created);
        await LerAsync<ProjetoV1>(ana.PutAsJsonAsync("/api/projetos", Projeto("nao-usa", "Outro")), HttpStatusCode.Created);
        // O projeto de outra pessoa com o mesmo produto não aparece no aviso.
        await LerAsync<ProjetoV1>(admin.PutAsJsonAsync("/api/projetos", Projeto("alheio", Fiscal)), HttpStatusCode.Created);

        Assert.Equal(["usa"], (await ana.GetFromJsonAsync<ProjetoComProdutoV1[]>($"/api/produtos/{produto.Id}/projetos"))!.Select(p => p.Slug));
        var aviso = await ana.DeleteAsync($"/api/produtos/{produto.Id}?versao=1");
        Assert.Equal(HttpStatusCode.Conflict, aviso.StatusCode);
        var problema = JsonNode.Parse(await aviso.Content.ReadAsStringAsync())!;
        Assert.Equal(ProdutosV1.CodigoEmUso, problema["codigo"]!.GetValue<string>());
        Assert.Equal("usa", Assert.Single(problema["projetos"]!.AsArray())!["slug"]!.GetValue<string>());
        Assert.Contains("Projeto usa", problema["detail"]!.GetValue<string>());
        Assert.Single((await ana.GetFromJsonAsync<ProdutoDoUsuarioV1[]>("/api/produtos"))!);

        var exclusao = await LerAsync<ExclusaoDoProdutoV1>(ana.DeleteAsync($"/api/produtos/{produto.Id}?versao=1&confirmar=true"));
        Assert.Equal(["usa"], exclusao.Projetos.Select(p => p.Slug));
        var depois = (await ana.GetFromJsonAsync<ProjetoV1>($"/api/projetos/{usa.Id}"))!;
        Assert.Equal((usa.Versao, "Outro", Fiscal), (depois.Versao, depois.Produtos![0], depois.Produtos[1]));
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync($"/api/projetos/{usa.Id}", Projeto("usa", "Outro", Fiscal) with { Versao = usa.Versao })).StatusCode);
    }

    [Fact]
    public async Task Os_projetos_de_todos_os_produtos_vem_numa_leitura_so_e_so_os_que_a_pessoa_ve()
    {
        var admin = await _api.AdminAsync();
        var (ana, _) = await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);
        Assert.Empty((await ana.GetFromJsonAsync<UsoDoProdutoV1[]>("/api/produtos/projetos"))!);
        var (fiscal, portal) = (await CriarAsync(ana, Fiscal), await CriarAsync(ana, "Portal"));
        var excluido = await CriarAsync(ana, "Antigo");
        await LerAsync<ExclusaoDoProdutoV1>(ana.DeleteAsync($"/api/produtos/{excluido.Id}?versao=1"));
        static EnvioDeProjetoV1 Projeto(string slug, params string[] produtos) => new(slug, $"Projeto {slug}", "usuario", "", ["https://github.com/acme/portal"],
            $"feature/dev/projeto-{slug}", false, "O que fazer", [], true, 1, "main", "rascunho", null, [], Produtos: produtos);
        await LerAsync<ProjetoV1>(ana.PutAsJsonAsync("/api/projetos", Projeto("b-usa", Fiscal.ToUpperInvariant(), "Antigo")), HttpStatusCode.Created);
        await LerAsync<ProjetoV1>(ana.PutAsJsonAsync("/api/projetos", Projeto("a-usa", Fiscal)), HttpStatusCode.Created);
        await LerAsync<ProjetoV1>(admin.PutAsJsonAsync("/api/projetos", Projeto("alheio", Fiscal, "Portal")), HttpStatusCode.Created);

        var usos = (await ana.GetFromJsonAsync<UsoDoProdutoV1[]>("/api/produtos/projetos"))!;
        Assert.Equal([fiscal.Id, portal.Id], usos.Select(u => u.Produto));
        Assert.Equal(["a-usa", "b-usa"], usos[0].Projetos.Select(p => p.Slug));
        Assert.Empty(usos[1].Projetos);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.CreateClient().GetAsync("/api/produtos/projetos")).StatusCode);
    }

    /// <summary>A Rule inativa (new-sync, item 11) fica no site com o texto; para a máquina, que não pede as inativas, ela foi excluída.</summary>
    [Fact]
    public async Task A_rule_inativa_fica_no_site_e_sai_das_maquinas_ate_ser_ativada()
    {
        var admin = await _api.AdminAsync();
        var produto = await CriarAsync(admin, "Portal");
        var rule = await CriarRuleAsync(admin, produto.Id);
        Assert.True(rule.Ativa);
        var rota = $"/api/produtos/{produto.Id}/rules/{rule.Id}";
        async Task<RuleDoProdutoV1?> NaListaAsync(string consulta) => Assert.Single((await admin.GetFromJsonAsync<ProdutoDoUsuarioV1[]>("/api/produtos" + consulta))!).Rules.SingleOrDefault();
        async Task<RuleDoProdutoV1> NoDetalheAsync(string consulta) => Assert.Single((await admin.GetFromJsonAsync<ProdutoDoUsuarioV1>($"/api/produtos/{produto.Id}{consulta}"))!.Rules);

        var marco = Uri.EscapeDataString(DateTimeOffset.UtcNow.ToString("O"));
        var inativa = await LerAsync<RuleDoProdutoV1>(admin.PutAsJsonAsync(rota, new EnvioDaRuleDoProdutoV1(null, null, 1, Ativa: false)));
        Assert.Equal((2, false, "Use minúsculas.", null), (inativa.Versao, inativa.Ativa, inativa.Conteudo, inativa.ExcluidaEm));

        // Para a máquina: fora da lista e, com as excluídas, marcada e sem o texto; também para quem só pede o que mudou.
        Assert.Null(await NaListaAsync(""));
        Assert.Equal((inativa.AlteradaEm, null), ((await NaListaAsync($"?excluidos=true&desde={marco}"))!.ExcluidaEm, (await NoDetalheAsync("")).Conteudo));
        Assert.NotNull((await NoDetalheAsync("")).ExcluidaEm);
        // Para o site: inativa, viva e com o texto.
        Assert.Equal((false, null), ((await NaListaAsync("?inativas=true"))!.Ativa, (await NaListaAsync("?inativas=true"))!.ExcluidaEm));
        Assert.Equal((false, "Use minúsculas.", null), ((await NoDetalheAsync("?inativas=true")).Ativa, (await NoDetalheAsync("?inativas=true")).Conteudo, (await NoDetalheAsync("?inativas=true")).ExcluidaEm));

        // A mesma chave vinda de uma máquina não cria outra, e a mensagem diz onde ativar.
        var repetida = await admin.PostAsJsonAsync($"/api/produtos/{produto.Id}/rules", new EnvioDaRuleDoProdutoV1("Nomes das rotas", "Outra."));
        Assert.Equal(HttpStatusCode.Conflict, repetida.StatusCode);
        Assert.Contains("inativa", JsonNode.Parse(await repetida.Content.ReadAsStringAsync())!["detail"]!.GetValue<string>());

        // O corpo do dev.kit de hoje (EnvioDaRuleDoProduto do git.kit), literal: sem o campo ativa, a Rule continua inativa.
        const string doCliente = """{"descricao":"Nomes das rotas","conteudo":"Texto da máquina.","versao":2,"chave":null,"stack":"","repositorio":"","obrigatoria":true,"somenteComWorkItem":false,"instrucaoDoAgente":false}""";
        var daMaquina = await LerAsync<RuleDoProdutoV1>(admin.PutAsync(rota, new StringContent(doCliente, Encoding.UTF8, "application/json")));
        Assert.Equal((3, false, "Texto da máquina."), (daMaquina.Versao, daMaquina.Ativa, daMaquina.Conteudo));
        Assert.Null(await NaListaAsync(""));
        // O campo nulo também preserva; ativada, ela volta às máquinas com o texto.
        Assert.False((await LerAsync<RuleDoProdutoV1>(admin.PutAsJsonAsync(rota, new EnvioDaRuleDoProdutoV1(null, "Novo texto.", 3)))).Ativa);
        await LerAsync<RuleDoProdutoV1>(admin.PutAsJsonAsync(rota, new EnvioDaRuleDoProdutoV1(null, null, 4, Ativa: true)));
        Assert.Equal(("Novo texto.", null), ((await NoDetalheAsync("")).Conteudo, (await NaListaAsync("?excluidos=true"))!.ExcluidaEm));
    }

    /// <summary>Visitante, teste, individual no Básico, assinante, usuário de empresa, gestor e admin: ninguém alcança o produto do outro.</summary>
    [Fact]
    public async Task Cada_papel_so_ve_e_altera_o_proprio_cadastro()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Acme");
        var (ana, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@acme.com");
        var (bia, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "bia@acme.com");
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestor@acme.com");
        var (assinante, _) = await _api.UsuarioAsync(admin, "rui.assinante", Papeis.Dev);
        var (individual, _) = await _api.UsuarioAsync(admin, "eva.basico", Papeis.Dev);
        await _api.DefinirPlanoAsync("eva.basico", PlanosV1.Basico);
        var teste = await _api.ContaDeTesteAsync("teste@solo.com");

        var produto = await CriarAsync(ana, "Portal");
        var rule = await CriarRuleAsync(ana, produto.Id);
        var rota = $"/api/produtos/{produto.Id}";
        async Task<HttpStatusCode[]> TentarAsync(HttpClient quem) =>
        [
            (await quem.GetAsync(rota)).StatusCode, (await quem.GetAsync(rota + "/projetos")).StatusCode,
            (await quem.PutAsJsonAsync(rota, new EnvioDoProdutoV1("Meu", null, 1))).StatusCode, (await quem.DeleteAsync(rota + "?versao=1&confirmar=true")).StatusCode,
            (await quem.PostAsJsonAsync(rota + "/rules", new EnvioDaRuleDoProdutoV1("Intrusa", "x"))).StatusCode,
            (await quem.PutAsJsonAsync($"{rota}/rules/{rule.Id}", new EnvioDaRuleDoProdutoV1(null, "x", 1))).StatusCode,
            (await quem.DeleteAsync($"{rota}/rules/{rule.Id}?versao=1")).StatusCode,
        ];

        Assert.All(await TentarAsync(_api.CreateClient()), s => Assert.Equal(HttpStatusCode.Unauthorized, s));
        Assert.All(await TentarAsync(individual), s => Assert.Equal(HttpStatusCode.Forbidden, s));
        Assert.Equal(PlanosV1.CodigoPlanoBasico, JsonNode.Parse(await (await individual.GetAsync("/api/produtos")).Content.ReadAsStringAsync())!["codigo"]!.GetValue<string>());
        // A conta de teste segue o plano dela, como nos projetos; nunca alcança o produto do outro.
        var projetosDoTeste = (await teste.GetAsync("/api/projetos")).StatusCode;
        Assert.Equal(projetosDoTeste, (await teste.GetAsync("/api/produtos")).StatusCode);
        Assert.All(await TentarAsync(teste), s => Assert.Equal(projetosDoTeste == HttpStatusCode.OK ? HttpStatusCode.NotFound : HttpStatusCode.Forbidden, s));

        foreach (var outro in new[] { bia, gestor, assinante, admin })
        {
            Assert.Empty((await outro.GetFromJsonAsync<ProdutoDoUsuarioV1[]>("/api/produtos?excluidos=true"))!);
            Assert.All(await TentarAsync(outro), s => Assert.Equal(HttpStatusCode.NotFound, s));
            // E o mesmo nome no cadastro de cada um não conflita. A Rule da Ana pelo produto do outro também não abre.
            var dele = await CriarAsync(outro, "Portal");
            Assert.Equal(HttpStatusCode.NotFound, (await outro.DeleteAsync($"/api/produtos/{dele.Id}/rules/{rule.Id}?versao=1")).StatusCode);
        }

        var intacto = (await ana.GetFromJsonAsync<ProdutoDoUsuarioV1>(rota))!;
        Assert.Equal((1, "Portal", 1, "Use minúsculas."), (intacto.Versao, intacto.Nome, Assert.Single(intacto.Rules).Versao, intacto.Rules[0].Conteudo));
    }

    [Fact]
    public async Task Quem_tem_empresa_segue_com_as_rules_dela_e_o_cadastro_pessoal_nao_as_muda()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Acme");
        var (ana, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@acme.com");
        var (bia, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "bia@acme.com");
        var regra = FormatosDoCatalogo.ExportarPlan(new PlanDoCatalogo("nomes-das-rotas", "Nomes das rotas", "A da empresa.", "", false, false, false, Produto: "Portal"));
        var publicada = await LerAsync<PublicacaoFeitaV1>(bia.PostAsJsonAsync("/api/catalogo/empresa", new PublicacaoV1(TiposDeItem.Plan, "nomes-das-rotas", "Regra", regra)), HttpStatusCode.Created);
        (await ana.PostAsync($"/api/catalogo/empresa/{publicada.Id}/assinatura", null)).EnsureSuccessStatusCode();
        async Task<string[]> CatalogoAsync()
            => [await ana.GetStringAsync("/api/catalogo/empresa"), await ana.GetStringAsync("/api/catalogo/empresa/assinados"), await bia.GetStringAsync("/api/catalogo/empresa")];

        var antes = await CatalogoAsync();
        Assert.Contains("A da empresa.", antes[1]);
        // O mesmo produto e a mesma chave no cadastro pessoal, criados e excluídos.
        var produto = await CriarAsync(ana, "Portal");
        await CriarRuleAsync(ana, produto.Id);
        await LerAsync<ExclusaoDoProdutoV1>(ana.DeleteAsync($"/api/produtos/{produto.Id}?versao=1"));
        Assert.Equal(antes, await CatalogoAsync());
        Assert.Empty((await bia.GetFromJsonAsync<ProdutoDoUsuarioV1[]>("/api/produtos?excluidos=true"))!);
    }

    [Fact]
    public async Task O_envio_invalido_e_recusado_com_o_campo()
    {
        var admin = await _api.AdminAsync();
        var produto = await CriarAsync(admin, "Portal");
        async Task RecusaAsync(Task<HttpResponseMessage> chamada, string motivo)
        {
            var resposta = await chamada;
            Assert.Equal(HttpStatusCode.BadRequest, resposta.StatusCode);
            Assert.Contains(motivo, JsonNode.Parse(await resposta.Content.ReadAsStringAsync())!["detail"]!.GetValue<string>());
        }

        await RecusaAsync(admin.PostAsJsonAsync("/api/produtos", new EnvioDoProdutoV1("<script>")), "nome");
        await RecusaAsync(admin.PostAsJsonAsync("/api/produtos", new EnvioDoProdutoV1("Novo", new string('d', 501))), "o limite é 500");
        await RecusaAsync(admin.PostAsJsonAsync($"/api/produtos/{produto.Id}/rules", new EnvioDaRuleDoProdutoV1("Regra", "token ghp_abcdefghijklmnopqrstuvwxyz0123456789")), "conteudo");
        await RecusaAsync(admin.PostAsJsonAsync($"/api/produtos/{produto.Id}/rules", new EnvioDaRuleDoProdutoV1("Regra", new string('é', 128 * 1024 + 1))), "256 KB");
        await RecusaAsync(admin.DeleteAsync($"/api/produtos/{produto.Id}"), "versao");
        // O texto no limite passa, mesmo com o acento escapado no JSON.
        await LerAsync<RuleDoProdutoV1>(admin.PostAsJsonAsync($"/api/produtos/{produto.Id}/rules", new EnvioDaRuleDoProdutoV1("Regra", new string('é', 128 * 1024))), HttpStatusCode.Created);
    }
}
