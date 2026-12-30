using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Api.Tests;

/// <summary>
/// (bugs-v9, item 2) O cartão sem erro de endereço: o Asaas Checkout recusa o cliente sem <c>postalCode</c> e
/// <c>addressNumber</c>, e sem telefone (o diagnóstico no sandbox de 28/12/2026). O Asaas de mentira, com
/// <see cref="AsaasDeMentira.ExigeEnderecoNoCheckout"/>, recusa como o sandbox: estes testes falham se o cliente voltar a ir sem
/// endereço ou sem celular para a página do cartão.
/// </summary>
public sealed partial class PagamentosAsaasApiTests
{
    private const string MensagemDoEndereco = "Informe o CEP e o número do endereço de cobrança.";
    private const string MensagemDoCelular = "Informe o celular com DDD: o Asaas o exige no cartão.";

    private (ApiDeTeste Api, AsaasDeMentira Asaas) ComOEnderecoExigido()
    {
        var (api, asaas) = Nova();
        asaas.ExigeEnderecoNoCheckout = true;
        return (api, asaas);
    }

    /// <summary>A prova de que o duble recusa como o sandbox: sem isto, os testes abaixo passariam sem o endereço.</summary>
    [Fact]
    public async Task O_asaas_de_mentira_recusa_o_checkout_do_cliente_sem_endereco_como_o_sandbox()
    {
        var (api, _) = ComOEnderecoExigido();
        using var escopo = api.Services.CreateScope();
        var gateway = escopo.ServiceProvider.GetRequiredService<IGatewayAsaas>();
        var semEndereco = await gateway.CriarClienteAsync(new NovoClienteNoAsaas("Rui Solo", CpfLimpo, "rui@solo.com", null, "rui@solo.com"), CancellationToken.None);

        var erro = await Assert.ThrowsAsync<ErroDoAsaas>(() => gateway.CriarCheckoutAsync(new NovoCheckoutNoAsaas(
            semEndereco.Id, "dev.kit Pro anual", "Plano Pro", 990m, "YEARLY", new DateOnly(2026, 12, 28), "codigo", 60,
            "https://dev.kit.page/ok", "https://dev.kit.page/cancelou", "https://dev.kit.page/expirou"), CancellationToken.None));

        Assert.Equal(400, erro.Status);
        Assert.Contains("O campo postalCode deve existir para o customer informado.", erro.Message);
        Assert.Contains("O campo phone deve existir para o customer informado.", erro.Message);

        // Com o endereço e sem o celular, só o telefone falta — como o passo 4 do diagnóstico.
        await gateway.AtualizarEnderecoAsync(semEndereco.Id, new EnderecoNoAsaas(CepLimpo, Numero), null, CancellationToken.None);
        var semCelular = await Assert.ThrowsAsync<ErroDoAsaas>(() => gateway.CriarCheckoutAsync(new NovoCheckoutNoAsaas(
            semEndereco.Id, "dev.kit Pro anual", "Plano Pro", 990m, "YEARLY", new DateOnly(2026, 12, 28), "codigo", 60,
            "https://dev.kit.page/ok", "https://dev.kit.page/cancelou", "https://dev.kit.page/expirou"), CancellationToken.None));
        Assert.Equal("O Asaas recusou o pedido (400): O campo phone deve existir para o customer informado.", semCelular.Message);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Cartao_sem_celular_e_400_com_a_mensagem_clara_e_nada_chega_ao_asaas(string? telefone)
    {
        var (api, asaas) = ComOEnderecoExigido();
        await ComPrecosAsync(api);

        var resposta = await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", Pedido(FormasDePagamentoV1.Cartao) with { Telefone = telefone });

        Assert.Equal(HttpStatusCode.BadRequest, resposta.StatusCode);
        var problema = (await resposta.Content.ReadFromJsonAsync<JsonObject>())!;
        Assert.Equal((MensagemDoCelular, CodigosDePagamentoV1.TelefoneObrigatorio), (problema["detail"]!.GetValue<string>(), problema["codigo"]!.GetValue<string>()));
        Assert.Empty(asaas.Pedidos);
        Assert.Equal(0, NoBanco(api, db => db.ComprasDePagamento.Count()));
    }

    [Fact]
    public async Task Cartao_com_cliente_novo_cria_o_cliente_com_cep_e_numero_e_abre_o_checkout()
    {
        var (api, asaas) = ComOEnderecoExigido();
        await ComPrecosAsync(api);

        var criado = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao));

        Assert.StartsWith("https://sandbox.asaas.com/checkoutSession/show?id=", criado.Url);
        var cliente = asaas.Pedidos.Single(p => p is { Metodo: "POST", Rota: "customers" }).Json!;
        Assert.Equal((CepLimpo, Numero, "11987654321"),
            (cliente["postalCode"]!.GetValue<string>(), cliente["addressNumber"]!.GetValue<string>(), cliente["mobilePhone"]!.GetValue<string>()));
        // O cliente novo já nasce com o endereço: nenhum PUT a mais.
        Assert.DoesNotContain(asaas.Pedidos, p => p.Metodo == "PUT");
        Assert.Equal(["GET customers", "GET customers", "POST customers", "POST checkouts"], asaas.Pedidos.Select(p => $"{p.Metodo} {p.Rota}"));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Cartao_com_cliente_existente_atualiza_o_endereco_antes_do_checkout(bool peloDocumento)
    {
        var (api, asaas) = ComOEnderecoExigido();
        await ComPrecosAsync(api);
        // O cliente de uma compra anterior (no Pix, sem endereço), achado pelo CPF ou pelo e-mail com o mesmo CPF.
        asaas.Clientes.Add(("cus_existente", CpfLimpo, "rui@solo.com"));
        if (!peloDocumento)
        {
            // A busca pelo CPF não acha (a lista vazia, em 200): o cliente vem pela busca do e-mail, que confere o mesmo CPF.
            asaas.FalhaEm = p => p is { Metodo: "GET", Rota: "customers" } && p.Query.Contains("cpfCnpj") ? HttpStatusCode.OK : null;
            asaas.CorpoDaFalha = """{"object":"list","hasMore":false,"data":[]}""";
        }

        var criado = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao));

        Assert.NotNull(criado.Compra);
        Assert.DoesNotContain(asaas.Pedidos, p => p is { Metodo: "POST", Rota: "customers" });
        var atualizacao = asaas.Pedidos.Single(p => p is { Metodo: "PUT", Rota: "customers/cus_existente" } && p.Json!["postalCode"] is not null).Json!;
        Assert.Equal((CepLimpo, Numero, "11987654321"),
            (atualizacao["postalCode"]!.GetValue<string>(), atualizacao["addressNumber"]!.GetValue<string>(), atualizacao["mobilePhone"]!.GetValue<string>()));
        // A ordem: o endereço vai ANTES da página do cartão, para o mesmo cliente.
        var pedidos = asaas.Pedidos.ToList();
        Assert.True(pedidos.FindIndex(p => p.Metodo == "PUT" && p.Json!["postalCode"] is not null) < pedidos.FindIndex(p => p is { Metodo: "POST", Rota: "checkouts" }));
        Assert.Equal("cus_existente", pedidos.Single(p => p is { Metodo: "POST", Rota: "checkouts" }).Json!["customer"]!.GetValue<string>());
    }

    [Fact]
    public async Task Cartao_com_a_atualizacao_do_endereco_recusada_e_502_e_nao_grava_compra()
    {
        var (api, asaas) = ComOEnderecoExigido();
        await ComPrecosAsync(api);
        asaas.Clientes.Add(("cus_existente", CpfLimpo, "rui@solo.com"));
        asaas.FalhaEm = p => p is { Metodo: "PUT", Rota: "customers/cus_existente" } ? HttpStatusCode.BadRequest : null;
        asaas.CorpoDaFalha = """{"errors":[{"code":"invalid_postalCode","description":"O CEP informado é inválido."}]}""";

        var resposta = await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", Pedido(FormasDePagamentoV1.Cartao));

        Assert.Equal(HttpStatusCode.BadGateway, resposta.StatusCode);
        Assert.Contains("O CEP informado é inválido.", (await resposta.Content.ReadFromJsonAsync<JsonObject>())!["detail"]!.GetValue<string>());
        Assert.DoesNotContain(asaas.Pedidos, p => p.Rota == "checkouts");
        Assert.Equal(0, NoBanco(api, db => db.ComprasDePagamento.Count()));
    }

    [Theory]
    [InlineData(null, Numero)]
    [InlineData(Cep, null)]
    [InlineData("", "")]
    [InlineData("0131-100", Numero)] // 7 dígitos
    [InlineData("013101000", Numero)] // 9 dígitos
    [InlineData("01310-1OO", Numero)] // letra no lugar do zero
    [InlineData(Cep, "   ")]
    [InlineData(Cep, "12345678901")] // 11 caracteres
    public async Task Cartao_sem_cep_ou_numero_validos_e_400_com_a_mensagem_clara_e_nada_chega_ao_asaas(string? cep, string? numero)
    {
        var (api, asaas) = ComOEnderecoExigido();
        await ComPrecosAsync(api);

        var resposta = await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", Pedido(FormasDePagamentoV1.Cartao) with { Cep = cep, NumeroDoEndereco = numero });

        Assert.Equal(HttpStatusCode.BadRequest, resposta.StatusCode);
        var problema = (await resposta.Content.ReadFromJsonAsync<JsonObject>())!;
        Assert.Equal((MensagemDoEndereco, CodigosDePagamentoV1.EnderecoInvalido), (problema["detail"]!.GetValue<string>(), problema["codigo"]!.GetValue<string>()));
        Assert.Empty(asaas.Pedidos);
        Assert.Equal(0, NoBanco(api, db => db.ComprasDePagamento.Count()));
    }

    /// <summary>O contrato V1 em JSON: os campos novos são <c>cep</c> e <c>numeroDoEndereco</c>, opcionais, e o S/N vale como número.</summary>
    [Fact]
    public async Task Cartao_aceita_cep_e_numero_pelos_nomes_do_contrato_json()
    {
        var (api, asaas) = ComOEnderecoExigido();
        await ComPrecosAsync(api);

        var resposta = await api.CreateClient().PostAsync("/api/pagamentos/checkout", new StringContent(
            $$"""{ "email": "rui@solo.com", "nome": "Rui Solo", "plano": "pro", "periodicidade": "anual", "documento": "{{Cpf}}", "telefone": "(11) 98765-4321", "forma": "cartao", "cep": " 01310-100 ", "numeroDoEndereco": " S/N " }""",
            Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        var cliente = asaas.Pedidos.Single(p => p is { Metodo: "POST", Rota: "customers" }).Json!;
        Assert.Equal((CepLimpo, "S/N"), (cliente["postalCode"]!.GetValue<string>(), cliente["addressNumber"]!.GetValue<string>()));
    }

    /// <summary>O Pix continua sem endereço: nem exige, nem manda ao Asaas o CEP que vier, nem atualiza o cliente existente.</summary>
    [Fact]
    public async Task Pix_continua_sem_endereco_mesmo_quando_o_cep_vem()
    {
        var (api, asaas) = ComOEnderecoExigido();
        await ComPrecosAsync(api);

        Assert.NotNull((await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix))).Pix);
        await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix, email: "lia@solo.com") with { Cep = Cep, NumeroDoEndereco = Numero });
        asaas.Clientes.Add(("cus_existente", "11222333000181", "ana@solo.com"));
        await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix, email: "ana@solo.com", documento: "11.222.333/0001-81") with { Cep = Cep, NumeroDoEndereco = Numero });
        // O celular continua opcional no Pix.
        await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix, email: "bia@solo.com", documento: "12.ABC.345/01DE-35") with { Telefone = null });

        Assert.All(asaas.Pedidos, p => Assert.DoesNotContain("postalCode", p.Corpo));
        Assert.All(asaas.Pedidos, p => Assert.DoesNotContain("addressNumber", p.Corpo));
        Assert.DoesNotContain(asaas.Pedidos, p => p.Metodo == "PUT");
        Assert.DoesNotContain("mobilePhone", asaas.Pedidos.Last(p => p is { Metodo: "POST", Rota: "customers" }).Corpo);
        Assert.Equal(4, NoBanco(api, db => db.ComprasDePagamento.Count()));
    }

    /// <summary>O checkout simulado (sem o Asaas) ignora a forma, como antes: o cartão sem endereço segue para a compra simulada.</summary>
    [Fact]
    public async Task Checkout_simulado_nao_exige_o_endereco_no_cartao()
    {
        var (api, asaas) = Nova(comChave: false);
        await ComPrecosAsync(api);

        var criado = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao) with { Cep = null, NumeroDoEndereco = null, Telefone = null });

        Assert.True(criado.Simulado);
        Assert.Empty(asaas.Pedidos);
    }
}
