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

    /// <summary>O aviso incompleto nunca libera mais do que se sabe que foi pago: sem plano é o Básico, sem periodicidade é o mensal.</summary>
    [Theory]
    [InlineData("pro", "anual", "pro", "anual")]
    [InlineData("pro", null, "pro", "mensal")]
    [InlineData("pro", "semanal", "pro", "mensal")]
    [InlineData("individual-anual", null, "basico", "anual")]
    [InlineData("individual-mensal", null, "basico", "mensal")]
    [InlineData(null, "anual", "basico", "anual")]
    [InlineData("Individual", null, "basico", "mensal")]
    public void A_compra_vale_o_plano_e_o_periodo_do_aviso_ou_o_basico_mensal(string? doAviso, string? periodicidade, string plano, string periodo)
        => Assert.Equal((plano, periodo), RegrasDosPlanos.DaCompra(doAviso, periodicidade));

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
