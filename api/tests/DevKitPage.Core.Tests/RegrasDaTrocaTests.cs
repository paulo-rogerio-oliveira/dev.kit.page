using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Core.Tests;

/// <summary>As regras puras da troca da forma de pagamento (assinaturas-e-leads, item 11).</summary>
public sealed class RegrasDaTrocaTests
{
    private static readonly DateTimeOffset Agora = new(2026, 12, 24, 15, 0, 0, TimeSpan.Zero);
    private static readonly DateOnly Hoje = new(2026, 12, 24);

    private static (Assinatura Assinatura, TrocaDeForma Troca) Cenario(string situacao = SituacoesDaTrocaV1.Aberta)
    {
        var assinatura = new Assinatura { Id = 1, Formas = [new FormaDaAssinatura { Id = 10, Forma = FormasDePagamentoV1.Pix, Compra = "c1" }] };
        return (assinatura, new TrocaDeForma { Id = 5, AssinaturaId = 1, De = FormasDePagamentoV1.Pix, Para = FormasDePagamentoV1.Cartao, DaFormaId = 10, Situacao = situacao });
    }

    [Theory]
    [InlineData("2027-01-23", "2027-01-23")] // o fim do período pago
    [InlineData("2026-12-24", "2026-12-24")]
    [InlineData("2026-12-20", "2026-12-24")] // em atraso, hoje
    public void Primeira_cobranca_no_fim_do_periodo_ou_hoje_em_atraso(string fim, string esperada)
        => Assert.Equal(DateOnly.Parse(esperada, System.Globalization.CultureInfo.InvariantCulture),
            RegrasDaTroca.PrimeiraCobranca(DateTime.Parse(fim, System.Globalization.CultureInfo.InvariantCulture).AddDays(1).AddSeconds(-1), Agora));

    [Fact]
    public void Pagina_cobra_na_hora_so_quando_a_primeira_cobranca_e_do_dia_em_que_abriu()
    {
        CompraDePagamento Pagina(int dias) => new() { CriadaEmUtc = Agora.UtcDateTime, Vencimento = Hoje.AddDays(dias).ToDateTime(TimeOnly.MinValue) };

        Assert.Equal((true, false), (RegrasDaTroca.CobraNaHora(Pagina(0)), RegrasDaTroca.CobraNaHora(Pagina(1))));
        Assert.False(RegrasDaTroca.CobraNaHora(new CompraDePagamento { CriadaEmUtc = Agora.UtcDateTime }));
    }

    [Theory]
    [InlineData("AWAITING_RISK_ANALYSIS", 5, false, false, true)]
    [InlineData("PENDING", 0, false, false, true)]
    [InlineData("PENDING", -1, false, false, true)]
    [InlineData("PENDING", 0, false, true, false)] // já recusada neste período: trocar é a saída
    [InlineData("PENDING", 1, false, false, false)] // a do período seguinte, gerada antes
    [InlineData("OVERDUE", -1, false, false, false)]
    [InlineData("CONFIRMED", 0, false, false, true)] // paga lá, e o aviso não chegou
    [InlineData("RECEIVED", -30, true, false, false)]
    [InlineData("REFUNDED", -30, false, false, false)]
    public void Cobranca_em_processamento_segura_a_troca(string status, int dias, bool registrada, bool recusada, bool esperado)
        => Assert.Equal(esperado, RegrasDaTroca.EmProcessamento(new CobrancaNoAsaas("pay_1", status, null, null, Hoje.AddDays(dias)), Hoje, registrada, recusada));

    [Theory]
    [InlineData(SituacoesDaTrocaV1.Aberta, true, false, SinalDoCartaoNovo.Contratado, PassoDaTroca.Concluir)]
    [InlineData(SituacoesDaTrocaV1.Aberta, true, false, SinalDoCartaoNovo.Criado, PassoDaTroca.Esperar)] // ainda pode ser recusado
    [InlineData(SituacoesDaTrocaV1.Aberta, true, false, SinalDoCartaoNovo.Pago, PassoDaTroca.Concluir)]
    [InlineData(SituacoesDaTrocaV1.Aberta, true, false, SinalDoCartaoNovo.Recusado, PassoDaTroca.Recusar)]
    [InlineData(SituacoesDaTrocaV1.Aberta, true, true, SinalDoCartaoNovo.Criado, PassoDaTroca.Esperar)]
    [InlineData(SituacoesDaTrocaV1.Aberta, true, true, SinalDoCartaoNovo.Contratado, PassoDaTroca.Esperar)]
    [InlineData(SituacoesDaTrocaV1.Aberta, true, true, SinalDoCartaoNovo.Pago, PassoDaTroca.Concluir)]
    [InlineData(SituacoesDaTrocaV1.Aberta, true, true, SinalDoCartaoNovo.Recusado, PassoDaTroca.Recusar)]
    [InlineData(SituacoesDaTrocaV1.Expirada, true, false, SinalDoCartaoNovo.Contratado, PassoDaTroca.Concluir)] // concluída antes, avisada depois
    [InlineData(SituacoesDaTrocaV1.Expirada, true, false, SinalDoCartaoNovo.Recusado, PassoDaTroca.Recusar)]
    [InlineData(SituacoesDaTrocaV1.Expirada, false, false, SinalDoCartaoNovo.Contratado, PassoDaTroca.Descartar)]
    [InlineData(SituacoesDaTrocaV1.Desistida, true, false, SinalDoCartaoNovo.Contratado, PassoDaTroca.Descartar)]
    [InlineData(SituacoesDaTrocaV1.Substituida, false, false, SinalDoCartaoNovo.Pago, PassoDaTroca.Descartar)]
    [InlineData(SituacoesDaTrocaV1.Concluida, true, false, SinalDoCartaoNovo.Contratado, PassoDaTroca.Descartar)]
    public void Evento_do_cartao_novo_decide_a_troca(string situacao, bool ultima, bool naHora, SinalDoCartaoNovo sinal, PassoDaTroca esperado)
    {
        var (assinatura, troca) = Cenario(situacao);
        Assert.Equal(esperado, RegrasDaTroca.Decidir(troca, assinatura, ultima, naHora, sinal));
    }

    [Fact]
    public void Cartao_novo_e_descartado_quando_a_assinatura_foi_cancelada_ou_ja_mudou_de_forma()
    {
        var (cancelada, troca) = Cenario();
        cancelada.Situacao = SituacoesDaAssinaturaV1.Cancelada;
        Assert.Equal(PassoDaTroca.Descartar, RegrasDaTroca.Decidir(troca, cancelada, true, false, SinalDoCartaoNovo.Contratado));

        var (outra, daAntiga) = Cenario();
        outra.Formas[0].Id = 11;
        Assert.Equal(PassoDaTroca.Descartar, RegrasDaTroca.Decidir(daAntiga, outra, true, false, SinalDoCartaoNovo.Contratado));
    }

    [Fact]
    public void Pagina_vencida_e_expirada_mas_a_concluida_continua_aberta()
    {
        var (_, troca) = Cenario();
        troca.ExpiraEmUtc = Agora.UtcDateTime;
        Assert.Equal(SituacoesDaTrocaV1.Expirada, RegrasDaTroca.SituacaoAgora(troca, new CompraDePagamento(), Agora.UtcDateTime));
        Assert.Equal(SituacoesDaTrocaV1.Aberta, RegrasDaTroca.SituacaoAgora(troca, new CompraDePagamento(), Agora.UtcDateTime.AddSeconds(-1)));
        Assert.Equal(SituacoesDaTrocaV1.Aberta, RegrasDaTroca.SituacaoAgora(troca, new CompraDePagamento { AssinaturaExterna = "sub_2" }, Agora.UtcDateTime));
        troca.CartaoInformadoEmUtc = Agora.UtcDateTime; // a página avisou, e o id da assinatura ainda não veio
        Assert.Equal(SituacoesDaTrocaV1.Aberta, RegrasDaTroca.SituacaoAgora(troca, new CompraDePagamento(), Agora.UtcDateTime));
    }

    [Theory]
    [InlineData(10, 30, "sub_2", true)]
    [InlineData(9, 30, "sub_2", false)] // a recusa ainda pode chegar
    [InlineData(60, 0, "sub_2", false)] // cobra agora: espera o resultado
    [InlineData(60, 30, "", false)] // ninguém contratou
    public void Cartao_criado_vale_depois_do_prazo_sem_recusa(int minutos, int dias, string assinatura, bool esperado)
    {
        var (_, troca) = Cenario();
        troca.IniciadaEmUtc = Agora.UtcDateTime.AddDays(-1);
        troca.CartaoInformadoEmUtc = Agora.UtcDateTime.AddMinutes(-minutos);
        var pagina = new CompraDePagamento { CriadaEmUtc = Agora.UtcDateTime.AddHours(-1), Vencimento = Hoje.AddDays(dias).ToDateTime(TimeOnly.MinValue), AssinaturaExterna = assinatura };
        Assert.Equal(esperado, RegrasDaTroca.PassouSemRecusa(troca, pagina, Agora.UtcDateTime));
    }

    /// <summary>Pix, cartão e Pix de novo: o contrato é o da primeira. A forma que saiu por outra COMPRA não é do mesmo contrato.</summary>
    [Fact]
    public void Formas_trocadas_seguem_a_cadeia_e_o_estorno_da_compra_que_contratou_ainda_cancela()
    {
        var (assinatura, primeira) = Cenario();
        var fim = Agora.UtcDateTime;
        assinatura.Formas[0].FimEmUtc = fim;
        assinatura.Formas.Add(new FormaDaAssinatura { Id = 11, Forma = FormasDePagamentoV1.Cartao, Compra = "c2", AssinaturaExterna = "sub_2" });
        assinatura.Formas.Insert(0, new FormaDaAssinatura { Id = 9, Forma = FormasDePagamentoV1.Cartao, Compra = "c0", AssinaturaExterna = "sub_0", FimEmUtc = fim.AddDays(-60) });
        primeira.ParaFormaId = 11;

        var trocadas = RegrasDaTroca.FormasTrocadas(assinatura, [primeira]);

        Assert.Equal([10L], trocadas.Select(f => f.Id));
        CompraDePagamento Paga(string codigo, string forma, string externa, int dias) => new() { Codigo = codigo, Forma = forma, AssinaturaExterna = externa, AssinaturaId = 1, PagaEmUtc = fim.AddDays(dias) };
        bool DaAtiva(CompraDePagamento c) => RegrasDaAssinatura.DaFormaAtiva(assinatura, c, fim.AddDays(-30), trocadas);
        Assert.True(DaAtiva(Paga("c1", FormasDePagamentoV1.Pix, "", -30))); // a que contratou
        Assert.True(DaAtiva(Paga("c3", FormasDePagamentoV1.Cartao, "sub_2", 30)));
        Assert.False(DaAtiva(Paga("c4", FormasDePagamentoV1.Pix, "", 1))); // paga depois da troca: indevida
        Assert.False(DaAtiva(Paga("c0", FormasDePagamentoV1.Cartao, "sub_0", -60))); // de outro contrato
    }

    [Theory]
    [InlineData("VISA", "VISA")]
    [InlineData(" MASTERCARD ", "MASTERCARD")]
    [InlineData("4539656048392220", "")]
    [InlineData("um nome comprido demais para uma bandeira", "")]
    [InlineData(null, "")]
    public void Bandeira_guarda_so_uma_palavra_curta(string? recebida, string esperada) => Assert.Equal(esperada, RegrasDosPagamentos.BandeiraDoCartao(recebida));
}
