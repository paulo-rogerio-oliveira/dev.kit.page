using DevKitPage.Contracts.V1;

namespace DevKitPage.Core.Tests;

/// <summary>As regras puras da Venda no site (bugs-v9, item 3): a validação da gravação, a oferta e o teto das formas.</summary>
public sealed class RegrasDaVendaTests
{
    private static readonly string[] Teto = [FormasDePagamentoV1.Pix, FormasDePagamentoV1.Cartao];

    private static ItemDaVenda Gravado(string tipo, string chave, bool ligado) => new() { Tipo = tipo, Chave = chave, Ligado = ligado };

    [Fact]
    public void A_gravacao_valida_normaliza_os_nomes()
        => Assert.Equal((string.Empty, string.Empty), RegrasDaVenda.Validar(new AlteracaoDaVendaV1([" PRO "], ["Cartao"]), Teto));

    [Theory]
    [InlineData(new string[0], new[] { "pix" }, VendaNoSiteV1.CodigoNadaAVenda)]
    [InlineData(new[] { "pro" }, new string[0], VendaNoSiteV1.CodigoNadaAVenda)]
    [InlineData(new[] { "pro" }, new[] { "boleto" }, "")]
    [InlineData(new[] { "ouro" }, new[] { "pix" }, "")]
    [InlineData(new[] { "pro", "pro" }, new[] { "pix" }, "")]
    [InlineData(new[] { "pro" }, new[] { "pix", "pix" }, "")]
    [InlineData(new[] { "pro", "basico", "pro" }, new[] { "pix" }, "")]
    public void A_gravacao_recusa_nada_a_venda_desconhecido_e_repetido(string[] planos, string[] formas, string codigo)
    {
        var (mensagem, recusa) = RegrasDaVenda.Validar(new AlteracaoDaVendaV1(planos, formas), Teto);
        Assert.NotEmpty(mensagem);
        Assert.Equal(codigo, recusa);
    }

    [Fact]
    public void A_gravacao_sem_as_listas_e_recusada()
    {
        Assert.NotEmpty(RegrasDaVenda.Validar(null, Teto).Mensagem);
        Assert.NotEmpty(RegrasDaVenda.Validar(new AlteracaoDaVendaV1(null, ["pix"]), Teto).Mensagem);
        Assert.NotEmpty(RegrasDaVenda.Validar(new AlteracaoDaVendaV1(["pro"], null), Teto).Mensagem);
    }

    [Fact]
    public void A_forma_fora_do_teto_nao_liga_e_so_ela_a_venda_e_nada_a_venda()
    {
        string[] soPix = [FormasDePagamentoV1.Pix];
        Assert.Equal(VendaNoSiteV1.CodigoFormaForaDaConfiguracao,
            RegrasDaVenda.Validar(new AlteracaoDaVendaV1(["pro"], [FormasDePagamentoV1.Cartao]), soPix).Codigo);
        Assert.Equal(string.Empty, RegrasDaVenda.Validar(new AlteracaoDaVendaV1(["pro"], [FormasDePagamentoV1.Pix]), soPix).Mensagem);
    }

    [Fact]
    public void Sem_nada_gravado_tudo_do_teto_esta_a_venda()
    {
        var oferta = RegrasDaVenda.Oferta([], Teto);
        Assert.Equal(PlanosV1.Todos, oferta.Planos);
        Assert.Equal(Teto, oferta.Formas);
        Assert.Equal([FormasDePagamentoV1.Pix], RegrasDaVenda.Oferta([], [FormasDePagamentoV1.Pix]).Formas);
    }

    [Fact]
    public void A_oferta_tira_o_que_o_admin_desligou_e_devolve_o_religado()
    {
        var oferta = RegrasDaVenda.Oferta([
            Gravado(RegrasDaVenda.Plano, PlanosV1.Pro, false), Gravado(RegrasDaVenda.Forma, FormasDePagamentoV1.Cartao, false),
            Gravado(RegrasDaVenda.Forma, FormasDePagamentoV1.Pix, true)], Teto);
        Assert.Equal([PlanosV1.Basico], oferta.Planos);
        Assert.Equal([FormasDePagamentoV1.Pix], oferta.Formas);
        Assert.True(oferta.VendePlano(PlanosV1.Basico));
        Assert.False(oferta.VendePlano(PlanosV1.Pro));
        Assert.False(oferta.VendeForma(FormasDePagamentoV1.Cartao));
    }

    /// <summary>O teto mudou depois da gravação e não sobrou forma: vale o teto, e o site não fica sem pagamento sem o admin saber.</summary>
    [Fact]
    public void Se_o_teto_mudou_e_nao_sobrou_forma_vale_o_teto()
        => Assert.Equal([FormasDePagamentoV1.Pix],
            RegrasDaVenda.Oferta([Gravado(RegrasDaVenda.Forma, FormasDePagamentoV1.Pix, false)], [FormasDePagamentoV1.Pix]).Formas);

    [Fact]
    public void O_teto_das_formas_e_a_configuracao_com_o_asaas_e_a_venda_toda_no_simulado()
    {
        Assert.Equal(FormasDePagamentoV1.AVenda, RegrasDosPagamentos.TetoDasFormas(new OpcoesDoAsaas { Formas = "PIX" }));
        Assert.Equal([FormasDePagamentoV1.Pix], RegrasDosPagamentos.TetoDasFormas(new OpcoesDoAsaas { ApiKey = "chave", Formas = "PIX" }));
    }
}
