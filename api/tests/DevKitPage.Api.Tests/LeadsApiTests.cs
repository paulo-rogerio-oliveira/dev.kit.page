using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace DevKitPage.Api.Tests;

/// <summary>
/// Os leads (assinaturas-e-leads, item 5) pela API: as etapas de quem pede a demonstração e o teste e compra, a falha do registro, as rotas
/// do admin e a exportação. A compra com o Asaas está em <c>PagamentosAsaasApiTests.Leads.cs</c>.
/// </summary>
public sealed class LeadsApiTests : IDisposable
{
    private const string Ana = "ana@solo.com";
    private const string Cpf = "529.982.247-25";

    private readonly LogsDaApi _logs = new();
    private readonly ApiDeTeste _api;

    public LeadsApiTests() => _api = new(planoDosUsuarios: PlanosV1.Basico, configurarServicos: s => s.AddLogging(l => l.SetMinimumLevel(LogLevel.Trace).AddProvider(_logs)));

    public void Dispose() => _api.Dispose();

    private async Task<HttpClient> AdminComPrecoAsync()
    {
        var admin = await _api.AdminAsync();
        (await admin.PutAsJsonAsync("/api/planos/precos", new AlteracaoDePrecosV1([new PrecoNovoV1(PlanosV1.Pro, PlanosV1.Mensal, 99m)]))).EnsureSuccessStatusCode();
        return admin;
    }

    private Task<HttpResponseMessage> DemonstracaoAsync(string email = Ana, string? empresa = "Acme", OrigemDaVisitaV1? origem = null)
        => _api.CreateClient().PostAsJsonAsync("/api/demonstracoes", new PedidoDeDemonstracaoV1("Ana Souza", email, empresa, "Quero ver.", true, origem));

    private Task<HttpResponseMessage> CadastroAsync(string email = Ana, OrigemDaVisitaV1? origem = null)
        => _api.CreateClient().PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Ana", email, true, origem));

    private Task<HttpResponseMessage> CheckoutAsync(string email = Ana, OrigemDaVisitaV1? origem = null)
        => _api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", new CheckoutV1(email, "Ana", PlanosV1.Pro, PlanosV1.Mensal, Cpf, "(11) 98765-4321", Origem: origem));

    private Task<HttpResponseMessage> LinkAsync(string acao) => _api.CreateClient().PostAsJsonAsync($"/api/versoes/link/{acao}", new TokenDoDownloadV1(_api.Emails.TokenDoDownloadPara(Ana)));

    private static async Task<LeadResumoV1[]> ListaAsync(HttpClient admin, string filtro = "")
        => (await admin.GetFromJsonAsync<Pagina<LeadResumoV1>>($"/api/admin/leads{filtro}"))!.Itens.ToArray();

    private static async Task<LeadV1> LeadAsync(HttpClient admin, string email = Ana)
        => (await admin.GetFromJsonAsync<LeadV1>($"/api/admin/leads/{(await ListaAsync(admin)).Single(l => l.Email == email).Id}"))!;

    private static string[] Feitas(LeadV1 lead) => lead.Etapas.Where(e => e.Em is not null).Select(e => e.Etapa).ToArray();

    private async Task<T> NoBancoAsync<T>(Func<DevKitPageDb, Task<T>> acao)
    {
        using var escopo = _api.Services.CreateScope();
        return await acao(escopo.ServiceProvider.GetRequiredService<DevKitPageDb>());
    }

    /// <summary>Critério 1: a demonstração, o teste e a compra da mesma pessoa, com o e-mail escrito de três jeitos, são um lead só.</summary>
    [Fact]
    public async Task A_mesma_pessoa_na_demonstracao_no_teste_e_na_compra_e_um_lead_so_com_as_etapas_certas()
    {
        var admin = await AdminComPrecoAsync();

        (await DemonstracaoAsync("Ana@Solo.com", origem: new("google", "cpc", "lancamento", "https://www.google.com/search?q=devkit"))).EnsureSuccessStatusCode();
        Assert.Equal([EtapasDoLeadV1.PediuDemonstracao], Feitas(await LeadAsync(admin)));
        (await CadastroAsync(" ana@solo.com ", new("linkedin"))).EnsureSuccessStatusCode();
        Assert.Equal([EtapasDoLeadV1.PediuDemonstracao, EtapasDoLeadV1.PediuTeste, EtapasDoLeadV1.EmailEnviado], Feitas(await LeadAsync(admin)));
        (await LinkAsync("abrir")).EnsureSuccessStatusCode();
        Assert.Equal(EtapasDoLeadV1.AbriuLink, (await LeadAsync(admin)).Etapa);
        await (await LinkAsync("download")).Content.ReadAsByteArrayAsync();
        Assert.Equal(EtapasDoLeadV1.Baixou, (await LeadAsync(admin)).Etapa);

        // Entrar só no site não é entrar no dev.kit: o aplicativo é quem apresenta a chave da máquina.
        var ana = await _api.EntrarAsync(Ana, _api.Emails.TokenPara(Ana));
        Assert.Equal(EtapasDoLeadV1.Baixou, (await LeadAsync(admin)).Etapa);
        await _api.MaquinaAsync("maquina-da-ana");
        ana.DefaultRequestHeaders.Add(ContratoV1.CabecalhoDaChave, _api.Chaves["maquina-da-ana"]);
        (await ana.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1())).EnsureSuccessStatusCode();
        Assert.Equal(EtapasDoLeadV1.Entrou, (await LeadAsync(admin)).Etapa);
        (await CheckoutAsync("ANA@solo.com")).EnsureSuccessStatusCode();

        var lead = Assert.Single(await ListaAsync(admin));
        Assert.Equal((Ana, "Ana Souza", "Acme", "google", "lancamento", SituacoesDoLeadV1.Novo), (lead.Email, lead.Nome, lead.Empresa, lead.Origem, lead.Campanha, lead.Situacao));
        var detalhe = await LeadAsync(admin);
        Assert.Equal(
            [EtapasDoLeadV1.PediuDemonstracao, EtapasDoLeadV1.PediuTeste, EtapasDoLeadV1.EmailEnviado, EtapasDoLeadV1.AbriuLink, EtapasDoLeadV1.Baixou, EtapasDoLeadV1.Entrou, EtapasDoLeadV1.IniciouCompra],
            Feitas(detalhe));
        Assert.Equal(("Iniciou a compra", "google.com", "cpc"), (detalhe.EtapaTitulo, detalhe.Site, detalhe.Midia));
        Assert.Equal([AceitesDoLeadV1.Teste, AceitesDoLeadV1.Demonstracao], detalhe.Aceites.Select(a => a.Tipo));
    }

    /// <summary>LGPD: o checkout abandonado aparece sem aceite, e nenhum aceite de hoje autoriza marketing.</summary>
    [Fact]
    public async Task Checkout_abandonado_aparece_sem_aceite_e_sem_autorizar_marketing()
    {
        var admin = await AdminComPrecoAsync();
        (await CheckoutAsync("rui@solo.com")).EnsureSuccessStatusCode();
        (await CadastroAsync()).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await CheckoutAsync("nao-e-email")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await _api.CreateClient().PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Bia", "bia@x.com", false))).StatusCode);

        var rui = await LeadAsync(admin, "rui@solo.com");
        Assert.Equal(([EtapasDoLeadV1.IniciouCompra], 0, false), (Feitas(rui), rui.Aceites.Count, rui.AutorizaMarketing), new Comparador());
        Assert.Null(rui.Origem);
        var ana = await LeadAsync(admin);
        Assert.Contains("link e os avisos do teste", Assert.Single(ana.Aceites).Cobre);
        Assert.False(ana.AutorizaMarketing);
        Assert.Equal(2, (await ListaAsync(admin)).Length); // o pedido recusado não vira lead
    }

    private sealed class Comparador : IEqualityComparer<(string[], int, bool)>
    {
        public bool Equals((string[], int, bool) x, (string[], int, bool) y) => x.Item1.SequenceEqual(y.Item1) && x.Item2 == y.Item2 && x.Item3 == y.Item3;

        public int GetHashCode((string[], int, bool) obj) => obj.Item2;
    }

    /// <summary>
    /// Critério 2, com a falha de verdade: sem a tabela <c>Leads</c>, toda gravação do registro falha. O cadastro, a demonstração, o e-mail, a
    /// abertura, o download, a licença e o checkout respondem como sempre, e o log diz a etapa e o tipo do erro, sem o e-mail.
    /// </summary>
    [Fact]
    public async Task A_falha_ao_registrar_o_lead_nao_impede_o_cadastro_o_download_nem_a_compra()
    {
        var admin = await AdminComPrecoAsync();
        await NoBancoAsync(db => db.Database.ExecuteSqlRawAsync("DROP TABLE Leads"));

        Assert.Equal(HttpStatusCode.Created, (await DemonstracaoAsync()).StatusCode);
        Assert.Equal(HttpStatusCode.Accepted, (await CadastroAsync()).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await LinkAsync("abrir")).StatusCode);
        var zip = await LinkAsync("download");
        Assert.Equal((HttpStatusCode.OK, _api.GitHub.Zip.Length), (zip.StatusCode, (await zip.Content.ReadAsByteArrayAsync()).Length));
        var ana = await _api.EntrarAsync(Ana, _api.Emails.TokenPara(Ana));
        await _api.MaquinaAsync("maquina-da-ana");
        ana.DefaultRequestHeaders.Add(ContratoV1.CabecalhoDaChave, _api.Chaves["maquina-da-ana"]);
        Assert.Equal(HttpStatusCode.OK, (await ana.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1())).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await CheckoutAsync()).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/versoes/ultima/download")).StatusCode);

        Assert.Equal((1, 1), await NoBancoAsync(async db => (await db.PedidosDeDemonstracao.CountAsync(), await db.Usuarios.CountAsync(u => u.Email == Ana))));
        Assert.NotNull(await NoBancoAsync(db => db.LinksDeDownload.Select(l => l.BaixadoEmUtc).SingleAsync()));
        var falhas = _logs.De<RegistroDeLeads>();
        foreach (var etapa in new[] { EtapasDoLeadV1.PediuDemonstracao, EtapasDoLeadV1.PediuTeste, EtapasDoLeadV1.EmailEnviado, EtapasDoLeadV1.AbriuLink, EtapasDoLeadV1.Baixou, EtapasDoLeadV1.Entrou, EtapasDoLeadV1.IniciouCompra })
            Assert.Contains(falhas, l => l.Contains($"A etapa {etapa} de um lead não foi registrada", StringComparison.Ordinal));
        Assert.DoesNotContain(falhas, l => l.Contains(Ana, StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>Critério 3: o dev e o gestor recebem 403 em TODAS as rotas, e o anônimo, 401.</summary>
    [Fact]
    public async Task Dev_e_gestor_recebem_403_e_o_anonimo_401()
    {
        var admin = await _api.AdminAsync();
        (await CadastroAsync()).EnsureSuccessStatusCode();
        var id = (await LeadAsync(admin)).Id;
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestor-a");
        var (dev, _) = await _api.UsuarioAsync(admin, "dev-a", Papeis.Dev, empresa.Id);

        foreach (var (cliente, esperado) in new[] { (dev, HttpStatusCode.Forbidden), (gestor, HttpStatusCode.Forbidden), (_api.CreateClient(), HttpStatusCode.Unauthorized) })
        {
            foreach (var rota in new[] { "", "/totais", "/exportar", $"/{id}" })
                Assert.Equal((rota, esperado), (rota, (await cliente.GetAsync($"/api/admin/leads{rota}")).StatusCode));
            Assert.Equal(esperado, (await cliente.PutAsJsonAsync($"/api/admin/leads/{id}", new LeadEditadoV1(SituacoesDoLeadV1.Ganho))).StatusCode);
            Assert.Equal(esperado, (await cliente.DeleteAsync($"/api/admin/leads/{id}")).StatusCode);
        }

        Assert.Equal(SituacoesDoLeadV1.Novo, (await LeadAsync(admin)).Situacao);
        Assert.Equal(0, await NoBancoAsync(db => db.AcessosAosDados.CountAsync()));
    }

    [Fact]
    public async Task A_lista_pagina_e_filtra_e_os_totais_contam_quem_chegou_a_cada_etapa()
    {
        var admin = await AdminComPrecoAsync();
        (await CadastroAsync(origem: new("google", null, "lancamento"))).EnsureSuccessStatusCode();
        (await LinkAsync("abrir")).EnsureSuccessStatusCode();
        (await CadastroAsync("bia@x.com", new())).EnsureSuccessStatusCode();
        (await DemonstracaoAsync("caio@x.com")).EnsureSuccessStatusCode();
        (await CheckoutAsync("davi@x.com", new(Site: "https://www.indica.com.br/x"))).EnsureSuccessStatusCode();
        await NoBancoAsync(db => db.Leads.Where(l => l.Email == "caio@x.com").ExecuteUpdateAsync(s => s.SetProperty(l => l.PrimeiroContatoEmUtc, new DateTime(2026, 1, 10, 23, 59, 59))));

        Assert.Equal(["davi@x.com", "caio@x.com", "bia@x.com", Ana], (await ListaAsync(admin)).Select(l => l.Email));
        var segunda = (await admin.GetFromJsonAsync<Pagina<LeadResumoV1>>("/api/admin/leads?pagina=2&tamanho=3"))!;
        Assert.Equal((4, Ana), (segunda.Total, Assert.Single(segunda.Itens).Email));
        async Task FiltroAsync(string filtro, params string[] emails) => Assert.Equal((filtro, string.Join(",", emails)), (filtro, string.Join(",", (await ListaAsync(admin, filtro)).Select(l => l.Email))));
        await FiltroAsync("?etapa=abriu-link", Ana);
        await FiltroAsync("?etapa=email-enviado", "bia@x.com"); // a Ana já passou desta
        await FiltroAsync("?origem=google", Ana);
        await FiltroAsync("?origem=direto", "bia@x.com");
        await FiltroAsync("?origem=indica.com.br", "davi@x.com");
        await FiltroAsync("?origem=sem-registro", "caio@x.com");
        await FiltroAsync("?de=2026-01-10&ate=2026-01-10", "caio@x.com");
        await FiltroAsync("?ate=2026-01-09");
        await FiltroAsync("?ate=9999-12-31&situacao=novo&etapa=pediu-demonstracao", "caio@x.com");
        foreach (var torto in new[] { "?etapa=x", "?situacao=x", "?de=2026-02-01&ate=2026-01-01", "/totais?etapa=x", "/exportar?situacao=x" })
            Assert.Equal((torto, HttpStatusCode.BadRequest), (torto, (await admin.GetAsync($"/api/admin/leads{torto}")).StatusCode));

        var totais = (await admin.GetFromJsonAsync<TotaisDosLeadsV1>("/api/admin/leads/totais?de=2026-02-01"))!;
        Assert.Equal(3, totais.Total);
        Assert.Equal(["direto", "google", "indica.com.br"], totais.Origens);
        Assert.Equal(EtapasDoLeadV1.Todas, totais.Etapas.Select(e => e.Etapa));
        Assert.Equal([0, 2, 0, 2, 1, 0, 0, 1, 0, 0], totais.Etapas.Select(e => e.Total));
    }

    [Fact]
    public async Task O_admin_muda_a_situacao_e_a_anotacao_e_nada_mais_as_muda()
    {
        var admin = await AdminComPrecoAsync();
        (await CadastroAsync()).EnsureSuccessStatusCode();
        var id = (await LeadAsync(admin)).Id;

        var editado = (await (await admin.PutAsJsonAsync($"/api/admin/leads/{id}", new LeadEditadoV1(SituacoesDoLeadV1.EmContato, " Pediu para falar na segunda. "))).Content.ReadFromJsonAsync<LeadV1>())!;
        Assert.Equal((SituacoesDoLeadV1.EmContato, "Pediu para falar na segunda."), (editado.Situacao, editado.Anotacao));
        (await admin.PutAsJsonAsync($"/api/admin/leads/{id}", new LeadEditadoV1(SituacoesDoLeadV1.Perdido))).EnsureSuccessStatusCode();
        (await CheckoutAsync()).EnsureSuccessStatusCode();
        Assert.Equal((SituacoesDoLeadV1.Perdido, "Pediu para falar na segunda.", EtapasDoLeadV1.IniciouCompra), ((await LeadAsync(admin)).Situacao, (await LeadAsync(admin)).Anotacao, (await LeadAsync(admin)).Etapa));

        foreach (var torta in new[] { new LeadEditadoV1(), new LeadEditadoV1("outra"), new LeadEditadoV1(Anotacao: $"CPF {Cpf}") })
            Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync($"/api/admin/leads/{id}", torta)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PutAsJsonAsync("/api/admin/leads/999", new LeadEditadoV1(SituacoesDoLeadV1.Ganho))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync("/api/admin/leads/999")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.DeleteAsync("/api/admin/leads/999")).StatusCode);
    }

    /// <summary>
    /// Critérios 3 e 4: o CSV neutraliza a fórmula e fica na trilha de acesso; o CPF do checkout, o token dos e-mails e a senha não estão no
    /// lead, no CSV nem em nenhuma linha de log da API.
    /// </summary>
    [Fact]
    public async Task O_csv_escapa_formulas_entra_na_trilha_e_nem_ele_nem_o_log_levam_cpf_token_ou_senha()
    {
        var admin = await AdminComPrecoAsync();
        (await _api.CreateClient().PostAsJsonAsync("/api/demonstracoes",
            new PedidoDeDemonstracaoV1("=HYPERLINK(\"http://mau\")", Ana, $"MEI {Cpf}", "Meu CPF é " + Cpf, true, new("@fonte", null, "11.222.333/0001-81")))).EnsureSuccessStatusCode();
        (await CadastroAsync()).EnsureSuccessStatusCode();
        (await LinkAsync("abrir")).EnsureSuccessStatusCode();
        await _api.EntrarAsync(Ana, _api.Emails.TokenPara(Ana));
        (await CheckoutAsync()).EnsureSuccessStatusCode();

        var resposta = await admin.GetAsync("/api/admin/leads/exportar?origem=direto&etapa=iniciou-compra");
        var bytes = await resposta.Content.ReadAsByteArrayAsync();
        var csv = Encoding.UTF8.GetString(bytes);

        Assert.Equal((HttpStatusCode.OK, "text/csv"), (resposta.StatusCode, resposta.Content.Headers.ContentType!.MediaType));
        Assert.Matches(@"^leads-\d{8}\.csv$", resposta.Content.Headers.ContentDisposition!.FileName!);
        Assert.Equal(Encoding.UTF8.GetPreamble(), bytes[..3]);
        Assert.Contains($"\r\n{Ana};\"'=HYPERLINK(\"\"http://mau\"\")\";MEI [removido];Iniciou a compra;", csv);
        var trilha = await NoBancoAsync(db => db.AcessosAosDados.AsNoTracking().SingleAsync());
        Assert.Equal(("admin", 1, null, "exportar csv de leads, etapa iniciou-compra, origem direto"), (trilha.Login, trilha.Linhas, trilha.EmpresaId, trilha.OQue));

        var lead = await admin.GetStringAsync($"/api/admin/leads/{(await LeadAsync(admin)).Id}");
        var gravado = JsonSerializer.Serialize(await NoBancoAsync(db => db.Leads.AsNoTracking().SingleAsync()));
        var log = string.Join('\n', _logs.Todas);
        Assert.Contains("DevKitPage", log); // a captura está ligada
        foreach (var segredo in new[] { Cpf, "52998224725", "11.222.333/0001-81", _api.Emails.TokenPara(Ana), _api.Emails.TokenDoDownloadPara(Ana), ApiDeTeste.NovaSenha })
        {
            foreach (var texto in new[] { lead, gravado, csv, log })
                Assert.DoesNotContain(segredo, texto);
        }
    }

    /// <summary>Critério 6: a conta continua entrando, e a compra e o pedido de demonstração ficam.</summary>
    [Fact]
    public async Task Excluir_o_lead_preserva_a_conta_e_o_pedido()
    {
        var admin = await _api.AdminAsync();
        (await DemonstracaoAsync()).EnsureSuccessStatusCode();
        (await CadastroAsync()).EnsureSuccessStatusCode();
        var id = (await LeadAsync(admin)).Id;

        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/admin/leads/{id}")).StatusCode);

        Assert.Empty(await ListaAsync(admin));
        var ana = await _api.EntrarAsync(Ana, _api.Emails.TokenPara(Ana));
        Assert.Equal(Ana, (await ana.GetFromJsonAsync<ContaV1>("/api/conta"))!.Email);
        Assert.Equal(1, await NoBancoAsync(db => db.PedidosDeDemonstracao.CountAsync()));
        // Baixar e entrar depois da exclusão não o recriam.
        await (await LinkAsync("download")).Content.ReadAsByteArrayAsync();
        Assert.Empty(await ListaAsync(admin));
    }

    /// <summary>O download logado do site conta; a atualização do dev.kit instalado, não.</summary>
    [Fact]
    public async Task O_download_logado_do_site_conta_e_a_atualizacao_do_devkit_nao()
    {
        var admin = await _api.AdminAsync();
        (await CadastroAsync()).EnsureSuccessStatusCode();
        var ana = await _api.EntrarAsync(Ana, _api.Emails.TokenPara(Ana));

        Assert.Equal(HttpStatusCode.Forbidden, (await ana.GetAsync("/api/versoes/ultima/download")).StatusCode); // a conta de teste
        Assert.Equal(HttpStatusCode.OK, (await ana.GetAsync("/api/versoes/136/download")).StatusCode);
        Assert.Equal(EtapasDoLeadV1.EmailEnviado, (await LeadAsync(admin)).Etapa);
        await _api.DefinirPlanoAsync(Ana, PlanosV1.Pro);
        await (await ana.GetAsync("/api/versoes/ultima/download")).Content.ReadAsByteArrayAsync();
        Assert.Equal(EtapasDoLeadV1.Baixou, (await LeadAsync(admin)).Etapa);
    }

    /// <summary>Tudo o que a API escreve no log, por categoria.</summary>
    private sealed class LogsDaApi : ILoggerProvider
    {
        private readonly ConcurrentQueue<(string Categoria, string Texto)> _linhas = new();

        public IEnumerable<string> Todas => _linhas.Select(l => $"{l.Categoria}: {l.Texto}");

        public string[] De<T>() => _linhas.Where(l => l.Categoria == typeof(T).FullName).Select(l => l.Texto).ToArray();

        public ILogger CreateLogger(string categoria) => new Registro(categoria, _linhas);

        public void Dispose()
        {
        }

        private sealed class Registro(string categoria, ConcurrentQueue<(string, string)> destino) : ILogger
        {
            public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

            public bool IsEnabled(LogLevel logLevel) => true;

            public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
                => destino.Enqueue((categoria, formatter(state, exception) + exception));
        }
    }
}
