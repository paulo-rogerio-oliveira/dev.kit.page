using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Api.Tests;

/// <summary>
/// O gateway Asaas (pagamento-asaas, item 1), ponta a ponta na API com o Asaas DE MENTIRA (<see cref="AsaasDeMentira"/>, sem
/// rede): o checkout do Pix e do cartão com o preço gravado, o reaproveitamento do cliente, o acompanhamento da compra, o
/// webhook (token, idempotência, ativação da conta e as outras situações), o admin (ambiente sem a chave, chaves Pix e a
/// simulação no sandbox), a recusa sem o papel admin, o modo simulado preservado e nenhuma chave no repositório.
/// </summary>
public sealed partial class PagamentosAsaasApiTests : IDisposable
{
    private const string Chave = "$aact_hmlg_chave-de-teste-que-nao-pode-vazar";
    private const string TokenDoWebhook = "token-do-webhook-de-teste-com-mais-de-32-caracteres";
    private const string Sandbox = "https://api-sandbox.asaas.test/v3";
    private const string Producao = "https://api.asaas.test/v3";
    private const string Cpf = "529.982.247-25";
    private const string CpfLimpo = "52998224725";

    private readonly List<IDisposable> _apis = [];

    /// <summary>O Asaas da última API criada por <see cref="Nova"/>.</summary>
    private AsaasDeMentira _asaas = new();

    public void Dispose() => _apis.ForEach(a => a.Dispose());

    private (ApiDeTeste Api, AsaasDeMentira Asaas) Nova(bool comChave = true, string baseUrl = Sandbox, string? formas = null, bool comToken = true,
        TimeProvider? relogio = null, Dictionary<string, string?>? extra = null)
    {
        var asaas = _asaas = new AsaasDeMentira();
        var configuracao = new Dictionary<string, string?>
        {
            ["Pagamentos:Asaas:BaseUrl"] = baseUrl,
            ["Pagamentos:Asaas:ApiKey"] = comChave ? Chave : string.Empty,
            ["Pagamentos:Asaas:TokenDoWebhook"] = comToken ? TokenDoWebhook : string.Empty,
        };
        if (formas is not null)
            configuracao["Pagamentos:Asaas:Formas"] = formas;
        foreach (var (chave, valor) in extra ?? [])
            configuracao[chave] = valor;
        var api = new ApiDeTeste(configuracao: configuracao,
            configurarServicos: s =>
            {
                s.AddHttpClient(ClienteDoAsaas.NomeDoCliente).ConfigurePrimaryHttpMessageHandler(() => asaas);
                if (relogio is not null)
                    s.AddSingleton(relogio);
            });
        _apis.Add(api);
        return (api, asaas);
    }

    private static async Task<HttpClient> ComPrecosAsync(ApiDeTeste api)
    {
        var admin = await api.AdminAsync();
        (await admin.PutAsJsonAsync("/api/planos/precos", new AlteracaoDePrecosV1(
            [new PrecoNovoV1(PlanosV1.Pro, PlanosV1.Anual, 990m), new PrecoNovoV1(PlanosV1.Basico, PlanosV1.Mensal, 49.90m)]))).EnsureSuccessStatusCode();
        return admin;
    }

    private const string Cep = "01310-100";
    private const string CepLimpo = "01310100";
    private const string Numero = "1000";

    /// <summary>O pedido do site: no cartão, com o CEP e o número do endereço de cobrança, como a página /comprar os manda (bugs-v9).</summary>
    private static CheckoutV1 Pedido(string forma, string email = "rui@solo.com", string? documento = Cpf, string plano = PlanosV1.Pro, string periodicidade = PlanosV1.Anual)
        => forma == FormasDePagamentoV1.Cartao
            ? new(email, "Rui Solo", plano, periodicidade, documento, "(11) 98765-4321", forma, Cep: Cep, NumeroDoEndereco: Numero)
            : new(email, "Rui Solo", plano, periodicidade, documento, "(11) 98765-4321", forma);

    private static async Task<CheckoutCriadoV1> CheckoutAsync(ApiDeTeste api, CheckoutV1 pedido)
    {
        var resposta = await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", pedido);
        Assert.True(resposta.IsSuccessStatusCode, await resposta.Content.ReadAsStringAsync());
        return (await resposta.Content.ReadFromJsonAsync<CheckoutCriadoV1>())!;
    }

    private static Task<HttpResponseMessage> WebhookAsync(ApiDeTeste api, string corpo, string? token = TokenDoWebhook)
    {
        var pedido = new HttpRequestMessage(HttpMethod.Post, "/api/pagamentos/asaas/webhook") { Content = new StringContent(corpo, Encoding.UTF8, "application/json") };
        if (token is not null)
            pedido.Headers.Add("asaas-access-token", token);
        return api.CreateClient().SendAsync(pedido);
    }

    /// <summary>O corpo do webhook de cobrança no formato da documentação (docs.asaas.com/docs/webhook-para-cobrancas).</summary>
    private static string Evento(string id, string evento, string cobranca, string? referencia, string status = "RECEIVED")
        => new JsonObject
        {
            ["id"] = id, ["event"] = evento, ["dateCreated"] = "2026-12-18 10:00:00", ["account"] = new JsonObject { ["id"] = "acc_1" },
            ["payment"] = new JsonObject
            {
                ["object"] = "payment", ["id"] = cobranca, ["customer"] = "cus_000001", ["billingType"] = "PIX", ["status"] = status,
                ["value"] = 990.0m, ["netValue"] = 985.0m, ["externalReference"] = referencia, ["campoNovoDoAsaas"] = "ignorado",
            },
        }.ToJsonString();

    private static async Task<CompraV1> CompraAsync(ApiDeTeste api, string codigo)
        => (await api.CreateClient().GetFromJsonAsync<CompraV1>($"/api/pagamentos/compras/{codigo}"))!;

    private static T NoBanco<T>(ApiDeTeste api, Func<DevKitPageDb, T> ler)
    {
        using var escopo = api.Services.CreateScope();
        return ler(escopo.ServiceProvider.GetRequiredService<DevKitPageDb>());
    }

    [Fact]
    public async Task Checkout_pix_cria_o_cliente_e_a_cobranca_com_o_preco_gravado_e_devolve_o_qr()
    {
        var (api, asaas) = Nova();
        await ComPrecosAsync(api);

        // Um "valor" do cliente é ignorado: a cobrança leva o preço gravado pelo admin.
        var resposta = await api.CreateClient().PostAsync("/api/pagamentos/checkout", new StringContent(
            $$"""{ "email": "Rui@Solo.com", "nome": "Rui Solo", "plano": "pro", "periodicidade": "anual", "documento": "{{Cpf}}", "telefone": "(11) 98765-4321", "forma": "pix", "valor": 1 }""",
            Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        var criado = (await resposta.Content.ReadFromJsonAsync<CheckoutCriadoV1>())!;

        Assert.False(criado.Simulado);
        Assert.Equal((PlanosV1.Pro, PlanosV1.Anual, (decimal?)990m, FormasDePagamentoV1.Pix), (criado.Plano, criado.Periodicidade, criado.Valor, criado.Forma));
        Assert.Equal((AsaasDeMentira.ImagemDoQr, AsaasDeMentira.CopiaECola), (criado.Pix!.QrCodeBase64, criado.Pix.CopiaECola));
        Assert.Equal(new DateTimeOffset(2026, 12, 21, 23, 59, 59, TimeSpan.FromHours(-3)), criado.Pix.ExpiraEm);
        Assert.Null(criado.Boleto);
        Assert.Matches("^[0-9a-f]{32}$", criado.Compra);
        Assert.StartsWith("https://sandbox.asaas.com/i/pay_", criado.Url);

        // A sequência da documentação: busca do cliente pelo documento e pelo e-mail, criação, cobrança e o QR Code.
        Assert.Equal(["GET customers", "GET customers", "POST customers", "POST payments", "GET pixQrCode"],
            asaas.Pedidos.Select(p => $"{p.Metodo} {p.Rota.Split('/').Last()}"));
        Assert.All(asaas.Pedidos, p => Assert.Equal((Chave, "dev.kit.page/1.0"), (p.Token, p.UserAgent)));
        Assert.Contains($"cpfCnpj={CpfLimpo}", asaas.Pedidos[0].Query);
        var cliente = asaas.Pedidos.Single(p => p is { Metodo: "POST", Rota: "customers" }).Json!;
        Assert.Equal(("Rui Solo", CpfLimpo, "rui@solo.com", "11987654321"),
            (cliente["name"]!.GetValue<string>(), cliente["cpfCnpj"]!.GetValue<string>(), cliente["email"]!.GetValue<string>(), cliente["mobilePhone"]!.GetValue<string>()));
        var cobranca = asaas.Pedidos.Single(p => p is { Metodo: "POST", Rota: "payments" }).Json!;
        Assert.Equal(("PIX", 990m, criado.Compra), (cobranca["billingType"]!.GetValue<string>(), cobranca["value"]!.GetValue<decimal>(), cobranca["externalReference"]!.GetValue<string>()));
        Assert.Matches(@"^\d{4}-\d{2}-\d{2}$", cobranca["dueDate"]!.GetValue<string>());

        // A compra pendente é acompanhável pelo código, sem dados pessoais na resposta.
        var compra = await api.CreateClient().GetAsync($"/api/pagamentos/compras/{criado.Compra}");
        var texto = await compra.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, compra.StatusCode);
        Assert.DoesNotContain("rui@solo.com", texto);
        Assert.DoesNotContain(CpfLimpo, texto);
        var lida = (await compra.Content.ReadFromJsonAsync<CompraV1>())!;
        Assert.Equal((SituacoesDaCompraV1.Pendente, FormasDePagamentoV1.Pix, 990m, AsaasDeMentira.CopiaECola), (lida.Situacao, lida.Forma, lida.Valor, lida.PixCopiaECola));
        Assert.Equal(HttpStatusCode.NotFound, (await api.CreateClient().GetAsync("/api/pagamentos/compras/" + new string('0', 32))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await api.CreateClient().GetAsync("/api/pagamentos/compras/nao-e-codigo")).StatusCode);
    }

    /// <summary>O boleto saiu da venda, mesmo com a configuração que ainda o lista: a recusa não chega ao Asaas nem grava compra.</summary>
    [Fact]
    public async Task Compra_nova_com_boleto_e_recusada_mesmo_que_a_configuracao_o_liste()
    {
        var (api, asaas) = Nova(formas: "PIX,BOLETO,CREDIT_CARD");
        await ComPrecosAsync(api);

        var recusa = await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", Pedido(FormasDePagamentoV1.Boleto));

        Assert.Equal(HttpStatusCode.BadRequest, recusa.StatusCode);
        Assert.Contains(CodigosDePagamentoV1.FormaDesabilitada, await recusa.Content.ReadAsStringAsync());
        Assert.Empty(asaas.Pedidos);
        Assert.Equal(0, NoBanco(api, db => db.ComprasDePagamento.Count()));
        Assert.Equal([FormasDePagamentoV1.Pix, FormasDePagamentoV1.Cartao], (await api.CreateClient().GetFromJsonAsync<ConfiguracaoDoCheckoutV1>("/api/pagamentos/configuracao"))!.Formas);
    }

    /// <summary>O boleto emitido antes desta versão e pago depois ainda ativa a conta, e continua no histórico do admin; não vira assinatura.</summary>
    [Fact]
    public async Task Boleto_antigo_pago_depois_ainda_ativa_a_conta()
    {
        var (api, _) = Nova();
        var admin = await ComPrecosAsync(api);
        var codigo = RegrasDosPagamentos.NovoCodigo();
        NoBanco(api, db =>
        {
            db.ComprasDePagamento.Add(new CompraDePagamento
            {
                Codigo = codigo, Gateway = RegrasDosPagamentos.Asaas, Email = "rui@solo.com", Nome = "Rui", Documento = CpfLimpo, Plano = PlanosV1.Pro, Periodicidade = PlanosV1.Mensal,
                Valor = 99m, Forma = FormasDePagamentoV1.Boleto, ClienteExterno = "cus_1", CobrancaExterna = "pay_boleto", LinhaDigitavel = AsaasDeMentira.LinhaDigitavel,
                UrlDoBoleto = "https://sandbox.asaas.com/b/pdf/pay_boleto", CriadaEmUtc = DateTime.UtcNow, AtualizadaEmUtc = DateTime.UtcNow,
            });
            return db.SaveChanges();
        });
        Assert.Equal(AsaasDeMentira.LinhaDigitavel, (await CompraAsync(api, codigo)).Boleto!.LinhaDigitavel);

        (await WebhookAsync(api, Evento("evt_v", EventosDoAsaas.PagamentoVencido, "pay_boleto", codigo, "OVERDUE"))).EnsureSuccessStatusCode();
        (await WebhookAsync(api, Evento("evt_b", EventosDoAsaas.PagamentoRecebido, "pay_boleto", codigo))).EnsureSuccessStatusCode();

        Assert.Equal(PlanosV1.Pro, (await admin.GetFromJsonAsync<UsuarioDoPlanoV1[]>("/api/planos"))!.Single(u => u.Login == "rui@solo.com").Plano);
        var doAdmin = Assert.Single((await admin.GetFromJsonAsync<CompraDoAdminV1[]>("/api/admin/pagamentos/compras"))!);
        Assert.Equal((FormasDePagamentoV1.Boleto, SituacoesDaCompraV1.Paga, AtivacoesDaCompraV1.Ativada), (doAdmin.Forma, doAdmin.Situacao, doAdmin.Ativacao));
        Assert.Equal(0, NoBanco(api, db => db.Assinaturas.Count()));
    }

    /// <summary>O cartão é contratado na página do Asaas Checkout: o pedido leva o plano, o ciclo e o retorno, e nenhum dado do cartão.</summary>
    [Theory]
    [InlineData(PlanosV1.Pro, PlanosV1.Anual, "YEARLY", 990)]
    [InlineData(PlanosV1.Basico, PlanosV1.Mensal, "MONTHLY", 49.90)]
    public async Task Checkout_cartao_abre_o_asaas_checkout_recorrente_sem_dado_de_cartao(string plano, string periodicidade, string ciclo, decimal valor)
    {
        var (api, asaas) = Nova();
        await ComPrecosAsync(api);

        var criado = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao, plano: plano, periodicidade: periodicidade));

        Assert.StartsWith("https://sandbox.asaas.com/checkoutSession/show?id=", criado.Url);
        Assert.Equal((FormasDePagamentoV1.Cartao, (PixDaCompraV1?)null, (BoletoDaCompraV1?)null, valor), (criado.Forma, criado.Pix, criado.Boleto, criado.Valor!.Value));
        var pedido = asaas.Pedidos.Single(p => p is { Metodo: "POST", Rota: "checkouts" }).Json!;
        Assert.Equal(("[\"CREDIT_CARD\"]", "[\"RECURRENT\"]"), (pedido["billingTypes"]!.ToJsonString(), pedido["chargeTypes"]!.ToJsonString()));
        Assert.Equal((ciclo, RegrasDosPagamentos.Hoje(DateTimeOffset.UtcNow).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture)),
            (pedido["subscription"]!["cycle"]!.GetValue<string>(), pedido["subscription"]!["nextDueDate"]!.GetValue<string>()));
        Assert.Equal((criado.Compra, "cus_000001", 60), (pedido["externalReference"]!.GetValue<string>(), pedido["customer"]!.GetValue<string>(), pedido["minutesToExpire"]!.GetValue<int>()));
        var item = Assert.Single(pedido["items"]!.AsArray())!;
        Assert.Equal((valor, 1), (item["value"]!.GetValue<decimal>(), item["quantity"]!.GetValue<int>()));
        Assert.InRange(item["name"]!.GetValue<string>().Length, 1, 30); // o limite do Asaas
        Assert.InRange(item["description"]!.GetValue<string>().Length, 1, 150);
        Assert.Equal($"{ApiDeTeste.UrlDoSite}/compra-concluida?compra={criado.Compra}", pedido["callback"]!["successUrl"]!.GetValue<string>());
        Assert.Equal($"{ApiDeTeste.UrlDoSite}/comprar?plano={plano}-{periodicidade}", pedido["callback"]!["cancelUrl"]!.GetValue<string>());
        // Os dados do cartão são digitados na página do Asaas: nenhum pedido os leva, e não há cobrança avulsa.
        Assert.DoesNotContain(asaas.Pedidos, p => p.Corpo.Contains("creditCard", StringComparison.OrdinalIgnoreCase) || p.Rota == "payments");
        var compra = NoBanco(api, db => db.ComprasDePagamento.AsNoTracking().Single());
        Assert.Equal((true, string.Empty, string.Empty), (compra.Recorrente, compra.CobrancaExterna, compra.AssinaturaExterna));
        Assert.EndsWith(compra.CheckoutExterno, criado.Url);
    }

    [Fact]
    public async Task Cartao_sem_o_endereco_do_site_e_503_e_o_pix_continua()
    {
        var (api, asaas) = Nova(extra: new() { ["Conta:UrlDoSite"] = "" });
        await ComPrecosAsync(api);

        var recusa = await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", Pedido(FormasDePagamentoV1.Cartao));

        Assert.Equal(HttpStatusCode.ServiceUnavailable, recusa.StatusCode);
        Assert.Empty(asaas.Pedidos);
        Assert.NotNull((await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix))).Pix);
    }

    [Fact]
    public async Task Checkout_reaproveita_o_cliente_pelo_documento_e_nao_reusa_o_email_de_outro_documento()
    {
        var (api, asaas) = Nova();
        await ComPrecosAsync(api);
        asaas.Clientes.Add(("cus_existente", CpfLimpo, "outro@email.com"));
        asaas.Clientes.Add(("cus_do_email", "11222333000181", "lia@solo.com"));

        await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix));
        Assert.DoesNotContain(asaas.Pedidos, p => p is { Metodo: "POST", Rota: "customers" });
        Assert.Equal("cus_existente", asaas.Pedidos.Single(p => p is { Metodo: "POST", Rota: "payments" }).Json!["customer"]!.GetValue<string>());

        // O e-mail já existe no Asaas, mas com OUTRO documento: um cliente novo, e não a cobrança no nome de outra pessoa.
        await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix, email: "lia@solo.com", documento: "12.ABC.345/01DE-35"));
        var novo = asaas.Pedidos.Single(p => p is { Metodo: "POST", Rota: "customers" }).Json!;
        Assert.Equal("12ABC34501DE35", novo["cpfCnpj"]!.GetValue<string>());
        Assert.NotEqual("cus_do_email", asaas.Pedidos.Last(p => p is { Metodo: "POST", Rota: "payments" }).Json!["customer"]!.GetValue<string>());
        Assert.Equal(2, NoBanco(api, db => db.ComprasDePagamento.Count()));
    }

    [Fact]
    public async Task Checkout_com_o_asaas_exige_documento_valido_nome_telefone_valido_e_forma_habilitada()
    {
        var (api, asaas) = Nova(formas: "PIX,BOLETO");
        await ComPrecosAsync(api);
        var anonimo = api.CreateClient();

        async Task Recusa(CheckoutV1 pedido, string? codigo)
        {
            var resposta = await anonimo.PostAsJsonAsync("/api/pagamentos/checkout", pedido);
            Assert.Equal(HttpStatusCode.BadRequest, resposta.StatusCode);
            if (codigo is not null)
                Assert.Contains(codigo, await resposta.Content.ReadAsStringAsync());
        }

        await Recusa(Pedido(FormasDePagamentoV1.Pix, documento: null), CodigosDePagamentoV1.DocumentoInvalido);
        await Recusa(Pedido(FormasDePagamentoV1.Pix, documento: "529.982.247-26"), CodigosDePagamentoV1.DocumentoInvalido);
        await Recusa(Pedido(FormasDePagamentoV1.Cartao), CodigosDePagamentoV1.FormaDesabilitada); // fora de Pagamentos:Asaas:Formas
        await Recusa(Pedido("debito"), CodigosDePagamentoV1.FormaDesabilitada);
        await Recusa(Pedido(null!), CodigosDePagamentoV1.FormaDesabilitada);
        await Recusa(Pedido(FormasDePagamentoV1.Pix) with { Telefone = "123" }, null);
        await Recusa(Pedido(FormasDePagamentoV1.Pix) with { Nome = " " }, null);
        Assert.Empty(asaas.Pedidos); // nenhuma recusa chega ao Asaas

        var configuracao = (await anonimo.GetFromJsonAsync<ConfiguracaoDoCheckoutV1>("/api/pagamentos/configuracao"))!;
        Assert.Equal((false, true), (configuracao.Simulado, configuracao.ExigeDocumento));
        Assert.Equal([FormasDePagamentoV1.Pix], configuracao.Formas); // o boleto listado é ignorado
    }

    [Fact]
    public async Task Recusa_ou_queda_do_asaas_vira_502_com_mensagem_clara_e_sem_a_chave()
    {
        var (api, asaas) = Nova();
        await ComPrecosAsync(api);

        // A chave recusada (401 do Asaas): a resposta diz o que conferir e não repete a chave — nem quando o Asaas a ecoa.
        asaas.Falha = HttpStatusCode.Unauthorized;
        asaas.CorpoDaFalha = $$"""{"errors":[{"code":"invalid_access_token","description":"A chave {{Chave}} é inválida."}]}""";
        var recusada = await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", Pedido(FormasDePagamentoV1.Pix));
        var texto = await recusada.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.BadGateway, recusada.StatusCode);
        Assert.Contains(CodigosDePagamentoV1.GatewayIndisponivel, texto);
        Assert.Contains("Pagamentos:Asaas:ApiKey", texto);
        Assert.DoesNotContain("aact", texto);

        // O erro de negócio do Asaas (400) chega com a descrição dele, ainda sem a chave.
        asaas.Falha = HttpStatusCode.BadRequest;
        asaas.CorpoDaFalha = $$"""{"errors":[{"code":"invalid_value","description":"Valor mínimo não atingido. ({{Chave}})"}]}""";
        texto = await (await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", Pedido(FormasDePagamentoV1.Pix))).Content.ReadAsStringAsync();
        Assert.Contains("Valor mínimo não atingido.", texto);
        Assert.DoesNotContain("aact", texto);

        // A rede fora: 502 também, e nenhuma compra gravada.
        asaas.Falha = null;
        asaas.SemRede = true;
        var semRede = await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", Pedido(FormasDePagamentoV1.Cartao));
        Assert.Equal(HttpStatusCode.BadGateway, semRede.StatusCode);
        Assert.DoesNotContain("aact", await semRede.Content.ReadAsStringAsync());
        Assert.Equal(0, NoBanco(api, db => db.ComprasDePagamento.Count()));
    }

    [Fact]
    public async Task Pix_sem_qr_do_asaas_cai_na_fatura_hospedada()
    {
        var (api, asaas) = Nova();
        await ComPrecosAsync(api);
        asaas.PixFalha = true;

        var criado = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix));

        Assert.Null(criado.Pix);
        Assert.StartsWith("https://sandbox.asaas.com/i/pay_", criado.Url);
        Assert.Equal(SituacoesDaCompraV1.Pendente, (await CompraAsync(api, criado.Compra!)).Situacao);
    }

    [Fact]
    public async Task Webhook_sem_token_ou_com_token_errado_e_401_e_nao_toca_em_nada()
    {
        var (api, _) = Nova();
        await ComPrecosAsync(api);
        var criado = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix));
        var corpo = Evento("evt_1", EventosDoAsaas.PagamentoRecebido, "pay_x", criado.Compra);

        Assert.Equal(HttpStatusCode.Unauthorized, (await WebhookAsync(api, corpo, token: null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await WebhookAsync(api, corpo, token: TokenDoWebhook + "x")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await WebhookAsync(api, corpo, token: "")).StatusCode);
        // O aviso genérico (HMAC) não abre a rota do Asaas.
        Assert.Equal(HttpStatusCode.Unauthorized, (await WebhookAsync(api, corpo, token: ApiDeTeste.SegredoDoWebhook)).StatusCode);

        Assert.Equal(SituacoesDaCompraV1.Pendente, (await CompraAsync(api, criado.Compra!)).Situacao);
        Assert.Equal(0, NoBanco(api, db => db.EventosDePagamento.Count()));
        Assert.DoesNotContain(NoBanco(api, db => db.Usuarios.Select(u => u.Login).ToList()), l => l == "rui@solo.com");

        // Sem o token configurado, nada confere — nem o token "certo".
        var (semToken, _) = Nova(comToken: false);
        Assert.Equal(HttpStatusCode.Unauthorized, (await WebhookAsync(semToken, corpo)).StatusCode);

        // Com o token: o corpo torto é 400, e o sem id ou tipo também.
        Assert.Equal(HttpStatusCode.BadRequest, (await WebhookAsync(api, "{ isto não é json")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await WebhookAsync(api, """{ "event": "PAYMENT_RECEIVED" }""")).StatusCode);
    }

    [Fact]
    public async Task Webhook_de_pagamento_ativa_a_conta_uma_vez_e_o_evento_repetido_e_ignorado()
    {
        var (api, _) = Nova();
        var admin = await ComPrecosAsync(api);
        var criado = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao));
        const string cobranca = "pay_0_wrc4s9d5b9iv12";

        var primeiro = await WebhookAsync(api, Evento("evt_1&1", EventosDoAsaas.PagamentoConfirmado, cobranca, criado.Compra, "CONFIRMED"));
        Assert.Equal(HttpStatusCode.OK, primeiro.StatusCode);
        Assert.True((await primeiro.Content.ReadFromJsonAsync<JsonObject>())!["processado"]!.GetValue<bool>());

        // A conta: a empresa individual (a AssinaturaExterna é o cliente do Asaas), o usuário no plano comprado e o link da senha.
        var compra = await CompraAsync(api, criado.Compra!);
        Assert.Equal(SituacoesDaCompraV1.Paga, compra.Situacao);
        Assert.NotNull(compra.PagaEm);
        Assert.Equal(PlanosV1.Pro, (await admin.GetFromJsonAsync<UsuarioDoPlanoV1[]>("/api/planos"))!.Single(u => u.Login == "rui@solo.com").Plano);
        var empresa = NoBanco(api, db => db.Usuarios.Include(u => u.Empresa).Single(u => u.Login == "rui@solo.com").Empresa!);
        Assert.Equal((true, 1, "cus_000001", (DateTime?)null), (empresa.Individual, empresa.Assentos, empresa.AssinaturaExterna, empresa.AssinaturaCanceladaEmUtc));
        Assert.Single(api.Emails.Mensagens, m => m.Para == "rui@solo.com");

        // O mesmo evento de novo: 200, nada processado; o RECEIVED que segue o CONFIRMED (cartão): registrado, sem 2ª ativação.
        var repetido = await WebhookAsync(api, Evento("evt_1&1", EventosDoAsaas.PagamentoConfirmado, cobranca, criado.Compra, "CONFIRMED"));
        Assert.Equal(HttpStatusCode.OK, repetido.StatusCode);
        Assert.False((await repetido.Content.ReadFromJsonAsync<JsonObject>())!["processado"]!.GetValue<bool>());
        Assert.Equal(HttpStatusCode.OK, (await WebhookAsync(api, Evento("evt_2", EventosDoAsaas.PagamentoRecebido, cobranca, criado.Compra))).StatusCode);

        Assert.Equal(2, NoBanco(api, db => db.EventosDePagamento.Count()));
        Assert.Equal(1, NoBanco(api, db => db.Empresas.Count(e => e.Individual)));
        Assert.Single(api.Emails.Mensagens, m => m.Para == "rui@solo.com");
        Assert.Equal(compra.PagaEm, (await CompraAsync(api, criado.Compra!)).PagaEm);
    }

    /// <summary>
    /// (item 3) O corpo COMPLETO que o sandbox do Asaas entregou de verdade (19/12/2026, anonimizado: os ids e as datas são
    /// os do formato real, os dados pessoais não), com os objetos e os nulos que o modelo não lê, o <c>value</c> inteiro e o
    /// id do evento com <c>&amp;</c>. A sequência é a do cartão no sandbox: CREATED, CHECKOUT_VIEWED (que chegou antes do
    /// CONFIRMED no envio não sequencial) e CONFIRMED; o RECEIVED vem depois e não ativa de novo.
    /// </summary>
    private static string EventoReal(string id, string evento, string cobranca, string? referencia, string status, string? confirmada)
        => $$"""
        {"id":"{{id}}","event":"{{evento}}","dateCreated":"2026-12-19 13:52:33",
         "account":{"id":"f77b1cc7-0000-4f60-bf9a-000000000000","ownerId":null},
         "payment":{"object":"payment","id":"{{cobranca}}","dateCreated":"2026-12-19","customer":"cus_000010467550","checkoutSession":null,
          "paymentLink":null,"value":990,"netValue":969.81,"originalValue":null,"interestValue":null,"description":"dev.kit — plano Pro (anual)",
          "billingType":"CREDIT_CARD","canBePaidAfterDueDate":true,"confirmedDate":{{(confirmada is null ? "null" : $"\"{confirmada}\"")}},
          "pixTransaction":null,"status":"{{status}}","dueDate":"2026-12-22","originalDueDate":"2026-12-22","paymentDate":null,
          "clientPaymentDate":{{(confirmada is null ? "null" : $"\"{confirmada}\"")}},"installmentNumber":null,
          "invoiceUrl":"https://sandbox.asaas.com/i/0_ojoux4obeom2hd","invoiceNumber":"26105884","walletButtonUrl":null,
          "externalReference":{{(referencia is null ? "null" : $"\"{referencia}\"")}},"deleted":false,"anticipated":false,"anticipable":false,
          "creditDate":null,"estimatedCreditDate":null,"transactionReceiptUrl":null,"nossoNumero":null,"bankSlipUrl":null,
          "lastInvoiceViewedDate":"2026-12-19T16:43:45Z","lastBankSlipViewedDate":null,
          "discount":{"value":0,"limitDate":null,"dueDateLimitDays":0,"type":"FIXED"},"fine":{"value":0,"type":"FIXED"},
          "interest":{"value":0,"type":"PERCENTAGE"},"postalService":false,"escrow":null,"refunds":null,
          "creditCard":{"creditCardNumber":"2220","creditCardBrand":"VISA","creditCardToken":null} } }
        """;

    [Fact]
    public async Task Webhook_com_o_corpo_real_do_sandbox_segue_a_sequencia_do_cartao_e_ativa_uma_vez()
    {
        var (api, _) = Nova();
        var admin = await ComPrecosAsync(api);
        var criado = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao));
        const string cobranca = "pay_0_wrc4s9d5b9iv12";

        async Task<bool> Enviar(string id, string evento, string status, string? confirmada = null)
        {
            var resposta = await WebhookAsync(api, EventoReal(id, evento, cobranca, criado.Compra, status, confirmada));
            Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
            return (await resposta.Content.ReadFromJsonAsync<JsonObject>())!["processado"]!.GetValue<bool>();
        }

        // Os eventos que não mudam a situação: registrados (processado) e a compra continua pendente, sem conta.
        Assert.True(await Enviar("evt_05b708f961d739ea7eba7e4db318f621&30036396", "PAYMENT_CREATED", "PENDING"));
        Assert.True(await Enviar("evt_bdaf5c611b55dc82906787d5bfe1e5e2&30036495", "PAYMENT_CHECKOUT_VIEWED", "PENDING"));
        Assert.Equal(SituacoesDaCompraV1.Pendente, (await CompraAsync(api, criado.Compra!)).Situacao);
        Assert.DoesNotContain(NoBanco(api, db => db.Usuarios.Select(u => u.Login).ToList()), l => l == "rui@solo.com");

        // O CONFIRMED do cartão aprovado: a compra paga e a conta ativa no plano comprado, com o link da senha.
        Assert.True(await Enviar("evt_15e444ff9b9ab9ec29294aa1abe68025&30036793", EventosDoAsaas.PagamentoConfirmado, "CONFIRMED", "2026-12-19"));
        Assert.Equal(SituacoesDaCompraV1.Paga, (await CompraAsync(api, criado.Compra!)).Situacao);
        Assert.Equal(PlanosV1.Pro, (await admin.GetFromJsonAsync<UsuarioDoPlanoV1[]>("/api/planos"))!.Single(u => u.Login == "rui@solo.com").Plano);
        Assert.Single(api.Emails.Mensagens, m => m.Para == "rui@solo.com");

        // O reenvio do mesmo evento (o painel do Asaas reenvia) e o RECEIVED de depois: nada de segunda ativação.
        Assert.False(await Enviar("evt_15e444ff9b9ab9ec29294aa1abe68025&30036793", EventosDoAsaas.PagamentoConfirmado, "CONFIRMED", "2026-12-19"));
        Assert.True(await Enviar("evt_d26e303b238e509335ac9ba210e51b0f&30039999", EventosDoAsaas.PagamentoRecebido, "RECEIVED", "2026-12-19"));
        Assert.Equal(4, NoBanco(api, db => db.EventosDePagamento.Count()));
        Assert.Equal(1, NoBanco(api, db => db.Empresas.Count(e => e.Individual)));
        Assert.Single(api.Emails.Mensagens, m => m.Para == "rui@solo.com");
    }

    [Fact]
    public async Task Webhook_de_vencimento_estorno_e_remocao_atualiza_a_situacao_sem_ativar()
    {
        var (api, _) = Nova();
        await ComPrecosAsync(api);
        var vence = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix));
        var remove = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix, email: "lia@solo.com"));
        var estorna = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix, email: "ana@solo.com"));

        (await WebhookAsync(api, Evento("evt_v", EventosDoAsaas.PagamentoVencido, "pay_?", vence.Compra, "OVERDUE"))).EnsureSuccessStatusCode();
        (await WebhookAsync(api, Evento("evt_d", EventosDoAsaas.PagamentoRemovido, "pay_?", remove.Compra, "PENDING"))).EnsureSuccessStatusCode();
        (await WebhookAsync(api, Evento("evt_p", EventosDoAsaas.PagamentoRecebido, "pay_?", estorna.Compra))).EnsureSuccessStatusCode();
        (await WebhookAsync(api, Evento("evt_r", EventosDoAsaas.PagamentoEstornado, "pay_?", estorna.Compra, "REFUNDED"))).EnsureSuccessStatusCode();

        Assert.Equal(SituacoesDaCompraV1.Vencida, (await CompraAsync(api, vence.Compra!)).Situacao);
        Assert.Equal(SituacoesDaCompraV1.Cancelada, (await CompraAsync(api, remove.Compra!)).Situacao);
        Assert.Equal(SituacoesDaCompraV1.Estornada, (await CompraAsync(api, estorna.Compra!)).Situacao);
        // Só o pagamento ativou conta: o vencido e o removido não criaram usuário.
        var logins = NoBanco(api, db => db.Usuarios.Select(u => u.Login).ToList());
        Assert.Contains("ana@solo.com", logins);
        Assert.DoesNotContain("rui@solo.com", logins);
        Assert.DoesNotContain("lia@solo.com", logins);
    }

    [Fact]
    public async Task Webhook_sem_referencia_acha_a_compra_pela_cobranca_e_o_de_cobranca_desconhecida_e_ignorado()
    {
        var (api, _) = Nova();
        await ComPrecosAsync(api);
        var criado = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix));
        var cobranca = NoBanco(api, db => db.ComprasDePagamento.Single().CobrancaExterna);

        var desconhecida = await WebhookAsync(api, Evento("evt_x", EventosDoAsaas.PagamentoRecebido, "pay_de_outro_sistema", null));
        Assert.Equal(HttpStatusCode.OK, desconhecida.StatusCode); // 200: o Asaas não deve reenviar
        Assert.Equal(SituacoesDaCompraV1.Pendente, (await CompraAsync(api, criado.Compra!)).Situacao);

        (await WebhookAsync(api, Evento("evt_y", EventosDoAsaas.PagamentoRecebido, cobranca, null))).EnsureSuccessStatusCode();
        Assert.Equal(SituacoesDaCompraV1.Paga, (await CompraAsync(api, criado.Compra!)).Situacao);
    }

    [Fact]
    public async Task Admin_ve_o_ambiente_sem_a_chave_gerencia_as_chaves_pix_e_lista_as_compras()
    {
        var (api, asaas) = Nova();
        var admin = await ComPrecosAsync(api);
        asaas.ChavesPix.Add(("key_1", "a1b2c3d4-0000-4000-8000-000000000001", "EVP", "ACTIVE"));

        var resposta = await admin.GetAsync("/api/admin/pagamentos");
        var texto = await resposta.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        Assert.DoesNotContain(Chave, texto);
        Assert.DoesNotContain(TokenDoWebhook, texto);
        var ambiente = (await resposta.Content.ReadFromJsonAsync<AmbienteDoGatewayV1>())!;
        Assert.Equal(("asaas", ModosDoGatewayV1.Sandbox, Sandbox, true, true, "/api/pagamentos/asaas/webhook"),
            (ambiente.Gateway, ambiente.Modo, ambiente.BaseUrl, ambiente.ChaveConfigurada, ambiente.WebhookConfigurado, ambiente.RotaDoWebhook));
        Assert.Equal(FormasDePagamentoV1.AVenda, ambiente.Formas);

        var chaves = (await admin.GetFromJsonAsync<ChavesPixV1>("/api/admin/pagamentos/chaves-pix"))!.Chaves;
        Assert.Equal(("key_1", "EVP", "ACTIVE"), (chaves.Single().Id, chaves.Single().Tipo, chaves.Single().Situacao));

        var criada = await admin.PostAsync("/api/admin/pagamentos/chaves-pix", null);
        Assert.Equal(HttpStatusCode.OK, criada.StatusCode);
        var chave = (await criada.Content.ReadFromJsonAsync<ChavePixV1>())!;
        Assert.Equal(("EVP", "AWAITING_ACTIVATION"), (chave.Tipo, chave.Situacao));
        Assert.Equal("EVP", asaas.Pedidos.Single(p => p is { Metodo: "POST", Rota: "pix/addressKeys" }).Json!["type"]!.GetValue<string>());
        Assert.Equal(2, (await admin.GetFromJsonAsync<ChavesPixV1>("/api/admin/pagamentos/chaves-pix"))!.Chaves.Count);

        await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix));
        var compras = (await admin.GetFromJsonAsync<CompraDoAdminV1[]>("/api/admin/pagamentos/compras"))!;
        Assert.Equal(("rui@solo.com", FormasDePagamentoV1.Pix, SituacoesDaCompraV1.Pendente), (compras.Single().Email, compras.Single().Forma, compras.Single().Situacao));

        // O Asaas fora: a lista de chaves é 502 com a mensagem, e não um 500.
        asaas.Falha = HttpStatusCode.InternalServerError;
        Assert.Equal(HttpStatusCode.BadGateway, (await admin.GetAsync("/api/admin/pagamentos/chaves-pix")).StatusCode);
    }

    [Fact]
    public async Task Admin_simula_o_pagamento_no_sandbox_e_o_webhook_fecha_o_ciclo()
    {
        var (api, asaas) = Nova();
        var admin = await ComPrecosAsync(api);
        var criado = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix));
        var cobranca = NoBanco(api, db => db.ComprasDePagamento.Single().CobrancaExterna);

        var simulada = await admin.PostAsync($"/api/admin/pagamentos/compras/{criado.Compra}/simular", null);
        Assert.Equal(HttpStatusCode.OK, simulada.StatusCode);
        Assert.Equal(new SimulacaoDePagamentoV1(criado.Compra!, cobranca, "RECEIVED"), await simulada.Content.ReadFromJsonAsync<SimulacaoDePagamentoV1>());
        Assert.Contains(asaas.Pedidos, p => p.Metodo == "POST" && p.Rota == $"sandbox/payment/{cobranca}/confirm");
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PostAsync($"/api/admin/pagamentos/compras/{new string('f', 32)}/simular", null)).StatusCode);

        // O Asaas avisa pelo webhook, como num pagamento real: a compra fica paga e a conta, ativa.
        (await WebhookAsync(api, Evento("evt_sandbox", EventosDoAsaas.PagamentoRecebido, cobranca, criado.Compra))).EnsureSuccessStatusCode();
        Assert.Equal(SituacoesDaCompraV1.Paga, (await CompraAsync(api, criado.Compra!)).Situacao);
        Assert.Contains("rui@solo.com", NoBanco(api, db => db.Usuarios.Select(u => u.Login).ToList()));
    }

    [Fact]
    public async Task Simulacao_em_producao_e_recusada_sem_chamar_o_asaas()
    {
        var (api, asaas) = Nova(baseUrl: Producao);
        var admin = await ComPrecosAsync(api);
        var criado = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix));

        Assert.Equal(ModosDoGatewayV1.Producao, (await admin.GetFromJsonAsync<AmbienteDoGatewayV1>("/api/admin/pagamentos"))!.Modo);
        var recusa = await admin.PostAsync($"/api/admin/pagamentos/compras/{criado.Compra}/simular", null);
        Assert.Equal(HttpStatusCode.Conflict, recusa.StatusCode);
        Assert.Contains(CodigosDePagamentoV1.ApenasSandbox, await recusa.Content.ReadAsStringAsync());
        Assert.DoesNotContain(asaas.Pedidos, p => p.Rota.StartsWith("sandbox/", StringComparison.Ordinal));
        Assert.All(asaas.Pedidos, p => Assert.Equal(Chave, p.Token)); // a URL de produção recebe as chamadas do checkout
    }

    [Fact]
    public async Task Rotas_do_admin_de_pagamentos_recusam_dev_gestor_e_anonimo()
    {
        var (api, asaas) = Nova();
        var admin = await ComPrecosAsync(api);
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (dev, _) = await api.UsuarioAsync(admin, "ana.dev", Papeis.Dev, empresa.Id);
        var gestor = await api.GestorAsync(admin, empresa.Id, "gestor.a");
        var criado = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix));
        var antes = asaas.Pedidos.Count;

        foreach (var (metodo, rota) in new[]
                 {
                     ("GET", "/api/admin/pagamentos"), ("GET", "/api/admin/pagamentos/chaves-pix"), ("POST", "/api/admin/pagamentos/chaves-pix"),
                     ("GET", "/api/admin/pagamentos/compras"), ("GET", "/api/admin/pagamentos/assinaturas"), ("GET", "/api/planos/sem-periodo"), ("POST", $"/api/admin/pagamentos/compras/{criado.Compra}/simular"),
                 })
        {
            Assert.Equal((rota, HttpStatusCode.Forbidden), (rota, (await dev.SendAsync(new HttpRequestMessage(new HttpMethod(metodo), rota))).StatusCode));
            Assert.Equal((rota, HttpStatusCode.Forbidden), (rota, (await gestor.SendAsync(new HttpRequestMessage(new HttpMethod(metodo), rota))).StatusCode));
            Assert.Equal((rota, HttpStatusCode.Unauthorized), (rota, (await api.CreateClient().SendAsync(new HttpRequestMessage(new HttpMethod(metodo), rota))).StatusCode));
        }

        Assert.Equal(antes, asaas.Pedidos.Count); // nenhuma recusa chega ao Asaas (nem cria chave, nem simula)
    }

    [Fact]
    public async Task Sem_a_chave_o_checkout_simulado_continua_e_o_admin_diz_que_nao_esta_configurado()
    {
        var (api, asaas) = Nova(comChave: false);
        var admin = await ComPrecosAsync(api);

        // O pedido de antes (só e-mail, nome e plano) e o novo, com forma e documento: os dois no simulado.
        var antigo = await CheckoutAsync(api, new CheckoutV1("rui@solo.com", "Rui", PlanosV1.Pro, PlanosV1.Anual));
        var novo = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao));
        foreach (var criado in new[] { antigo, novo })
        {
            Assert.True(criado.Simulado);
            Assert.Equal("/compra-concluida?simulado=1&plano=pro&periodicidade=anual", criado.Url);
            Assert.Equal(((string?)null, (PixDaCompraV1?)null), (criado.Compra, criado.Pix));
        }

        // O documento, quando vem, é conferido mesmo no simulado.
        Assert.Equal(HttpStatusCode.BadRequest, (await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout",
            Pedido(FormasDePagamentoV1.Pix, documento: "123"))).StatusCode);

        var configuracao = (await api.CreateClient().GetFromJsonAsync<ConfiguracaoDoCheckoutV1>("/api/pagamentos/configuracao"))!;
        Assert.Equal((true, false), (configuracao.Simulado, configuracao.ExigeDocumento));
        Assert.Equal(FormasDePagamentoV1.AVenda, configuracao.Formas);
        Assert.Equal(HttpStatusCode.BadRequest, (await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", Pedido(FormasDePagamentoV1.Boleto))).StatusCode);

        var ambiente = (await admin.GetFromJsonAsync<AmbienteDoGatewayV1>("/api/admin/pagamentos"))!;
        Assert.Equal((ModosDoGatewayV1.Simulado, false), (ambiente.Modo, ambiente.ChaveConfigurada));
        foreach (var rota in new[] { "/api/admin/pagamentos/chaves-pix" })
        {
            var resposta = await admin.GetAsync(rota);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, resposta.StatusCode);
            Assert.Contains(CodigosDePagamentoV1.GatewayNaoConfigurado, await resposta.Content.ReadAsStringAsync());
        }
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await admin.PostAsync("/api/admin/pagamentos/chaves-pix", null)).StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await admin.PostAsync($"/api/admin/pagamentos/compras/{new string('a', 32)}/simular", null)).StatusCode);
        Assert.Empty(asaas.Pedidos); // sem a chave, nada vai ao Asaas
        Assert.Equal(0, NoBanco(api, db => db.ComprasDePagamento.Count()));
    }

    /// <summary>
    /// Nenhuma chave do Asaas no repositório: nenhum arquivo versionável tem uma chave real (<c>$aact_hmlg_</c>/<c>$aact_prod_</c>
    /// seguido do corpo longo da chave), e nenhum appsettings tem a ApiKey ou o TokenDoWebhook preenchidos.
    /// </summary>
    [Fact]
    public void Nenhuma_chave_do_asaas_no_repositorio()
    {
        var raiz = Raiz();
        var chaveReal = new Regex(@"\$aact_(?:hmlg|prod)_[A-Za-z0-9+/=:]{30,}");
        string[] extensoes = [".cs", ".json", ".md", ".yml", ".yaml", ".ts", ".tsx", ".sql", ".env", ".config", ".ps1", ".sh"];
        var arquivos = Directory.EnumerateFiles(raiz, "*", SearchOption.AllDirectories)
            .Where(a => extensoes.Contains(Path.GetExtension(a), StringComparer.OrdinalIgnoreCase))
            .Where(a => !a.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar).Any(p => p is "node_modules" or "bin" or "obj" or ".git" or "dist"))
            .ToArray();
        Assert.NotEmpty(arquivos);
        Assert.Empty(arquivos.Where(a => chaveReal.IsMatch(File.ReadAllText(a))).Select(a => Path.GetRelativePath(raiz, a)));

        foreach (var appsettings in arquivos.Where(a => Path.GetFileName(a).StartsWith("appsettings", StringComparison.OrdinalIgnoreCase)))
        {
            var texto = File.ReadAllText(appsettings);
            Assert.DoesNotMatch(@"""(ApiKey|TokenDoWebhook)""\s*:\s*""[^""]+""", texto);
        }
    }

    private static string Raiz()
    {
        for (var pasta = new DirectoryInfo(AppContext.BaseDirectory); pasta is not null; pasta = pasta.Parent)
        {
            if (Directory.Exists(Path.Combine(pasta.FullName, ".github")) && Directory.Exists(Path.Combine(pasta.FullName, "api")))
                return pasta.FullName;
        }

        throw new DirectoryNotFoundException("A raiz do repositório não foi achada acima da pasta dos testes.");
    }
}
