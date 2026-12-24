using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace DevKitPage.Api.Tests;

/// <summary>
/// A troca da forma de pagamento (assinaturas-e-leads, item 11), ponta a ponta com o Asaas de mentira e o relógio do teste: as três
/// trocas, a página largada, a falha do Asaas dos dois lados, os eventos em qualquer ordem e quem pode trocar.
/// </summary>
public sealed partial class PagamentosAsaasApiTests
{
    private const string Cartao = FormasDePagamentoV1.Cartao;
    private const string Pix = FormasDePagamentoV1.Pix;

    private static Task<HttpResponseMessage> PedirTrocaAsync(HttpClient cliente, string? forma)
        => cliente.PostAsJsonAsync("/api/conta/assinatura/troca", new PedidoDeTrocaV1(forma));

    private static async Task<AssinaturaDaContaV1> TrocarAsync(HttpClient cliente, string forma)
    {
        var resposta = await PedirTrocaAsync(cliente, forma);
        Assert.True(resposta.StatusCode == HttpStatusCode.OK, await resposta.Content.ReadAsStringAsync());
        return (await resposta.Content.ReadFromJsonAsync<AssinaturaDaContaV1>())!;
    }

    private static async Task<TrocaDaFormaV1> TrocaAsync(HttpClient cliente) => (await cliente.GetFromJsonAsync<TrocaDaFormaV1>("/api/conta/assinatura/troca"))!;

    private static async Task<TrocasDoAdminV1> TrocasAsync(HttpClient admin) => (await admin.GetFromJsonAsync<TrocasDoAdminV1>("/api/admin/pagamentos/trocas"))!;

    /// <summary>A compra da última página aberta por uma troca.</summary>
    private static CompraDePagamento Pagina(ApiDeTeste api) => NoBanco(api, db => db.ComprasDePagamento.AsNoTracking().Where(c => c.TrocaId != null).OrderBy(c => c.Id).Last());

    /// <summary>As formas ativas: tem de haver sempre uma só.</summary>
    private static (string Forma, string Externa) Ativa(ApiDeTeste api)
    {
        var ativa = Assert.Single(NoBanco(api, db => db.FormasDaAssinatura.AsNoTracking().Where(f => f.FimEmUtc == null).ToList()));
        return (ativa.Forma, ativa.AssinaturaExterna);
    }

    /// <summary>O dia da primeira cobrança pedido ao Asaas na última página.</summary>
    private DateOnly PrimeiraCobranca() => DateOnly.ParseExact(
        _asaas.Pedidos.Last(p => p is { Metodo: "POST", Rota: "checkouts" }).Json!["subscription"]!["nextDueDate"]!.GetValue<string>(), "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);

    /// <summary>O assinante digita o cartão na página: a assinatura passa a existir no Asaas, com a primeira cobrança gerada.</summary>
    private void DigitarCartao(CompraDePagamento pagina, string assinatura = "sub_2", bool cobranca = true)
    {
        var dia = DateOnly.FromDateTime(pagina.Vencimento!.Value);
        _asaas.Paginas[pagina.CheckoutExterno] = "PAID";
        _asaas.Contratar(assinatura, pagina.ClienteExterno, pagina.Valor, pagina.Codigo, pagina.CheckoutExterno, dia.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture));
        if (cobranca)
            _asaas.Gerar($"pay_{assinatura}_1", assinatura, dia);
    }

    private Task CriadaAsync(ApiDeTeste api, CompraDePagamento pagina, string assinatura = "sub_2")
        => AvisarAsync(api, DaAssinatura($"evt_{++_eventos}", EventosDoAsaas.AssinaturaCriada, assinatura, pagina.Codigo));

    /// <summary>O cartão novo aceito: a assinatura criada e a página concluída.</summary>
    private async Task ContratadaAsync(ApiDeTeste api, CompraDePagamento pagina, string assinatura = "sub_2")
    {
        await CriadaAsync(api, pagina, assinatura);
        await AvisarAsync(api, DoCheckout($"evt_{++_eventos}", EventosDoAsaas.CheckoutPago, pagina.CheckoutExterno));
    }

    private Task CobradaAsync(ApiDeTeste api, string tipo, string cobranca, string assinatura) => AvisarAsync(api, DoCartao($"evt_{++_eventos}", tipo, cobranca, assinatura));

    private async Task<(ApiDeTeste Api, HttpClient Admin, RelogioDaCompra Relogio, HttpClient Rui, DateTime Fim)> AssinanteAsync(string forma, Dictionary<string, string?>? extra = null)
    {
        var (api, admin, relogio) = await LojaAsync(extra);
        if (forma == Cartao)
            await AssinarNoCartaoAsync(api);
        else
            await ComprarAsync(api, PlanosV1.Pro);
        return (api, admin, relogio, await EntrarPeloLinkAsync(api), Fim(api));
    }

    /// <summary>O admin dobra os preços: quem já assina continua no valor contratado.</summary>
    private static async Task MudarPrecosAsync(HttpClient admin)
        => (await admin.PutAsJsonAsync("/api/planos/precos", new AlteracaoDePrecosV1(
            [.. PlanosV1.Todos.SelectMany(p => PlanosV1.Periodicidades.Select(d => new PrecoNovoV1(p, d, 200m)))]))).EnsureSuccessStatusCode();

    private static async Task ContinuaIgualAsync(ApiDeTeste api, HttpClient rui, string forma, DateTime fim)
    {
        Assert.Equal(fim, Fim(api));
        var conta = (await AssinaturaDaContaAsync(rui))!;
        Assert.Equal((SituacoesDaAssinaturaV1.Ativa, forma, 100m, PlanosV1.Pro, PlanosV1.Mensal, fim.Date, (DateOnly?)DateOnly.FromDateTime(fim)),
            (conta.Situacao, conta.Forma, conta.Valor, conta.Plano, conta.Periodicidade, conta.AcessoAte!.Value.UtcDateTime.Date, conta.ProximaCobranca));
    }

    // ---- Cartão para Pix (critérios 1, 3, 5 e 9) ----

    [Fact]
    public async Task Troca_do_cartao_para_o_pix_encerra_o_cartao_nao_cobra_e_renova_pelo_link()
    {
        var (api, admin, relogio, rui, fim) = await AssinanteAsync(Cartao);
        _asaas.Gerar("pay_futura", "sub_1", DateOnly.FromDateTime(fim));
        await MudarPrecosAsync(admin);
        var cartas = api.Emails.Mensagens.Count;

        var trocada = await TrocarAsync(rui, Pix);

        Assert.Equal((Pix, 100m, (string?)null, (TrocaDaFormaV1?)null), (trocada.Forma, trocada.Valor, trocada.FinalDoCartao, trocada.Troca));
        await ContinuaIgualAsync(api, rui, Pix, fim);
        Assert.Equal((Pix, string.Empty), Ativa(api));
        // O cartão saiu do Asaas, com a cobrança que ele tinha gerado; nada foi cobrado.
        Assert.Empty(_asaas.Assinaturas);
        Assert.Empty(_asaas.Cobrancas);
        Assert.Equal((0, 1), (Pedidos("POST", "payments"), Pedidos("DELETE", "subscriptions/sub_1")));
        var carta = Assert.Single(api.Emails.Mensagens.Skip(cartas));
        Assert.Equal("A forma de pagamento da sua assinatura do dev.kit foi trocada", carta.Assunto);
        Assert.Contains("renova por Pix", carta.Texto);
        Assert.Contains("R$ 100,00 por mês", carta.Texto);
        var troca = Assert.Single((await TrocasAsync(admin)).Trocas);
        Assert.Equal((Rui, Rui, Cartao, Pix, SituacoesDaTrocaV1.Concluida), (troca.Usuario, troca.PedidaPor, troca.De, troca.Para, troca.Situacao));
        Assert.NotNull(troca.EncerradaEm);

        // O aviso do Asaas sobre a remoção que nós pedimos não cancela nada.
        await AvisarAsync(api, DaAssinatura("evt_removida", EventosDoAsaas.AssinaturaRemovida, "sub_1"));
        await ContinuaIgualAsync(api, rui, Pix, fim);

        // Daqui em diante, os avisos do Pix: o link cobra o valor contratado e soma um período.
        Assert.Equal(0, await RotinaAsync(api));
        IrPara(relogio, fim.Date.AddDays(-5).AddHours(15));
        Assert.Equal(1, await RotinaAsync(api));
        var aberta = await AbertaAsync(api, TokenDaRenovacao(api));
        Assert.Equal(100m, aberta.Valor);
        await PagarAsync(api, aberta.Compra!, "evt_pix");
        Assert.Equal(fim.AddMonths(1).Date, Fim(api).Date);
    }

    /// <summary>Faltando menos de 5 dias, ou já em atraso, o aviso que cabe sai na hora — e só um.</summary>
    [Theory]
    [InlineData(-2, "Renove o seu plano")]
    [InlineData(1, "vence em")]
    public async Task Troca_para_o_pix_perto_do_fim_ou_em_atraso_manda_o_aviso_na_hora(int dias, string assunto)
    {
        var (api, _, relogio, rui, fim) = await AssinanteAsync(Cartao);
        IrPara(relogio, fim.Date.AddDays(dias).AddHours(15));
        if (dias > 0)
        {
            _asaas.Gerar("pay_2", "sub_1", DateOnly.FromDateTime(fim), "OVERDUE");
            await CobradaAsync(api, EventosDoAsaas.PagamentoVencido, "pay_2", "sub_1");
        }

        await TrocarAsync(rui, Pix);

        Assert.Contains(assunto, api.Emails.Mensagens.Last().Assunto);
        Assert.Equal(0, await RotinaAsync(api));
        Assert.Empty(_asaas.Cobrancas); // a vencida do cartão saiu
        Assert.Equal(fim, Fim(api));
        await PagarAsync(api, (await AbertaAsync(api, TokenDaRenovacao(api))).Compra!, "evt_pix");
        Assert.Equal(fim.AddMonths(1).Date, Fim(api).Date); // o período em aberto, uma vez
    }

    [Theory]
    [InlineData(HttpStatusCode.ServiceUnavailable)]
    [InlineData(HttpStatusCode.Unauthorized)]
    [InlineData(HttpStatusCode.BadRequest)]
    public async Task Troca_para_o_pix_com_o_asaas_falhando_mantem_o_cartao_e_diz_o_motivo(HttpStatusCode falha)
    {
        var (api, _, _, rui, fim) = await AssinanteAsync(Cartao);
        var cartas = api.Emails.Mensagens.Count;
        _asaas.FalhaEm = p => p is { Metodo: "DELETE", Rota: "subscriptions/sub_1" } ? falha : null;

        var resposta = await PedirTrocaAsync(rui, Pix);

        Assert.Equal(HttpStatusCode.BadGateway, resposta.StatusCode);
        var problema = (await resposta.Content.ReadFromJsonAsync<JsonObject>())!;
        Assert.Equal(CodigosDePagamentoV1.GatewayIndisponivel, problema["codigo"]!.GetValue<string>());
        Assert.Contains("NÃO foi trocada", problema["detail"]!.GetValue<string>());
        await ContinuaIgualAsync(api, rui, Cartao, fim);
        Assert.Equal((Cartao, "sub_1"), Ativa(api));
        Assert.Equal(SituacoesDaTrocaV1.Falhou, (await TrocaAsync(rui)).Situacao);
        Assert.Equal(cartas, api.Emails.Mensagens.Count);

        // O cartão segue cobrando; sem a falha, a troca passa.
        _asaas.FalhaEm = null;
        Assert.Equal(Pix, (await TrocarAsync(rui, Pix)).Forma);
    }

    /// <summary>O Asaas removeu e a resposta se perdeu: o aviso dele conclui a troca que a pessoa pediu, em vez de cancelar a assinatura.</summary>
    [Fact]
    public async Task Troca_para_o_pix_que_o_asaas_fez_sem_responder_se_conclui_pelo_aviso()
    {
        var (api, _, _, rui, fim) = await AssinanteAsync(Cartao);
        _asaas.FalhaEm = p => p.Metodo == "DELETE" ? HttpStatusCode.GatewayTimeout : null;
        Assert.Equal(HttpStatusCode.BadGateway, (await PedirTrocaAsync(rui, Pix)).StatusCode);
        _asaas.FalhaEm = null;
        _asaas.Assinaturas.Remove("sub_1");

        await AvisarAsync(api, DaAssinatura("evt_removida", EventosDoAsaas.AssinaturaRemovida, "sub_1"));

        await ContinuaIgualAsync(api, rui, Pix, fim);
        Assert.Equal(SituacoesDaTrocaV1.Concluida, (await TrocaAsync(rui)).Situacao);
        Assert.Contains("foi trocada", api.Emails.Mensagens.Last().Assunto);
    }

    /// <summary>A API caiu entre o pedido e a resposta do Asaas: a rotina pergunta se o cartão saiu e resolve.</summary>
    [Theory]
    [InlineData(true, Pix, SituacoesDaTrocaV1.Concluida)]
    [InlineData(false, Cartao, SituacoesDaTrocaV1.Falhou)]
    public async Task Troca_para_o_pix_interrompida_e_resolvida_pela_rotina(bool saiu, string forma, string situacao)
    {
        var (api, _, relogio, rui, fim) = await AssinanteAsync(Cartao);
        NoBanco(api, db =>
        {
            var ativa = db.FormasDaAssinatura.Single();
            db.TrocasDeForma.Add(new TrocaDeForma { AssinaturaId = ativa.AssinaturaId, De = Cartao, Para = Pix, DaFormaId = ativa.Id, PedidaPor = Rui, PeriodoAteUtc = fim, IniciadaEmUtc = DateTime.UtcNow });
            return db.SaveChanges();
        });
        if (saiu)
            _asaas.Assinaturas.Remove("sub_1");
        await RotinaAsync(api);
        await RecusadaAsync(await PedirTrocaAsync(rui, Pix), HttpStatusCode.Conflict, CodigosDaAssinaturaV1.EmConfirmacao);

        relogio.Adiantado = TimeSpan.FromMinutes(6);
        await RotinaAsync(api);

        await ContinuaIgualAsync(api, rui, forma, fim);
        Assert.Equal(situacao, (await TrocaAsync(rui)).Situacao);
    }

    // ---- Para o cartão (critérios 1, 3, 4 e 9) ----

    /// <summary>
    /// Do Pix e de outro cartão, com os eventos do cartão novo em qualquer ordem e repetidos: o mesmo resultado, com uma forma só, nada
    /// cobrado e a primeira cobrança no fim do período pago.
    /// </summary>
    [Theory]
    [InlineData(Pix, "criada,checkout,cobranca")]
    [InlineData(Pix, "checkout,cobranca,criada")]
    [InlineData(Pix, "cobranca,criada,checkout")]
    [InlineData(Cartao, "criada,cobranca,checkout")]
    [InlineData(Cartao, "checkout,criada,cobranca")]
    [InlineData(Cartao, "cobranca,checkout,criada")]
    public async Task Troca_para_o_cartao_vale_so_com_a_confirmacao_e_nao_cobra_na_hora(string de, string ordem)
    {
        var (api, admin, relogio, rui, fim) = await AssinanteAsync(de);
        await MudarPrecosAsync(admin);
        if (de == Pix)
        {
            // Uma cobrança Pix em aberto do período: ela não pode sobrar.
            IrPara(relogio, fim.Date.AddDays(-5).AddHours(15));
            Assert.Equal(1, await RotinaAsync(api));
            await AbertaAsync(api, TokenDaRenovacao(api));
            Assert.Equal(1, _asaas.Cobrancas.Values.Count(c => c["dueDate"]!.GetValue<string>() == fim.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture)));
        }

        var antiga = Ativa(api);
        var pedida = await TrocarAsync(rui, Cartao);

        var troca = pedida.Troca!;
        Assert.Equal((de, SituacoesDaTrocaV1.Aberta, de, Cartao, 100m, (DateOnly?)DateOnly.FromDateTime(fim)),
            (pedida.Forma, troca.Situacao, troca.De, troca.Para, troca.Valor, troca.PrimeiraCobranca));
        Assert.StartsWith("https://sandbox.asaas.com/checkoutSession/show?id=", troca.Url);
        Assert.True(troca.ExpiraEm > relogio.GetUtcNow());
        Assert.Equal(DateOnly.FromDateTime(fim), PrimeiraCobranca());
        var corpo = _asaas.Pedidos.Last(p => p is { Metodo: "POST", Rota: "checkouts" }).Json!;
        Assert.Equal((100m, $"{ApiDeTeste.UrlDoSite}/conta?troca=confirmando"), (corpo["items"]![0]!["value"]!.GetValue<decimal>(), corpo["callback"]!["successUrl"]!.GetValue<string>()));
        Assert.Equal(antiga, Ativa(api)); // até o aviso do Asaas, nada mudou
        await RotinaAsync(api);
        Assert.Equal(antiga, Ativa(api));

        var cartas = api.Emails.Mensagens.Count;
        var pagina = Pagina(api);
        DigitarCartao(pagina);
        var eventos = ordem.Split(',').Select(e => e switch
        {
            "criada" => DaAssinatura("evt_criada", EventosDoAsaas.AssinaturaCriada, "sub_2", pagina.Codigo),
            "checkout" => DoCheckout("evt_checkout", EventosDoAsaas.CheckoutPago, pagina.CheckoutExterno),
            _ => DoCartao("evt_cobranca", "PAYMENT_CREATED", "pay_sub_2_1", "sub_2", pagina.Codigo),
        }).ToArray();
        await AvisarAsync(api, eventos[0]);
        // A página concluída basta; a assinatura ou a cobrança só criada ainda pode ser recusada, e a antiga continua até lá.
        Assert.Equal(ordem.StartsWith("checkout", StringComparison.Ordinal) ? (Cartao, string.Empty) : antiga, Ativa(api));
        foreach (var evento in eventos.Concat(eventos))
            await AvisarAsync(api, evento);

        Assert.Equal((Cartao, "sub_2"), Ativa(api));
        await ContinuaIgualAsync(api, rui, Cartao, fim);
        Assert.Equal(("VISA", "2220"), ((await AssinaturaDaContaAsync(rui))!.BandeiraDoCartao, (await AssinaturaDaContaAsync(rui))!.FinalDoCartao));
        Assert.Equal(["sub_2"], _asaas.Assinaturas.Keys);
        Assert.Equal(["pay_sub_2_1"], _asaas.Cobrancas.Keys.Where(c => c != NoBanco(api, db => db.ComprasDePagamento.OrderBy(x => x.Id).First().CobrancaExterna)));
        Assert.Equal(SituacoesDaTrocaV1.Concluida, (await TrocaAsync(rui)).Situacao);
        Assert.Contains("renova por cartão", Assert.Single(api.Emails.Mensagens.Skip(cartas)).Texto);
        Assert.Empty((await TrocasAsync(admin)).Pendencias);
        Assert.Equal(0, await RotinaAsync(api)); // os avisos do Pix pararam

        // A primeira cobrança do cartão novo, no fim do período, soma um período — uma vez, com os dois eventos.
        IrPara(relogio, fim.Date.AddHours(12));
        await CobradaAsync(api, EventosDoAsaas.PagamentoConfirmado, "pay_sub_2_1", "sub_2");
        await CobradaAsync(api, EventosDoAsaas.PagamentoRecebido, "pay_sub_2_1", "sub_2");
        Assert.Equal(fim.AddMonths(1).Date, Fim(api).Date);
    }

    /// <summary>
    /// A documentação não garante que a data futura não cobre na hora: se cobrar, soma um período só, e a próxima vai para o fim novo —
    /// chegue antes o aviso da cobrança paga, o da futura, o da assinatura ou o da página.
    /// </summary>
    [Theory]
    [InlineData("paga,futura,criada,checkout")]
    [InlineData("futura,paga,criada,checkout")]
    [InlineData("criada,futura,paga,checkout")]
    [InlineData("checkout,futura,paga,criada")]
    public async Task Troca_para_o_cartao_que_cobrou_na_hora_soma_o_periodo_e_acerta_a_proxima_cobranca(string ordem)
    {
        var (api, admin, _, rui, fim) = await AssinanteAsync(Pix);
        await TrocarAsync(rui, Cartao);
        var pagina = Pagina(api);
        DigitarCartao(pagina); // com a do fim do período já gerada

        foreach (var evento in ordem.Split(','))
            await AvisarAsync(api, evento switch
            {
                "paga" => DoCartao("evt_paga", EventosDoAsaas.PagamentoConfirmado, "pay_na_hora", "sub_2", pagina.Codigo),
                "futura" => DoCartao("evt_futura", "PAYMENT_CREATED", "pay_sub_2_1", "sub_2", pagina.Codigo),
                "criada" => DaAssinatura("evt_criada", EventosDoAsaas.AssinaturaCriada, "sub_2", pagina.Codigo),
                _ => DoCheckout("evt_checkout", EventosDoAsaas.CheckoutPago, pagina.CheckoutExterno),
            });
        await CobradaAsync(api, EventosDoAsaas.PagamentoRecebido, "pay_na_hora", "sub_2");
        await RotinaAsync(api);

        var novo = Fim(api);
        Assert.Equal(fim.AddMonths(1).Date, novo.Date);
        Assert.Equal(((Cartao, "sub_2"), SituacoesDaTrocaV1.Concluida), (Ativa(api), (await TrocaAsync(rui)).Situacao));
        Assert.DoesNotContain("pay_sub_2_1", _asaas.Cobrancas.Keys); // cobraria um período já pago
        Assert.Equal(novo.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture), _asaas.Assinaturas["sub_2"]["nextDueDate"]!.GetValue<string>());
        Assert.Empty((await TrocasAsync(admin)).Pendencias);
    }

    /// <summary>
    /// O cartão novo recusado não encerra a forma antiga, também com a primeira cobrança no futuro, venha a recusa antes ou depois dos
    /// avisos de que ele foi criado: a antiga continua, e a assinatura nova sai do Asaas.
    /// </summary>
    [Theory]
    [InlineData(Pix, "recusa,criada,cobranca")]
    [InlineData(Pix, "criada,cobranca,recusa")]
    [InlineData(Cartao, "recusa,criada,cobranca")]
    [InlineData(Cartao, "criada,recusa,cobranca")]
    [InlineData(Cartao, "cobranca,criada,recusa")]
    public async Task Cartao_novo_recusado_mantem_a_forma_antiga_em_qualquer_ordem(string de, string ordem)
    {
        var (api, admin, relogio, rui, fim) = await AssinanteAsync(de);
        var antiga = Ativa(api);
        await TrocarAsync(rui, Cartao);
        var pagina = Pagina(api);
        DigitarCartao(pagina);
        var cartas = api.Emails.Mensagens.Count;

        foreach (var evento in ordem.Split(','))
            await AvisarAsync(api, evento switch
            {
                "recusa" => DoCartao("evt_recusa", EventosDoAsaas.CartaoRecusado, "pay_sub_2_1", "sub_2", pagina.Codigo),
                "criada" => DaAssinatura("evt_criada", EventosDoAsaas.AssinaturaCriada, "sub_2", pagina.Codigo),
                _ => DoCartao("evt_cobranca", "PAYMENT_CREATED", "pay_sub_2_1", "sub_2", pagina.Codigo),
            });
        relogio.Adiantado = TimeSpan.FromHours(3);
        await RotinaAsync(api);

        Assert.Equal((antiga, SituacoesDaTrocaV1.Recusada), (Ativa(api), (await TrocaAsync(rui)).Situacao));
        await ContinuaIgualAsync(api, rui, de, fim);
        Assert.Equal(de == Cartao ? ["sub_1"] : [], _asaas.Assinaturas.Keys);
        Assert.DoesNotContain("pay_sub_2_1", _asaas.Cobrancas.Keys);
        Assert.Empty((await TrocasAsync(admin)).Pendencias);
        Assert.Equal(cartas, api.Emails.Mensagens.Count); // ninguém ouve que trocou
        Assert.NotNull((await TrocarAsync(rui, Cartao)).Troca); // e pode tentar outro cartão
    }

    /// <summary>
    /// Se o Asaas só avisa que o cartão foi criado (a documentação não garante o aviso da página com a data futura), ele vale depois do
    /// prazo sem recusa. Até lá a forma antiga continua, e a troca não se larga.
    /// </summary>
    [Theory]
    [InlineData(Pix)]
    [InlineData(Cartao)]
    public async Task Cartao_novo_so_criado_vale_depois_do_prazo_sem_recusa(string de)
    {
        var (api, _, relogio, rui, fim) = await AssinanteAsync(de);
        var antiga = Ativa(api);
        await TrocarAsync(rui, Cartao);
        var pagina = Pagina(api);
        DigitarCartao(pagina);
        await AvisarAsync(api, DoCartao("evt_cobranca", "PAYMENT_CREATED", "pay_sub_2_1", "sub_2", pagina.Codigo));

        relogio.Adiantado = RegrasDaTroca.PrazoDaRecusa / 2;
        await RotinaAsync(api);
        Assert.Equal(antiga, Ativa(api));
        var esperando = (await AssinaturaDaContaAsync(rui))!.Troca!;
        Assert.Equal((SituacoesDaTrocaV1.Aberta, (string?)null), (esperando.Situacao, esperando.Url));
        await RecusadaAsync(await rui.PostAsync("/api/conta/assinatura/troca/desistir", null), HttpStatusCode.Conflict, CodigosDaAssinaturaV1.CobrancaEmProcessamento);

        var cartas = api.Emails.Mensagens.Count;
        relogio.Adiantado = RegrasDaTroca.PrazoDaRecusa + TimeSpan.FromMinutes(1);
        await RotinaAsync(api);
        Assert.Equal(((Cartao, "sub_2"), SituacoesDaTrocaV1.Concluida), (Ativa(api), (await TrocaAsync(rui)).Situacao));
        await ContinuaIgualAsync(api, rui, Cartao, fim);
        Assert.Equal(["sub_2"], _asaas.Assinaturas.Keys);
        Assert.Equal(("VISA", "2220"), ((await AssinaturaDaContaAsync(rui))!.BandeiraDoCartao, (await AssinaturaDaContaAsync(rui))!.FinalDoCartao));
        Assert.Contains("renova por cartão", Assert.Single(api.Emails.Mensagens.Skip(cartas)).Texto);

        // O aviso que chega depois não muda nada.
        await ContratadaAsync(api, pagina);
        Assert.Equal((Cartao, "sub_2"), Ativa(api));
        Assert.Equal(cartas + 1, api.Emails.Mensagens.Count);
    }

    // ---- A página largada (critério 2) ----

    [Theory]
    [InlineData(Pix, "expirou", SituacoesDaTrocaV1.Expirada)]
    [InlineData(Cartao, "cancelou", SituacoesDaTrocaV1.Desistida)]
    [InlineData(Pix, "desistiu", SituacoesDaTrocaV1.Desistida)]
    [InlineData(Cartao, "sumiu", SituacoesDaTrocaV1.Expirada)]
    public async Task Troca_com_a_pagina_largada_mantem_a_forma_antiga(string de, string como, string situacao)
    {
        var (api, admin, relogio, rui, fim) = await AssinanteAsync(de);
        var antiga = Ativa(api);
        await TrocarAsync(rui, Cartao);
        var pagina = Pagina(api);

        switch (como)
        {
            case "desistiu":
                (await rui.PostAsync("/api/conta/assinatura/troca/desistir", null)).EnsureSuccessStatusCode();
                (await rui.PostAsync("/api/conta/assinatura/troca/desistir", null)).EnsureSuccessStatusCode();
                Assert.Equal("CANCELED", _asaas.Paginas[pagina.CheckoutExterno]);
                break;
            case "sumiu": // o aviso do Asaas nunca chegou
                relogio.Adiantado = TimeSpan.FromMinutes(61);
                Assert.Null((await AssinaturaDaContaAsync(rui))!.Troca);
                Assert.Equal(situacao, (await TrocaAsync(rui)).Situacao);
                relogio.Adiantado = TimeSpan.FromMinutes(121);
                await RotinaAsync(api);
                break;
            default:
                await AvisarAsync(api, DoCheckout("evt_pagina", como == "expirou" ? EventosDoAsaas.CheckoutExpirado : EventosDoAsaas.CheckoutCancelado, pagina.CheckoutExterno));
                break;
        }

        Assert.Equal(antiga, Ativa(api));
        await ContinuaIgualAsync(api, rui, de, fim);
        Assert.Null((await AssinaturaDaContaAsync(rui))!.Troca);
        var troca = await TrocaAsync(rui);
        Assert.Equal((situacao, (string?)null), (troca.Situacao, troca.Url));
        Assert.NotNull(troca.EncerradaEm);
        Assert.Empty((await TrocasAsync(admin)).Pendencias);
        Assert.Equal(0, Pedidos("DELETE", "subscriptions/"));

        // Um cartão digitado numa página que a pessoa largou não vale, e sai do Asaas antes de cobrar.
        if (situacao == SituacoesDaTrocaV1.Desistida)
        {
            DigitarCartao(pagina);
            await CriadaAsync(api, pagina);
            await AvisarAsync(api, DoCheckout("evt_tarde", EventosDoAsaas.CheckoutPago, pagina.CheckoutExterno));
            Assert.Equal(antiga, Ativa(api));
            Assert.DoesNotContain("sub_2", _asaas.Assinaturas.Keys);
        }

        // E a troca pode ser pedida de novo.
        Assert.NotNull((await TrocarAsync(rui, Cartao)).Troca);
    }

    /// <summary>A página que expirou aqui, mas tinha sido concluída no último minuto: o aviso atrasado ainda vale.</summary>
    [Fact]
    public async Task Troca_concluida_no_ultimo_minuto_vale_quando_o_aviso_atrasa()
    {
        var (api, _, relogio, rui, fim) = await AssinanteAsync(Pix);
        await TrocarAsync(rui, Cartao);
        var pagina = Pagina(api);
        DigitarCartao(pagina);
        relogio.Adiantado = TimeSpan.FromHours(3);
        await RotinaAsync(api);
        Assert.Equal(SituacoesDaTrocaV1.Expirada, (await TrocaAsync(rui)).Situacao);

        await CriadaAsync(api, pagina);
        Assert.Equal((Pix, SituacoesDaTrocaV1.Aberta), (Ativa(api).Forma, (await TrocaAsync(rui)).Situacao)); // volta a esperar o cartão
        await ContratadaAsync(api, pagina);

        Assert.Equal((Cartao, "sub_2"), Ativa(api));
        Assert.Equal((SituacoesDaTrocaV1.Concluida, fim), ((await TrocaAsync(rui)).Situacao, Fim(api)));
    }

    [Fact]
    public async Task Troca_com_a_pagina_que_o_asaas_nao_abriu_e_502_e_nada_muda()
    {
        var (api, _, _, rui, fim) = await AssinanteAsync(Pix);
        _asaas.FalhaEm = p => p is { Metodo: "POST", Rota: "checkouts" } ? HttpStatusCode.InternalServerError : null;

        await RecusadaAsync(await PedirTrocaAsync(rui, Cartao), HttpStatusCode.BadGateway, CodigosDePagamentoV1.GatewayIndisponivel);

        await ContinuaIgualAsync(api, rui, Pix, fim);
        Assert.Equal(SituacoesDaTrocaV1.Falhou, (await TrocaAsync(rui)).Situacao);
        Assert.Equal(SituacoesDaCompraV1.Cancelada, Pagina(api).Situacao);
    }

    /// <summary>Pedir outra troca encerra a anterior: só uma página fica aberta, e o cartão da outra não vale.</summary>
    [Fact]
    public async Task Troca_nova_encerra_a_anterior()
    {
        var (api, _, _, rui, _) = await AssinanteAsync(Cartao);
        await TrocarAsync(rui, Cartao);
        var primeira = Pagina(api);
        await TrocarAsync(rui, Cartao);
        var segunda = Pagina(api);

        Assert.NotEqual(primeira.Id, segunda.Id);
        Assert.Equal(("CANCELED", "ACTIVE"), (_asaas.Paginas[primeira.CheckoutExterno], _asaas.Paginas[segunda.CheckoutExterno]));
        Assert.Equal([SituacoesDaTrocaV1.Substituida, SituacoesDaTrocaV1.Aberta], NoBanco(api, db => db.TrocasDeForma.OrderBy(t => t.Id).Select(t => t.Situacao).ToList()));

        // A ida para o Pix também encerra a página, e o cartão digitado nela depois sai do Asaas.
        await TrocarAsync(rui, Pix);
        Assert.Equal("CANCELED", _asaas.Paginas[segunda.CheckoutExterno]);
        DigitarCartao(segunda, "sub_3");
        await CriadaAsync(api, segunda, "sub_3");
        Assert.Equal((Pix, string.Empty), Ativa(api));
        Assert.Empty(_asaas.Assinaturas);
    }

    // ---- O período pago no meio da troca, o atraso e o processamento (critério 1) ----

    [Fact]
    public async Task Pix_pago_com_a_troca_aberta_soma_e_a_pagina_e_refeita_com_a_data_nova()
    {
        var (api, _, _, rui, fim, token) = await ComAvisoAsync();
        var pix = (await AbertaAsync(api, token)).Compra!;
        await TrocarAsync(rui, Cartao);
        var velha = Pagina(api);

        await PagarAsync(api, pix, "evt_pix");

        var novo = Fim(api);
        Assert.Equal(fim.AddMonths(1).Date, novo.Date);
        var nova = Pagina(api);
        Assert.NotEqual(velha.Id, nova.Id);
        Assert.Equal(("CANCELED", "ACTIVE"), (_asaas.Paginas[velha.CheckoutExterno], _asaas.Paginas[nova.CheckoutExterno]));
        Assert.Equal(DateOnly.FromDateTime(novo), PrimeiraCobranca());
        var troca = (await AssinaturaDaContaAsync(rui))!.Troca!;
        Assert.Equal((nova.UrlDaFatura, (DateOnly?)DateOnly.FromDateTime(novo)), (troca.Url, troca.PrimeiraCobranca));
        Assert.Single(NoBanco(api, db => db.TrocasDeForma.ToList())); // a mesma troca
        Assert.Equal(Pix, Ativa(api).Forma);

        // A página velha, cancelada por nós, não derruba a troca; a nova a conclui.
        await AvisarAsync(api, DoCheckout("evt_velha", EventosDoAsaas.CheckoutCancelado, velha.CheckoutExterno));
        DigitarCartao(nova);
        await ContratadaAsync(api, nova);
        Assert.Equal((Cartao, "sub_2"), Ativa(api));
        Assert.Equal(novo, Fim(api));
    }

    /// <summary>O Pix que já estava pago e só avisou depois de o cartão novo valer: a cobrança do cartão sai do período pago.</summary>
    [Fact]
    public async Task Pix_pago_que_avisa_depois_do_cartao_novo_empurra_a_proxima_cobranca()
    {
        var (api, admin, _, rui, fim, token) = await ComAvisoAsync();
        var pix = (await AbertaAsync(api, token)).Compra!;
        await TrocarAsync(rui, Cartao);
        var pagina = Pagina(api);
        DigitarCartao(pagina);
        await ContratadaAsync(api, pagina);
        _asaas.FalhaEm = p => p.Metodo == "PUT" ? HttpStatusCode.BadGateway : null;

        await PagarAsync(api, pix, "evt_pix");

        var novo = Fim(api);
        Assert.Equal(fim.AddMonths(1).Date, novo.Date);
        var pendencia = Assert.Single((await TrocasAsync(admin)).Pendencias);
        Assert.Equal((PendenciasDaTrocaV1.AcertarData, "sub_2", 1), (pendencia.Tipo, pendencia.Externo, pendencia.Tentativas));
        _asaas.FalhaEm = null;
        await RotinaAsync(api);
        Assert.Empty((await TrocasAsync(admin)).Pendencias);
        Assert.DoesNotContain("pay_sub_2_1", _asaas.Cobrancas.Keys);
        Assert.Equal(novo.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture), _asaas.Assinaturas["sub_2"]["nextDueDate"]!.GetValue<string>());
    }

    /// <summary>
    /// Em atraso, o cartão novo paga o período em aberto: a troca espera o resultado. Pago, conclui, e a vencida da antiga sai; recusado,
    /// a antiga continua.
    /// </summary>
    [Theory]
    [InlineData(Cartao, true)]
    [InlineData(Cartao, false)]
    [InlineData(Pix, true)]
    [InlineData(Pix, false)]
    public async Task Troca_em_atraso_cobra_o_periodo_em_aberto_no_cartao_novo_uma_vez(string de, bool passou)
    {
        var (api, _, relogio, rui, fim) = await AssinanteAsync(de);
        IrPara(relogio, fim.Date.AddDays(1).AddHours(15));
        if (de == Cartao)
        {
            _asaas.Gerar("pay_velha", "sub_1", DateOnly.FromDateTime(fim), "OVERDUE");
            await CobradaAsync(api, EventosDoAsaas.PagamentoVencido, "pay_velha", "sub_1");
        }

        var antiga = Ativa(api);
        var troca = (await TrocarAsync(rui, Cartao)).Troca!;
        var hoje = RegrasDosPagamentos.Hoje(relogio.GetUtcNow());
        Assert.Equal((hoje, (DateOnly?)hoje), (PrimeiraCobranca(), troca.PrimeiraCobranca));
        var pagina = Pagina(api);
        DigitarCartao(pagina);
        await CriadaAsync(api, pagina);
        await AvisarAsync(api, DoCheckout("evt_pagina", EventosDoAsaas.CheckoutPago, pagina.CheckoutExterno));

        // Contratado, mas ainda sem o resultado: a antiga vale, e não dá para largar no meio.
        Assert.Equal(antiga, Ativa(api));
        var esperando = (await AssinaturaDaContaAsync(rui))!.Troca!;
        Assert.Equal((SituacoesDaTrocaV1.Aberta, (string?)null), (esperando.Situacao, esperando.Url));
        await RecusadaAsync(await rui.PostAsync("/api/conta/assinatura/troca/desistir", null), HttpStatusCode.Conflict, CodigosDaAssinaturaV1.CobrancaEmProcessamento);

        await CobradaAsync(api, passou ? EventosDoAsaas.PagamentoConfirmado : EventosDoAsaas.CartaoRecusado, "pay_sub_2_1", "sub_2");

        if (passou)
        {
            _asaas.Cobrancas["pay_sub_2_1"]["status"] = "CONFIRMED";
            await CobradaAsync(api, EventosDoAsaas.PagamentoRecebido, "pay_sub_2_1", "sub_2");
            var novo = Fim(api);
            Assert.Equal(fim.AddMonths(1).Date, novo.Date);
            Assert.Equal((Cartao, "sub_2"), Ativa(api));
            Assert.Equal(["sub_2"], _asaas.Assinaturas.Keys);
            Assert.DoesNotContain("pay_velha", _asaas.Cobrancas.Keys);
            Assert.Equal(novo.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture), _asaas.Assinaturas["sub_2"]["nextDueDate"]!.GetValue<string>());
        }
        else
        {
            Assert.Equal((antiga, fim), (Ativa(api), Fim(api)));
            Assert.Equal(SituacoesDaTrocaV1.Recusada, (await TrocaAsync(rui)).Situacao);
            Assert.DoesNotContain("sub_2", _asaas.Assinaturas.Keys);
        }
    }

    /// <summary>
    /// Em atraso, a página concluída já segura a troca, mesmo sem o id da assinatura: largar ou trocar de novo ali pagaria o período
    /// pelas duas formas.
    /// </summary>
    [Theory]
    [InlineData(Cartao)]
    [InlineData(Pix)]
    public async Task Troca_em_atraso_nao_se_larga_depois_da_pagina_concluida(string de)
    {
        var (api, _, relogio, rui, fim) = await AssinanteAsync(de);
        IrPara(relogio, fim.Date.AddDays(1).AddHours(15));
        if (de == Cartao)
        {
            _asaas.Gerar("pay_velha", "sub_1", DateOnly.FromDateTime(fim), "OVERDUE");
            await CobradaAsync(api, EventosDoAsaas.PagamentoVencido, "pay_velha", "sub_1");
        }

        await TrocarAsync(rui, Cartao);
        var pagina = Pagina(api);
        DigitarCartao(pagina);
        await AvisarAsync(api, DoCheckout("evt_pagina", EventosDoAsaas.CheckoutPago, pagina.CheckoutExterno));

        await RecusadaAsync(await rui.PostAsync("/api/conta/assinatura/troca/desistir", null), HttpStatusCode.Conflict, CodigosDaAssinaturaV1.CobrancaEmProcessamento);
        await RecusadaAsync(await PedirTrocaAsync(rui, Cartao), HttpStatusCode.Conflict, CodigosDaAssinaturaV1.CobrancaEmProcessamento);
        Assert.Null((await AssinaturaDaContaAsync(rui))!.Troca!.Url);

        _asaas.Cobrancas["pay_sub_2_1"]["status"] = "CONFIRMED";
        await AvisarAsync(api, DoCartao("evt_paga", EventosDoAsaas.PagamentoConfirmado, "pay_sub_2_1", "sub_2", pagina.Codigo));
        Assert.Equal(((Cartao, "sub_2"), fim.AddMonths(1).Date), (Ativa(api), Fim(api).Date));
        Assert.Equal(["sub_2"], _asaas.Assinaturas.Keys);
        Assert.DoesNotContain("pay_velha", _asaas.Cobrancas.Keys);
    }

    /// <summary>
    /// O cartão digitado no instante em que a pessoa desistiu, sem nenhum aviso ainda, pagou o período em atraso: ele soma, o cartão largado
    /// sai do Asaas, e a cobrança vencida do que continua valendo também — ela pagaria o mesmo período.
    /// </summary>
    [Fact]
    public async Task Atraso_pago_pelo_cartao_largado_remove_a_cobranca_vencida_do_que_continua()
    {
        var (api, admin, relogio, rui, fim) = await AssinanteAsync(Cartao);
        IrPara(relogio, fim.Date.AddDays(1).AddHours(15));
        _asaas.Gerar("pay_velha", "sub_1", DateOnly.FromDateTime(fim), "OVERDUE");
        await CobradaAsync(api, EventosDoAsaas.PagamentoVencido, "pay_velha", "sub_1");
        await TrocarAsync(rui, Cartao);
        var pagina = Pagina(api);
        (await rui.PostAsync("/api/conta/assinatura/troca/desistir", null)).EnsureSuccessStatusCode();
        DigitarCartao(pagina);
        _asaas.Cobrancas["pay_sub_2_1"]["status"] = "CONFIRMED";

        await AvisarAsync(api, DoCartao("evt_paga", EventosDoAsaas.PagamentoConfirmado, "pay_sub_2_1", "sub_2", pagina.Codigo));

        var novo = Fim(api);
        Assert.Equal(((Cartao, "sub_1"), fim.AddMonths(1).Date), (Ativa(api), novo.Date));
        Assert.Equal(["sub_1"], _asaas.Assinaturas.Keys);
        Assert.DoesNotContain("pay_velha", _asaas.Cobrancas.Keys);
        Assert.Equal(novo.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture), _asaas.Assinaturas["sub_1"]["nextDueDate"]!.GetValue<string>());
        Assert.Empty((await TrocasAsync(admin)).Pendencias);
    }

    [Theory]
    [InlineData("PENDING", true)]
    [InlineData("AWAITING_RISK_ANALYSIS", true)]
    [InlineData("CONFIRMED", true)]
    [InlineData("PENDING", false)]
    public async Task Troca_com_a_cobranca_do_cartao_em_processamento_e_recusada(string status, bool hoje)
    {
        var (api, _, relogio, rui, fim) = await AssinanteAsync(Cartao);
        IrPara(relogio, fim.Date.AddHours(12));
        _asaas.Gerar("pay_2", "sub_1", DateOnly.FromDateTime(fim).AddDays(hoje ? 0 : 30), status);

        foreach (var forma in new[] { Pix, Cartao })
        {
            var resposta = await PedirTrocaAsync(rui, forma);
            if (!hoje)
            {
                Assert.Equal(HttpStatusCode.OK, resposta.StatusCode); // a do período seguinte não segura a troca
                return;
            }

            await RecusadaAsync(resposta, HttpStatusCode.Conflict, CodigosDaAssinaturaV1.CobrancaEmProcessamento);
        }

        Assert.Equal((0, 0), (NoBanco(api, db => db.TrocasDeForma.Count()), Pedidos("DELETE", "subscriptions/")));

        // Paga e avisada, a troca passa, e o período pago não se perde.
        _asaas.Cobrancas["pay_2"]["status"] = "CONFIRMED";
        await CobradaAsync(api, EventosDoAsaas.PagamentoConfirmado, "pay_2", "sub_1");
        Assert.Equal(Pix, (await TrocarAsync(rui, Pix)).Forma);
        Assert.Equal(fim.AddMonths(1).Date, Fim(api).Date);
    }

    // ---- O cartão antigo que não sai (critério 6) ----

    [Fact]
    public async Task Cartao_antigo_que_o_asaas_nao_encerra_e_repetido_e_aparece_para_o_admin()
    {
        var (api, admin, _, rui, fim) = await AssinanteAsync(Cartao);
        await TrocarAsync(rui, Cartao);
        var pagina = Pagina(api);
        DigitarCartao(pagina);
        _asaas.FalhaEm = p => p.Metodo == "DELETE" ? HttpStatusCode.ServiceUnavailable : null;

        await ContratadaAsync(api, pagina);

        Assert.Equal((Cartao, "sub_2"), Ativa(api)); // a nova vale
        var pendencia = Assert.Single((await TrocasAsync(admin)).Pendencias);
        Assert.Equal((PendenciasDaTrocaV1.EncerrarCartao, Rui, "sub_1", 1), (pendencia.Tipo, pendencia.Usuario, pendencia.Externo, pendencia.Tentativas));
        Assert.Contains("503", pendencia.Erro);
        await RotinaAsync(api);
        Assert.Equal(2, Assert.Single((await TrocasAsync(admin)).Pendencias).Tentativas);

        // A antiga ainda cobrou: o que foi pago vale um período, e a nova não o cobra de novo.
        await CobradaAsync(api, EventosDoAsaas.PagamentoConfirmado, "pay_indevida", "sub_1");
        Assert.Equal(fim.AddMonths(1).Date, Fim(api).Date);

        _asaas.FalhaEm = null;
        await RotinaAsync(api);
        Assert.Empty((await TrocasAsync(admin)).Pendencias);
        Assert.Equal(["sub_2"], _asaas.Assinaturas.Keys);
        Assert.Equal(Fim(api).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture), _asaas.Assinaturas["sub_2"]["nextDueDate"]!.GetValue<string>());

        // Estornada, a indevida devolve o período dela, e a assinatura continua.
        await CobradaAsync(api, EventosDoAsaas.PagamentoEstornado, "pay_indevida", "sub_1");
        Assert.Equal((SituacoesDaAssinaturaV1.Ativa, fim.Date), ((await AssinaturaDaContaAsync(rui))!.Situacao, Fim(api).Date));
    }

    // ---- Quem troca (critério 7) e o que é recusado ----

    [Fact]
    public async Task Cada_usuario_so_troca_consulta_e_larga_a_propria()
    {
        var (api, admin, _, rui, fim) = await AssinanteAsync(Cartao);
        await AssinarNoCartaoAsync(api, "sub_lia", Lia);
        var lia = await EntrarPeloLinkAsync(api, Lia);
        var url = (await TrocarAsync(rui, Cartao)).Troca!.Url!;

        // A de Rui não aparece para Lia, e desistir ou trocar a dela não toca na dele.
        await RecusadaAsync(await lia.GetAsync("/api/conta/assinatura/troca"), HttpStatusCode.NotFound, CodigosDaAssinaturaV1.SemTroca);
        Assert.DoesNotContain(url, await lia.GetStringAsync("/api/conta"));
        (await lia.PostAsync("/api/conta/assinatura/troca/desistir", null)).EnsureSuccessStatusCode();
        Assert.Equal(Pix, (await TrocarAsync(lia, Pix)).Forma);
        Assert.Equal((SituacoesDaTrocaV1.Aberta, url), ((await TrocaAsync(rui)).Situacao, (await TrocaAsync(rui)).Url));
        await ContinuaIgualAsync(api, rui, Cartao, fim);
        Assert.Equal(["sub_1"], _asaas.Assinaturas.Keys);

        // Sem login, 401; a lista de todos é só do admin.
        var anonimo = api.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await PedirTrocaAsync(anonimo, Pix)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonimo.GetAsync("/api/conta/assinatura/troca")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonimo.PostAsync("/api/conta/assinatura/troca/desistir", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonimo.GetAsync("/api/admin/pagamentos/trocas")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await rui.GetAsync("/api/admin/pagamentos/trocas")).StatusCode);
        Assert.Equal([Lia, Rui], (await TrocasAsync(admin)).Trocas.Select(t => t.Usuario));
    }

    [Fact]
    public async Task Troca_recusa_a_forma_invalida_a_mesma_forma_a_cancelada_e_quem_nao_tem_assinatura()
    {
        var (api, _, _, rui, _) = await AssinanteAsync(Pix);
        foreach (var forma in new[] { null, "", "cheque", FormasDePagamentoV1.Boleto })
            await RecusadaAsync(await PedirTrocaAsync(rui, forma), HttpStatusCode.BadRequest, CodigosDePagamentoV1.FormaDesabilitada);
        await RecusadaAsync(await PedirTrocaAsync(rui, Pix), HttpStatusCode.Conflict, CodigosDaAssinaturaV1.MesmaForma);

        // O cancelamento encerra a troca aberta, e a cancelada só volta por uma compra nova.
        await TrocarAsync(rui, Cartao);
        var pagina = Pagina(api);
        (await CancelarAsync(rui)).EnsureSuccessStatusCode();
        Assert.Equal(("CANCELED", SituacoesDaTrocaV1.Substituida), (_asaas.Paginas[pagina.CheckoutExterno], (await TrocaAsync(rui)).Situacao));
        await RecusadaAsync(await PedirTrocaAsync(rui, Cartao), HttpStatusCode.Conflict, CodigosDaAssinaturaV1.Cancelada);
        DigitarCartao(pagina);
        await CriadaAsync(api, pagina);
        Assert.Equal((SituacoesDaAssinaturaV1.Cancelada, 0), ((await AssinaturaDaContaAsync(rui))!.Situacao, _asaas.Assinaturas.Count));

        var teste = await ContaDeTesteAsync(api, Lia);
        await RecusadaAsync(await PedirTrocaAsync(teste, Cartao), HttpStatusCode.NotFound, CodigosDaAssinaturaV1.SemAssinatura);
        await RecusadaAsync(await teste.GetAsync("/api/conta/assinatura/troca"), HttpStatusCode.NotFound, CodigosDaAssinaturaV1.SemAssinatura);
        await RecusadaAsync(await teste.PostAsync("/api/conta/assinatura/troca/desistir", null), HttpStatusCode.NotFound, CodigosDaAssinaturaV1.SemAssinatura);
    }

    /// <summary>A compra que contratou vale para as formas que vieram de trocas: estorná-la cancela, e o cartão novo sai do Asaas.</summary>
    [Fact]
    public async Task Estorno_da_compra_que_contratou_cancela_mesmo_depois_da_troca()
    {
        var (api, _, _, rui, _) = await AssinanteAsync(Pix);
        var contratou = NoBanco(api, db => db.ComprasDePagamento.Single().Codigo);
        await TrocarAsync(rui, Cartao);
        var pagina = Pagina(api);
        DigitarCartao(pagina);
        await ContratadaAsync(api, pagina);

        await PagarAsync(api, contratou, "evt_estorno", EventosDoAsaas.PagamentoEstornado);

        Assert.Equal(SituacoesDaAssinaturaV1.Cancelada, (await AssinaturaDaContaAsync(rui))!.Situacao);
        await RotinaAsync(api);
        Assert.Empty(_asaas.Assinaturas);
    }

    // ---- O dado do cartão (critério 8) ----

    [Fact]
    public async Task Nenhum_dado_do_cartao_vai_ao_asaas_ao_banco_a_resposta_ou_ao_log()
    {
        const string Numero = "4539656048392220";
        var logs = new LogsDaTroca();
        var relogio = new RelogioDaCompra();
        var asaas = _asaas = new AsaasDeMentira();
        var api = new ApiDeTeste(
            configuracao: new Dictionary<string, string?> { ["Pagamentos:Asaas:BaseUrl"] = Sandbox, ["Pagamentos:Asaas:ApiKey"] = Chave, ["Pagamentos:Asaas:TokenDoWebhook"] = TokenDoWebhook },
            configurarServicos: s =>
            {
                s.AddHttpClient(DevKitPage.Infrastructure.ClienteDoAsaas.NomeDoCliente).ConfigurePrimaryHttpMessageHandler(() => asaas);
                s.AddSingleton<TimeProvider>(relogio);
                s.AddSingleton<ILoggerProvider>(logs);
            });
        _apis.Add(api);
        await MudarPrecosAsync(await api.AdminAsync());
        await ComprarAsync(api, PlanosV1.Pro);
        var rui = await EntrarPeloLinkAsync(api);

        // Um corpo com o cartão é ignorado: a rota só lê a forma.
        var resposta = await rui.PostAsync("/api/conta/assinatura/troca", new StringContent(
            $$"""{ "forma": "cartao", "creditCard": { "number": "{{Numero}}", "ccv": "987" }, "creditCardToken": "token-do-cartao" }""", System.Text.Encoding.UTF8, "application/json"));
        Assert.True(resposta.IsSuccessStatusCode, await resposta.Content.ReadAsStringAsync());
        var pagina = Pagina(api);
        DigitarCartao(pagina);
        // O evento que espera guarda na troca só o final, mesmo que traga o número inteiro; o seguinte conclui.
        await AvisarAsync(api, DoCartao("evt_cobranca", "PAYMENT_CREATED", "pay_sub_2_1", "sub_2", pagina.Codigo).Replace("\"2220\"", $"\"{Numero}\"", StringComparison.Ordinal));
        await ContratadaAsync(api, pagina);

        Assert.Equal("2220", (await AssinaturaDaContaAsync(rui))!.FinalDoCartao);
        Assert.NotEmpty(logs.Linhas);
        var tudo = new[]
        {
            string.Join('\n', logs.Linhas), string.Join('\n', asaas.Pedidos.Select(p => p.Rota + p.Query + p.Corpo)), await rui.GetStringAsync("/api/conta"),
            await rui.GetStringAsync("/api/conta/assinatura/troca"),
            NoBanco(api, db => System.Text.Json.JsonSerializer.Serialize(new
            {
                Compras = db.ComprasDePagamento.AsNoTracking().ToList(), Formas = db.FormasDaAssinatura.AsNoTracking().ToList(), Trocas = db.TrocasDeForma.AsNoTracking().ToList(),
                Eventos = db.EventosDePagamento.AsNoTracking().ToList(), Envios = db.EnviosDeEmail.AsNoTracking().Select(e => new { e.Tipo, e.UltimoErro }).ToList(),
            })),
        };
        Assert.All(tudo, texto => Assert.All([Numero, "token-do-cartao", "\"987\"", Chave], segredo => Assert.DoesNotContain(segredo, texto)));
        Assert.DoesNotContain(asaas.Pedidos, p => p.Rota.EndsWith("/creditCard", StringComparison.Ordinal));
    }

    private sealed class LogsDaTroca : ILoggerProvider, ILogger
    {
        private readonly ConcurrentQueue<string> _linhas = new();

        public IReadOnlyList<string> Linhas => _linhas.ToArray();

        public ILogger CreateLogger(string categoryName) => this;

        public void Dispose()
        {
        }

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
            => _linhas.Enqueue($"{formatter(state, exception)} {exception}");
    }
}
