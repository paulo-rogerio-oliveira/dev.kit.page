using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace DevKitPage.Api.Tests;

/// <summary>
/// O CADASTRO AVULSO de quem quer testar o dev.kit (new-direction, item 8): o download exige o login, e quem não tem conta
/// se cadastra com nome e e-mail. A conta nasce papel dev sem empresa, o e-mail leva o link de definir a senha e o de baixar,
/// a resposta é a MESMA exista ou não o e-mail, e a rota é limitada por IP.
/// </summary>
public sealed class CadastroApiTests : IDisposable
{
    private readonly ApiDeTeste _api = new();

    public void Dispose() => _api.Dispose();

    [Fact]
    public async Task Cadastro_cria_o_dev_sem_empresa_manda_os_links_e_o_download_sai_pelo_do_email()
    {
        var anonimo = _api.CreateClient();

        var cadastro = await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("  Maria Souza ", " Maria@Exemplo.com ", Aceite: true));
        var feita = (await cadastro.Content.ReadFromJsonAsync<AdesaoFeitaV1>())!;

        Assert.Equal(HttpStatusCode.Accepted, cadastro.StatusCode);
        Assert.Equal("Enviamos o link de download para maria@exemplo.com. Ele vale 24 horas.", feita.Mensagem);
        var email = Assert.Single(_api.Emails.Mensagens);
        Assert.Equal("maria@exemplo.com", email.Para);
        Assert.Contains("Maria Souza", email.Texto);
        Assert.Contains($"{ApiDeTeste.UrlDoSite}/definir-senha?token=", email.Texto);
        Assert.Contains($"{ApiDeTeste.UrlDoSite}/baixar?token=", email.Texto);
        var token = _api.Emails.TokenPara("maria@exemplo.com");
        Assert.DoesNotContain(token, await cadastro.Content.ReadAsStringAsync()); // o link só vai por e-mail

        // O site só baixa pelo link do e-mail (assinaturas-e-leads, item 4): nem anônimo, nem com o login da conta de teste.
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonimo.GetAsync("/api/versoes/ultima/download")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await anonimo.PostAsJsonAsync("/api/conta/definir-senha", new DefinirSenhaV1(token, ApiDeTeste.NovaSenha))).StatusCode);
        var login = (await (await anonimo.PostAsJsonAsync("/api/auth/login", new LoginRequest("maria@exemplo.com", ApiDeTeste.NovaSenha))).Content.ReadFromJsonAsync<LoginResponse>())!;
        Assert.Equal((Papeis.Dev, (string?)null, false), (login.Papel, login.Empresa, login.DeveTrocarSenha));

        var logada = _api.CreateClient();
        logada.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.Token);
        Assert.Equal(HttpStatusCode.Forbidden, (await logada.GetAsync("/api/versoes/ultima/download")).StatusCode);
        var zip = await anonimo.PostAsJsonAsync("/api/versoes/link/download", new TokenDoDownloadV1(_api.Emails.TokenDoDownloadPara("maria@exemplo.com")));
        Assert.Equal(HttpStatusCode.OK, zip.StatusCode);
        Assert.Equal(_api.GitHub.Zip, await zip.Content.ReadAsByteArrayAsync());
    }

    /// <summary>
    /// Requisito NEGATIVO: o cadastro não revela se o e-mail já tem conta. A resposta (status e corpo) é a mesma; quem já tem
    /// conta recebe os links no PRÓPRIO e-mail, e nada muda na conta dele (a empresa e a senha ficam).
    /// </summary>
    [Fact]
    public async Task Cadastro_responde_igual_exista_ou_nao_o_email_e_nao_mexe_na_conta_existente()
    {
        var admin = await _api.AdminAsync();
        var a = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        await _api.DevPorAdesaoAsync(a.CodigoDeAdesao, "ana@a.com");
        var anonimo = _api.CreateClient();
        var antes = _api.Emails.Mensagens.Count;

        var novo = await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Bia", "bia@b.com", true));
        var repetido = await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Bia de novo", "bia@b.com", true));
        var daEmpresa = await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Outra Ana", "ana@a.com", true));

        Assert.Equal((HttpStatusCode.Accepted, HttpStatusCode.Accepted, HttpStatusCode.Accepted), (novo.StatusCode, repetido.StatusCode, daEmpresa.StatusCode));
        Assert.Equal(await novo.Content.ReadAsStringAsync(), await repetido.Content.ReadAsStringAsync());
        Assert.Equal((await novo.Content.ReadAsStringAsync()).Replace("bia@b.com", "ana@a.com", StringComparison.Ordinal), await daEmpresa.Content.ReadAsStringAsync());
        Assert.Equal(antes + 3, _api.Emails.Mensagens.Count); // cada dono recebe no próprio e-mail

        // A conta da empresa continua a mesma: o login com a senha de antes entra, com a empresa de antes.
        var login = (await (await anonimo.PostAsJsonAsync("/api/auth/login", new LoginRequest("ana@a.com", ApiDeTeste.NovaSenha))).Content.ReadFromJsonAsync<LoginResponse>())!;
        Assert.Equal("Empresa A", login.Empresa);
        var usuarios = (await admin.GetFromJsonAsync<UsuarioResumo[]>("/api/usuarios"))!;
        Assert.Single(usuarios, u => u.Login == "bia@b.com");
        Assert.Single(usuarios, u => u.Login == "ana@a.com");
    }

    /// <summary>
    /// Requisito NEGATIVO: a conta BLOQUEADA pelo admin não recebe link nenhum — e a resposta continua a mesma, para o
    /// cadastro não revelar nem a existência nem o bloqueio. A conta segue bloqueada (o login com a senha dela é recusado).
    /// </summary>
    [Fact]
    public async Task Cadastro_de_conta_bloqueada_responde_igual_e_nao_manda_email()
    {
        var admin = await _api.AdminAsync();
        var anonimo = _api.CreateClient();
        var primeiro = await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Bia", "bia@b.com", true));
        Assert.Equal(HttpStatusCode.NoContent, (await anonimo.PostAsJsonAsync("/api/conta/definir-senha", new DefinirSenhaV1(_api.Emails.TokenPara("bia@b.com"), ApiDeTeste.NovaSenha))).StatusCode);
        var bia = Assert.Single((await admin.GetFromJsonAsync<UsuarioResumo[]>("/api/usuarios"))!, u => u.Login == "bia@b.com");
        (await admin.PutAsJsonAsync($"/api/usuarios/{bia.Id}/bloqueio", new BloqueioDoUsuario(true))).EnsureSuccessStatusCode();
        var antes = _api.Emails.Mensagens.Count;

        var bloqueado = await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Bia", "bia@b.com", true));

        Assert.Equal(HttpStatusCode.Accepted, bloqueado.StatusCode);
        Assert.Equal(await primeiro.Content.ReadAsStringAsync(), await bloqueado.Content.ReadAsStringAsync());
        Assert.Equal(antes, _api.Emails.Mensagens.Count);
        Assert.Equal(HttpStatusCode.Locked, (await anonimo.PostAsJsonAsync("/api/auth/login", new LoginRequest("bia@b.com", ApiDeTeste.NovaSenha))).StatusCode);
    }

    [Fact]
    public async Task Cadastro_valida_nome_email_e_aceite_sem_criar_conta_nem_mandar_email()
    {
        var anonimo = _api.CreateClient();

        var semNada = await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("", "nao-e-email", false));
        var semAceite = await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Ana", "ana@x.com", false));
        var nomeLongo = await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1(new string('a', 300), "ana@x.com", true));

        Assert.Equal(HttpStatusCode.BadRequest, semNada.StatusCode);
        var texto = await semNada.Content.ReadAsStringAsync();
        Assert.Contains("\"nome\"", texto);
        Assert.Contains("\"email\"", texto);
        Assert.Contains("\"aceite\"", texto);
        Assert.Equal(HttpStatusCode.BadRequest, semAceite.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, nomeLongo.StatusCode);
        Assert.Empty(_api.Emails.Mensagens);
    }

    /// <summary>A rota é anônima e escreve: o limite por IP (<c>Conta:LimitePorMinuto</c>) a protege, com 429 acima dele.</summary>
    [Fact]
    public async Task Cadastro_tem_limite_por_ip()
    {
        using var limitada = new ApiDeTeste(configuracao: new Dictionary<string, string?> { ["Conta:LimitePorMinuto"] = "2" });
        var anonimo = limitada.CreateClient();

        var respostas = new List<HttpStatusCode>();
        for (var i = 0; i < 3; i++)
            respostas.Add((await anonimo.PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Ana", $"ana{i}@x.com", true))).StatusCode);

        Assert.Equal(new[] { HttpStatusCode.Accepted, HttpStatusCode.Accepted, HttpStatusCode.TooManyRequests }, respostas);
        Assert.Equal(2, limitada.Emails.Mensagens.Count);
    }

    /// <summary>
    /// O MODO DEMONSTRAÇÃO (sem SMTP, <c>Email:Host</c> vazio): o envio de verdade (<see cref="EnvioDeEmail"/>) grava o e-mail do
    /// cadastro no log, com o link de definir a senha e o de baixar — é assim que o ambiente local vê o link. Só em Development:
    /// fora dele o log não leva o link (<see cref="EmailApiTests"/>).
    /// </summary>
    [Fact]
    public async Task Cadastro_sem_smtp_grava_o_email_no_log()
    {
        var logs = new LogsGuardados();
        using var demonstracao = new ApiDeTeste(
            ambiente: "Development",
            configurarServicos: s =>
            {
                s.AddSingleton<IEnvioDeEmail, EnvioDeEmail>();
                s.AddSingleton<ILoggerProvider>(logs);
            },
            configuracao: new Dictionary<string, string?> { ["Email:Host"] = string.Empty });

        var cadastro = await demonstracao.CreateClient().PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Caio", "caio@x.com", true));

        Assert.Equal(HttpStatusCode.Accepted, cadastro.StatusCode);
        Assert.Empty(demonstracao.Emails.Mensagens); // o falso não foi usado: foi o envio de verdade
        var linha = Assert.Single(logs.Linhas, l => l.Contains("caio@x.com", StringComparison.Ordinal));
        Assert.Contains("E-mail não enviado (Email:Host não configurado)", linha);
        Assert.Contains($"{ApiDeTeste.UrlDoSite}/definir-senha?token=", linha);
        Assert.Contains($"{ApiDeTeste.UrlDoSite}/baixar?token=", linha);
    }

    /// <summary>Guarda as linhas de log do <see cref="EnvioDeEmail"/> (o modo demonstração).</summary>
    private sealed class LogsGuardados : ILoggerProvider
    {
        private readonly ConcurrentQueue<string> _linhas = new();

        public IReadOnlyList<string> Linhas => _linhas.ToArray();

        public ILogger CreateLogger(string categoria) => new Registro(categoria == typeof(EnvioDeEmail).FullName ? _linhas : null);

        public void Dispose()
        {
        }

        private sealed class Registro(ConcurrentQueue<string>? destino) : ILogger
        {
            public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

            public bool IsEnabled(LogLevel logLevel) => destino is not null;

            public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
                => destino?.Enqueue(formatter(state, exception));
        }
    }
}
