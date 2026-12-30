using System.Net;
using System.Net.Http.Json;
using System.Text;
using DevKitPage.Contracts.V1;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Metadata;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Api.Tests;

/// <summary>
/// Nenhuma rota do admin acessível a usuário (projeto sync, item 1): o teste percorre o <see cref="EndpointDataSource"/> da API
/// inteira e exige a <see cref="Seguranca.PoliticaAdmin"/> em TODA rota de administração — pelo prefixo (<c>/api/empresas</c>,
/// <c>/api/usuarios</c>, <c>/api/planos</c>, <c>/api/admin/</c>, <c>/api/catalogos</c>, <c>/api/catalogo/base/releases</c>, as de
/// demonstração e a reação aos erros do painel) e pela marca "(admin)" na tag —, com a lista EXPLÍCITA e justificada das exceções.
/// Uma rota nova sob esses prefixos sem a política reprova aqui. Depois, cada rota do admin é chamada pelo dev e pelo gestor (403)
/// e pelo admin (passa pela autorização).
/// <para>
/// Fora do escopo do admin, e por isso não exigidas aqui: o painel do gestor (<c>/api/dashboard</c>, <see cref="Seguranca.PoliticaPainel"/>,
/// conferido abaixo), as rotas do gestor por <c>ComGestor</c> (<c>/api/empresa</c>, no singular: o escopo da empresa do token) e a
/// gestão dos relatos pelo painel (<c>/api/relatos</c> com a PoliticaPainel) — a definição do projeto fala do usuário.
/// </para>
/// </summary>
public sealed class RotasDoAdminApiTests : IDisposable
{
    private readonly ApiDeTeste _api = new(planoDosUsuarios: PlanosV1.Basico);

    public void Dispose() => _api.Dispose();

    /// <summary>
    /// As exceções sob os prefixos do admin, cada uma com o porquê: o método e o padrão da rota → a justificativa. Uma exceção que
    /// não existe mais também reprova (a lista não apodrece).
    /// </summary>
    private static readonly Dictionary<string, string> Excecoes = new(StringComparer.Ordinal)
    {
        ["GET /api/planos/precos"] = "anônima: os preços são públicos (a landing e a página Comprar); o autor da gravação só vai para o admin.",
        ["GET /api/catalogos/meus"] = "distribuição anônima do catálogo: o básico é público; o conteúdo do admin é separado no handler (Seguranca.EhAdmin).",
        ["GET /api/catalogos/{slug}"] = "distribuição anônima do catálogo (a delta do manifesto), separada por acesso no handler.",
        ["GET /api/catalogos/{slug}/download"] = "distribuição anônima do catálogo (o zip), separada por acesso no handler.",
        ["GET /api/catalogos/{slug}/releases/{versao:int}/download"] = "distribuição anônima do catálogo (o zip de uma release), separada por acesso no handler.",
        ["GET /api/catalogos/{slug}/releases/{versao:int}/manifesto"] = "distribuição anônima do catálogo (o manifesto de uma release), separada por acesso no handler.",
        ["GET /api/catalogos/{slug}/vitrine"] = "distribuição anônima do catálogo (a vitrine), separada por acesso no handler.",
        ["GET /api/catalogos/basico/automacao/recibos/{sha}"] = "CD do básico: o OIDC do GitHub Actions (política própria da automação), não um usuário.",
        ["POST /api/catalogos/basico/automacao/conferir"] = "CD do básico: o OIDC do GitHub Actions (política própria da automação), não um usuário.",
        ["POST /api/catalogos/basico/automacao/publicar"] = "CD do básico: o OIDC do GitHub Actions (política própria da automação), não um usuário.",
    };

    private sealed record Rota(string Metodo, string Padrao, RouteEndpoint Endpoint)
    {
        public string Chave => $"{Metodo} {Padrao}";
        public IReadOnlyList<string> Politicas => Endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Select(a => a.Policy ?? string.Empty).ToArray();
        public bool Anonima => Endpoint.Metadata.GetMetadata<IAllowAnonymous>() is not null;
        public bool ExigeAdmin => !Anonima && Politicas.Contains(Seguranca.PoliticaAdmin);
        public IReadOnlyList<string> Tags => Endpoint.Metadata.GetOrderedMetadata<ITagsMetadata>().SelectMany(t => t.Tags).ToArray();
    }

    private IReadOnlyList<Rota> Rotas()
    {
        using var _ = _api.CreateClient(); // sobe o host: o EndpointDataSource só existe com a API de pé
        return _api.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .SelectMany(e => (e.Metadata.GetMetadata<IHttpMethodMetadata>()?.HttpMethods ?? ["*"])
                .Select(m => new Rota(m, "/" + (e.RoutePattern.RawText ?? string.Empty).Trim('/'), e)))
            .Where(r => r.Padrao.StartsWith("/api/", StringComparison.Ordinal))
            .ToArray();
    }

    /// <summary>A rota é de administração: pelo prefixo, pela rota do painel que só o admin usa, ou pela tag "(admin)".</summary>
    private static bool DeAdministracao(Rota r)
    {
        // O POST /api/demonstracoes (o formulário público da landing) não entra: a leitura e a exclusão ficam sob /api/dashboard.
        string[] prefixos = ["/api/empresas", "/api/usuarios", "/api/planos", "/api/admin", "/api/catalogos", "/api/catalogo/base/releases",
            "/api/dashboard/demonstracoes", "/api/dashboard/erros/{id:long}/estado"];
        return prefixos.Any(p => r.Padrao == p || r.Padrao.StartsWith(p + "/", StringComparison.Ordinal))
               || r.Tags.Any(t => t.Contains("(admin)", StringComparison.Ordinal));
    }

    [Fact]
    public void Toda_rota_de_administracao_exige_a_politica_admin_salvo_as_excecoes_justificadas()
    {
        var rotas = Rotas();
        var doAdmin = rotas.Where(DeAdministracao).ToArray();

        var semPolitica = doAdmin.Where(r => !r.ExigeAdmin && !Excecoes.ContainsKey(r.Chave)).Select(r => r.Chave).ToArray();
        Assert.True(semPolitica.Length == 0, "Rota(s) de administração sem a PoliticaAdmin: " + string.Join("; ", semPolitica));

        // A exceção que não existe mais, ou que passou a exigir o admin, sai da lista.
        var chaves = doAdmin.Select(r => r.Chave).ToHashSet(StringComparer.Ordinal);
        Assert.All(Excecoes.Keys, chave => Assert.Contains(chave, chaves));
        Assert.All(doAdmin.Where(r => Excecoes.ContainsKey(r.Chave)), r => Assert.False(r.ExigeAdmin, $"{r.Chave} já exige o admin: tire-a das exceções."));
        // As da automação têm a política própria (OIDC), e não são anônimas.
        Assert.All(doAdmin.Where(r => r.Padrao.StartsWith("/api/catalogos/basico/automacao", StringComparison.Ordinal)), r =>
            Assert.False(r.Anonima || r.Politicas.Count == 0, $"{r.Chave} sem a política da automação."));

        // O teste enxerga as rotas que importam (se o prefixo mudar, ele não passa vazio).
        foreach (var esperada in new[] { "GET /api/planos", "PUT /api/usuarios/{id:int}/plano", "PUT /api/planos/precos", "GET /api/planos/venda", "PUT /api/planos/venda", "GET /api/admin/novidades", "GET /api/empresas",
                     "GET /api/usuarios", "GET /api/catalogo/base/releases", "GET /api/dashboard/demonstracoes", "PUT /api/dashboard/erros/{id:long}/estado",
                     "GET /api/admin/empresas/{empresa:int}/contexto", "PUT /api/usuarios/{id:int}/recursos/{recurso}" })
            Assert.Contains(esperada, doAdmin.Select(r => r.Chave));
    }

    /// <summary>
    /// (projeto sync) A política do Pro cobre o controle remoto (menos o heartbeat, que diz o plano), os Projetos e o Design, e
    /// NÃO cobre a matriz — por isso o heartbeat do Básico ainda anuncia os recursos dela (<see cref="RemotoV1.RecursosForaDoPro"/>).
    /// </summary>
    [Fact]
    public void A_politica_do_pro_cobre_remoto_projetos_e_design_e_deixa_a_matriz_e_o_heartbeat_abertos()
    {
        var rotas = Rotas();
        string? Recurso(Rota r) => r.Endpoint.Metadata.GetMetadata<ExigePlanoPro>()?.Recurso;

        Assert.All(rotas.Where(r => r.Padrao.StartsWith("/api/remoto", StringComparison.Ordinal) && r.Padrao != "/api/remoto/heartbeat"),
            r => Assert.Equal((r.Chave, PlanosV1.RecursoControleRemoto), (r.Chave, Recurso(r))));
        Assert.Equal(PlanosV1.RecursoControleRemoto, Recurso(rotas.Single(r => r.Chave == "POST /api/auth/cliente-da-maquina")));
        Assert.Contains(rotas, r => r.Padrao.StartsWith("/api/produtos", StringComparison.Ordinal));
        Assert.All(rotas.Where(r => r.Padrao.StartsWith("/api/projetos", StringComparison.Ordinal) || r.Padrao.StartsWith("/api/produtos", StringComparison.Ordinal)),
            r => Assert.Equal((r.Chave, PlanosV1.RecursoProjetos), (r.Chave, Recurso(r))));
        Assert.All(rotas.Where(r => r.Padrao.StartsWith("/api/design", StringComparison.Ordinal)),
            r => Assert.Equal((r.Chave, PlanosV1.RecursoDesign), (r.Chave, Recurso(r))));
        Assert.Null(Recurso(rotas.Single(r => r.Chave == "POST /api/remoto/heartbeat")));
        var daMatriz = rotas.Where(r => r.Padrao.StartsWith("/api/matrix", StringComparison.Ordinal)).ToArray();
        Assert.NotEmpty(daMatriz);
        Assert.All(daMatriz, r => Assert.Null(Recurso(r)));
        // (funcionamento-workflow, item 3) O CI dos repositórios também é aberto, como o catálogo de repositórios.
        var doCi = rotas.Where(r => r.Padrao.StartsWith("/api/repositorios/ci", StringComparison.Ordinal)).ToArray();
        Assert.Equal(3, doCi.Length);
        Assert.All(doCi, r => Assert.Equal((r.Chave, null, false), (r.Chave, Recurso(r), r.Anonima)));
    }

    [Fact]
    public void O_painel_e_do_admin_e_do_gestor_e_o_openapi_nao_e_publicado_fora_de_development()
    {
        var rotas = Rotas();
        Assert.All(rotas.Where(r => r.Padrao.StartsWith("/api/dashboard", StringComparison.Ordinal)), r =>
            Assert.True(r.Politicas.Contains(Seguranca.PoliticaPainel) || r.ExigeAdmin, $"{r.Chave} sem a PoliticaPainel."));
        // O documento OpenAPI descreve as rotas do admin: fora de Development ele não existe (o ambiente dos testes é Testing).
        Assert.DoesNotContain(_api.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>(),
            e => (e.RoutePattern.RawText ?? string.Empty).Contains("openapi", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task O_openapi_nao_existe_fora_de_development_nem_para_o_admin()
    {
        // O anônimo nem chega à rota (a política padrão: 401); o admin autenticado vê que ela não existe (404).
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.CreateClient().GetAsync("/openapi/v1.json")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await (await _api.AdminAsync()).GetAsync("/openapi/v1.json")).StatusCode);
    }

    /// <summary>A URL concreta da rota: cada parâmetro com um valor que casa com a restrição dele.</summary>
    private static string Url(Rota r)
    {
        var url = r.Padrao;
        foreach (var parametro in r.Endpoint.RoutePattern.Parameters)
        {
            // Um id que não existe: o admin passa pela autorização sem mexer em nada (nem nele mesmo).
            var valor = parametro.ParameterPolicies.Any(p => p.Content is "int" or "long") ? "9999" : "x";
            url = System.Text.RegularExpressions.Regex.Replace(url, @"\{" + parametro.Name + @"(:[^}]*)?\}", valor);
        }
        return url;
    }

    private static async Task<HttpResponseMessage> ChamarAsync(HttpClient cliente, Rota r)
    {
        using var pedido = new HttpRequestMessage(new HttpMethod(r.Metodo), Url(r));
        if (r.Metodo is "POST" or "PUT" or "PATCH" or "DELETE")
            pedido.Content = new StringContent("{}", Encoding.UTF8, "application/json");
        return await cliente.SendAsync(pedido);
    }

    [Fact]
    public async Task Dev_e_gestor_recebem_403_em_toda_rota_do_admin_e_o_admin_passa_pela_autorizacao()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (dev, _) = await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev, empresa.Id);
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestor.a");
        // Também no Pro o usuário não alcança o admin: o plano não abre rota de administração.
        await _api.DefinirPlanoAsync("ana.dev", PlanosV1.Pro);

        var doAdmin = Rotas().Where(r => DeAdministracao(r) && r.ExigeAdmin).ToArray();
        Assert.NotEmpty(doAdmin);
        foreach (var rota in doAdmin)
        {
            Assert.Equal((rota.Chave, HttpStatusCode.Forbidden), (rota.Chave, (await ChamarAsync(dev, rota)).StatusCode));
            Assert.Equal((rota.Chave, HttpStatusCode.Forbidden), (rota.Chave, (await ChamarAsync(gestor, rota)).StatusCode));
            Assert.Equal((rota.Chave, HttpStatusCode.Unauthorized), (rota.Chave, (await ChamarAsync(_api.CreateClient(), rota)).StatusCode));
        }

        // O admin passa pela autorização em todas: a resposta é a da rota (200, 400, 404, 409, 429...), nunca o 401/403 da política.
        foreach (var rota in doAdmin)
        {
            var resposta = await ChamarAsync(admin, rota);
            Assert.False(resposta.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden,
                $"{rota.Chave}: o admin recebeu {(int)resposta.StatusCode} {await resposta.Content.ReadAsStringAsync()}");
        }
    }
}
