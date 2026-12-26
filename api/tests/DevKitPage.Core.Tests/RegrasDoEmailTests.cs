using DevKitPage.Core;

namespace DevKitPage.Core.Tests;

/// <summary>A cifra da conexão e a configuração que falta para o SMTP (doc-user, item 3).</summary>
public sealed class RegrasDoEmailTests
{
    [Theory]
    [InlineData(587, true, null, SegurancaDoSmtp.StartTls)]
    [InlineData(25, true, null, SegurancaDoSmtp.StartTls)]
    [InlineData(465, true, null, SegurancaDoSmtp.TlsDireto)]
    [InlineData(465, false, null, SegurancaDoSmtp.TlsDireto)] // na 465 não há conversa em claro
    [InlineData(2465, true, true, SegurancaDoSmtp.TlsDireto)]
    [InlineData(465, true, false, SegurancaDoSmtp.StartTls)]
    [InlineData(1025, false, null, SegurancaDoSmtp.Nenhuma)]
    public void A_porta_e_a_configuracao_escolhem_a_cifra(int porta, bool ssl, bool? tlsDireto, SegurancaDoSmtp esperada)
        => Assert.Equal(esperada, RegrasDoEmail.Seguranca(new OpcoesDeEmail { Porta = porta, Ssl = ssl, TlsDireto = tlsDireto }));

    [Fact]
    public void Sem_configurar_a_porta_a_cifra_e_o_starttls()
        => Assert.Equal(SegurancaDoSmtp.StartTls, RegrasDoEmail.Seguranca(new OpcoesDeEmail()));

    [Theory]
    [InlineData("smtp.test", "conta", "segredo", "a@site.test")]
    [InlineData("smtp.test", "", "", "dev.kit <a@site.test>")] // o servidor que não pede login
    [InlineData("", "conta", "segredo", "a@site.test", "Email__Host")]
    [InlineData("smtp.test", "conta", " ", "a@site.test", "Email__Senha")]
    [InlineData("smtp.test", "conta", "segredo", " ", "Email__Remetente")]
    [InlineData("smtp.test", "conta", "segredo", "Outro nome <NAO-RESPONDA@devkit.app>", "Email__Remetente")]
    [InlineData("smtp.test", "conta", "segredo", "sem-arroba", "Email__Remetente")]
    [InlineData("", "conta", "", "", "Email__Host", "Email__Senha", "Email__Remetente")]
    public void Cada_falta_diz_a_app_setting_e_nunca_um_valor(string host, string usuario, string senha, string remetente, params string[] faltam)
    {
        var faltas = RegrasDoEmail.FaltasDoSmtp(new OpcoesDeEmail { Host = host, Usuario = usuario, Senha = senha, Remetente = remetente });

        Assert.Equal(faltam.Length, faltas.Count);
        Assert.All(faltam.Zip(faltas), par => Assert.Contains($"app setting {par.First}", par.Second));
        Assert.DoesNotContain(faltas, f => f.Contains("segredo", StringComparison.Ordinal) || f.Contains("smtp.test", StringComparison.Ordinal));
        // Juntas, cabem no erro que fica gravado no envio.
        Assert.True(string.Join(" ", faltas).Length <= RegrasDoEmail.TamanhoMaximoDoErro);
    }
}
