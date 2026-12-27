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
/// O envio de e-mail em todas as rotas (projeto assinaturas-e-leads, item 1), contra um servidor SMTP falso: a mensagem que CHEGA,
/// a falha que não derruba a operação e é reenviada com um link que funciona, a administração e o <c>/health</c>.
/// </summary>
public sealed class EmailApiTests : IDisposable
{
    private const string SenhaDoSmtp = "senha-do-smtp-que-nao-pode-vazar";
    private const string UsuarioDoSmtp = "usuario-do-smtp-que-nao-pode-vazar";

    private readonly ServidorSmtpDeMentira _smtp = new();
    private readonly LogsDaApi _logs = new();

    public void Dispose() => _smtp.Dispose();

    /// <summary>A API com o envio de VERDADE (e não o falso dos outros testes).</summary>
    private ApiDeTeste Api(string ambiente = "Testing", Dictionary<string, string?>? configuracao = null)
        => new(ambiente: ambiente, configurarServicos: s =>
        {
            s.AddSingleton<IEnvioDeEmail, EnvioDeEmail>();
            s.AddSingleton<ILoggerProvider>(_logs);
        }, configuracao: configuracao ?? _smtp.Configuracao());

    /// <summary>As quatro rotas que mandam o link: cada uma cria (ou usa) a conta do e-mail e responde como sempre.</summary>
    public static TheoryData<string, string> Rotas => new()
    {
        { TiposDeEmailV1.Adesao, "Defina a sua senha do dev.kit" },
        { TiposDeEmailV1.Cadastro, "Seu acesso ao teste do dev.kit" },
        { TiposDeEmailV1.Link, "Link para definir a sua senha do dev.kit" },
        { TiposDeEmailV1.Compra, "Bem-vindo ao dev.kit: defina a sua senha" },
    };

    private static async Task<HttpResponseMessage> PedirAsync(ApiDeTeste api, HttpClient admin, string tipo, string email)
    {
        var anonimo = api.CreateClient();
        switch (tipo)
        {
            case TiposDeEmailV1.Adesao:
                var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
                return await anonimo.PostAsJsonAsync("/api/conta/adesao", new AdesaoV1(empresa.CodigoDeAdesao, email, "Ana"));
            case TiposDeEmailV1.Cadastro:
                return await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Ana", email, true));
            case TiposDeEmailV1.Link:
                using (var escopo = api.Services.CreateScope())
                {
                    var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
                    db.Usuarios.Add(new Usuario { Login = email, Email = email, Nome = "Ana", Papel = Papeis.Dev, SenhaHash = "x", CriadoEmUtc = DateTime.UtcNow });
                    await db.SaveChangesAsync();
                }

                return await anonimo.PostAsJsonAsync("/api/conta/link", new PedidoDeLinkV1(email));
            default:
                var corpo = JsonSerializer.Serialize(new AvisoDoGatewayV1("evt_1", TiposDeAviso.PagamentoAprovado, new DadosDoAvisoV1(email, "Ana", "sub_1", PlanosV1.Pro)),
                    new JsonSerializerOptions(JsonSerializerDefaults.Web));
                using (var pedido = new HttpRequestMessage(HttpMethod.Post, "/api/pagamentos/webhook") { Content = new StringContent(corpo, Encoding.UTF8, "application/json") })
                {
                    pedido.Headers.Add(RegrasDoGateway.Cabecalho, RegrasDoGateway.Assinar(ApiDeTeste.SegredoDoWebhook, corpo, DateTimeOffset.UtcNow));
                    return await anonimo.SendAsync(pedido);
                }
        }
    }

    private static HttpStatusCode Esperado(string tipo) => tipo == TiposDeEmailV1.Compra ? HttpStatusCode.OK : HttpStatusCode.Accepted;

    private static async Task<EstadoDoEmailV1> EstadoAsync(HttpClient admin, string consulta = "")
        => (await admin.GetFromJsonAsync<EstadoDoEmailV1>("/api/admin/email" + consulta))!;

    private static async Task DefinirSenhaAsync(ApiDeTeste api, string token, HttpStatusCode esperado = HttpStatusCode.NoContent)
        => Assert.Equal(esperado, (await api.CreateClient().PostAsJsonAsync("/api/conta/definir-senha", new DefinirSenhaV1(token, ApiDeTeste.NovaSenha))).StatusCode);

    /// <summary>A volta do worker com a espera já vencida.</summary>
    private static async Task<int> VoltaDoWorkerAsync(ApiDeTeste api)
    {
        using var escopo = api.Services.CreateScope();
        await escopo.ServiceProvider.GetRequiredService<DevKitPageDb>().EnviosDeEmail.Where(e => e.ProximaTentativaEmUtc != null)
            .ExecuteUpdateAsync(s => s.SetProperty(e => e.ProximaTentativaEmUtc, DateTime.UtcNow.AddSeconds(-1)));
        return await escopo.ServiceProvider.GetRequiredService<IEnviosDeEmail>().ReenviarPendentesAsync(default);
    }

    [Theory]
    [MemberData(nameof(Rotas))]
    public async Task Cada_rota_entrega_com_destinatario_assunto_e_link_absoluto_que_funciona(string tipo, string assunto)
    {
        using var api = Api();
        var admin = await api.AdminAsync();

        var resposta = await PedirAsync(api, admin, tipo, "ana@solo.com");

        Assert.Equal(Esperado(tipo), resposta.StatusCode);
        var carta = Assert.Single(_smtp.Cartas);
        Assert.Equal(("nao-responda@site.test", "ana@solo.com", assunto), (carta.De, carta.Para, carta.Assunto));
        Assert.Contains($"{ApiDeTeste.UrlDoSite}/definir-senha?token=", carta.Texto);
        Assert.Contains("Olá, Ana!", carta.Texto);
        Assert.Equal(tipo == TiposDeEmailV1.Cadastro, carta.Texto.Contains($"{ApiDeTeste.UrlDoSite}/baixar?token=", StringComparison.Ordinal));
        await DefinirSenhaAsync(api, carta.Token);

        var envio = Assert.Single((await EstadoAsync(admin)).Envios.Itens);
        Assert.Equal(("ana@solo.com", tipo, SituacoesDoEmailV1.Enviado, 1, null), (envio.Para, envio.Tipo, envio.Situacao, envio.Tentativas, envio.Erro));
        Assert.NotNull(envio.EnviadoEm);
        Assert.Null(envio.ProximaTentativaEm);
        Assert.Equal(0, await VoltaDoWorkerAsync(api)); // o que saiu não volta à fila
        Assert.Single(_smtp.Cartas);
    }

    [Theory]
    [MemberData(nameof(Rotas))]
    public async Task Falha_do_smtp_nao_derruba_a_rota_fica_registrada_e_a_nova_tentativa_entrega_um_link_que_funciona(string tipo, string assunto)
    {
        using var api = Api();
        var admin = await api.AdminAsync();
        _smtp.Modo = ModoDoSmtp.Indisponivel;

        var resposta = await PedirAsync(api, admin, tipo, "ana@solo.com");

        Assert.Equal(Esperado(tipo), resposta.StatusCode);
        Assert.Empty(_smtp.Cartas);
        var falha = Assert.Single((await EstadoAsync(admin, "?situacao=falhou")).Envios.Itens);
        Assert.Equal((tipo, 1, "O servidor SMTP recusou o envio (451 4.3.0)."), (falha.Tipo, falha.Tentativas, falha.Erro));
        Assert.True(falha.ProximaTentativaEm > DateTimeOffset.UtcNow);

        _smtp.Modo = ModoDoSmtp.Aceita;
        Assert.Equal(1, await VoltaDoWorkerAsync(api));

        var carta = Assert.Single(_smtp.Cartas);
        Assert.Equal(("ana@solo.com", assunto), (carta.Para, carta.Assunto));
        await DefinirSenhaAsync(api, carta.Token);
        var envio = Assert.Single((await EstadoAsync(admin)).Envios.Itens);
        Assert.Equal((falha.Id, SituacoesDoEmailV1.Enviado, 2), (envio.Id, envio.Situacao, envio.Tentativas));
    }

    /// <summary>Requisito NEGATIVO: com o SMTP fora, as rotas anônimas continuam respondendo igual exista ou não a conta.</summary>
    [Fact]
    public async Task Com_o_smtp_fora_a_resposta_anonima_nao_revela_se_a_conta_existe()
    {
        using var api = Api();
        var admin = await api.AdminAsync();
        await PedirAsync(api, admin, TiposDeEmailV1.Cadastro, "ana@solo.com");
        _smtp.Modo = ModoDoSmtp.Indisponivel;
        var anonimo = api.CreateClient();

        var comConta = await anonimo.PostAsJsonAsync("/api/conta/link", new PedidoDeLinkV1("ana@solo.com"));
        var semConta = await anonimo.PostAsJsonAsync("/api/conta/link", new PedidoDeLinkV1("ninguem@solo.com"));
        var cadastroDeQuemTem = await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Ana", "ana@solo.com", true));
        var cadastroNovo = await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Bia", "bia@solo.com", true));

        Assert.Equal((semConta.StatusCode, await semConta.Content.ReadAsStringAsync()), (comConta.StatusCode, await comConta.Content.ReadAsStringAsync()));
        Assert.Equal((cadastroNovo.StatusCode, (await cadastroNovo.Content.ReadAsStringAsync()).Replace("bia@", "ana@", StringComparison.Ordinal)),
            (cadastroDeQuemTem.StatusCode, await cadastroDeQuemTem.Content.ReadAsStringAsync()));
    }

    [Fact]
    public async Task O_admin_reenvia_a_falha_com_um_link_novo_e_o_que_ja_saiu_e_conflito()
    {
        using var api = Api();
        var admin = await api.AdminAsync();
        _smtp.Modo = ModoDoSmtp.RecusaDestinatario;
        await PedirAsync(api, admin, TiposDeEmailV1.Compra, "ana@solo.com");

        // A recusa do destinatário é definitiva: não há nova tentativa sozinha, e o admin a vê como falha a resolver.
        var estado = await EstadoAsync(admin);
        var falha = Assert.Single(estado.Envios.Itens);
        Assert.Equal((1, SituacoesDoEmailV1.Falhou, null), (estado.FalhasSemNovaTentativa, falha.Situacao, falha.ProximaTentativaEm));
        Assert.Equal("O servidor SMTP recusou o destinatário (550 5.1.1): a caixa não existe ou não recebe.", falha.Erro);
        Assert.Equal(0, await VoltaDoWorkerAsync(api));

        _smtp.Modo = ModoDoSmtp.Aceita;
        var reenvio = await admin.PostAsync($"/api/admin/email/envios/{falha.Id}/reenviar", null);
        Assert.Equal(HttpStatusCode.OK, reenvio.StatusCode);
        Assert.Equal((SituacoesDoEmailV1.Enviado, 2), ((await reenvio.Content.ReadFromJsonAsync<EnvioDeEmailV1>())! is var e ? (e.Situacao, e.Tentativas) : default));
        await DefinirSenhaAsync(api, Assert.Single(_smtp.Cartas).Token);

        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsync($"/api/admin/email/envios/{falha.Id}/reenviar", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PostAsync("/api/admin/email/envios/9999/reenviar", null)).StatusCode);
        Assert.Single(_smtp.Cartas);
    }

    [Fact]
    public async Task O_teste_do_admin_devolve_o_sucesso_ou_o_motivo_sem_expor_a_configuracao()
    {
        using var api = Api(configuracao: _smtp.Configuracao(("Email:Usuario", UsuarioDoSmtp), ("Email:Senha", SenhaDoSmtp)));
        var admin = await api.AdminAsync();

        async Task<(EnvioDeEmailV1 Envio, string Corpo)> TestarAsync()
        {
            var resposta = await admin.PostAsJsonAsync("/api/admin/email/teste", new TesteDeEmailV1("admin@site.test"));
            Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
            return ((await resposta.Content.ReadFromJsonAsync<EnvioDeEmailV1>())!, await resposta.Content.ReadAsStringAsync());
        }

        // O admin semeado entra como "admin", sem e-mail: sem informar um, o pedido diz o que falta.
        var semEmail = await admin.PostAsJsonAsync("/api/admin/email/teste", new TesteDeEmailV1());
        Assert.Equal(HttpStatusCode.BadRequest, semEmail.StatusCode);
        Assert.Contains("não tem e-mail", (await semEmail.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());

        var (certo, _) = await TestarAsync();
        Assert.Equal((SituacoesDoEmailV1.Enviado, "admin@site.test"), (certo.Situacao, certo.Para));
        var carta = Assert.Single(_smtp.Cartas);
        Assert.Equal(("admin@site.test", "E-mail de teste do dev.kit"), (carta.Para, carta.Assunto));
        Assert.DoesNotContain("token=", carta.Texto);

        _smtp.Modo = ModoDoSmtp.RecusaSenha;
        var (errado, corpo) = await TestarAsync();
        Assert.Equal((SituacoesDoEmailV1.Falhou, null), (errado.Situacao, errado.ProximaTentativaEm)); // o teste não é reenviado sozinho
        Assert.Contains("recusou o usuário ou a senha", errado.Erro);

        var painel = await admin.GetStringAsync("/api/admin/email");
        var estado = await EstadoAsync(admin);
        Assert.Equal(errado.Id, estado.UltimoTeste!.Id);
        Assert.Equal((true, true, true, true, true), (estado.Configuracao.Pronta, estado.Configuracao.Servidor, estado.Configuracao.Credenciais, estado.Configuracao.Remetente, estado.Configuracao.Site));
        foreach (var valor in new[] { SenhaDoSmtp, UsuarioDoSmtp, "127.0.0.1", "nao-responda@site.test" })
        {
            Assert.DoesNotContain(valor, corpo);
            Assert.DoesNotContain(valor, painel);
        }

        Assert.DoesNotContain(_logs.Linhas, l => l.Contains(SenhaDoSmtp, StringComparison.Ordinal));
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsync($"/api/admin/email/envios/{errado.Id}/reenviar", null)).StatusCode);
    }

    [Fact]
    public async Task O_servidor_que_nao_responde_vira_falha_no_tempo_limite()
    {
        using var api = Api(configuracao: _smtp.Configuracao(("Email:TempoLimiteSegundos", "1")));
        var admin = await api.AdminAsync();
        _smtp.Modo = ModoDoSmtp.Mudo;

        var teste = await (await admin.PostAsJsonAsync("/api/admin/email/teste", new TesteDeEmailV1("admin@site.test"))).Content.ReadFromJsonAsync<EnvioDeEmailV1>();

        Assert.Equal((SituacoesDoEmailV1.Falhou, "O servidor SMTP não respondeu em 1 s."), (teste!.Situacao, teste.Erro));
    }

    /// <summary>
    /// O limite vale também ANTES de a conexão abrir: 192.0.2.1 (RFC 5737) não responde, e o sistema levaria ~21 s para desistir.
    /// Numa rede que o recusa na hora, a falha é a da conexão — e continua dentro do limite.
    /// </summary>
    [Fact]
    public async Task O_host_inalcancavel_vira_falha_no_tempo_limite()
    {
        using var api = Api(configuracao: _smtp.Configuracao(("Email:Host", "192.0.2.1"), ("Email:Porta", "587"), ("Email:TempoLimiteSegundos", "2")));
        var admin = await api.AdminAsync();

        var cronometro = System.Diagnostics.Stopwatch.StartNew();
        var teste = await (await admin.PostAsJsonAsync("/api/admin/email/teste", new TesteDeEmailV1("admin@site.test"))).Content.ReadFromJsonAsync<EnvioDeEmailV1>();

        Assert.True(cronometro.Elapsed < TimeSpan.FromSeconds(10), $"O limite era 2 s e o envio levou {cronometro.Elapsed.TotalSeconds:0.0} s.");
        Assert.Equal(SituacoesDoEmailV1.Falhou, teste!.Situacao);
        Assert.Contains(teste.Erro, new[] { "O servidor SMTP não respondeu em 2 s." }.Append(teste.Erro!.StartsWith("Não foi possível conectar", StringComparison.Ordinal) ? teste.Erro : ""));
    }

    /// <summary>O envio dado como falho no limite não pode sair depois, por trás: a nova tentativa mandaria dois.</summary>
    [Fact]
    public async Task O_envio_abandonado_no_limite_nao_sai_quando_o_servidor_acorda()
    {
        using var api = Api(configuracao: _smtp.Configuracao(("Email:TempoLimiteSegundos", "1")));
        var admin = await api.AdminAsync();
        _smtp.Modo = ModoDoSmtp.Lento;

        var teste = await (await admin.PostAsJsonAsync("/api/admin/email/teste", new TesteDeEmailV1("admin@site.test"))).Content.ReadFromJsonAsync<EnvioDeEmailV1>();
        Assert.Equal(SituacoesDoEmailV1.Falhou, teste!.Situacao);
        await Task.Delay(TimeSpan.FromSeconds(4));

        Assert.Empty(_smtp.Cartas);
    }

    /// <summary>
    /// A falha ao GRAVAR o envio (a tabela que o deploy esqueceu) não se disfarça de duplicidade: a rota responde 500 e nada fica
    /// pela metade. O gateway só repete o que não teve 2xx — com um 200 aqui a compra paga se perderia. Com a tabela no lugar, o
    /// MESMO pedido entrega.
    /// </summary>
    [Theory]
    [InlineData(TiposDeEmailV1.Adesao)]
    [InlineData(TiposDeEmailV1.Cadastro)]
    [InlineData(TiposDeEmailV1.Compra)]
    public async Task Sem_a_tabela_dos_envios_a_rota_responde_500_nao_grava_nada_e_o_mesmo_pedido_vale_depois(string tipo)
    {
        using var api = Api();
        var admin = await api.AdminAsync();
        await ComBancoAsync(api, db => db.Database.ExecuteSqlRawAsync("ALTER TABLE EnviosDeEmail RENAME TO EnviosGuardados"));

        Assert.Equal(HttpStatusCode.InternalServerError, (await PedirAsync(api, admin, tipo, "ana@solo.com")).StatusCode);

        Assert.Equal(0, await ComBancoAsync(api, db => db.Usuarios.CountAsync(u => u.Email == "ana@solo.com")));
        Assert.Equal(0, await ComBancoAsync(api, db => db.EventosDePagamento.CountAsync()));
        Assert.Empty(_smtp.Cartas);

        await ComBancoAsync(api, db => db.Database.ExecuteSqlRawAsync("ALTER TABLE EnviosGuardados RENAME TO EnviosDeEmail"));
        var depois = await PedirAsync(api, admin, tipo, "ana@solo.com");
        Assert.Equal(Esperado(tipo), depois.StatusCode);
        if (tipo == TiposDeEmailV1.Compra)
            Assert.True((await depois.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("processado").GetBoolean());
        await DefinirSenhaAsync(api, Assert.Single(_smtp.Cartas).Token);
    }

    private static async Task<T> ComBancoAsync<T>(ApiDeTeste api, Func<DevKitPageDb, Task<T>> acao)
    {
        using var escopo = api.Services.CreateScope();
        return await acao(escopo.ServiceProvider.GetRequiredService<DevKitPageDb>());
    }

    [Fact]
    public async Task Dev_e_gestor_recebem_403_na_administracao_do_email()
    {
        using var api = Api();
        var admin = await api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (dev, _) = await api.UsuarioAsync(admin, "ana.dev", Papeis.Dev, empresa.Id);
        var gestor = await api.GestorAsync(admin, empresa.Id, "gestor.a");

        foreach (var (cliente, esperado) in new[] { (dev, HttpStatusCode.Forbidden), (gestor, HttpStatusCode.Forbidden), (api.CreateClient(), HttpStatusCode.Unauthorized) })
        {
            Assert.Equal(esperado, (await cliente.GetAsync("/api/admin/email")).StatusCode);
            Assert.Equal(esperado, (await cliente.PostAsJsonAsync("/api/admin/email/teste", new TesteDeEmailV1("x@site.test"))).StatusCode);
            Assert.Equal(esperado, (await cliente.PostAsync("/api/admin/email/envios/1/reenviar", null)).StatusCode);
        }

        Assert.Empty(_smtp.Cartas);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.GetAsync("/api/admin/email?situacao=outra")).StatusCode);
    }

    private static Dictionary<string, string?> Producao(Dictionary<string, string?> configuracao, string pasta)
        => new(configuracao) { ["ProtecaoDeDados:Pasta"] = pasta };

    [Theory]
    [InlineData("", ApiDeTeste.UrlDoSite, "Degraded", "Email__Host")]
    [InlineData("127.0.0.1", "", "Degraded", "Conta__UrlDoSite")]
    [InlineData("127.0.0.1", "site.test", "Degraded", "Conta__UrlDoSite")]
    [InlineData("127.0.0.1", ApiDeTeste.UrlDoSite, "Healthy", null)]
    public async Task Em_production_a_configuracao_que_falta_degrada_o_health_e_o_admin_ve_o_motivo(string host, string site, string saude, string? falta)
    {
        var pasta = Directory.CreateTempSubdirectory("devkitpage-email-").FullName;
        try
        {
            using var api = Api("Production", Producao(_smtp.Configuracao(("Email:Host", host), ("Conta:UrlDoSite", site)), pasta));
            var admin = await api.AdminAsync(); // a API sobe do mesmo jeito

            Assert.Equal(saude, await api.CreateClient().GetStringAsync("/health"));
            var configuracao = (await EstadoAsync(admin)).Configuracao;
            Assert.Equal(falta is null, configuracao.Pronta);
            if (falta is not null)
                Assert.Contains(falta, Assert.Single(configuracao.Faltas));
        }
        finally
        {
            Directory.Delete(pasta, recursive: true);
        }
    }

    /// <summary>
    /// Fora de Development nenhum log — de categoria nenhuma — leva o link: sem SMTP (o caso que o escrevia inteiro), com o envio
    /// que falha e com o que sai.
    /// </summary>
    [Fact]
    public async Task Fora_de_development_nenhum_log_leva_o_link_nem_o_token()
    {
        var pasta = Directory.CreateTempSubdirectory("devkitpage-email-").FullName;
        try
        {
            using (var semSmtp = Api("Production", Producao(new() { ["Email:Host"] = string.Empty }, pasta)))
            {
                Assert.Equal(HttpStatusCode.Accepted, (await PedirAsync(semSmtp, semSmtp.CreateClient(), TiposDeEmailV1.Cadastro, "ana@solo.com")).StatusCode);
                Assert.Contains(_logs.Linhas, l => l.Contains("Email:Host não configurado", StringComparison.Ordinal));
            }

            using var api = Api("Production", Producao(_smtp.Configuracao(), pasta));
            _smtp.Modo = ModoDoSmtp.Indisponivel;
            await PedirAsync(api, api.CreateClient(), TiposDeEmailV1.Cadastro, "ana@solo.com");
            Assert.Contains(_logs.Linhas, l => l.Contains("falhou na tentativa 1", StringComparison.Ordinal));
            _smtp.Modo = ModoDoSmtp.Aceita;
            Assert.Equal(1, await VoltaDoWorkerAsync(api));

            var (token, doDownload) = (Assert.Single(_smtp.Cartas).Token, Assert.Single(_smtp.Cartas).TokenDoDownload);
            Assert.NotEmpty(token);
            // As rotas do link também não o escrevem: o token vai no corpo, inclusive quando a rota falha (o GitHub fora do ar).
            Assert.Equal(HttpStatusCode.OK, (await api.CreateClient().PostAsJsonAsync("/api/versoes/link/abrir", new TokenDoDownloadV1(doDownload))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await api.CreateClient().PostAsJsonAsync("/api/versoes/link/download", new TokenDoDownloadV1(doDownload))).StatusCode);
            Assert.DoesNotContain(_logs.Linhas, l => l.Contains(doDownload, StringComparison.Ordinal) || l.Contains("/baixar?", StringComparison.Ordinal));
            Assert.DoesNotContain(_logs.Linhas, l => l.Contains("token=", StringComparison.OrdinalIgnoreCase)
                || l.Contains("definir-senha?", StringComparison.Ordinal) || l.Contains(token, StringComparison.Ordinal));
        }
        finally
        {
            Directory.Delete(pasta, recursive: true);
        }
    }

    /// <summary>Todas as linhas de log da API, de qualquer categoria e nível, com a exceção.</summary>
    private sealed class LogsDaApi : ILoggerProvider, ILogger
    {
        private readonly ConcurrentQueue<string> _linhas = new();

        public IReadOnlyList<string> Linhas => _linhas.ToArray();

        public ILogger CreateLogger(string categoryName) => this;

        public void Dispose()
        {
        }

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
            => _linhas.Enqueue($"{formatter(state, exception)} {exception}");
    }
}
