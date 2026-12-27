using DevKitPage.Core;
using DevKitPage.Infrastructure;
using MailKit.Security;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace DevKitPage.Api.Tests;

/// <summary>
/// A conexão segura do envio (projeto doc-user-2, item 3): o servidor de produção (Hostinger, 465) só fala TLS implícito, que o
/// System.Net.Mail.SmtpClient não sabia fazer. Contra o servidor falso com TLS de verdade (certificado autoassinado, aceito só
/// pela impressão digital), o envio sai por STARTTLS e por TLS implícito, e as falhas continuam com as mesmas frases.
/// </summary>
public sealed class EnvioDeEmailTlsTests
{
    private const string Senha = "senha-do-smtp-que-nao-pode-vazar";

    private static EnvioDeEmail Envio(ServidorSmtpDeMentira smtp, bool? implicito, bool confiar = true, bool ssl = true)
        => new(Options.Create(new OpcoesDeEmail
        {
            Host = "127.0.0.1", Porta = smtp.Porta, Ssl = ssl, TlsImplicito = implicito, Usuario = "usuario@site.test", Senha = Senha,
            Remetente = "dev.kit <nao-responda@site.test>", TempoLimiteSegundos = 10,
        }), NullLogger<EnvioDeEmail>.Instance, validacaoDoCertificado: confiar ? smtp.SoEsteCertificado : null);

    private static Task<ResultadoDoEnvioDeEmail> EnviarAsync(EnvioDeEmail envio)
        => envio.EnviarAsync(RegrasDoEmail.Teste("admin@site.test"), CancellationToken.None);

    [Theory]
    [InlineData(TlsDoSmtp.StartTls, false)]
    [InlineData(TlsDoSmtp.Implicito, true)]
    public async Task O_envio_sai_pela_conexao_segura(TlsDoSmtp tls, bool implicito)
    {
        using var smtp = new ServidorSmtpDeMentira(tls);

        var resultado = await EnviarAsync(Envio(smtp, implicito));

        Assert.Equal(ResultadoDoEnvioDeEmail.Ok, resultado);
        var carta = Assert.Single(smtp.Cartas);
        Assert.Equal(("admin@site.test", "E-mail de teste do dev.kit"), (carta.Para, carta.Assunto));
        Assert.Equal(1, smtp.ConexoesProtegidas);
    }

    [Theory]
    [InlineData(465, true, null, SecureSocketOptions.SslOnConnect)]
    [InlineData(587, true, null, SecureSocketOptions.StartTls)]
    [InlineData(2465, true, true, SecureSocketOptions.SslOnConnect)]
    [InlineData(465, true, false, SecureSocketOptions.StartTls)]
    [InlineData(465, false, null, SecureSocketOptions.None)]
    [InlineData(25, false, true, SecureSocketOptions.None)]
    public void A_porta_465_usa_TLS_implicito_e_as_outras_STARTTLS(int porta, bool ssl, bool? implicito, SecureSocketOptions esperado)
        => Assert.Equal(esperado, EnvioDeEmail.Seguranca(new OpcoesDeEmail { Porta = porta, Ssl = ssl, TlsImplicito = implicito }));

    [Theory]
    [InlineData(TlsDoSmtp.StartTls, false)]
    [InlineData(TlsDoSmtp.Implicito, true)]
    public async Task A_senha_recusada_e_o_destinatario_recusado_tem_as_mesmas_frases_na_conexao_segura(TlsDoSmtp tls, bool implicito)
    {
        using var smtp = new ServidorSmtpDeMentira(tls);
        var envio = Envio(smtp, implicito);

        smtp.Modo = ModoDoSmtp.RecusaSenha;
        var senha = await EnviarAsync(envio);
        smtp.Modo = ModoDoSmtp.RecusaDestinatario;
        var destinatario = await EnviarAsync(envio);

        Assert.False(senha.Enviado);
        Assert.StartsWith("O servidor SMTP recusou o usuário ou a senha, ou exige conexão segura (535", senha.Erro);
        Assert.Contains("5.7.8", senha.Erro);
        Assert.Equal(new ResultadoDoEnvioDeEmail(false, "O servidor SMTP recusou o destinatário (550 5.1.1): a caixa não existe ou não recebe.", true), destinatario);
        foreach (var erro in new[] { senha.Erro, destinatario.Erro })
        {
            Assert.DoesNotContain(Senha, erro);
            Assert.DoesNotContain("invalidos", erro, StringComparison.OrdinalIgnoreCase); // o texto do servidor não passa
            Assert.DoesNotContain("127.0.0.1", erro);
        }

        Assert.Empty(smtp.Cartas);
    }

    /// <summary>Sem a validação dos testes vale a do sistema: o certificado em que ninguém confia derruba o envio, sem enviar.</summary>
    [Fact]
    public async Task O_certificado_nao_confiavel_e_recusado()
    {
        using var smtp = new ServidorSmtpDeMentira(TlsDoSmtp.Implicito);

        var resultado = await EnviarAsync(Envio(smtp, implicito: true, confiar: false));

        Assert.Equal(new ResultadoDoEnvioDeEmail(false, "A conexão segura (TLS) com o servidor SMTP falhou."), resultado);
        Assert.Empty(smtp.Cartas);
    }

    /// <summary>Email:Ssl exige a conexão segura: o servidor que não oferece STARTTLS não recebe a senha em texto puro.</summary>
    [Fact]
    public async Task O_servidor_sem_STARTTLS_nao_recebe_a_senha_em_texto_puro()
    {
        using var smtp = new ServidorSmtpDeMentira();

        var resultado = await EnviarAsync(Envio(smtp, implicito: false));

        Assert.Equal(new ResultadoDoEnvioDeEmail(false, "O servidor SMTP não oferece a conexão segura (STARTTLS) exigida por Email:Ssl."), resultado);
        Assert.Empty(smtp.Cartas);
    }
}
