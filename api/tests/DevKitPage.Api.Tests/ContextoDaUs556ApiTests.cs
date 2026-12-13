using System.Net;
using System.Net.Http.Json;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Api.Tests;

/// <summary>Contribuições compatíveis da US556 sem trocar as permissões e os dados US550/663.</summary>
public sealed class ContextoDaUs556ApiTests : IDisposable
{
    private readonly ApiDeTeste _api = new();
    public void Dispose() => _api.Dispose();

    [Fact]
    public async Task Le_equipe_sem_participacao_mas_nao_amplia_edicao_e_sugestao_nunca_sobrescreve_instrucao()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (ana, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@a.com");
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestor.a");
        (await gestor.PutAsJsonAsync("/api/empresa/convencoes", new ConvencaoV1("time", "contexto.stack", "Angular", "Vendas"))).EnsureSuccessStatusCode();

        var composto = (await ana.GetFromJsonAsync<ContextoCompostoV1>("/api/contexto?equipe=Vendas"))!;
        Assert.Equal("vendas", composto.Equipe);
        Assert.Equal("", composto.Participacao); // leitura não cria nem finge aprovação de participação
        var instrucao = Assert.Single(composto.Itens);
        Assert.Equal(("equipe", "usuario", "Angular"), (instrucao.Nivel, instrucao.Origem, instrucao.Valor));
        Assert.Single((await ana.GetFromJsonAsync<ContextoV1[]>("/api/contexto/equipes/Vendas"))!);
        Assert.Equal(HttpStatusCode.Forbidden, (await ana.PutAsJsonAsync("/api/contexto",
            new GravacaoDeContextoV1("equipe", "contexto.stack", "não autorizado", "Vendas"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await ana.DeleteAsync($"/api/contexto/{instrucao.Id}")).StatusCode);

        var pedido = new GravacaoDeContextoV1("equipe", "contexto.stack", "Usar React", "Vendas", "agente");
        var resposta = await ana.PutAsJsonAsync("/api/contexto", pedido);
        resposta.EnsureSuccessStatusCode();
        var sugestao = (await resposta.Content.ReadFromJsonAsync<ContextoV1>())!;
        var reenvio = await ana.PutAsJsonAsync("/api/contexto", pedido);
        reenvio.EnsureSuccessStatusCode();
        Assert.Equal(sugestao, await reenvio.Content.ReadFromJsonAsync<ContextoV1>());
        var regras = (await ana.GetFromJsonAsync<ConvencaoV1[]>("/api/empresa/convencoes?time=Vendas"))!;
        Assert.Equal("Angular", Assert.Single(regras).Valor);
        var ambas = (await ana.GetFromJsonAsync<ConvencaoV1[]>("/api/empresa/convencoes?time=Vendas&origem=todas"))!;
        Assert.Equal(2, ambas.Length);
        Assert.Contains(ambas, c => c.Id == sugestao.Id && c.Origem == "agente" && c.Versao == sugestao.Versao);

        Assert.Equal(HttpStatusCode.Forbidden, (await ana.PostAsJsonAsync($"/api/contexto/{sugestao.Id}/promover", new PromocaoDeContextoV1(sugestao.Versao))).StatusCode);
        var velha = await gestor.PostAsJsonAsync($"/api/contexto/{sugestao.Id}/promover", new PromocaoDeContextoV1(sugestao.Versao + 1));
        Assert.Equal(HttpStatusCode.Conflict, velha.StatusCode);
        Assert.Equal(sugestao, (await velha.Content.ReadFromJsonAsync<ConflitoDeContextoV1>())!.Atual);
        (await gestor.PostAsJsonAsync($"/api/contexto/{sugestao.Id}/promover", new PromocaoDeContextoV1(sugestao.Versao))).EnsureSuccessStatusCode();
        var promovida = Assert.Single((await ana.GetFromJsonAsync<ConvencaoV1[]>("/api/empresa/convencoes?time=Vendas&origem=todas"))!);
        Assert.Equal((instrucao.Id, "usuario", "Usar React"), (promovida.Id!.Value, promovida.Origem!, promovida.Valor!));
        var visao = (await ana.GetFromJsonAsync<VisaoDoContextoV1>("/api/contexto/visao"))!;
        Assert.Empty(visao.Participantes);
        Assert.Empty(visao.EquipesPendentes);
        Assert.False(visao.EditaEmpresa);
    }

    [Fact]
    public async Task Edicao_e_exclusao_conferem_versao_sem_recriar_item_excluido_e_rotas_atuais_leem_mesmos_dados()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (ana, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@a.com");
        var pedido = new GravacaoDeContextoV1("usuario", "contexto.testes", "versão um");
        var criacao = await ana.PutAsJsonAsync("/api/contexto", pedido);
        criacao.EnsureSuccessStatusCode();
        var inicial = (await criacao.Content.ReadFromJsonAsync<ContextoV1>())!;
        Assert.Equal(1, inicial.Versao);
        var edicao = await ana.PutAsJsonAsync("/api/contexto", pedido with { Valor = "versão dois", VersaoEsperada = inicial.Versao });
        edicao.EnsureSuccessStatusCode();
        var atual = (await edicao.Content.ReadFromJsonAsync<ContextoV1>())!;
        Assert.Equal((inicial.Id, 2), (atual.Id, atual.Versao));
        var conflito = await ana.PutAsJsonAsync("/api/contexto", pedido with { Valor = "texto obsoleto", VersaoEsperada = 1 });
        Assert.Equal(HttpStatusCode.Conflict, conflito.StatusCode);
        Assert.Equal(atual, (await conflito.Content.ReadFromJsonAsync<ConflitoDeContextoV1>())!.Atual);
        Assert.Equal(HttpStatusCode.Conflict, (await ana.DeleteAsync($"/api/contexto/{atual.Id}?versaoEsperada=1")).StatusCode);
        Assert.Equal("versão dois", Assert.Single((await ana.GetFromJsonAsync<ConvencaoV1[]>("/api/empresa/convencoes"))!).Valor);
        (await ana.DeleteAsync($"/api/contexto/{atual.Id}?versaoEsperada=2")).EnsureSuccessStatusCode();
        Assert.Empty((await ana.GetFromJsonAsync<ConvencaoV1[]>("/api/empresa/convencoes"))!);
        var excluido = await ana.PutAsJsonAsync("/api/contexto", pedido with { VersaoEsperada = 2 });
        Assert.Equal(HttpStatusCode.Conflict, excluido.StatusCode);
        Assert.Null((await excluido.Content.ReadFromJsonAsync<ConflitoDeContextoV1>())!.Atual);
        Assert.Empty((await ana.GetFromJsonAsync<ContextoCompostoV1>("/api/contexto"))!.Itens);
        (await ana.PutAsJsonAsync("/api/empresa/convencoes", new ConvencaoV1("usuario", "contexto.testes", "rota existente"))).EnsureSuccessStatusCode();
        Assert.Equal("rota existente", Assert.Single((await ana.GetFromJsonAsync<ContextoCompostoV1>("/api/contexto"))!.Itens).Valor);
    }

    [Fact]
    public async Task Admin_escolhe_usuario_da_empresa_e_outra_empresa_nao_le_nem_altera_o_item()
    {
        var admin = await _api.AdminAsync();
        var a = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var b = await ApiDeTeste.EmpresaAsync(admin, "Empresa B");
        var (ana, _) = await _api.DevPorAdesaoAsync(a.CodigoDeAdesao, "ana@a.com");
        var (bia, _) = await _api.DevPorAdesaoAsync(b.CodigoDeAdesao, "bia@b.com");
        var usuarios = (await admin.GetFromJsonAsync<UsuarioResumo[]>("/api/usuarios"))!;
        var anaId = usuarios.Single(u => u.Login == "ana@a.com").Id;
        var biaId = usuarios.Single(u => u.Login == "bia@b.com").Id;
        var rota = $"/api/admin/empresas/{a.Id}/contexto";
        var pedido = new GravacaoDeContextoV1("usuario", "contexto.estilo", "Contexto privado de Ana", UsuarioId: anaId);
        var gravacao = await admin.PutAsJsonAsync(rota, pedido);
        gravacao.EnsureSuccessStatusCode();
        var item = (await gravacao.Content.ReadFromJsonAsync<ContextoV1>())!;
        Assert.Equal(item.Id, Assert.Single((await ana.GetFromJsonAsync<ConvencaoV1[]>("/api/empresa/convencoes"))!).Id);
        Assert.Equal(item, Assert.Single((await admin.GetFromJsonAsync<VisaoDoContextoV1>(rota))!.Itens));
        Assert.Empty((await bia.GetFromJsonAsync<ContextoCompostoV1>("/api/contexto"))!.Itens);
        Assert.Equal(HttpStatusCode.NotFound, (await bia.DeleteAsync($"/api/contexto/{item.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.DeleteAsync($"/api/admin/empresas/{b.Id}/contexto/{item.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PutAsJsonAsync(rota, pedido with { UsuarioId = biaId })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await ana.PutAsJsonAsync(rota, pedido)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await admin.GetAsync("/api/contexto")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync("/api/admin/empresas/999999/contexto")).StatusCode);
        Assert.Equal("Contexto privado de Ana", Assert.Single((await ana.GetFromJsonAsync<ContextoCompostoV1>("/api/contexto"))!.Itens).Valor);
    }

    [Fact]
    public async Task Segredos_nao_sao_gravados_nem_ecoados_e_limites_e_origens_atuais_continuam_valendo()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (ana, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@a.com");
        var pedido = new GravacaoDeContextoV1("usuario", "contexto.testes", new string('x', 4000));
        (await ana.PutAsJsonAsync("/api/contexto", pedido with { Origem = "agente" })).EnsureSuccessStatusCode();
        var sugestao = Assert.Single((await ana.GetFromJsonAsync<ContextoCompostoV1>("/api/contexto"))!.Itens);
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PutAsJsonAsync("/api/contexto", pedido with { Valor = new string('x', 4001) })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PutAsJsonAsync("/api/contexto", pedido with { Origem = "sistema" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PutAsJsonAsync("/api/contexto", pedido with { Chave = "branch.us", Origem = "agente" })).StatusCode);
        foreach (var segredo in new[] { "password=SegredoDeTeste123", "AKIAIOSFODNN7EXAMPLE", "chave Zx8Kq2Lm9Pw4Rt6Yv1Bn3Cs5Df7Gh0Jk2Qa" })
        {
            var resposta = await ana.PutAsJsonAsync("/api/contexto", pedido with { Valor = segredo, Origem = "agente" });
            Assert.Equal(HttpStatusCode.UnprocessableEntity, resposta.StatusCode);
            Assert.DoesNotContain(segredo, await resposta.Content.ReadAsStringAsync());
        }
        Assert.Equal(sugestao, Assert.Single((await ana.GetFromJsonAsync<ContextoCompostoV1>("/api/contexto"))!.Itens));
        var comum = pedido with { Valor = "Commit 9fceb02d0ae598e95dc970b74767f19372d61af8; feature/{equipe}/{id}; use o Key Vault." };
        (await ana.PutAsJsonAsync("/api/contexto", comum)).EnsureSuccessStatusCode();
        Assert.Equal(comum.Valor, Assert.Single((await ana.GetFromJsonAsync<ConvencaoV1[]>("/api/empresa/convencoes"))!).Valor);
        (await ana.DeleteAsync($"/api/contexto/{sugestao.Id}?versaoEsperada={sugestao.Versao}")).EnsureSuccessStatusCode();
        Assert.Equal(comum.Valor, Assert.Single((await ana.GetFromJsonAsync<ContextoCompostoV1>("/api/contexto"))!.Itens).Valor);
    }
}
