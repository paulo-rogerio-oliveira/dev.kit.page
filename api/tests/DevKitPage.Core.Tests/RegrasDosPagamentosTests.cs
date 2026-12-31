using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Core.Tests;

/// <summary>
/// As regras puras do pagamento pelo Asaas (pagamento-asaas, item 1): o CPF/CNPJ pelos dígitos verificadores (inclusive o
/// CNPJ alfanumérico), o telefone opcional, as formas habilitadas, o modo, o vencimento em Brasília, o token do webhook e a
/// transição da situação da compra por evento.
/// </summary>
public sealed class RegrasDosPagamentosTests
{
    [Theory]
    [InlineData("529.982.247-25", "52998224725")]
    [InlineData("52998224725", "52998224725")]
    [InlineData("11.222.333/0001-81", "11222333000181")]
    [InlineData("12.abc.345/01de-35", "12ABC34501DE35")] // o CNPJ alfanumérico (IN RFB 2.229/2024)
    public void Documento_valido_volta_normalizado(string texto, string esperado)
        => Assert.Equal(esperado, RegrasDosPagamentos.Documento(texto));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("529.982.247-26")] // dígito errado
    [InlineData("111.111.111-11")] // todos iguais passam na conta, e não são CPF
    [InlineData("11.222.333/0001-80")]
    [InlineData("00000000000000")]
    [InlineData("12ABC34501DE3A")] // os verificadores do CNPJ alfanumérico são dígitos
    [InlineData("1234567890")]
    public void Documento_invalido_e_nulo(string? texto) => Assert.Null(RegrasDosPagamentos.Documento(texto));

    [Theory]
    [InlineData(null, true, "")]
    [InlineData("  ", true, "")]
    [InlineData("(11) 98765-4321", true, "11987654321")]
    [InlineData("11 3456-7890", true, "1134567890")]
    [InlineData("98765-4321", false, "987654321")] // sem DDD
    [InlineData("+55 11 98765-4321", false, "5511987654321")] // o +55 não cabe nos 10/11 dígitos
    [InlineData("11 9876a-4321", false, "1198764321")]
    public void Telefone_e_opcional_e_tem_10_ou_11_digitos(string? texto, bool valido, string digitos)
        => Assert.Equal((valido, digitos), RegrasDosPagamentos.Telefone(texto));

    /// <summary>(bugs-v9) O CEP do endereço de cobrança do cartão: 8 dígitos, com a pontuação comum.</summary>
    [Theory]
    [InlineData("01310-100", "01310100")]
    [InlineData("01310100", "01310100")]
    [InlineData(" 01.310-100 ", "01310100")]
    [InlineData(null, null)]
    [InlineData("", null)]
    [InlineData("0131010", null)] // 7 dígitos
    [InlineData("013101000", null)] // 9 dígitos
    [InlineData("01310-1OO", null)] // letra
    [InlineData("01310/100", null)] // pontuação que não é de CEP
    public void Cep_tem_8_digitos(string? texto, string? cep) => Assert.Equal(cep, RegrasDosPagamentos.Cep(texto));

    [Theory]
    [InlineData("1000", "1000")]
    [InlineData(" S/N ", "S/N")]
    [InlineData("1234567890", "1234567890")]
    [InlineData(null, null)]
    [InlineData("   ", null)]
    [InlineData("12345678901", null)] // 11 caracteres
    [InlineData("10\n0", null)]
    public void Numero_do_endereco_e_obrigatorio_e_curto(string? texto, string? numero) => Assert.Equal(numero, RegrasDosPagamentos.NumeroDoEndereco(texto));

    [Fact]
    public void Formas_habilitadas_seguem_os_billing_types_na_ordem_da_tela()
    {
        Assert.Equal([FormasDePagamentoV1.Pix, FormasDePagamentoV1.Cartao], RegrasDosPagamentos.FormasHabilitadas(new OpcoesDoAsaas()));
        Assert.Equal([FormasDePagamentoV1.Pix], RegrasDosPagamentos.FormasHabilitadas(new OpcoesDoAsaas { Formas = "BOLETO,PIX" })); // fora da venda
        Assert.Equal([FormasDePagamentoV1.Pix, FormasDePagamentoV1.Cartao],
            RegrasDosPagamentos.FormasHabilitadas(new OpcoesDoAsaas { Formas = " credit_card , PIX, OUTRA" }));
        Assert.Empty(RegrasDosPagamentos.FormasHabilitadas(new OpcoesDoAsaas { Formas = "" }));
        Assert.Equal(("PIX", "BOLETO", "CREDIT_CARD"), (RegrasDosPagamentos.TipoDeCobranca(FormasDePagamentoV1.Pix),
            RegrasDosPagamentos.TipoDeCobranca(FormasDePagamentoV1.Boleto), RegrasDosPagamentos.TipoDeCobranca(FormasDePagamentoV1.Cartao)));
        Assert.Equal(FormasDePagamentoV1.Boleto, RegrasDosPagamentos.Forma(" Boleto "));
        Assert.Null(RegrasDosPagamentos.Forma("debito"));
    }

    [Fact]
    public void Modo_e_simulado_sem_chave_sandbox_pela_url_e_producao_no_resto()
    {
        Assert.Equal(ModosDoGatewayV1.Simulado, RegrasDosPagamentos.Modo(new OpcoesDoAsaas()));
        Assert.Equal(ModosDoGatewayV1.Sandbox, RegrasDosPagamentos.Modo(new OpcoesDoAsaas { ApiKey = "k" }));
        Assert.Equal(ModosDoGatewayV1.Producao, RegrasDosPagamentos.Modo(new OpcoesDoAsaas { ApiKey = "k", BaseUrl = OpcoesDoAsaas.UrlDeProducao }));
    }

    [Fact]
    public void Vencimento_conta_os_dias_a_partir_de_hoje_em_brasilia()
    {
        // 18/12 às 01:00 UTC ainda é 17/12 em Brasília.
        Assert.Equal(new DateOnly(2026, 12, 20), RegrasDosPagamentos.Vencimento(new DateTimeOffset(2026, 12, 18, 1, 0, 0, TimeSpan.Zero), 3));
        Assert.Equal(new DateOnly(2026, 12, 19), RegrasDosPagamentos.Vencimento(new DateTimeOffset(2026, 12, 18, 12, 0, 0, TimeSpan.Zero), 0)); // no mínimo 1 dia
    }

    [Fact]
    public void Token_do_webhook_confere_so_o_igual_e_sem_configurado_nada_confere()
    {
        const string token = "token-do-webhook-com-mais-de-32-caracteres";
        Assert.True(RegrasDosPagamentos.TokenDoWebhookValido(token, token));
        Assert.False(RegrasDosPagamentos.TokenDoWebhookValido(token + "x", token));
        Assert.False(RegrasDosPagamentos.TokenDoWebhookValido(token.ToUpperInvariant(), token));
        Assert.False(RegrasDosPagamentos.TokenDoWebhookValido(null, token));
        Assert.False(RegrasDosPagamentos.TokenDoWebhookValido("", token));
        Assert.False(RegrasDosPagamentos.TokenDoWebhookValido(token, ""));
        Assert.False(RegrasDosPagamentos.TokenDoWebhookValido("", ""));
    }

    [Theory]
    [InlineData(EventosDoAsaas.PagamentoRecebido, SituacoesDaCompraV1.Pendente, SituacoesDaCompraV1.Paga)]
    [InlineData(EventosDoAsaas.PagamentoConfirmado, SituacoesDaCompraV1.Pendente, SituacoesDaCompraV1.Paga)]
    [InlineData(EventosDoAsaas.PagamentoRecebido, SituacoesDaCompraV1.Vencida, SituacoesDaCompraV1.Paga)] // o boleto pago depois do vencimento
    [InlineData(EventosDoAsaas.PagamentoRecebido, SituacoesDaCompraV1.Paga, null)] // o CONFIRMED e depois o RECEIVED do cartão: uma ativação só
    [InlineData(EventosDoAsaas.PagamentoConfirmado, SituacoesDaCompraV1.Estornada, null)]
    [InlineData(EventosDoAsaas.PagamentoVencido, SituacoesDaCompraV1.Pendente, SituacoesDaCompraV1.Vencida)]
    [InlineData(EventosDoAsaas.PagamentoVencido, SituacoesDaCompraV1.Paga, null)]
    [InlineData(EventosDoAsaas.PagamentoEstornado, SituacoesDaCompraV1.Paga, SituacoesDaCompraV1.Estornada)]
    [InlineData(EventosDoAsaas.PagamentoEstornado, SituacoesDaCompraV1.Estornada, null)]
    [InlineData(EventosDoAsaas.PagamentoRemovido, SituacoesDaCompraV1.Pendente, SituacoesDaCompraV1.Cancelada)]
    [InlineData(EventosDoAsaas.PagamentoRemovido, SituacoesDaCompraV1.Paga, null)]
    [InlineData("PAYMENT_CREATED", SituacoesDaCompraV1.Pendente, null)]
    public void Situacao_depois_do_evento(string evento, string atual, string? esperada)
        => Assert.Equal(esperada, RegrasDosPagamentos.SituacaoDepoisDe(evento, atual));

    [Fact]
    public void Datas_do_asaas_sao_lidas_no_horario_de_brasilia()
    {
        Assert.Equal(new DateTimeOffset(2022, 6, 24, 23, 59, 59, TimeSpan.FromHours(-3)), RegrasDosPagamentos.DataDoAsaas("2022-06-24 23:59:59"));
        Assert.Equal(new DateOnly(2026, 12, 21), RegrasDosPagamentos.DiaDoAsaas("2026-12-21"));
        Assert.Null(RegrasDosPagamentos.DataDoAsaas("ontem"));
        Assert.Null(RegrasDosPagamentos.DiaDoAsaas(null));
    }

    [Fact]
    public void Codigo_da_compra_e_aleatorio_com_32_hexadecimais()
    {
        var a = RegrasDosPagamentos.NovoCodigo();
        Assert.Matches("^[0-9a-f]{32}$", a);
        Assert.NotEqual(a, RegrasDosPagamentos.NovoCodigo());
    }
}
