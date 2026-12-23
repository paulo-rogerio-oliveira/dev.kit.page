using DevKitPage.Contracts.V1;

namespace DevKitPage.Core.Tests;

/// <summary>As regras puras da assinatura (assinaturas-e-leads, item 3): os avisos, de quando a renovação conta, o cancelamento e o estorno.</summary>
public sealed class RegrasDaAssinaturaTests
{
    private static readonly DateTime Fim = new(2027, 1, 23, 23, 59, 59, DateTimeKind.Utc);

    private static DateTimeOffset Em(int mes, int dia, int hora) => new(2027, mes, dia, hora, 0, 0, TimeSpan.Zero);

    [Fact]
    public void O_aviso_devido_e_o_ultimo_cujo_dia_chegou_em_brasilia()
    {
        string? Devido(DateTimeOffset agora, int antes = 5, int tolerancia = 3) => RegrasDaAssinatura.AvisoDevido(Fim, agora, antes, tolerancia);

        Assert.Null(Devido(Em(1, 18, 2))); // em Brasília ainda é dia 17
        Assert.Equal(TiposDeEmailV1.RenovacaoAntes, Devido(Em(1, 18, 4)));
        Assert.Equal(TiposDeEmailV1.RenovacaoAntes, Devido(Em(1, 23, 1)));
        Assert.Equal(TiposDeEmailV1.RenovacaoNoVencimento, Devido(Em(1, 23, 4)));
        Assert.Equal(TiposDeEmailV1.RenovacaoNoFim, Devido(Em(1, 26, 4)));
        Assert.Null(Devido(Em(1, 27, 0))); // a tolerância terminou: venceu
        // Os prazos são configuráveis: sem o antecipado, e sem tolerância não há o terceiro.
        Assert.Null(Devido(Em(1, 20, 12), antes: 0));
        Assert.Equal([TiposDeEmailV1.RenovacaoNoVencimento], RegrasDaAssinatura.Avisos(Fim, 0, 0).Select(a => a.Tipo));
        Assert.Equal(TiposDeEmailV1.RenovacaoAntes, Devido(Em(1, 13, 12), antes: 10));
    }

    [Fact]
    public void A_renovacao_conta_do_fim_do_periodo_com_acesso_e_do_pagamento_sem_ele()
    {
        var antes = Fim.AddDays(-5);
        var naTolerancia = Fim.AddDays(2);
        var semAcesso = Fim.AddDays(10);
        Usuario Rui() => new() { PagoAteUtc = Fim, ProPagoAteUtc = Fim };
        var assinatura = new Assinatura { Plano = PlanosV1.Pro, Periodicidade = PlanosV1.Mensal, PeriodoAteUtc = Fim };

        Assert.Equal(new DateTime(2027, 2, 23), RegrasDaAssinatura.NovoFim(Rui(), assinatura, antes, 3).Date);
        Assert.Equal(new DateTime(2027, 2, 23), RegrasDaAssinatura.NovoFim(Rui(), assinatura, naTolerancia, 3).Date);
        Assert.Equal(semAcesso.AddMonths(1).Date, RegrasDaAssinatura.NovoFim(Rui(), assinatura, semAcesso, 3).Date);
        // O que se promete na página é o que o pagamento grava.
        foreach (var agora in new[] { antes, naTolerancia, semAcesso })
        {
            var pago = Rui();
            RegrasDoPeriodoPago.Aplicar(pago, new Empresa { Individual = true }, PlanosV1.Pro, PlanosV1.Mensal, agora, [], RegrasDaAssinatura.InicioDaRenovacao(Fim, agora, 3));
            Assert.Equal(RegrasDaAssinatura.NovoFim(Rui(), assinatura, agora, 3), pago.ProPagoAteUtc);
        }
    }

    [Fact]
    public void Cancelar_tira_a_tolerancia_da_conta_individual_e_nao_toca_na_empresa()
    {
        var agora = Fim.AddDays(-10);
        var rui = new Usuario { Plano = PlanosV1.Pro, PagoAteUtc = Fim, ProPagoAteUtc = Fim };
        var individual = new Empresa { Individual = true };
        RegrasDaAssinatura.Cancelar(new Assinatura(), rui, individual, agora, "rui", "");

        Assert.Equal((true, agora), (rui.RenovacaoEncerrada, individual.AssinaturaCanceladaEmUtc!.Value));
        Assert.Equal(PlanosV1.Pro, RegrasDoPeriodoPago.DoUsuario(rui, Fim.AddSeconds(-1), 3).Plano);
        Assert.Equal(PlanosV1.Basico, RegrasDoPeriodoPago.DoUsuario(rui, Fim.AddSeconds(1), 3).Plano);
        Assert.Equal(RecusaDaRenovacao.Nenhuma, RegrasDeLicenca.Avaliar(rui, individual, null, Fim.AddSeconds(-1), 7));
        Assert.Equal(RecusaDaRenovacao.AssinaturaCancelada, RegrasDeLicenca.Avaliar(rui, individual, null, Fim.AddSeconds(1), 7));

        var dev = new Usuario { PagoAteUtc = Fim };
        var empresa = new Empresa { Individual = false };
        RegrasDaAssinatura.Cancelar(new Assinatura(), dev, empresa, agora, "dev", "");
        Assert.Equal((false, (DateTime?)null), (dev.RenovacaoEncerrada, empresa.AssinaturaCanceladaEmUtc));
    }

    [Theory]
    [InlineData(400, true)]
    [InlineData(404, true)]
    [InlineData(401, false)]
    [InlineData(403, false)]
    [InlineData(408, false)]
    [InlineData(429, false)]
    [InlineData(500, false)]
    [InlineData(null, false)]
    public void So_a_recusa_que_nao_muda_ao_repetir_e_definitiva(int? status, bool definitivo) => Assert.Equal(definitivo, new ErroDoAsaas(status, "x").Definitivo);

    [Fact]
    public void So_a_compra_da_forma_ativa_cancela_no_estorno()
    {
        var contrato = new DateTime(2027, 1, 10, 12, 0, 0, DateTimeKind.Utc);
        Assinatura Com(string forma, string externa) => new() { Id = 7, Formas =
        [
            new FormaDaAssinatura { Forma = FormasDePagamentoV1.Cartao, AssinaturaExterna = "sub_antiga", Compra = "antiga", FimEmUtc = contrato },
            new FormaDaAssinatura { Forma = forma, AssinaturaExterna = externa, Compra = "atual", InicioEmUtc = contrato },
        ] };
        CompraDePagamento Compra(string codigo, string forma, string externa = "", long? assinatura = null, int dias = 0)
            => new() { Codigo = codigo, Forma = forma, AssinaturaExterna = externa, AssinaturaId = assinatura, PagaEmUtc = contrato.AddDays(dias) };
        var cartao = Com(FormasDePagamentoV1.Cartao, "sub_nova");
        var pix = Com(FormasDePagamentoV1.Pix, string.Empty);

        Assert.True(RegrasDaAssinatura.DaFormaAtiva(cartao, Compra("atual", FormasDePagamentoV1.Cartao, "sub_nova"), contrato));
        Assert.True(RegrasDaAssinatura.DaFormaAtiva(cartao, Compra("renovacao", FormasDePagamentoV1.Cartao, "sub_nova", 7, 30), contrato));
        Assert.False(RegrasDaAssinatura.DaFormaAtiva(cartao, Compra("antiga", FormasDePagamentoV1.Cartao, "sub_antiga"), contrato));
        Assert.False(RegrasDaAssinatura.DaFormaAtiva(cartao, Compra("renovacao-da-antiga", FormasDePagamentoV1.Cartao, "sub_antiga", 7, 1), contrato));

        Assert.True(RegrasDaAssinatura.DaFormaAtiva(pix, Compra("atual", FormasDePagamentoV1.Pix), contrato));
        Assert.True(RegrasDaAssinatura.DaFormaAtiva(pix, Compra("renovacao", FormasDePagamentoV1.Pix, assinatura: 7, dias: 30), contrato));
        Assert.False(RegrasDaAssinatura.DaFormaAtiva(pix, Compra("outra", FormasDePagamentoV1.Pix, dias: -1), contrato));
        Assert.False(RegrasDaAssinatura.DaFormaAtiva(pix, Compra("renovacao-de-antes", FormasDePagamentoV1.Pix, assinatura: 7, dias: -1), contrato));
        Assert.False(RegrasDaAssinatura.DaFormaAtiva(pix, Compra("antiga", FormasDePagamentoV1.Cartao, "sub_antiga"), contrato));
    }

    [Fact]
    public void Estorno_tira_so_o_que_a_compra_deu()
    {
        CompraDePagamento Paga(long id, DateTime em) => new() { Id = id, Plano = PlanosV1.Pro, Periodicidade = PlanosV1.Mensal, PagaEmUtc = em, Situacao = SituacoesDaCompraV1.Paga };
        var primeira = Paga(1, new DateTime(2027, 1, 10, 12, 0, 0, DateTimeKind.Utc));
        var segunda = Paga(2, new DateTime(2027, 2, 10, 12, 0, 0, DateTimeKind.Utc));
        var ate = new DateTime(2027, 3, 10, 23, 59, 59, DateTimeKind.Utc);
        var agora = new DateTime(2027, 2, 20, 12, 0, 0, DateTimeKind.Utc);
        Usuario Rui() => new() { PagoAteUtc = ate, ProPagoAteUtc = ate };

        // A do mês que já passou: o acesso pago depois não é cortado.
        var rui = Rui();
        Assert.False(RegrasDaAssinatura.Estornar(rui, primeira, [primeira, segunda], agora));
        Assert.Equal(ate, rui.PagoAteUtc);

        // A do mês corrente: o acesso termina agora.
        Assert.True(RegrasDaAssinatura.Estornar(rui, segunda, [primeira, segunda], agora));
        Assert.Equal((agora, agora), (rui.PagoAteUtc!.Value, rui.ProPagoAteUtc!.Value));

        // A renovação paga adiantada: volta ao fim do período anterior.
        var adiantada = Paga(3, new DateTime(2027, 2, 15, 12, 0, 0, DateTimeKind.Utc));
        var lia = new Usuario { PagoAteUtc = ate.AddMonths(1), ProPagoAteUtc = ate.AddMonths(1) };
        Assert.True(RegrasDaAssinatura.Estornar(lia, adiantada, [segunda, adiantada], agora));
        Assert.Equal(ate.Date, lia.PagoAteUtc!.Value.Date);
    }
}
