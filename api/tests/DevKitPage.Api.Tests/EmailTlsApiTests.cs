using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DevKitPage.Api.Tests;

/// <summary>
/// O envio por TLS direto e por STARTTLS (doc-user, item 3), contra um servidor SMTP falso que cifra de verdade: o certificado
/// conferido, as recusas com o motivo e a configuração incompleta acusada antes de conectar — sem a senha em lugar nenhum.
/// </summary>
public sealed class EmailTlsApiTests : IDisposable
{
    private const string Usuario = "usuario-do-smtp-que-nao-pode-vazar";
    private const string Senha = "senha-do-smtp-que-nao-pode-vazar";
    private const string FalhaDoTls = "A conexão segura (TLS) com o servidor SMTP falhou: confira a porta e o certificado do servidor.";

    private readonly CertificadosDeTeste _certificados = new();
    private readonly LogsDaApi _logs = new();

    public void Dispose() => _certificados.Dispose();

    private ServidorSmtpDeMentira Servidor(TlsDoServidor tls) => new(tls, tls == TlsDoServidor.Nenhum ? null : _certificados.Emitir());

    /// <summary>A API com o envio de verdade; as <paramref name="raizes"/> são as em que ela confia (nulas: as do sistema).</summary>
    private ApiDeTeste Api(ServidorSmtpDeMentira smtp, TlsDoServidor tls, X509Certificate2Collection? raizes, params (string, string?)[] mais)
        => new(configurarServicos: s =>
        {
            s.AddSingleton<IEnvioDeEmail>(p => new EnvioDeEmail(p.GetRequiredService<IOptions<OpcoesDeEmail>>(), p.GetRequiredService<ILogger<EnvioDeEmail>>())
            {
                RaizesDeTeste = raizes,
            });
            s.AddSingleton<ILoggerProvider>(_logs);
        }, configuracao: smtp.Configuracao([
            ("Email:Ssl", "true"), ("Email:TlsDireto", tls == TlsDoServidor.Direto ? "true" : null),
            ("Email:Usuario", Usuario), ("Email:Senha", Senha), .. mais,
        ]));

    private static async Task<(EnvioDeEmailV1 Envio, string Corpo)> TestarAsync(HttpClient admin)
    {
        var resposta = await admin.PostAsJsonAsync("/api/admin/email/teste", new TesteDeEmailV1("admin@site.test"));
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        return ((await resposta.Content.ReadFromJsonAsync<EnvioDeEmailV1>())!, await resposta.Content.ReadAsStringAsync());
    }

    /// <summary>Requisito NEGATIVO: a senha, em claro ou no base64 do AUTH, não aparece na resposta, no painel nem em log nenhum.</summary>
    private async Task SemSegredoAsync(HttpClient admin, string corpo)
    {
        var painel = await admin.GetStringAsync("/api/admin/email");
        foreach (var segredo in new[] { Senha, Usuario, Convert.ToBase64String(Encoding.UTF8.GetBytes(Senha)), Convert.ToBase64String(Encoding.UTF8.GetBytes(Usuario)) })
        {
            Assert.DoesNotContain(segredo, corpo);
            Assert.DoesNotContain(segredo, painel);
            Assert.DoesNotContain(_logs.Linhas, l => l.Contains(segredo, StringComparison.Ordinal));
        }

        Assert.NotEmpty(_logs.Linhas);
    }

    /// <summary>O defeito relatado: com o SmtpClient do .NET, o servidor de TLS direto nunca respondia e o envio morria no prazo.</summary>
    [Theory]
    [InlineData(TlsDoServidor.Direto)]
    [InlineData(TlsDoServidor.StartTls)]
    public async Task Entrega_cifrado_com_o_login_da_configuracao(TlsDoServidor tls)
    {
        using var smtp = Servidor(tls);
        using var api = Api(smtp, tls, _certificados.Raizes);
        var admin = await api.AdminAsync();

        var (envio, corpo) = await TestarAsync(admin);

        Assert.Equal((SituacoesDoEmailV1.Enviado, null), (envio.Situacao, envio.Erro));
        var carta = Assert.Single(smtp.Cartas);
        Assert.Equal(("nao-responda@site.test", "admin@site.test", "E-mail de teste do dev.kit", true), (carta.De, carta.Para, carta.Assunto, carta.Cifrada));
        Assert.Contains("o envio está funcionando", carta.Texto);
        Assert.Equal((Usuario, Senha), Assert.Single(smtp.Logins));
        await SemSegredoAsync(admin, corpo);
    }

    [Theory]
    [InlineData(TlsDoServidor.Direto, ModoDoSmtp.RecusaSenha, "O servidor SMTP recusou o usuário ou a senha, ou exige conexão segura (535 5.7.8).")]
    [InlineData(TlsDoServidor.StartTls, ModoDoSmtp.RecusaSenha, "O servidor SMTP recusou o usuário ou a senha, ou exige conexão segura (535 5.7.8).")]
    [InlineData(TlsDoServidor.Direto, ModoDoSmtp.RecusaRemetente, "O servidor SMTP recusou o remetente (550 5.7.1): confira a app setting Email__Remetente.")]
    [InlineData(TlsDoServidor.StartTls, ModoDoSmtp.RecusaRemetente, "O servidor SMTP recusou o remetente (550 5.7.1): confira a app setting Email__Remetente.")]
    [InlineData(TlsDoServidor.Direto, ModoDoSmtp.Mudo, "O servidor SMTP não respondeu em 3 s.")]
    [InlineData(TlsDoServidor.StartTls, ModoDoSmtp.Mudo, "O servidor SMTP não respondeu em 3 s.")]
    public async Task A_recusa_e_o_prazo_viram_o_motivo_sem_segredo(TlsDoServidor tls, ModoDoSmtp modo, string motivo)
    {
        using var smtp = Servidor(tls);
        smtp.Modo = modo;
        using var api = Api(smtp, tls, _certificados.Raizes, ("Email:TempoLimiteSegundos", modo == ModoDoSmtp.Mudo ? "3" : "20"));
        var admin = await api.AdminAsync();

        var (envio, corpo) = await TestarAsync(admin);

        Assert.Equal((SituacoesDoEmailV1.Falhou, motivo), (envio.Situacao, envio.Erro));
        Assert.Empty(smtp.Cartas);
        // O texto do servidor traz o endereço do remetente: ele não passa adiante.
        Assert.DoesNotContain("nao-responda@site.test", corpo);
        await SemSegredoAsync(admin, corpo);
    }

    /// <summary>Requisito NEGATIVO: o certificado inválido não recebe nem o login, com a cadeia, o nome ou a validade errada.</summary>
    [Theory]
    [InlineData(TlsDoServidor.Direto, "raiz")]
    [InlineData(TlsDoServidor.Direto, "nome")]
    [InlineData(TlsDoServidor.Direto, "vencido")]
    [InlineData(TlsDoServidor.StartTls, "raiz")]
    [InlineData(TlsDoServidor.StartTls, "nome")]
    [InlineData(TlsDoServidor.StartTls, "vencido")]
    public async Task O_certificado_invalido_e_recusado_antes_do_login(TlsDoServidor tls, string defeito)
    {
        using var smtp = new ServidorSmtpDeMentira(tls, _certificados.Emitir(defeito == "nome" ? "outro.test" : null, vencido: defeito == "vencido"));
        using var api = Api(smtp, tls, defeito == "raiz" ? null : _certificados.Raizes);
        var admin = await api.AdminAsync();

        var (envio, _) = await TestarAsync(admin);

        Assert.Equal((SituacoesDoEmailV1.Falhou, FalhaDoTls), (envio.Situacao, envio.Erro));
        Assert.Empty(smtp.Logins);
        Assert.Empty(smtp.Cartas);
    }

    /// <summary>Requisito NEGATIVO: com o <c>Email:Ssl</c>, o servidor que não oferece o STARTTLS não recebe a senha em claro.</summary>
    [Fact]
    public async Task Sem_starttls_no_servidor_nada_sai_em_claro()
    {
        using var smtp = Servidor(TlsDoServidor.Nenhum);
        using var api = Api(smtp, TlsDoServidor.Nenhum, null);

        var (envio, _) = await TestarAsync(await api.AdminAsync());

        Assert.Equal((SituacoesDoEmailV1.Falhou, "O servidor SMTP não oferece STARTTLS nesta porta: o e-mail não é enviado sem conexão segura."), (envio.Situacao, envio.Erro));
        Assert.Empty(smtp.Logins);
        Assert.Empty(smtp.Cartas);
    }

    /// <summary>A mensagem aceita é um envio feito: o servidor que não responde ao QUIT não a devolve à fila, e ela não sai duas vezes.</summary>
    [Fact]
    public async Task O_quit_sem_resposta_nao_desfaz_o_envio()
    {
        using var smtp = Servidor(TlsDoServidor.Direto);
        smtp.Modo = ModoDoSmtp.MudoNoQuit;
        using var api = Api(smtp, TlsDoServidor.Direto, _certificados.Raizes);

        var (envio, _) = await TestarAsync(await api.AdminAsync());

        Assert.Equal(SituacoesDoEmailV1.Enviado, envio.Situacao);
        Assert.Single(smtp.Cartas);
    }

    [Theory]
    [InlineData("Email:Senha", "", "Email__Senha", false, true)]
    [InlineData("Email:Remetente", "", "Email__Remetente", true, false)]
    [InlineData("Email:Remetente", OpcoesDeEmail.RemetentePadrao, "Email__Remetente", true, false)]
    public async Task A_configuracao_incompleta_e_acusada_sem_conectar(string chave, string valor, string falta, bool credenciais, bool remetente)
    {
        using var smtp = Servidor(TlsDoServidor.Nenhum);
        using var api = Api(smtp, TlsDoServidor.Nenhum, null, ("Email:Ssl", "false"), (chave, valor));
        var admin = await api.AdminAsync();

        var configuracao = (await admin.GetFromJsonAsync<EstadoDoEmailV1>("/api/admin/email"))!.Configuracao;
        var (envio, corpo) = await TestarAsync(admin);

        Assert.Equal((false, true, credenciais, remetente), (configuracao.Pronta, configuracao.Servidor, configuracao.Credenciais, configuracao.Remetente));
        Assert.Contains(falta, Assert.Single(configuracao.Faltas));
        Assert.Equal((SituacoesDoEmailV1.Falhou, configuracao.Faltas[0]), (envio.Situacao, envio.Erro));
        Assert.Equal(0, smtp.Conexoes);
        await SemSegredoAsync(admin, corpo);
    }

    /// <summary>A recusa do remetente não é definitiva: corrigida, a fila entrega, e só uma vez.</summary>
    [Fact]
    public async Task O_envio_por_tls_direto_que_falha_volta_a_fila_e_sai_uma_vez()
    {
        using var smtp = Servidor(TlsDoServidor.Direto);
        smtp.Modo = ModoDoSmtp.RecusaRemetente;
        using var api = Api(smtp, TlsDoServidor.Direto, _certificados.Raizes);
        await api.CreateClient().PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Ana", "ana@solo.com", true));
        Assert.Empty(smtp.Cartas);

        smtp.Modo = ModoDoSmtp.Aceita;
        using var escopo = api.Services.CreateScope();
        var envios = escopo.ServiceProvider.GetRequiredService<IEnviosDeEmail>();
        await escopo.ServiceProvider.GetRequiredService<DevKitPageDb>().EnviosDeEmail
            .ExecuteUpdateAsync(s => s.SetProperty(e => e.ProximaTentativaEmUtc, DateTime.UtcNow.AddSeconds(-1)));

        Assert.Equal(1, await envios.ReenviarPendentesAsync(default));
        Assert.Equal(0, await envios.ReenviarPendentesAsync(default));
        Assert.True(Assert.Single(smtp.Cartas).Cifrada);
    }
}
