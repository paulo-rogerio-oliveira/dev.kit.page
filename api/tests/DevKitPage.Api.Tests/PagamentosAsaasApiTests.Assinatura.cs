using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Api.Tests;

/// <summary>
/// A assinatura (assinaturas-e-leads, item 3), ponta a ponta com o Asaas de mentira e o relógio do teste: o cartão cobrado pelo Asaas, o
/// Pix renovado por e-mail, o link sem login, o cancelamento, o estorno e a troca de uma assinatura por outra.
/// </summary>
public sealed partial class PagamentosAsaasApiTests
{
    private const string Lia = "lia@solo.com";

    /// <summary>O corpo de uma cobrança da assinatura no cartão (docs.asaas.com/docs/payment-events), com o token do cartão que não é lido.</summary>
    private static string DoCartao(string id, string tipo, string cobranca, string? assinatura, string? referencia = null, string? sessao = null, decimal valor = 100m, string cliente = "cus_000001")
        => new JsonObject
        {
            ["id"] = id, ["event"] = tipo, ["dateCreated"] = "2026-12-23 10:00:00",
            ["payment"] = new JsonObject
            {
                ["object"] = "payment", ["id"] = cobranca, ["customer"] = cliente, ["subscription"] = assinatura, ["checkoutSession"] = sessao, ["value"] = valor,
                ["billingType"] = "CREDIT_CARD", ["status"] = "CONFIRMED", ["externalReference"] = referencia, ["invoiceUrl"] = $"https://sandbox.asaas.com/i/{cobranca}",
                ["creditCard"] = new JsonObject { ["creditCardNumber"] = "2220", ["creditCardBrand"] = "VISA", ["creditCardToken"] = "token-do-cartao-que-nao-se-guarda" },
            },
        }.ToJsonString();

    /// <summary>O corpo de um evento de assinatura (docs.asaas.com/docs/subscription-events).</summary>
    private static string DaAssinatura(string id, string tipo, string assinatura, string? referencia = null, string? sessao = null, decimal valor = 100m, string cliente = "cus_000001")
        => new JsonObject
        {
            ["id"] = id, ["event"] = tipo, ["dateCreated"] = "2026-12-23 10:00:00",
            ["subscription"] = new JsonObject
            {
                ["object"] = "subscription", ["id"] = assinatura, ["customer"] = cliente, ["value"] = valor, ["nextDueDate"] = "2027-01-23", ["cycle"] = "MONTHLY",
                ["billingType"] = "CREDIT_CARD", ["deleted"] = false, ["status"] = "ACTIVE", ["externalReference"] = referencia, ["checkoutSession"] = sessao,
            },
        }.ToJsonString();

    private static string DoCheckout(string id, string tipo, string sessao)
        => $$"""{"id":"{{id}}","event":"{{tipo}}","checkout":{"id":"{{sessao}}","link":null,"status":"EXPIRED","minutesToExpire":60,"customer":null} }""";

    private static async Task AvisarAsync(ApiDeTeste api, string corpo)
    {
        var resposta = await WebhookAsync(api, corpo);
        Assert.True(resposta.StatusCode == HttpStatusCode.OK, await resposta.Content.ReadAsStringAsync());
    }

    /// <summary>Contrata no cartão: a página do Asaas, a assinatura criada lá e a primeira cobrança paga.</summary>
    private async Task<string> AssinarNoCartaoAsync(ApiDeTeste api, string assinatura = "sub_1", string email = Rui, string plano = PlanosV1.Pro)
    {
        var compra = (await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao, email, plano: plano, periodicidade: PlanosV1.Mensal))).Compra!;
        var cliente = NoBanco(api, db => db.ComprasDePagamento.Single(c => c.Codigo == compra).ClienteExterno);
        _asaas.Contratar(assinatura, cliente, 100m, compra);
        await AvisarAsync(api, DaAssinatura($"evt_{++_eventos}", EventosDoAsaas.AssinaturaCriada, assinatura, compra, cliente: cliente));
        await AvisarAsync(api, DoCartao($"evt_{++_eventos}", EventosDoAsaas.PagamentoConfirmado, $"pay_{assinatura}_1", assinatura, compra, cliente: cliente));
        return compra;
    }

    private static async Task<int> RotinaAsync(ApiDeTeste api)
    {
        await using var escopo = api.Services.CreateAsyncScope();
        return await escopo.ServiceProvider.GetRequiredService<IAssinaturas>().ProcessarAsync(default);
    }

    private static void IrPara(RelogioDaCompra relogio, DateTime utc) => relogio.Adiantado = utc - DateTime.UtcNow;

    private static async Task<AssinaturaDaContaV1?> AssinaturaDaContaAsync(HttpClient cliente) => (await cliente.GetFromJsonAsync<ContaV1>("/api/conta"))!.Assinatura;

    private static Task<HttpResponseMessage> CancelarAsync(HttpClient cliente, string? motivo = null)
        => cliente.PostAsJsonAsync("/api/conta/assinatura/cancelar", new CancelamentoDaAssinaturaV1(motivo));

    private static Task<HttpResponseMessage> AbrirAsync(ApiDeTeste api, string? token)
        => api.CreateClient().PostAsJsonAsync("/api/pagamentos/renovacao/abrir", new TokenDaRenovacaoV1(token));

    private static async Task<RenovacaoDoPlanoV1> AbertaAsync(ApiDeTeste api, string token)
    {
        var resposta = await AbrirAsync(api, token);
        Assert.True(resposta.StatusCode == HttpStatusCode.OK, await resposta.Content.ReadAsStringAsync());
        return (await resposta.Content.ReadFromJsonAsync<RenovacaoDoPlanoV1>())!;
    }

    private static async Task RecusadaAsync(HttpResponseMessage resposta, HttpStatusCode status, string codigo)
        => Assert.Equal((status, codigo), (resposta.StatusCode, (await resposta.Content.ReadFromJsonAsync<JsonObject>())!["codigo"]?.GetValue<string>()));

    private static string TokenDaRenovacao(ApiDeTeste api, string email = Rui)
        => Uri.UnescapeDataString(Regex.Match(api.Emails.Mensagens.Last(m => m.Para == email && m.Texto.Contains("/renovar?token=", StringComparison.Ordinal)).Texto, @"/renovar\?token=(\S+)").Groups[1].Value);

    private static DateTime Fim(ApiDeTeste api, string email = Rui) => NoBancoRui(api, email).PagoAteUtc!.Value;

    private int Pedidos(string metodo, string rota) => _asaas.Pedidos.Count(p => p.Metodo == metodo && p.Rota.StartsWith(rota, StringComparison.Ordinal));

    /// <summary>O assinante do Pix, com a senha definida e o relógio no dia do primeiro aviso, já mandado.</summary>
    private async Task<(ApiDeTeste Api, HttpClient Admin, RelogioDaCompra Relogio, HttpClient Rui, DateTime Fim, string Token)> ComAvisoAsync(Dictionary<string, string?>? extra = null)
    {
        var (api, admin, relogio) = await LojaAsync(extra);
        await ComprarAsync(api, PlanosV1.Pro);
        var rui = await EntrarPeloLinkAsync(api);
        var fim = Fim(api);
        IrPara(relogio, fim.Date.AddDays(-5).AddHours(15));
        Assert.Equal(1, await RotinaAsync(api));
        return (api, admin, relogio, rui, fim, TokenDaRenovacao(api));
    }

    // ---- O cliente do Asaas (critério 1) ----

    [Fact]
    public async Task Cliente_do_asaas_cria_o_checkout_recorrente_consulta_e_cancela_a_assinatura()
    {
        var (api, asaas) = Nova();
        using var escopo = api.Services.CreateScope();
        var gateway = escopo.ServiceProvider.GetRequiredService<IGatewayAsaas>();

        var checkout = await gateway.CriarCheckoutAsync(new NovoCheckoutNoAsaas("cus_1", "dev.kit Pro mensal", "Plano Pro", 99.90m, "MONTHLY", new DateOnly(2026, 12, 23), "codigo", 60,
            "https://site.test/ok", "https://site.test/volta", "https://site.test/expirou"), default);
        Assert.Equal($"https://sandbox.asaas.com/checkoutSession/show?id={checkout.Id}", checkout.Link);
        Assert.Equal("""{"cycle":"MONTHLY","nextDueDate":"2026-12-23"}""", asaas.Pedidos.Single().Json!["subscription"]!.ToJsonString());

        asaas.Contratar("sub_1", "cus_1", 99.90m, "codigo", checkout.Id);
        Assert.Equal(new AssinaturaNoAsaas("sub_1", "cus_1", "ACTIVE", false, "codigo", checkout.Id, new DateOnly(2027, 1, 23)), await gateway.AssinaturaAsync("sub_1", default));

        Assert.True(await gateway.RemoverAssinaturaAsync("sub_1", default));
        Assert.False(await gateway.RemoverAssinaturaAsync("sub_1", default)); // já não existe: repetir é inofensivo
        Assert.Null(await gateway.AssinaturaAsync("sub_1", default));
        Assert.Equal(["POST checkouts", "GET subscriptions/sub_1", "DELETE subscriptions/sub_1", "DELETE subscriptions/sub_1", "GET subscriptions/sub_1"],
            asaas.Pedidos.Select(p => $"{p.Metodo} {p.Rota}"));
        Assert.All(asaas.Pedidos, p => Assert.Equal((Chave, "dev.kit.page/1.0"), (p.Token, p.UserAgent)));

        asaas.Falha = HttpStatusCode.BadGateway;
        await Assert.ThrowsAsync<ErroDoAsaas>(() => gateway.RemoverAssinaturaAsync("sub_1", default));
        await Assert.ThrowsAsync<ErroDoAsaas>(() => gateway.AssinaturaAsync("sub_1", default));
    }

    // ---- O cartão (critério 2) ----

    [Fact]
    public async Task Cartao_a_segunda_cobranca_paga_estende_uma_vez_so_mesmo_com_confirmed_e_received()
    {
        var (api, admin, relogio) = await LojaAsync();
        await AssinarNoCartaoAsync(api);
        var rui = await EntrarPeloLinkAsync(api);
        var primeiro = Fim(api);
        Assert.Equal(relogio.Hoje.AddMonths(1), primeiro.Date);
        await AvisarAsync(api, DoCartao("evt_r1", EventosDoAsaas.PagamentoRecebido, "pay_sub_1_1", "sub_1"));
        Assert.Equal(primeiro, Fim(api));

        // O Asaas cria a cobrança seguinte antes: nada muda até ela ser paga.
        await AvisarAsync(api, DoCartao("evt_c2", "PAYMENT_CREATED", "pay_2", "sub_1"));
        Assert.Equal((primeiro, 1), (Fim(api), NoBanco(api, db => db.ComprasDePagamento.Count())));

        IrPara(relogio, primeiro.Date.AddHours(12));
        await AvisarAsync(api, DoCartao("evt_p2", EventosDoAsaas.PagamentoConfirmado, "pay_2", "sub_1"));
        var segundo = Fim(api);
        Assert.Equal(primeiro.AddMonths(1).Date, segundo.Date);
        await AvisarAsync(api, DoCartao("evt_p2", EventosDoAsaas.PagamentoConfirmado, "pay_2", "sub_1")); // o reenvio
        await AvisarAsync(api, DoCartao("evt_r2", EventosDoAsaas.PagamentoRecebido, "pay_2", "sub_1"));

        Assert.Equal(segundo, Fim(api));
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
        var assinatura = (await AssinaturaDaContaAsync(rui))!;
        Assert.Equal((SituacoesDaAssinaturaV1.Ativa, FormasDePagamentoV1.Cartao, "2220", 100m, segundo.Date, (DateOnly?)DateOnly.FromDateTime(segundo)),
            (assinatura.Situacao, assinatura.Forma, assinatura.FinalDoCartao, assinatura.Valor, assinatura.AcessoAte!.Value.UtcDateTime.Date, assinatura.ProximaCobranca));
        Assert.Equal(2, NoBanco(api, db => db.ComprasDePagamento.Count(c => c.Situacao == SituacoesDaCompraV1.Paga && c.AssinaturaExterna == "sub_1")));
        Assert.Equal(0, await RotinaAsync(api)); // o cartão não recebe os avisos do Pix
        Assert.DoesNotContain("token-do-cartao", NoBanco(api, db => System.Text.Json.JsonSerializer.Serialize(new { Compras = db.ComprasDePagamento.ToList(), Eventos = db.EventosDePagamento.ToList() })));
    }

    /// <summary>
    /// O elo entre a assinatura do Asaas e a compra não está documentado: qualquer um dos caminhos basta, e a ordem dos eventos não
    /// importa. Sem elo nenhum, o pagamento de outro sistema não ativa ninguém.
    /// </summary>
    [Theory]
    [InlineData("referencia-na-cobranca", false)]
    [InlineData("referencia-na-cobranca", true)]
    [InlineData("sessao-na-cobranca", true)]
    [InlineData("referencia-na-assinatura", false)]
    [InlineData("sessao-na-assinatura", false)]
    [InlineData("so-na-consulta", false)]
    [InlineData("so-na-consulta", true)]
    [InlineData("cliente-e-valor", false)]
    [InlineData("cliente-e-valor", true)]
    public async Task Cartao_liga_a_assinatura_a_compra_por_qualquer_caminho_e_em_qualquer_ordem(string elo, bool pagamentoAntes)
    {
        var (api, _, _) = await LojaAsync();
        var compra = (await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao, periodicidade: PlanosV1.Mensal))).Compra!;
        var sessao = NoBanco(api, db => db.ComprasDePagamento.Single().CheckoutExterno);
        if (elo == "so-na-consulta")
            _asaas.Contratar("sub_1", "cus_000001", 100m, checkout: sessao);
        var criada = DaAssinatura("evt_s", EventosDoAsaas.AssinaturaCriada, "sub_1", elo == "referencia-na-assinatura" ? compra : null, elo == "sessao-na-assinatura" ? sessao : null);
        var paga = DoCartao("evt_p", EventosDoAsaas.PagamentoConfirmado, "pay_1", "sub_1", elo == "referencia-na-cobranca" ? compra : null, elo == "sessao-na-cobranca" ? sessao : null);

        foreach (var evento in pagamentoAntes ? new[] { paga, criada } : [criada, paga])
            await AvisarAsync(api, evento);

        Assert.Equal(SituacoesDaCompraV1.Paga, (await CompraAsync(api, compra)).Situacao);
        var forma = Assert.Single(NoBanco(api, db => db.FormasDaAssinatura.AsNoTracking().Include(f => f.Assinatura).ToList()));
        Assert.Equal(("sub_1", FormasDePagamentoV1.Cartao, SituacoesDaAssinaturaV1.Ativa), (forma.AssinaturaExterna, forma.Forma, forma.Assinatura!.Situacao));
        Assert.Equal(1, NoBanco(api, db => db.ComprasDePagamento.Count()));

        await AvisarAsync(api, DoCartao("evt_x", EventosDoAsaas.PagamentoConfirmado, "pay_x", "sub_de_outro_sistema", valor: 5m, cliente: "cus_outro"));
        Assert.Equal(1, NoBanco(api, db => db.ComprasDePagamento.Count()));
    }

    /// <summary>O Asaas fora do ar, ou recusando a chave, não pode perder o pagamento: o evento volta com erro, e o reenvio o processa.</summary>
    [Theory]
    [InlineData(HttpStatusCode.ServiceUnavailable)]
    [InlineData(HttpStatusCode.Unauthorized)]
    [InlineData(HttpStatusCode.Forbidden)]
    [InlineData(HttpStatusCode.RequestTimeout)]
    public async Task Cartao_com_a_consulta_do_asaas_falhando_nao_perde_o_pagamento(HttpStatusCode falha)
    {
        var (api, _, _) = await LojaAsync();
        var compra = (await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao, periodicidade: PlanosV1.Mensal))).Compra!;
        _asaas.Contratar("sub_1", "cus_da_pagina", 100m, compra);
        var paga = DoCartao("evt_p", EventosDoAsaas.PagamentoConfirmado, "pay_1", "sub_1", cliente: "cus_da_pagina");
        _asaas.FalhaEm = p => p.Rota.StartsWith("subscriptions/", StringComparison.Ordinal) ? falha : null;

        try
        {
            Assert.False((await WebhookAsync(api, paga)).IsSuccessStatusCode);
        }
        catch (ErroDoAsaas)
        {
            // O servidor de teste deixa a exceção passar; na API ela é um 500.
        }

        Assert.Equal((0, SituacoesDaCompraV1.Pendente), (NoBanco(api, db => db.EventosDePagamento.Count()), (await CompraAsync(api, compra)).Situacao));
        _asaas.FalhaEm = null;
        await AvisarAsync(api, paga);
        Assert.Equal(SituacoesDaCompraV1.Paga, (await CompraAsync(api, compra)).Situacao);
    }

    /// <summary>
    /// Duas páginas do cartão abertas, do mesmo valor: a cobrança só criada, sem elo no evento, é ligada pelo que o Asaas responde, e
    /// não à compra mais nova do cliente.
    /// </summary>
    [Fact]
    public async Task Cartao_com_duas_paginas_abertas_paga_a_compra_certa()
    {
        var (api, _, _) = await LojaAsync();
        var paga = (await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao, periodicidade: PlanosV1.Mensal))).Compra!;
        var outra = (await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao, periodicidade: PlanosV1.Mensal))).Compra!;
        _asaas.Contratar("sub_1", "cus_000001", 100m, paga);

        await AvisarAsync(api, DoCartao("evt_c", "PAYMENT_CREATED", "pay_1", "sub_1"));
        await AvisarAsync(api, DoCartao("evt_p", EventosDoAsaas.PagamentoConfirmado, "pay_1", "sub_1"));

        Assert.Equal((SituacoesDaCompraV1.Paga, SituacoesDaCompraV1.Pendente), ((await CompraAsync(api, paga)).Situacao, (await CompraAsync(api, outra)).Situacao));
    }

    [Fact]
    public async Task Cartao_recusado_na_renovacao_manda_um_email_e_o_pagamento_da_fatura_renova()
    {
        var (api, admin, relogio) = await LojaAsync();
        await AssinarNoCartaoAsync(api);
        var rui = await EntrarPeloLinkAsync(api);
        var fim = Fim(api);
        var antes = api.Emails.Mensagens.Count;

        // A cobrança que o Asaas cria antes do vencimento não é um atraso: a conta não mostra a fatura dela.
        await AvisarAsync(api, DoCartao("evt_0", "PAYMENT_CREATED", "pay_2", "sub_1"));
        Assert.Null((await AssinaturaDaContaAsync(rui))!.UrlDaFatura);

        IrPara(relogio, fim.AddHours(20)); // dentro da tolerância
        await AvisarAsync(api, DoCartao("evt_a", EventosDoAsaas.CartaoRecusado, "pay_2", "sub_1"));
        Assert.Equal((SituacoesDaAssinaturaV1.Ativa, "https://sandbox.asaas.com/i/pay_2"),
            await AssinaturaDaContaAsync(rui) is { } emAtraso ? (emAtraso.Situacao, emAtraso.UrlDaFatura) : default);
        await AvisarAsync(api, DoCartao("evt_b", EventosDoAsaas.PagamentoVencido, "pay_2", "sub_1"));

        var carta = Assert.Single(api.Emails.Mensagens.Skip(antes));
        Assert.Contains("https://sandbox.asaas.com/i/pay_2", carta.Texto);
        Assert.Contains($"{ApiDeTeste.UrlDoSite}/conta", carta.Texto);
        Assert.Contains(fim.AddDays(3).ToString("dd'/'MM'/'yyyy", System.Globalization.CultureInfo.InvariantCulture), carta.Texto);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);

        await AvisarAsync(api, DoCartao("evt_c", EventosDoAsaas.PagamentoConfirmado, "pay_2", "sub_1"));
        Assert.Equal(fim.AddMonths(1).Date, Fim(api).Date); // na tolerância, conta do fim do período
        var emDia = (await AssinaturaDaContaAsync(rui))!;
        Assert.Equal((SituacoesDaAssinaturaV1.Ativa, (string?)null), (emDia.Situacao, emDia.UrlDaFatura));

        // Recusado ANTES de o período acabar: a fatura já aparece. Cancelada a assinatura, não há o que pagar.
        IrPara(relogio, Fim(api).AddHours(-10));
        await AvisarAsync(api, DoCartao("evt_d", EventosDoAsaas.CartaoRecusado, "pay_3", "sub_1"));
        Assert.Equal("https://sandbox.asaas.com/i/pay_3", (await AssinaturaDaContaAsync(rui))!.UrlDaFatura);
        Assert.Equal(HttpStatusCode.OK, (await CancelarAsync(rui)).StatusCode);
        Assert.Null((await AssinaturaDaContaAsync(rui))!.UrlDaFatura);
    }

    [Fact]
    public async Task Pagina_do_cartao_expirada_encerra_so_a_compra_pendente()
    {
        var (api, _, _) = await LojaAsync();
        var expira = (await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao))).Compra!;
        var paga = await AssinarNoCartaoAsync(api, email: Lia);
        string Sessao(string compra) => NoBanco(api, db => db.ComprasDePagamento.Single(c => c.Codigo == compra).CheckoutExterno);

        await AvisarAsync(api, DoCheckout("evt_e1", EventosDoAsaas.CheckoutExpirado, Sessao(expira)));
        await AvisarAsync(api, DoCheckout("evt_e2", EventosDoAsaas.CheckoutExpirado, Sessao(paga)));

        Assert.Equal((SituacoesDaCompraV1.Vencida, SituacoesDaCompraV1.Paga), ((await CompraAsync(api, expira)).Situacao, (await CompraAsync(api, paga)).Situacao));
    }

    // ---- O Pix e o link (critérios 3, 4 e 5) ----

    [Fact]
    public async Task Pix_manda_os_tres_avisos_uma_vez_cada_vence_no_fim_da_tolerancia_e_pagar_depois_reativa()
    {
        var (api, admin, relogio, rui, fim, _) = await ComAvisoAsync();
        var hoje = DateOnly.FromDateTime(fim);
        Assert.Equal(0, await RotinaAsync(api));
        var depoisDoPrimeiro = (await AssinaturaDaContaAsync(rui))!;
        Assert.NotNull(depoisDoPrimeiro.CobrancaEnviadaEm);
        Assert.Equal((hoje, hoje), (depoisDoPrimeiro.ProximoAvisoEm, depoisDoPrimeiro.ProximaCobranca));

        IrPara(relogio, fim.Date.AddHours(15));
        Assert.Equal((1, 0), (await RotinaAsync(api), await RotinaAsync(api)));
        IrPara(relogio, fim.Date.AddDays(3).AddHours(15));
        await ValeAsync(rui, admin, api, PlanosV1.Pro); // a tolerância
        Assert.Equal((1, 0), (await RotinaAsync(api), await RotinaAsync(api)));

        var avisos = api.Emails.Mensagens.Where(m => m.Texto.Contains("/renovar?token=", StringComparison.Ordinal)).ToArray();
        Assert.Equal(3, avisos.Length);
        Assert.StartsWith("Renove o seu plano Pro", avisos[0].Assunto);
        Assert.Contains("vence em", avisos[1].Assunto);
        Assert.StartsWith("Último aviso", avisos[2].Assunto);
        Assert.All(avisos, a => Assert.Contains("R$ 100,00 por mês", a.Texto));

        IrPara(relogio, fim.AddDays(4));
        Assert.Equal(0, await RotinaAsync(api));
        Assert.Equal(SituacoesDaAssinaturaV1.Vencida, NoBanco(api, db => db.Assinaturas.Single().Situacao));
        await ValeAsync(rui, admin, api, PlanosV1.Basico);
        var vencida = (await AssinaturaDaContaAsync(rui))!;
        Assert.Equal((SituacoesDaAssinaturaV1.Vencida, (DateOnly?)null), (vencida.Situacao, vencida.ProximaCobranca));

        // O link do último aviso ainda paga; sem acesso, o período conta do pagamento.
        var aberta = await AbertaAsync(api, TokenDaRenovacao(api));
        Assert.Equal(DateOnly.FromDateTime(relogio.Hoje.AddMonths(1)), aberta.NovoAcessoAte);
        await PagarAsync(api, aberta.Compra!, "evt_depois");
        Assert.Equal(relogio.Hoje.AddMonths(1), Fim(api).Date);
        Assert.Equal(SituacoesDaAssinaturaV1.Ativa, (await AssinaturaDaContaAsync(rui))!.Situacao);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
    }

    [Fact]
    public async Task Pix_pago_antes_do_vencimento_soma_do_fim_do_periodo_e_os_avisos_seguintes_nao_saem()
    {
        var (api, _, relogio, rui, fim, token) = await ComAvisoAsync();
        var aberta = await AbertaAsync(api, token);
        Assert.Equal((DateOnly.FromDateTime(fim), (DateOnly?)DateOnly.FromDateTime(fim.AddMonths(1)), (DateOnly?)DateOnly.FromDateTime(fim)),
            (aberta.AcessoAte, aberta.NovoAcessoAte, aberta.Vencimento));

        await PagarAsync(api, aberta.Compra!, "evt_renovou");

        Assert.Equal(fim.AddMonths(1).Date, Fim(api).Date); // nenhum dia perdido
        foreach (var dia in new[] { fim.Date, fim.Date.AddDays(3) })
        {
            IrPara(relogio, dia.AddHours(15));
            Assert.Equal(0, await RotinaAsync(api));
        }

        // O link já usado diz que está pago, sem gerar outra cobrança; o período novo tem o aviso dele.
        var criadas = Pedidos("POST", "payments");
        var paga = await AbertaAsync(api, token);
        Assert.Equal((SituacoesDaRenovacaoV1.Paga, (string?)null, (PixDaCompraV1?)null), (paga.Situacao, paga.Compra, paga.Pix));
        Assert.Equal(criadas, Pedidos("POST", "payments"));
        IrPara(relogio, Fim(api).Date.AddDays(-5).AddHours(15));
        Assert.Equal(1, await RotinaAsync(api));
        Assert.Equal(SituacoesDaAssinaturaV1.Ativa, (await AssinaturaDaContaAsync(rui))!.Situacao);
    }

    [Fact]
    public async Task Link_aberto_varias_vezes_mostra_a_mesma_cobranca_com_o_valor_contratado_e_sem_dado_pessoal()
    {
        var (api, admin, _, rui, _, token) = await ComAvisoAsync();
        (await admin.PutAsJsonAsync("/api/planos/precos", new AlteracaoDePrecosV1([new PrecoNovoV1(PlanosV1.Pro, PlanosV1.Mensal, 500m)]))).EnsureSuccessStatusCode();
        var antes = Pedidos("POST", "payments");

        // Ao mesmo tempo, de novo e pelo "Renovar agora" da conta.
        var simultaneas = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => AbertaAsync(api, token)));
        var resposta = await AbrirAsync(api, token);
        var texto = await resposta.Content.ReadAsStringAsync();
        var pelaConta = (await (await rui.PostAsync("/api/conta/assinatura/renovar", null)).Content.ReadFromJsonAsync<RenovacaoDoPlanoV1>())!;

        var compra = Assert.Single(simultaneas.Append(pelaConta).Select(r => r.Compra).Distinct())!;
        Assert.Equal(antes + 1, Pedidos("POST", "payments"));
        var cobranca = _asaas.Pedidos.Last(p => p is { Metodo: "POST", Rota: "payments" }).Json!;
        Assert.Equal(("cus_000001", 100m, compra), (cobranca["customer"]!.GetValue<string>(), cobranca["value"]!.GetValue<decimal>(), cobranca["externalReference"]!.GetValue<string>()));
        Assert.Equal(1, Pedidos("POST", "customers")); // o cliente já gravado, sem pedir os dados de novo
        Assert.All(simultaneas, r => Assert.Equal((AsaasDeMentira.CopiaECola, 100m, PlanosV1.Pro), (r.Pix!.CopiaECola, r.Valor, r.Plano)));

        // Nem a página do link nem o acompanhamento da compra dizem de quem é a conta.
        var acompanhamento = await api.CreateClient().GetStringAsync($"/api/pagamentos/compras/{compra}");
        foreach (var dado in new[] { "Rui", Rui, CpfLimpo, "11987654321", "sandbox.asaas.com/i/", "cus_" })
        {
            Assert.DoesNotContain(dado, texto, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain(dado, acompanhamento, StringComparison.OrdinalIgnoreCase);
        }

        // No banco só há o hash do token.
        var links = NoBanco(api, db => System.Text.Json.JsonSerializer.Serialize(db.LinksDeRenovacao.AsNoTracking().ToList()));
        Assert.DoesNotContain(token, links);
        Assert.Contains(ChaveDeMaquina.Hash(token), links);
    }

    [Fact]
    public async Task Link_vencido_adulterado_ou_de_assinatura_cancelada_e_recusado_sem_cobrar()
    {
        var (api, _, relogio, rui, _, token) = await ComAvisoAsync(new() { ["Renovacao:DiasDoLink"] = "2" });
        var antes = Pedidos("POST", "payments");

        foreach (var torto in new[] { token + "x", token[..^1] + (token[^1] == 'A' ? 'B' : 'A'), "", null, new string('a', 500) })
            await RecusadaAsync(await AbrirAsync(api, torto), HttpStatusCode.NotFound, CodigosDaAssinaturaV1.LinkInvalido);

        var agora = relogio.Adiantado;
        relogio.Adiantado = agora + TimeSpan.FromDays(2.1);
        await RecusadaAsync(await AbrirAsync(api, token), HttpStatusCode.Gone, CodigosDaAssinaturaV1.LinkVencido);

        relogio.Adiantado = agora;
        (await CancelarAsync(rui)).EnsureSuccessStatusCode();
        await RecusadaAsync(await AbrirAsync(api, token), HttpStatusCode.Gone, CodigosDaAssinaturaV1.LinkCancelado);
        Assert.Equal(antes, Pedidos("POST", "payments"));

        // Assinar de novo não ressuscita o link antigo.
        await ComprarAsync(api, PlanosV1.Pro);
        await RecusadaAsync(await AbrirAsync(api, token), HttpStatusCode.Gone, CodigosDaAssinaturaV1.LinkCancelado);
    }

    [Fact]
    public async Task Cobranca_vencida_e_trocada_por_outra_e_a_anterior_e_removida()
    {
        var (api, _, relogio, _, fim, token) = await ComAvisoAsync();
        var primeira = await AbertaAsync(api, token);
        var antiga = NoBanco(api, db => db.ComprasDePagamento.Single(c => c.Codigo == primeira.Compra).CobrancaExterna);

        IrPara(relogio, fim.Date.AddDays(1).AddHours(15));
        await AvisarAsync(api, Evento("evt_venceu", EventosDoAsaas.PagamentoVencido, antiga, primeira.Compra, "OVERDUE"));
        var segunda = await AbertaAsync(api, token);
        await RotinaAsync(api);

        Assert.NotEqual(primeira.Compra, segunda.Compra);
        Assert.True(segunda.Vencimento >= DateOnly.FromDateTime(relogio.Hoje));
        Assert.Contains(_asaas.Pedidos, p => p.Metodo == "DELETE" && p.Rota == $"payments/{antiga}");
        Assert.Equal(SituacoesDaCompraV1.Cancelada, (await CompraAsync(api, primeira.Compra!)).Situacao);
        Assert.Equal(segunda.Compra, (await AbertaAsync(api, token)).Compra);
    }

    /// <summary>O Asaas que falha ao gerar o Pix não deixa cobrança em dobro: a tentativa seguinte reencontra a que ficou lá.</summary>
    [Fact]
    public async Task Falha_do_asaas_ao_cobrar_e_502_e_a_cobranca_que_ficou_la_e_reaproveitada()
    {
        var (api, _, _, _, _, token) = await ComAvisoAsync();
        _asaas.FalhaEm = p => p is { Metodo: "POST", Rota: "payments" } ? HttpStatusCode.InternalServerError : null;
        await RecusadaAsync(await AbrirAsync(api, token), HttpStatusCode.BadGateway, CodigosDePagamentoV1.GatewayIndisponivel);

        // A cobrança tinha sido criada, mas a resposta não chegou.
        _asaas.FalhaEm = null;
        var codigo = NoBanco(api, db => db.ComprasDePagamento.Single(c => c.AssinaturaId != null).Codigo);
        _asaas.Cobrancas["pay_orfa"] = new JsonObject { ["object"] = "payment", ["id"] = "pay_orfa", ["status"] = "PENDING", ["dueDate"] = "2099-01-01", ["externalReference"] = codigo };
        var criadas = Pedidos("POST", "payments");

        var aberta = await AbertaAsync(api, token);

        Assert.Equal((codigo, criadas), (aberta.Compra, Pedidos("POST", "payments")));
        Assert.Equal("pay_orfa", NoBanco(api, db => db.ComprasDePagamento.Single(c => c.Codigo == codigo).CobrancaExterna));
    }

    // ---- O cancelamento (critérios 6, 7 e 8) ----

    [Fact]
    public async Task Cancelar_o_pix_mantem_o_acesso_ate_a_data_final_e_nao_gera_cobranca_nem_aviso()
    {
        var (api, admin, relogio, rui, fim, token) = await ComAvisoAsync();
        var aberta = await AbertaAsync(api, token);
        var cobranca = NoBanco(api, db => db.ComprasDePagamento.Single(c => c.Codigo == aberta.Compra).CobrancaExterna);
        var emails = api.Emails.Mensagens.Count;

        var resposta = await CancelarAsync(rui, "  ficou caro  ");
        var cancelada = (await resposta.Content.ReadFromJsonAsync<AssinaturaDaContaV1>())!;
        var repetida = (await (await CancelarAsync(rui, "outro motivo")).Content.ReadFromJsonAsync<AssinaturaDaContaV1>())!;

        Assert.Equal((SituacoesDaAssinaturaV1.Cancelada, fim.Date, (DateOnly?)null, (DateOnly?)null),
            (cancelada.Situacao, cancelada.AcessoAte!.Value.UtcDateTime.Date, cancelada.ProximaCobranca, cancelada.ProximoAvisoEm));
        Assert.Equal(cancelada, repetida); // inofensivo: a mesma data, sem outro e-mail
        var gravada = NoBanco(api, db => db.Assinaturas.AsNoTracking().Single());
        Assert.Equal((Rui, "ficou caro"), (gravada.CanceladaPor, gravada.MotivoDoCancelamento));
        Assert.NotNull(gravada.CanceladaEmUtc);
        var carta = Assert.Single(api.Emails.Mensagens.Skip(emails));
        Assert.Contains($"até {fim:dd'/'MM'/'yyyy}", carta.Texto);
        Assert.Contains(_asaas.Pedidos, p => p.Metodo == "DELETE" && p.Rota == $"payments/{cobranca}");
        Assert.Equal(SituacoesDaCompraV1.Cancelada, (await CompraAsync(api, aberta.Compra!)).Situacao);

        var criadas = Pedidos("POST", "payments");
        await RecusadaAsync(await rui.PostAsync("/api/conta/assinatura/renovar", null), HttpStatusCode.Conflict, CodigosDaAssinaturaV1.Cancelada);
        IrPara(relogio, fim.AddMinutes(-10));
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
        Assert.Equal(HttpStatusCode.OK, (await RenovarAsync(rui)).Status);
        Assert.Equal(0, await RotinaAsync(api));

        // Sem a tolerância: não há atraso a esperar de quem cancelou.
        IrPara(relogio, fim.AddMinutes(10));
        await ValeAsync(rui, admin, api, PlanosV1.Basico);
        Assert.Equal(HttpStatusCode.PaymentRequired, (await RenovarAsync(rui)).Status);
        Assert.Equal(0, await RotinaAsync(api));
        Assert.Equal((criadas, emails + 1), (Pedidos("POST", "payments"), api.Emails.Mensagens.Count));

        // Voltar a assinar reativa a mesma assinatura.
        await ComprarAsync(api, PlanosV1.Pro);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
        var voltou = (await AssinaturaDaContaAsync(rui))!;
        Assert.Equal((SituacoesDaAssinaturaV1.Ativa, (DateTimeOffset?)null), (voltou.Situacao, voltou.CanceladaEm));
        Assert.Equal((1, string.Empty), (NoBanco(api, db => db.Assinaturas.Count()), NoBanco(api, db => db.Assinaturas.Single().MotivoDoCancelamento)));
    }

    /// <summary>O admin (item 8): a em dia não aparece; a em atraso aparece na tolerância e depois dela, antes das canceladas.</summary>
    [Fact]
    public async Task Admin_ve_a_assinatura_em_atraso_e_a_cancelada_e_nao_a_que_esta_em_dia()
    {
        var (api, admin, relogio) = await LojaAsync();
        await ComprarAsync(api, PlanosV1.Pro);
        var fim = Fim(api);
        await AssinarNoCartaoAsync(api, "sub_lia", Lia);
        Assert.Empty(await PendentesAsync());

        (await CancelarAsync(await EntrarPeloLinkAsync(api, Lia))).EnsureSuccessStatusCode();
        var cancelada = Assert.Single(await PendentesAsync());
        Assert.Equal((Lia, SituacoesDaAssinaturaV1.Cancelada, FormasDePagamentoV1.Cartao, Lia), (cancelada.Email, cancelada.Situacao, cancelada.Forma, cancelada.CanceladaPor));
        Assert.NotNull(cancelada.CanceladaEm);
        // Só estes campos: o documento de quem comprou e o cartão não saem nesta leitura.
        var corpo = await admin.GetStringAsync("/api/admin/pagamentos/assinaturas");
        Assert.Equal(["acessoAte", "canceladaEm", "canceladaPor", "email", "forma", "nome", "periodicidade", "plano", "situacao", "usuarioId", "valor"],
            JsonNode.Parse(corpo)!.AsArray().Single()!.AsObject().Select(p => p.Key).Order(StringComparer.Ordinal));
        Assert.DoesNotContain(CpfLimpo, corpo);

        // Vencida e ainda na tolerância: em atraso, antes da cancelada.
        IrPara(relogio, fim.AddMinutes(10));
        var lista = await PendentesAsync();
        Assert.Equal([Rui, Lia], lista.Select(a => a.Email));
        Assert.Equal((SituacoesDaAssinaturaV1.Ativa, PlanosV1.Pro, 100m, FormasDePagamentoV1.Pix, fim.Date, (DateTimeOffset?)null, (string?)null),
            (lista[0].Situacao, lista[0].Plano, lista[0].Valor, lista[0].Forma, lista[0].AcessoAte!.Value.UtcDateTime.Date, lista[0].CanceladaEm, lista[0].CanceladaPor));

        // Passada a tolerância, antes de a rotina gravar.
        IrPara(relogio, fim.AddDays(4));
        Assert.Equal([SituacoesDaAssinaturaV1.Vencida, SituacoesDaAssinaturaV1.Cancelada], (await PendentesAsync()).Select(a => a.Situacao));

        async Task<AssinaturaDoAdminV1[]> PendentesAsync() => (await admin.GetFromJsonAsync<AssinaturaDoAdminV1[]>("/api/admin/pagamentos/assinaturas"))!;
    }

    [Fact]
    public async Task Falha_do_asaas_ao_cancelar_o_cartao_nao_grava_nada_e_a_segunda_tentativa_cancela()
    {
        var (api, admin, relogio) = await LojaAsync();
        await AssinarNoCartaoAsync(api);
        var rui = await EntrarPeloLinkAsync(api);
        var emails = api.Emails.Mensagens.Count;
        _asaas.FalhaEm = p => p.Metodo == "DELETE" ? HttpStatusCode.InternalServerError : null;

        var falhou = await CancelarAsync(rui);
        Assert.Contains("NÃO foi cancelada", (await falhou.Content.ReadFromJsonAsync<JsonObject>())!["detail"]!.GetValue<string>());
        await RecusadaAsync(await CancelarAsync(rui), HttpStatusCode.BadGateway, CodigosDePagamentoV1.GatewayIndisponivel);
        Assert.Equal((SituacoesDaAssinaturaV1.Ativa, (DateTimeOffset?)null), ((await AssinaturaDaContaAsync(rui))!.Situacao, (await AssinaturaDaContaAsync(rui))!.CanceladaEm));
        Assert.True((await rui.GetFromJsonAsync<ContaV1>("/api/conta"))!.AssinaturaAtiva);
        Assert.Equal(emails, api.Emails.Mensagens.Count);

        _asaas.FalhaEm = null;
        (await CancelarAsync(rui)).EnsureSuccessStatusCode();
        Assert.Empty(_asaas.Assinaturas);
        Assert.Equal(SituacoesDaAssinaturaV1.Cancelada, (await AssinaturaDaContaAsync(rui))!.Situacao);
        // O aviso do Asaas sobre a remoção que nós pedimos não muda quem cancelou nem manda outro e-mail.
        await AvisarAsync(api, DaAssinatura("evt_del", EventosDoAsaas.AssinaturaRemovida, "sub_1"));
        Assert.Equal((Rui, emails + 1), (NoBanco(api, db => db.Assinaturas.Single().CanceladaPor), api.Emails.Mensagens.Count));

        IrPara(relogio, Fim(api).AddMinutes(-10));
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
        IrPara(relogio, Fim(api).AddMinutes(10));
        await ValeAsync(rui, admin, api, PlanosV1.Basico);
    }

    [Fact]
    public async Task Cada_usuario_so_cancela_e_renova_a_propria_e_quem_nao_tem_assinatura_recebe_recusa_clara()
    {
        var (api, admin, _) = await LojaAsync();
        await ComprarAsync(api, PlanosV1.Pro);
        var rui = await EntrarPeloLinkAsync(api);
        var lia = await ContaDeTesteAsync(api, Lia);
        var antes = Pedidos("POST", "payments");

        // A Lia não tem assinatura, e mandar o id ou o e-mail do Rui não muda isso: a rota só olha o token.
        foreach (var rota in new[] { "/api/conta/assinatura/cancelar", "/api/conta/assinatura/renovar" })
        {
            await RecusadaAsync(await lia.PostAsJsonAsync($"{rota}?usuarioId={NoBancoRui(api).Id}", new { usuarioId = NoBancoRui(api).Id, email = Rui, assinaturaId = 1 }),
                HttpStatusCode.NotFound, CodigosDaAssinaturaV1.SemAssinatura);
            Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().PostAsJsonAsync(rota, new { })).StatusCode);
        }
        Assert.Null(await AssinaturaDaContaAsync(lia));
        Assert.Equal(antes, Pedidos("POST", "payments"));

        // As duas com assinatura: a Lia cancela a dela, e a do Rui segue.
        await ComprarAsync(api, PlanosV1.Pro, email: Lia);
        (await CancelarAsync(lia)).EnsureSuccessStatusCode();
        Assert.Equal((SituacoesDaAssinaturaV1.Cancelada, SituacoesDaAssinaturaV1.Ativa), ((await AssinaturaDaContaAsync(lia))!.Situacao, (await AssinaturaDaContaAsync(rui))!.Situacao));
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
    }

    [Fact]
    public async Task Assinatura_removida_no_painel_do_asaas_marca_o_cancelamento_aqui()
    {
        var (api, admin, _) = await LojaAsync();
        await AssinarNoCartaoAsync(api);
        var rui = await EntrarPeloLinkAsync(api);
        var emails = api.Emails.Mensagens.Count;

        await AvisarAsync(api, DaAssinatura("evt_i", EventosDoAsaas.AssinaturaInativada, "sub_1"));
        await AvisarAsync(api, DaAssinatura("evt_d", EventosDoAsaas.AssinaturaRemovida, "sub_1"));

        Assert.Equal(SituacoesDaAssinaturaV1.Cancelada, (await AssinaturaDaContaAsync(rui))!.Situacao);
        Assert.Equal(RegrasDaAssinatura.CanceladaNoAsaas, NoBanco(api, db => db.Assinaturas.Single().CanceladaPor));
        Assert.Equal(emails + 1, api.Emails.Mensagens.Count);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
    }

    // ---- O estorno, a troca de assinatura e as compras de antes ----

    [Fact]
    public async Task Estorno_encerra_o_acesso_cancela_a_assinatura_e_a_remove_no_asaas()
    {
        var (api, admin, _) = await LojaAsync();
        await AssinarNoCartaoAsync(api);
        var rui = await EntrarPeloLinkAsync(api);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);

        await AvisarAsync(api, DoCartao("evt_est", EventosDoAsaas.PagamentoEstornado, "pay_sub_1_1", "sub_1"));

        await ValeAsync(rui, admin, api, PlanosV1.Basico);
        Assert.Equal(HttpStatusCode.PaymentRequired, (await RenovarAsync(rui)).Status);
        Assert.Equal((SituacoesDaAssinaturaV1.Cancelada, RegrasDaAssinatura.CanceladaPeloEstorno), ((await AssinaturaDaContaAsync(rui))!.Situacao, NoBanco(api, db => db.Assinaturas.Single().CanceladaPor)));
        await RotinaAsync(api);
        Assert.Empty(_asaas.Assinaturas); // senão o Asaas cobraria o próximo mês
    }

    /// <summary>
    /// Quem assinou de novo e pede a devolução da primeira compra perde só o período dela: a assinatura nova segue, no Asaas e nos
    /// avisos. O estorno da compra vigente continua cancelando.
    /// </summary>
    [Theory]
    [InlineData(FormasDePagamentoV1.Pix)]
    [InlineData(FormasDePagamentoV1.Cartao)]
    public async Task Estorno_da_compra_substituida_so_ajusta_o_periodo_e_o_da_vigente_cancela(string nova)
    {
        var (api, admin, _) = await LojaAsync();
        await AssinarNoCartaoAsync(api);
        var rui = await EntrarPeloLinkAsync(api);
        var umMes = Fim(api);
        var pix = nova == FormasDePagamentoV1.Pix;
        var compra = pix ? await ComprarAsync(api, PlanosV1.Pro) : await AssinarNoCartaoAsync(api, "sub_2");
        Assert.True(Fim(api) > umMes);
        if (pix)
            (await rui.PostAsync("/api/conta/assinatura/renovar", null)).EnsureSuccessStatusCode(); // a cobrança do período que o estorno encurta

        await AvisarAsync(api, DoCartao("evt_est", EventosDoAsaas.PagamentoEstornado, "pay_sub_1_1", "sub_1"));
        await RotinaAsync(api);

        var assinatura = (await AssinaturaDaContaAsync(rui))!;
        Assert.Equal((SituacoesDaAssinaturaV1.Ativa, nova, umMes), (assinatura.Situacao, assinatura.Forma, Fim(api)));
        Assert.Equal(umMes, NoBanco(api, db => db.Assinaturas.Single().PeriodoAteUtc));
        Assert.False(NoBancoRui(api).RenovacaoEncerrada);
        Assert.Equal(pix ? [] : ["sub_2"], _asaas.Assinaturas.Keys); // a antiga já saiu pela troca; a nova continua cobrando
        Assert.Equal(0, NoBanco(api, db => db.ComprasDePagamento.Count(c => c.AssinaturaId != null && c.Situacao == SituacoesDaCompraV1.Pendente)));
        await ValeAsync(rui, admin, api, PlanosV1.Pro);

        await AvisarAsync(api, pix ? Evento("evt_est2", EventosDoAsaas.PagamentoEstornado, "pay_?", compra) : DoCartao("evt_est2", EventosDoAsaas.PagamentoEstornado, "pay_sub_2_1", "sub_2"));
        await RotinaAsync(api);

        Assert.Equal((SituacoesDaAssinaturaV1.Cancelada, RegrasDaAssinatura.CanceladaPeloEstorno), ((await AssinaturaDaContaAsync(rui))!.Situacao, NoBanco(api, db => db.Assinaturas.Single().CanceladaPor)));
        Assert.Empty(_asaas.Assinaturas);
        await ValeAsync(rui, admin, api, PlanosV1.Basico);
    }

    /// <summary>A chave recusada na hora de remover a cobrança não a deixa aberta para sempre: a rotina tenta de novo.</summary>
    [Fact]
    public async Task Cobranca_do_pix_cancelado_sai_do_asaas_mesmo_depois_de_a_chave_ser_recusada()
    {
        var (api, _, _, rui, _, token) = await ComAvisoAsync();
        await AbertaAsync(api, token);
        _asaas.FalhaEm = p => p.Metodo == "DELETE" ? HttpStatusCode.Forbidden : null;
        (await CancelarAsync(rui)).EnsureSuccessStatusCode();
        await RotinaAsync(api);
        var cobranca = NoBanco(api, db => db.ComprasDePagamento.Single(c => c.AssinaturaId != null).CobrancaExterna);
        Assert.Contains(cobranca, _asaas.Cobrancas.Keys);

        _asaas.FalhaEm = null;
        await RotinaAsync(api);

        Assert.DoesNotContain(cobranca, _asaas.Cobrancas.Keys);
    }

    /// <summary>Quem assina no cartão e depois no Pix não pode ser cobrado nos dois: a do cartão sai do Asaas, e a rotina insiste.</summary>
    [Fact]
    public async Task Assinar_de_novo_em_outra_forma_guarda_o_historico_e_remove_a_do_cartao_ate_conseguir()
    {
        var (api, _, _) = await LojaAsync();
        await AssinarNoCartaoAsync(api);
        var rui = await EntrarPeloLinkAsync(api);

        await ComprarAsync(api, PlanosV1.Pro);

        var formas = NoBanco(api, db => db.FormasDaAssinatura.AsNoTracking().OrderBy(f => f.Id).ToList());
        Assert.Equal([(FormasDePagamentoV1.Cartao, false), (FormasDePagamentoV1.Pix, true)], formas.Select(f => (f.Forma, f.FimEmUtc is null)));
        Assert.Equal(FormasDePagamentoV1.Pix, (await AssinaturaDaContaAsync(rui))!.Forma);
        _asaas.FalhaEm = p => p.Metodo == "DELETE" ? HttpStatusCode.ServiceUnavailable : null;
        await RotinaAsync(api);
        Assert.Single(_asaas.Assinaturas);
        _asaas.FalhaEm = null;
        await RotinaAsync(api);
        Assert.Empty(_asaas.Assinaturas);

        // O aviso da remoção da antiga não cancela a nova.
        await AvisarAsync(api, DaAssinatura("evt_d", EventosDoAsaas.AssinaturaRemovida, "sub_1"));
        Assert.Equal(SituacoesDaAssinaturaV1.Ativa, (await AssinaturaDaContaAsync(rui))!.Situacao);
    }

    /// <summary>A compra avulsa de antes desta versão, paga antes ou agora, vale pelo período e não vira assinatura.</summary>
    [Fact]
    public async Task Compra_avulsa_anterior_vale_pelo_periodo_sem_virar_assinatura()
    {
        var (api, admin, relogio) = await LojaAsync();
        var compra = (await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix, periodicidade: PlanosV1.Mensal))).Compra!;
        NoBanco(api, db => db.ComprasDePagamento.ExecuteUpdate(s => s.SetProperty(c => c.Recorrente, false))); // como a versão anterior a deixou
        await PagarAsync(api, compra, "evt_antiga");
        var rui = await EntrarPeloLinkAsync(api);

        await ValeAsync(rui, admin, api, PlanosV1.Pro);
        Assert.Null(await AssinaturaDaContaAsync(rui));
        await RecusadaAsync(await CancelarAsync(rui), HttpStatusCode.NotFound, CodigosDaAssinaturaV1.SemAssinatura);
        IrPara(relogio, Fim(api).Date.AddHours(15));
        Assert.Equal(0, await RotinaAsync(api));
    }

    /// <summary>Quem avisa é o site: o cliente novo nasce sem os avisos do Asaas, e o que esta API criou antes os perde na compra seguinte.</summary>
    [Fact]
    public async Task Cliente_do_asaas_e_criado_sem_os_avisos_dele()
    {
        var (api, _, _) = await LojaAsync();
        await ComprarAsync(api, PlanosV1.Pro);

        Assert.True(_asaas.Pedidos.Single(p => p is { Metodo: "POST", Rota: "customers" }).Json!["notificationDisabled"]!.GetValue<bool>());
        Assert.Equal(0, Pedidos("PUT", "customers")); // o de outro sistema da mesma conta (sem o nosso e-mail na referência) não é tocado
    }
}
