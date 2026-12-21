using DevKitPage.Contracts.V1;

namespace DevKitPage.Core.Tests;

/// <summary>As regras puras dos planos (projeto sync, item 1): o checkout, a compra e a recompra, e os preços.</summary>
public sealed class RegrasDosPlanosTests
{
    [Theory]
    [InlineData("individual-mensal", null, "basico", "mensal")]
    [InlineData("individual-anual", null, "basico", "anual")]
    [InlineData("pro", "anual", "pro", "anual")]
    [InlineData(" PRO ", null, "pro", "mensal")]
    [InlineData("basico", "Mensal", "basico", "mensal")]
    public void O_checkout_resolve_o_plano_e_a_periodicidade(string plano, string? periodicidade, string esperado, string periodicidadeEsperada)
        => Assert.Equal((esperado, periodicidadeEsperada), RegrasDosPlanos.DoCheckout(plano, periodicidade));

    [Theory]
    [InlineData("ouro", null)]
    [InlineData("pro", "semanal")]
    [InlineData("individual-semanal", null)]
    [InlineData("", null)]
    public void O_checkout_recusa_o_que_nao_conhece(string plano, string? periodicidade)
        => Assert.Null(RegrasDosPlanos.DoCheckout(plano, periodicidade));

    /// <summary>A recompra nunca rebaixa: o individual-* e o aviso sem plano não mexem; o "basico" não tira o Pro; o "pro" sobe.</summary>
    [Theory]
    [InlineData("individual-mensal", "pro", null)]
    [InlineData("individual-anual", "basico", null)]
    [InlineData(null, "pro", null)]
    [InlineData("Individual", "pro", null)]
    [InlineData("basico", "pro", null)]
    [InlineData("pro", "basico", "pro")]
    [InlineData("pro", "pro", "pro")]
    [InlineData("basico", "basico", "basico")]
    public void A_recompra_so_aplica_o_plano_nomeado_e_nunca_rebaixa(string? doAviso, string atual, string? esperado)
        => Assert.Equal(esperado, RegrasDosPlanos.DaRecompra(doAviso, atual));

    [Theory]
    [InlineData("pro", "pro")]
    [InlineData("individual-mensal", "basico")]
    [InlineData(null, "basico")]
    [InlineData("Individual", "basico")]
    public void A_compra_nova_nasce_no_plano_do_aviso_ou_no_basico(string? doAviso, string esperado)
        => Assert.Equal(esperado, RegrasDosPlanos.DaCompra(doAviso));

    [Fact]
    public void Os_precos_sao_positivos_com_ate_duas_casas_e_sem_repeticao()
    {
        Assert.Empty(RegrasDosPlanos.ValidarPrecos(new([new("pro", "mensal", 99.90m), new("basico", "anual", 1m)])));
        Assert.NotEmpty(RegrasDosPlanos.ValidarPrecos(null));
        Assert.NotEmpty(RegrasDosPlanos.ValidarPrecos(new([])));
        Assert.NotEmpty(RegrasDosPlanos.ValidarPrecos(new([new("pro", "mensal", 0m)])));
        Assert.NotEmpty(RegrasDosPlanos.ValidarPrecos(new([new("pro", "mensal", 1.001m)])));
        Assert.NotEmpty(RegrasDosPlanos.ValidarPrecos(new([new("pro", "mensal", PlanosV1.PrecoMaximo + 1)])));
        Assert.NotEmpty(RegrasDosPlanos.ValidarPrecos(new([new("pro", "mensal", 1m), new("PRO", "Mensal", 2m)])));
    }
}
