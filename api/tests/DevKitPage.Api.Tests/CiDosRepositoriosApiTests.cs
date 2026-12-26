using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace DevKitPage.Api.Tests;

/// <summary>
/// O CI dos repositórios pelas ROTAS REAIS (funcionamento-workflow, item 3): quem lê e grava o quê, a leitura atrasada, o ajuste
/// concorrente, os campos fechados, o CI no projeto e o dev.kit de hoje, que não conhece nada disso.
/// </summary>
public sealed class CiDosRepositoriosApiTests : IDisposable
{
    private const string Rota = "/api/repositorios/ci";
    private const string Repositorio = "https://github.com/acme/app";
    private const string Token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);
    private readonly ApiDeTeste _api = new();
    public void Dispose() => _api.Dispose();

    private static EnvioDaLeituraDoCiV1 Leitura(string workflow, DateTimeOffset? lidaEm = null, string repositorio = Repositorio)
        => new(repositorio, CiDosRepositoriosV1.Automatico, [workflow], lidaEm ?? DateTimeOffset.UtcNow.AddMinutes(-5));

    private static EnvioDoAjusteDoCiV1 Ajuste(string workflow, int? versao = null, string repositorio = Repositorio)
        => new(repositorio, CiDosRepositoriosV1.ModoWorkflows, [workflow], VersaoEsperada: versao);

    private static StringContent Corpo(string json) => new(json, Encoding.UTF8, "application/json");

    private static async Task<CiDoRepositorioV1[]> ListarAsync(HttpClient quem) => (await quem.GetFromJsonAsync<CiDoRepositorioV1[]>(Rota))!;

    [Fact]
    public async Task Visitante_nao_le_nem_grava()
    {
        var visitante = _api.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitante.GetAsync(Rota)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitante.PutAsJsonAsync(Rota + "/leitura", Leitura("ci"))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitante.PutAsJsonAsync(Rota + "/ajuste", Ajuste("ci"))).StatusCode);
        // A chave da máquina (a telemetria) também não abre o cadastro.
        Assert.Equal(HttpStatusCode.Unauthorized, (await (await _api.MaquinaAsync("m-1")).GetAsync(Rota)).StatusCode);
    }

    /// <summary>Usuário de empresa, gestor, individual e admin gravam o MESMO repositório: cada espaço só vê e só muda o seu.</summary>
    [Fact]
    public async Task Ninguem_le_nem_grava_o_ci_de_outra_empresa_ou_de_outro_usuario()
    {
        var admin = await _api.AdminAsync();
        var acme = await ApiDeTeste.EmpresaAsync(admin, "Acme");
        var outra = await ApiDeTeste.EmpresaAsync(admin, "Outra");
        var (ana, _) = await _api.DevPorAdesaoAsync(acme.CodigoDeAdesao, "ana@acme.test");
        var gestor = await _api.GestorAsync(admin, acme.Id, "gestor-acme");
        var gestorDaOutra = await _api.GestorAsync(admin, outra.Id, "gestor-outra");
        var (solo, _) = await _api.UsuarioAsync(admin, "solo", Papeis.Dev);
        var (outroSolo, _) = await _api.UsuarioAsync(admin, "outro-solo", Papeis.Dev);

        (string Nome, HttpClient Quem)[] espacos = [("acme", ana), ("outra", gestorDaOutra), ("solo", solo), ("outro-solo", outroSolo), ("admin", admin)];
        foreach (var (nome, quem) in espacos)
        {
            Assert.Empty(await ListarAsync(quem)); // o que os anteriores gravaram não aparece
            Assert.Equal(HttpStatusCode.OK, (await quem.PutAsJsonAsync(Rota + "/leitura", Leitura("lido-" + nome))).StatusCode);
            // O primeiro ajuste de cada espaço é o primeiro DELE: a versão dos outros não o faz conflitar.
            Assert.Equal(HttpStatusCode.OK, (await quem.PutAsJsonAsync(Rota + "/ajuste", Ajuste("ajuste-" + nome))).StatusCode);
        }

        foreach (var (nome, quem) in espacos)
        {
            var ci = Assert.Single(await ListarAsync(quem));
            Assert.Equal(["lido-" + nome], ci.Leitura!.Workflows);
            Assert.Equal((CiDosRepositoriosV1.Ajuste, 1), (ci.Origem, ci.Ajuste!.Versao));
            Assert.Equal(["ajuste-" + nome], ci.Workflows);
        }

        // Dentro da empresa o cadastro é um só: o gestor lê e ajusta o que o dev gravou, com o autor certo.
        Assert.Equal("Nome de ana@acme.test", Assert.Single(await ListarAsync(gestor)).Ajuste!.Autor);
        Assert.Equal(HttpStatusCode.OK, (await gestor.PutAsJsonAsync(Rota + "/ajuste", Ajuste("do-gestor", 1))).StatusCode);
        var daAna = Assert.Single(await ListarAsync(ana));
        Assert.Equal(2, daAna.Ajuste!.Versao);
        Assert.Equal(["do-gestor"], daAna.Workflows);
        Assert.DoesNotContain("ana", daAna.Ajuste.Autor);
        Assert.Equal(["ajuste-outra"], Assert.Single(await ListarAsync(gestorDaOutra)).Workflows);

        // Pedir pela URL também não atravessa o espaço, e a empresa não vem do cliente: o campo a mais é 400.
        Assert.Equal(["ajuste-solo"], Assert.Single((await solo.GetFromJsonAsync<CiDoRepositorioV1[]>(Rota + "?repositorio=" + Uri.EscapeDataString("git@github.com:Acme/App.git")))!).Workflows);
        Assert.Empty((await solo.GetFromJsonAsync<CiDoRepositorioV1[]>(Rota + "?repositorio=github.com/acme/nenhum"))!);
        var comEmpresa = JsonSerializer.SerializeToNode(Ajuste("invasor", 1), Web)!.AsObject();
        comEmpresa["empresaId"] = acme.Id;
        Assert.Equal(HttpStatusCode.BadRequest, (await solo.PutAsJsonAsync(Rota + "/ajuste", comEmpresa)).StatusCode);
    }

    [Fact]
    public async Task A_leitura_atrasada_e_200_sem_efeito_e_o_ajuste_com_a_versao_velha_e_409_com_o_atual()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Acme");
        var (ana, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@acme.test");
        var (bia, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "bia@acme.test");
        var t = DateTimeOffset.UtcNow;

        var nova = Leitura("ci-novo", t.AddMinutes(-1)) with { RegressaoCompleta = "tudo", Mudancas = [new(CiDosRepositoriosV1.MudancaRenomeado, "ci-novo", "ci")] };
        Assert.True((await (await ana.PutAsJsonAsync(Rota + "/leitura", nova)).Content.ReadFromJsonAsync<LeituraDoCiRecebidaV1>())!.Aplicada);
        var atrasada = await bia.PutAsJsonAsync(Rota + "/leitura", Leitura("ci-velho", t.AddMinutes(-9)));
        Assert.Equal(HttpStatusCode.OK, atrasada.StatusCode);
        var recebida = (await atrasada.Content.ReadFromJsonAsync<LeituraDoCiRecebidaV1>())!;
        Assert.False(recebida.Aplicada);
        Assert.Equal((CiDosRepositoriosV1.Automatico, "ci-novo", "tudo"), (recebida.Ci.Origem, Assert.Single(recebida.Ci.Workflows), recebida.Ci.RegressaoCompleta));
        Assert.Equal(new MudancaDoCiV1(CiDosRepositoriosV1.MudancaRenomeado, "ci-novo", "ci"), Assert.Single(recebida.Ci.Leitura!.Mudancas));

        // As duas leram "sem ajuste" e ajustam ao mesmo tempo: uma grava, a outra recebe o conflito com o que ficou.
        var respostas = await Task.WhenAll(ana.PutAsJsonAsync(Rota + "/ajuste", Ajuste("da-ana")), bia.PutAsJsonAsync(Rota + "/ajuste", Ajuste("da-bia")));
        Assert.Equal([HttpStatusCode.OK, HttpStatusCode.Conflict], respostas.Select(r => r.StatusCode).Order());
        var gravado = (await respostas.Single(r => r.StatusCode == HttpStatusCode.OK).Content.ReadFromJsonAsync<CiDoRepositorioV1>())!;
        var conflito = (await respostas.Single(r => r.StatusCode == HttpStatusCode.Conflict).Content.ReadFromJsonAsync<JsonObject>())!;
        var atual = conflito["atual"].Deserialize<CiDoRepositorioV1>(Web)!;
        Assert.Equal((1, gravado.Ajuste!.Autor), (atual.Ajuste!.Versao, atual.Ajuste.Autor));
        Assert.Equal(gravado.Workflows, atual.Workflows);
        // Com a versão atual, o ajuste entra.
        Assert.Equal(HttpStatusCode.OK, (await bia.PutAsJsonAsync(Rota + "/ajuste", Ajuste("de-novo", atual.Ajuste.Versao))).StatusCode);
    }

    [Fact]
    public async Task Conteudo_log_caminho_e_segredo_sao_recusados_e_nada_fica_gravado()
    {
        var admin = await _api.AdminAsync();
        var (ana, _) = await _api.UsuarioAsync(admin, "ana", Papeis.Dev);

        // Campo que não é do contrato: em qualquer nível.
        foreach (var campo in new[] { "conteudo", "log", "token", "caminho" })
        {
            var corpo = JsonSerializer.SerializeToNode(Leitura("ci"), Web)!.AsObject();
            corpo[campo] = "x";
            Assert.Equal(HttpStatusCode.BadRequest, (await ana.PutAsJsonAsync(Rota + "/leitura", corpo)).StatusCode);
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PutAsync(Rota + "/leitura", Corpo(
            $$"""{"repositorio":"{{Repositorio}}","origem":"automatico","workflows":["ci"],"lidaEm":"2026-12-25T10:00:00Z","mudancas":[{"tipo":"novo","workflow":"ci","yaml":"x"}]}"""))).StatusCode);

        foreach (var errada in new[]
                 {
                     Leitura("name: ci\non: push"), Leitura(@"C:\fontes\app\ci.yml"), Leitura(new string('a', CiDosRepositoriosV1.TamanhoMaximoDoNome + 1)),
                     Leitura("ci", repositorio: @"C:\fontes\app"), Leitura("ci", repositorio: $"https://ana:{Token}@github.com/acme/app"),
                 })
        {
            var recusa = await ana.PutAsJsonAsync(Rota + "/leitura", errada);
            Assert.Equal(HttpStatusCode.BadRequest, recusa.StatusCode);
            Assert.DoesNotContain(Token, await recusa.Content.ReadAsStringAsync());
        }

        foreach (var sensivel in new[] { await ana.PutAsJsonAsync(Rota + "/leitura", Leitura(Token)), await ana.PutAsJsonAsync(Rota + "/ajuste", Ajuste(Token)) })
        {
            Assert.Equal(HttpStatusCode.UnprocessableEntity, sensivel.StatusCode);
            var texto = await sensivel.Content.ReadAsStringAsync();
            Assert.Contains(RemotoV1.CodigoDadoSensivel, texto);
            Assert.DoesNotContain(Token, texto);
        }

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await ana.PutAsync(Rota + "/leitura", Corpo($"\"{new string('a', CiDosRepositoriosV1.TamanhoMaximoDoCorpo)}\""))).StatusCode);
        Assert.Equal(HttpStatusCode.UnsupportedMediaType, (await ana.PutAsync(Rota + "/leitura", new StringContent("ci", Encoding.UTF8, "text/plain"))).StatusCode);
        Assert.Empty(await ListarAsync(ana));
    }

    [Fact]
    public async Task O_cadastro_e_do_plano_basico_tambem_e_as_rotas_nao_exigem_o_pro()
    {
        using var api = new ApiDeTeste(planoDosUsuarios: PlanosV1.Basico);
        var (ana, _) = await api.UsuarioAsync(await api.AdminAsync(), "ana", Papeis.Dev);

        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(Rota + "/leitura", Leitura("ci"))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(Rota + "/ajuste", Ajuste("ci"))).StatusCode);
        Assert.Single(await ListarAsync(ana));
    }

    private static EnvioDeProjetoV1 Projeto(int? versao = null, IReadOnlyList<CiNoProjetoV1>? cis = null, params string[] repositorios)
        => new("com-ci", "Projeto com CI", "empresa", "", repositorios.Length > 0 ? repositorios : [Repositorio], "feature/com-ci", false, "Definição", [], true, 1,
            "main", "rascunho", versao, [new(1, "Implementar", "", "", [], [], [], 1, 0, "planejado")], CiDosRepositorios: cis);

    private static readonly CiNoProjetoV1 CiDoApp = new(Repositorio, CiDosRepositoriosV1.Automatico, ["ci-completo"], new(2026, 12, 25, 10, 0, 0, TimeSpan.Zero),
        "tudo", [new(CiDosRepositoriosV1.MudancaRenomeado, "ci-completo", "ci")]);

    private static void Igual(CiNoProjetoV1 esperado, ProjetoV1 projeto)
        => Assert.Equal(JsonSerializer.Serialize(esperado, Web), JsonSerializer.Serialize(Assert.Single(projeto.CiDosRepositorios!), Web));

    [Fact]
    public async Task O_projeto_leva_o_ci_o_cliente_antigo_nao_o_apaga_e_o_leitor_ve_e_nao_altera()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Acme");
        var outra = await ApiDeTeste.EmpresaAsync(admin, "Outra");
        var (ana, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@acme.test");
        var (bia, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "bia@acme.test");
        var (caio, _) = await _api.DevPorAdesaoAsync(outra.CodigoDeAdesao, "caio@outra.test");
        const string Api = "https://github.com/acme/api";

        // O dev.kit de hoje: o corpo sem o campo cria o projeto, e a resposta não ganha propriedade nenhuma.
        var legado = JsonSerializer.SerializeToNode(Projeto(repositorios: [Repositorio, Api]), Web)!.AsObject();
        Assert.False(legado.ContainsKey("ciDosRepositorios"));
        var criada = await ana.PutAsJsonAsync("/api/projetos", legado);
        Assert.Equal(HttpStatusCode.Created, criada.StatusCode);
        var texto = await criada.Content.ReadAsStringAsync();
        Assert.DoesNotContain("ciDosRepositorios", texto);
        var projeto = JsonSerializer.Deserialize<ProjetoV1>(texto, Web)!;
        var rota = $"/api/projetos/{projeto.Id}";
        Assert.DoesNotContain("ciDosRepositorios", await ana.GetStringAsync("/api/projetos"));

        // O dev.kit novo grava o CI, e ele volta inteiro.
        var comCi = await ana.PutAsJsonAsync(rota, Projeto(projeto.Versao, [CiDoApp], Repositorio, Api));
        Assert.Equal(HttpStatusCode.OK, comCi.StatusCode);
        projeto = (await comCi.Content.ReadFromJsonAsync<ProjetoV1>())!;
        Igual(CiDoApp, projeto);

        // O cliente antigo regrava sem o campo: o CI fica. Tirando o repositório do projeto, o CI dele sai, sem recusar o envio.
        legado["versao"] = projeto.Versao;
        var regravada = await ana.PutAsJsonAsync(rota, legado);
        Assert.Equal(HttpStatusCode.OK, regravada.StatusCode);
        projeto = (await regravada.Content.ReadFromJsonAsync<ProjetoV1>())!;
        Igual(CiDoApp, projeto);

        // O leitor vê o CI e não o altera; quem não tem acesso, nem de outra empresa, não o vê.
        Assert.Equal(HttpStatusCode.NotFound, (await bia.GetAsync(rota)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await caio.GetAsync(rota)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.PostAsJsonAsync(rota + "/acessos", new ConcessaoDeAcessoV1("bia@acme.test", "leitor"))).StatusCode);
        Igual(CiDoApp, (await bia.GetFromJsonAsync<ProjetoV1>(rota))!);
        Assert.Equal(HttpStatusCode.Forbidden, (await bia.PutAsJsonAsync(rota, Projeto(projeto.Versao, [], Repositorio, Api))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await caio.PutAsJsonAsync(rota, Projeto(projeto.Versao, [], Repositorio, Api))).StatusCode);

        // O inválido é 400 e o gravado não muda: repositório de fora, segredo e campo a mais.
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PutAsJsonAsync(rota, Projeto(projeto.Versao, [CiDoApp with { Repositorio = "https://github.com/acme/fora" }], Repositorio, Api))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PutAsJsonAsync(rota, Projeto(projeto.Versao, [CiDoApp with { Workflows = [Token] }], Repositorio, Api))).StatusCode);
        var comLog = JsonSerializer.SerializeToNode(Projeto(projeto.Versao, [CiDoApp], Repositorio, Api), Web)!.AsObject();
        comLog["ciDosRepositorios"]![0]!["log"] = "x";
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PutAsJsonAsync(rota, comLog)).StatusCode);
        Igual(CiDoApp, (await ana.GetFromJsonAsync<ProjetoV1>(rota))!);

        legado["repositorios"] = new JsonArray(Api);
        legado["versao"] = projeto.Versao;
        var semORepositorio = await ana.PutAsJsonAsync(rota, legado);
        Assert.Equal(HttpStatusCode.OK, semORepositorio.StatusCode);
        projeto = (await semORepositorio.Content.ReadFromJsonAsync<ProjetoV1>())!;
        Assert.Empty(projeto.CiDosRepositorios!);

        // A lista vazia remove.
        projeto = (await (await ana.PutAsJsonAsync(rota, Projeto(projeto.Versao, [CiDoApp]))).Content.ReadFromJsonAsync<ProjetoV1>())!;
        Igual(CiDoApp, projeto);
        projeto = (await (await ana.PutAsJsonAsync(rota, Projeto(projeto.Versao, []))).Content.ReadFromJsonAsync<ProjetoV1>())!;
        Assert.Empty(projeto.CiDosRepositorios!);
    }

    [Fact]
    public async Task A_edicao_da_configuracao_do_pacote_pelo_site_nao_apaga_o_ci_do_projeto()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Acme");
        var (ana, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@acme.test");
        var projeto = (await (await ana.PutAsJsonAsync("/api/projetos", Projeto(cis: [CiDoApp]))).Content.ReadFromJsonAsync<ProjetoV1>())!;

        var edicao = await ana.PutAsJsonAsync($"/api/projetos/{projeto.Id}/configuracao-do-pacote", new EdicaoDaConfiguracaoDoPacoteV1(projeto.Versao, "Release"));
        Assert.True(edicao.IsSuccessStatusCode, await edicao.Content.ReadAsStringAsync());
        var depois = (await ana.GetFromJsonAsync<ProjetoV1>($"/api/projetos/{projeto.Id}"))!;
        Assert.Equal("Release", depois.ConfiguracaoDoPacote);
        Igual(CiDoApp, depois);
    }

    /// <summary>
    /// A API publicada antes do <c>CiDosRepositorios.sql</c>: a verificação da subida vê a falta, as rotas do CI dizem 503 e o
    /// heartbeat não as anuncia; as que já existiam seguem respondendo.
    /// </summary>
    [Fact]
    public async Task Sem_a_tabela_nova_so_as_rotas_do_ci_ficam_fora()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Acme");
        var (ana, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@acme.test");
        var heartbeat = new HeartbeatV1(RemotoV1.Contrato, "m-ana", "PC", "604", RemotoV1.OrigemServico, false, null, false);
        async Task<IReadOnlyList<string>> RecursosAsync()
            => (await (await ana.PostAsJsonAsync("/api/remoto/heartbeat", heartbeat)).EnsureSuccessStatusCode().Content.ReadFromJsonAsync<HeartbeatRecebidoV1>())!.Recursos!;
        Assert.Contains(CiDosRepositoriosV1.Recurso, await RecursosAsync());

        using (var escopo = _api.Services.CreateScope())
        {
            var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
            await db.Database.ExecuteSqlRawAsync("DROP TABLE CiDosRepositorios");
            await _api.Services.GetRequiredService<EsquemaDoBanco>().VerificarAsync(db, NullLogger.Instance);
        }

        var recusa = await ana.GetAsync(Rota);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, recusa.StatusCode);
        Assert.Contains("CiDosRepositorios.sql", await recusa.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await ana.PutAsJsonAsync(Rota + "/leitura", Leitura("ci"))).StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await ana.PutAsJsonAsync(Rota + "/ajuste", Ajuste("ci"))).StatusCode);

        var recursos = await RecursosAsync();
        Assert.DoesNotContain(CiDosRepositoriosV1.Recurso, recursos);
        Assert.Contains(CiDosRepositoriosV1.RecursoNoProjeto, recursos); // vai no documento do projeto: não depende da tabela
        var criada = await ana.PutAsJsonAsync("/api/projetos", Projeto(cis: [CiDoApp]));
        Assert.Equal(HttpStatusCode.Created, criada.StatusCode);
        Igual(CiDoApp, (await criada.Content.ReadFromJsonAsync<ProjetoV1>())!);
        foreach (var rota in new[] { "/api/projetos", "/api/empresa/repositorios", "/api/remoto/maquinas" })
            Assert.Equal((rota, HttpStatusCode.OK), (rota, (await ana.GetAsync(rota)).StatusCode));
    }
}
