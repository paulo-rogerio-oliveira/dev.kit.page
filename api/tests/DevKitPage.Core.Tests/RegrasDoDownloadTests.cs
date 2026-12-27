using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Core.Tests;

/// <summary>Quem só baixa pelo link do e-mail, e quando o link vale (assinaturas-e-leads, item 4).</summary>
public sealed class RegrasDoDownloadTests
{
    private static readonly DateTime Agora = new(2026, 12, 23, 12, 0, 0, DateTimeKind.Utc);

    private static Usuario Dev(Action<Usuario>? ajuste = null)
    {
        var usuario = new Usuario { Papel = Papeis.Dev, CriadoEmUtc = Agora };
        ajuste?.Invoke(usuario);
        return usuario;
    }

    [Fact]
    public void A_conta_de_teste_e_o_dev_sem_empresa_na_licenca_dos_14_dias()
    {
        Assert.True(RegrasDoDownload.ContaDeTeste(Dev(), null));
        Assert.True(RegrasDoDownload.ContaDeTeste(Dev(u => u.CriadoEmUtc = Agora.AddDays(-60)), null)); // o teste vencido continua teste
        Assert.True(RegrasDoDownload.ContaDeTeste(Dev(u => u.LicencaValidaAteUtc = Agora.AddDays(30)), null)); // o admin só esticou o teste
    }

    [Fact]
    public void Assinante_usuario_de_empresa_pro_do_admin_e_admin_nao_sao_teste()
    {
        Assert.False(RegrasDoDownload.ContaDeTeste(Dev(), new Empresa { Individual = true }));
        Assert.False(RegrasDoDownload.ContaDeTeste(Dev(), new Empresa()));
        Assert.False(RegrasDoDownload.ContaDeTeste(Dev(u => u.Papel = Papeis.Gestor), new Empresa()));
        // O tipo "trial" gravado pelo admin não vale mais que a empresa: nem na da pessoa jurídica, nem na da compra individual.
        Assert.False(RegrasDoDownload.ContaDeTeste(Dev(u => u.LicencaTipo = TiposDaLicencaDoUsuario.Trial), new Empresa()));
        Assert.False(RegrasDoDownload.ContaDeTeste(Dev(u => u.LicencaTipo = TiposDaLicencaDoUsuario.Trial), new Empresa { Individual = true }));
        Assert.True(RegrasDoDownload.ContaDeTeste(Dev(u => u.LicencaTipo = TiposDaLicencaDoUsuario.Trial), null));
        Assert.False(RegrasDoDownload.ContaDeTeste(Dev(u => u.Plano = PlanosV1.Pro), null));
        Assert.False(RegrasDoDownload.ContaDeTeste(Dev(u => u.LicencaTipo = TiposDaLicencaDoUsuario.Individual), null));
        Assert.False(RegrasDoDownload.ContaDeTeste(Dev(u => u.LicencaSemPrazo = true), null));
        Assert.False(RegrasDoDownload.ContaDeTeste(new Usuario { EhAdmin = true, Papel = Papeis.Admin }, null));
    }

    [Fact]
    public void O_link_vale_ate_vencer_ser_trocado_ou_esgotar_e_o_da_conta_bloqueada_e_invalido()
    {
        LinkDeDownload Link(Action<LinkDeDownload>? ajuste = null)
        {
            var link = new LinkDeDownload { Usuario = Dev(), ExpiraEmUtc = Agora.AddSeconds(1), Downloads = 4 };
            ajuste?.Invoke(link);
            return link;
        }

        Assert.Equal(RecusaDoLink.Nenhuma, RegrasDoDownload.Avaliar(Link(), Agora, 5));
        Assert.Equal(RecusaDoLink.Vencido, RegrasDoDownload.Avaliar(Link(l => l.ExpiraEmUtc = Agora), Agora, 5));
        Assert.Equal(RecusaDoLink.Vencido, RegrasDoDownload.Avaliar(Link(l => l.SubstituidoEmUtc = Agora), Agora, 5));
        Assert.Equal(RecusaDoLink.Esgotado, RegrasDoDownload.Avaliar(Link(l => l.Downloads = 5), Agora, 5));
        Assert.Equal(RecusaDoLink.Invalido, RegrasDoDownload.Avaliar(Link(l => l.Usuario = Dev(u => u.BloqueadoPeloAdmin = true)), Agora, 5));
        Assert.Equal(RecusaDoLink.Invalido, RegrasDoDownload.Avaliar(null, Agora, 5));
    }
}
