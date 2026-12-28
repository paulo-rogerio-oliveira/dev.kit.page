using System.Net;
using System.Net.Http.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Api.Tests;

/// <summary>
/// A documentação por tópico (projeto new-direction, item 6): <c>GET /api/docs/indice</c> e <c>GET /api/docs/{topico}</c> só
/// com login — o anônimo e a chave de máquina recebem 401, o usuário logado (no Básico, inclusive) recebe 200, e o tópico fora
/// do índice é 404, sem que o id vire caminho de arquivo.
/// </summary>
public sealed class DocumentacaoApiTests : IDisposable
{
    // O Básico: a documentação não é recurso do Pro — todo usuário logado a lê.
    private readonly ApiDeTeste _api = new(planoDosUsuarios: PlanosV1.Basico);

    public void Dispose() => _api.Dispose();

    private async Task<HttpClient> DevAsync()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa da documentação");
        return (await _api.UsuarioAsync(admin, "dev.docs", Papeis.Dev, empresa.Id)).Cliente;
    }

    [Theory]
    [InlineData("/api/docs/indice")]
    [InlineData("/api/docs/fluxo-tarefa-avaliada")]
    [InlineData("/api/docs/topico-que-nao-existe")]
    public async Task Anonimo_recebe_401_no_indice_e_em_todo_topico(string rota)
    {
        // O 401 vem antes do 404: sem login, a API nem diz se o tópico existe.
        var resposta = await _api.CreateClient().GetAsync(rota);
        Assert.Equal(HttpStatusCode.Unauthorized, resposta.StatusCode);
    }

    [Fact]
    public async Task A_chave_da_maquina_nao_le_a_documentacao()
    {
        var maquina = await _api.MaquinaAsync("maquina-docs");
        Assert.Equal(HttpStatusCode.Unauthorized, (await maquina.GetAsync("/api/docs/indice")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await maquina.GetAsync("/api/docs/fluxo-dev")).StatusCode);
    }

    [Fact]
    public async Task Token_invalido_recebe_401()
    {
        var cliente = _api.CreateClient();
        cliente.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", "nao-e-um-jwt");
        Assert.Equal(HttpStatusCode.Unauthorized, (await cliente.GetAsync("/api/docs/indice")).StatusCode);
    }

    [Fact]
    public async Task Usuario_logado_recebe_o_indice_com_id_titulo_descricao_categoria_e_grupo()
    {
        var dev = await DevAsync();

        var resposta = await dev.GetAsync(DocumentacaoV1.RotaDoIndice);

        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        var indice = (await resposta.Content.ReadFromJsonAsync<IndiceDaDocumentacaoV1>())!;
        Assert.Equal(1, indice.Versao);
        Assert.Matches("^[0-9a-f]{40}$", indice.Revisao);
        Assert.NotEmpty(indice.Topicos);
        Assert.All(indice.Topicos, t =>
        {
            Assert.Matches("^[a-z0-9]+(-[a-z0-9]+)*$", t.Id);
            Assert.False(string.IsNullOrWhiteSpace(t.Titulo));
            Assert.False(string.IsNullOrWhiteSpace(t.Descricao));
            Assert.Contains(t.Categoria, new[] { DocumentacaoV1.CategoriaGuia, DocumentacaoV1.CategoriaRecurso, DocumentacaoV1.CategoriaFluxo });
            Assert.Equal(t.Categoria == DocumentacaoV1.CategoriaFluxo, t.Identidade is not null);
        });

        // Os três grupos da aba: recursos, os fluxos do chat e os de projeto.
        Assert.Equal(DocumentacaoV1.GrupoRecursos, indice.Topicos.Single(t => t.Id == "orquestrador").Grupo);
        var avaliada = indice.Topicos.Single(t => t.Id == "fluxo-tarefa-avaliada");
        Assert.Equal(("Tarefa avaliada", DocumentacaoV1.GrupoFluxos, "basico:tarefa-avulsa"), (avaliada.Titulo, avaliada.Grupo, avaliada.Identidade));
        Assert.Equal(DocumentacaoV1.GrupoFluxosDeProjeto, indice.Topicos.Single(t => t.Id == "fluxo-implementar-tela-de-projeto").Grupo);

        // O JSON usa os nomes do índice do dev.kit.docs (id, titulo, descricao, categoria): é o que o app guarda.
        var json = await resposta.Content.ReadAsStringAsync();
        foreach (var campo in new[] { "\"id\"", "\"titulo\"", "\"descricao\"", "\"categoria\"" })
            Assert.Contains(campo, json, StringComparison.Ordinal);
        Assert.DoesNotContain("\"caminho\"", json, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Usuario_logado_le_cada_topico_do_indice()
    {
        var dev = await DevAsync();
        var indice = (await dev.GetFromJsonAsync<IndiceDaDocumentacaoV1>(DocumentacaoV1.RotaDoIndice))!;

        foreach (var topico in indice.Topicos)
        {
            var resposta = await dev.GetAsync($"{DocumentacaoV1.RotaDoTopico}/{topico.Id}");
            Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
            var conteudo = (await resposta.Content.ReadFromJsonAsync<ConteudoDaDocumentacaoV1>())!;
            Assert.Equal(topico, conteudo.Topico);
            Assert.StartsWith($"# {topico.Titulo}\n", conteudo.Markdown, StringComparison.Ordinal);
            Assert.DoesNotContain('\r', conteudo.Markdown);
            Assert.Equal(indice.Revisao, conteudo.Revisao);
        }
    }

    [Fact]
    public async Task O_indice_traz_os_quatro_topicos_do_guia_no_topo_com_a_data_de_publicacao()
    {
        var dev = await DevAsync();

        var resposta = await dev.GetAsync(DocumentacaoV1.RotaDoIndice);
        var indice = (await resposta.Content.ReadFromJsonAsync<IndiceDaDocumentacaoV1>())!;

        var guia = indice.Topicos.Where(t => t.Grupo == DocumentacaoV1.GrupoGuia).ToArray();
        Assert.Equal(["primeiros-passos", "orquestrador-no-dia-a-dia", "escolher-o-fluxo", "trabalhar-com-projetos"], guia.Select(t => t.Id));
        Assert.Equal(guia, indice.Topicos.Take(4));
        Assert.Equal(["Primeiros passos", "Conversando com o Orquestrador", "Escolhendo o fluxo da tarefa", "Trabalhando com projetos"],
            guia.Select(t => t.Titulo));
        Assert.All(guia, t =>
        {
            Assert.Equal(DocumentacaoV1.CategoriaGuia, t.Categoria);
            Assert.Null(t.Identidade);
        });
        Assert.NotNull(guia[0].PublicadoEm);
        Assert.All(guia.Skip(1), t => Assert.Null(t.PublicadoEm));
        // O campo novo vai no JSON com o nome do índice do guia; o cliente antigo (git.kit) o ignora.
        Assert.Contains("\"publicadoEm\"", await resposta.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task O_topico_do_guia_responde_so_com_login()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.CreateClient().GetAsync("/api/docs/primeiros-passos")).StatusCode);
        var maquina = await _api.MaquinaAsync("maquina-guia");
        Assert.Equal(HttpStatusCode.Unauthorized, (await maquina.GetAsync("/api/docs/primeiros-passos")).StatusCode);

        var dev = await DevAsync();
        var resposta = await dev.GetAsync("/api/docs/primeiros-passos");
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        var conteudo = (await resposta.Content.ReadFromJsonAsync<ConteudoDaDocumentacaoV1>())!;
        Assert.Equal(DocumentacaoV1.GrupoGuia, conteudo.Topico.Grupo);
        Assert.StartsWith("# Primeiros passos\n", conteudo.Markdown, StringComparison.Ordinal);
        // O caminho do guia não é rota: o id é que é procurado no índice.
        Assert.Equal(HttpStatusCode.NotFound, (await dev.GetAsync("/api/docs/primeiros-passos.md")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await dev.GetAsync("/api/docs/guia")).StatusCode);
    }

    [Theory]
    [InlineData("topico-que-nao-existe")]
    [InlineData("FLUXO-DEV")]
    [InlineData("fluxos..dev")]
    [InlineData("..%2F..%2Fappsettings.json")]
    [InlineData("indice.json")]
    [InlineData("fonte")]
    public async Task Topico_fora_do_indice_recebe_404(string topico)
    {
        var dev = await DevAsync();
        var resposta = await dev.GetAsync($"/api/docs/{topico}");
        Assert.Equal(HttpStatusCode.NotFound, resposta.StatusCode);
    }

    [Fact]
    public async Task O_admin_e_o_gestor_tambem_leem()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa do gestor");
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestor.docs");
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/docs/fluxo-dev")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await gestor.GetAsync("/api/docs/indice")).StatusCode);
    }

    [Fact]
    public void As_rotas_exigem_login_e_nao_sao_anonimas_nem_do_admin()
    {
        using var _ = _api.CreateClient();
        var rotas = _api.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .Where(e => (e.RoutePattern.RawText ?? string.Empty).StartsWith("/api/docs", StringComparison.Ordinal))
            .ToArray();

        Assert.Equal(["/api/docs/indice", "/api/docs/{topico}"], rotas.Select(e => e.RoutePattern.RawText).Order(StringComparer.Ordinal));
        Assert.All(rotas, e =>
        {
            Assert.Null(e.Metadata.GetMetadata<IAllowAnonymous>());
            var politicas = e.Metadata.GetOrderedMetadata<IAuthorizeData>().Select(a => a.Policy).ToArray();
            Assert.Contains(Seguranca.PoliticaAutenticado, politicas);
            Assert.DoesNotContain(Seguranca.PoliticaAdmin, politicas);
        });
    }
}
