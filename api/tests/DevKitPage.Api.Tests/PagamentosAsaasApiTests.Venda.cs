using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Api.Tests;

/// <summary>
/// A Venda no site (bugs-v9, item 3), ponta a ponta com o Asaas de mentira: só o admin lê e grava; o desligado some da leitura
/// pública (os planos em /api/planos/precos, as formas em /api/pagamentos/configuracao) e a compra NOVA dele é recusada, mesmo pedida
/// direto à API; o teto da configuração vale; nunca fica tudo desligado; e quem já assina segue renovando, trocando a forma e com o
/// acesso.
/// </summary>
public sealed partial class PagamentosAsaasApiTests
{
    private static Task<HttpResponseMessage> GravarVendaAsync(HttpClient cliente, string[]? planos, string[]? formas)
        => cliente.PutAsJsonAsync("/api/planos/venda", new AlteracaoDaVendaV1(planos, formas));

    private static async Task<VendaDoSiteV1> VendaGravadaAsync(HttpClient admin, string[] planos, string[] formas)
    {
        var resposta = await GravarVendaAsync(admin, planos, formas);
        Assert.True(resposta.StatusCode == HttpStatusCode.OK, await resposta.Content.ReadAsStringAsync());
        return (await resposta.Content.ReadFromJsonAsync<VendaDoSiteV1>())!;
    }

    private static (string Id, bool Ligado, bool Permitido, string? Por)[] Itens(IEnumerable<ItemDaVendaV1> itens)
        => itens.Select(i => (i.Id, i.Ligado, i.Permitido, i.AlteradoPor)).ToArray();

    private static async Task<IReadOnlyList<string>?> PlanosPublicosAsync(ApiDeTeste api)
        => (await api.CreateClient().GetFromJsonAsync<PrecosDosPlanosV1>("/api/planos/precos"))!.AVenda;

    private static async Task<IReadOnlyList<string>> FormasPublicasAsync(ApiDeTeste api)
        => (await api.CreateClient().GetFromJsonAsync<ConfiguracaoDoCheckoutV1>("/api/pagamentos/configuracao"))!.Formas;

    private static async Task<(HttpStatusCode Status, string? Codigo, string Detalhe)> RecusaAsync(HttpResponseMessage resposta)
    {
        var corpo = (await resposta.Content.ReadFromJsonAsync<JsonObject>())!;
        return (resposta.StatusCode, corpo["codigo"]?.GetValue<string>(), corpo["detail"]?.GetValue<string>() ?? string.Empty);
    }

    [Fact]
    public async Task Venda_no_site_so_o_admin_le_e_grava_e_dev_gestor_e_anonimo_sao_recusados()
    {
        var (api, _) = Nova();
        var admin = await api.AdminAsync();
        var (dev, _) = await api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var gestor = await api.GestorAsync(admin, empresa.Id, "gestor.a");
        var anonimo = api.CreateClient();
        string[] planos = [PlanosV1.Basico];
        string[] formas = [FormasDePagamentoV1.Pix];

        Assert.Equal(HttpStatusCode.Forbidden, (await dev.GetAsync("/api/planos/venda")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await gestor.GetAsync("/api/planos/venda")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonimo.GetAsync("/api/planos/venda")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await GravarVendaAsync(dev, planos, formas)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await GravarVendaAsync(gestor, planos, formas)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await GravarVendaAsync(anonimo, planos, formas)).StatusCode);

        // NEGATIVO: nada do que foi recusado mudou a venda.
        Assert.Equal(PlanosV1.Todos, await PlanosPublicosAsync(api));
        Assert.Equal(FormasDePagamentoV1.AVenda, await FormasPublicasAsync(api));
        Assert.Empty(NoBanco(api, db => db.ItensDaVenda.AsNoTracking().ToList()));
    }

    [Fact]
    public async Task Admin_grava_a_venda_com_a_auditoria_e_a_leitura_publica_mostra_so_o_ligado()
    {
        var (api, _) = Nova();
        var admin = await api.AdminAsync();

        // Antes de qualquer gravação, tudo à venda, como antes do recurso, e sem autor.
        var inicial = (await admin.GetFromJsonAsync<VendaDoSiteV1>("/api/planos/venda"))!;
        Assert.Equal([(PlanosV1.Basico, true, true, null), (PlanosV1.Pro, true, true, null)], Itens(inicial.Planos));
        Assert.Equal([(FormasDePagamentoV1.Pix, true, true, null), (FormasDePagamentoV1.Cartao, true, true, null)], Itens(inicial.Formas));

        var gravada = await VendaGravadaAsync(admin, [" Basico "], [FormasDePagamentoV1.Pix]);
        Assert.Equal([(PlanosV1.Basico, true, true, null), (PlanosV1.Pro, false, true, "admin")], Itens(gravada.Planos));
        Assert.Equal([(FormasDePagamentoV1.Pix, true, true, null), (FormasDePagamentoV1.Cartao, false, true, "admin")], Itens(gravada.Formas));
        var quando = gravada.Planos.Single(p => p.Id == PlanosV1.Pro).AlteradoEm;
        Assert.NotNull(quando);

        // A leitura pública: os preços dizem os planos à venda e a configuração do checkout, as formas.
        Assert.Equal([PlanosV1.Basico], await PlanosPublicosAsync(api));
        Assert.Equal([FormasDePagamentoV1.Pix], await FormasPublicasAsync(api));

        // Gravar o mesmo não reescreve a auditoria; religar devolve à venda, com o autor da religação.
        Assert.Equal(quando, (await VendaGravadaAsync(admin, [PlanosV1.Basico], [FormasDePagamentoV1.Pix])).Planos.Single(p => p.Id == PlanosV1.Pro).AlteradoEm);
        var religada = await VendaGravadaAsync(admin, [PlanosV1.Pro, PlanosV1.Basico], [FormasDePagamentoV1.Cartao, FormasDePagamentoV1.Pix]);
        Assert.All(religada.Planos.Concat(religada.Formas), i => Assert.True(i.Ligado));
        Assert.Equal(PlanosV1.Todos, await PlanosPublicosAsync(api));
        Assert.Equal(FormasDePagamentoV1.AVenda, await FormasPublicasAsync(api));
    }

    [Fact]
    public async Task Nao_deixa_desligar_tudo_nem_ligar_forma_fora_do_teto_e_a_recusa_nao_grava_nada()
    {
        var (api, _) = Nova(formas: "PIX");
        var admin = await api.AdminAsync();

        // O cartão fora de Pagamentos:Asaas:Formas aparece não permitido, e a leitura pública já não o tem.
        var venda = (await admin.GetFromJsonAsync<VendaDoSiteV1>("/api/planos/venda"))!;
        Assert.Equal((FormasDePagamentoV1.Cartao, false), (venda.Formas[1].Id, venda.Formas[1].Permitido));
        Assert.Equal([FormasDePagamentoV1.Pix], await FormasPublicasAsync(api));

        var semPlano = await RecusaAsync(await GravarVendaAsync(admin, [], [FormasDePagamentoV1.Pix]));
        Assert.Equal((HttpStatusCode.BadRequest, VendaNoSiteV1.CodigoNadaAVenda), (semPlano.Status, semPlano.Codigo));
        Assert.Contains("ao menos um plano", semPlano.Detalhe, StringComparison.Ordinal);
        var semForma = await RecusaAsync(await GravarVendaAsync(admin, [PlanosV1.Pro], []));
        Assert.Equal((HttpStatusCode.BadRequest, VendaNoSiteV1.CodigoNadaAVenda), (semForma.Status, semForma.Codigo));
        Assert.Contains("ao menos uma forma", semForma.Detalhe, StringComparison.Ordinal);
        var foraDoTeto = await RecusaAsync(await GravarVendaAsync(admin, [PlanosV1.Pro], [FormasDePagamentoV1.Cartao]));
        Assert.Equal((HttpStatusCode.BadRequest, VendaNoSiteV1.CodigoFormaForaDaConfiguracao), (foraDoTeto.Status, foraDoTeto.Codigo));
        Assert.Contains("Pagamentos:Asaas:Formas", foraDoTeto.Detalhe, StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.BadRequest, (await GravarVendaAsync(admin, ["ouro"], [FormasDePagamentoV1.Pix])).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await GravarVendaAsync(admin, [PlanosV1.Pro], [FormasDePagamentoV1.Boleto])).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await GravarVendaAsync(admin, [PlanosV1.Pro, PlanosV1.Pro], [FormasDePagamentoV1.Pix])).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await GravarVendaAsync(admin, null, [FormasDePagamentoV1.Pix])).StatusCode);

        // NEGATIVO: nenhuma recusa gravou; tudo continua à venda.
        Assert.Empty(NoBanco(api, db => db.ItensDaVenda.AsNoTracking().ToList()));
        Assert.Equal(PlanosV1.Todos, await PlanosPublicosAsync(api));

        // Dentro do teto, deixar só o Pix e só o Pro vale.
        Assert.False((await VendaGravadaAsync(admin, [PlanosV1.Pro], [FormasDePagamentoV1.Pix])).Planos[0].Ligado);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Compra_nova_de_plano_ou_forma_desligados_e_recusada_mesmo_pedida_direto_a_api(bool comAsaas)
    {
        var (api, asaas) = Nova(comChave: comAsaas);
        var admin = await ComPrecosAsync(api);
        await VendaGravadaAsync(admin, [PlanosV1.Basico], [FormasDePagamentoV1.Pix]);
        var clientes = asaas.Pedidos.Count;

        // O Pro desligado: 409 com o código e a saída, nas duas formas e também pelo valor antigo do plano.
        foreach (var forma in new[] { FormasDePagamentoV1.Pix, FormasDePagamentoV1.Cartao })
        {
            var pro = await RecusaAsync(await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", Pedido(forma, plano: PlanosV1.Pro)));
            Assert.Equal((HttpStatusCode.Conflict, VendaNoSiteV1.CodigoPlanoForaDaVenda), (pro.Status, pro.Codigo));
            Assert.Equal("O plano Pro não está à venda no site agora. Escolha o Básico.", pro.Detalhe);
        }

        // O cartão desligado: 400 forma-desabilitada, dizendo qual forma vale.
        var cartao = await RecusaAsync(await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout",
            Pedido(FormasDePagamentoV1.Cartao, plano: PlanosV1.Basico, periodicidade: PlanosV1.Mensal)));
        Assert.Equal((HttpStatusCode.BadRequest, CodigosDePagamentoV1.FormaDesabilitada), (cartao.Status, cartao.Codigo));
        Assert.Equal("O Cartão de crédito não está à venda no site agora. Escolha a forma de pagamento: pix.", cartao.Detalhe);

        // NEGATIVO: nenhuma recusa chegou ao Asaas nem gravou compra.
        Assert.Equal(clientes, asaas.Pedidos.Count);
        Assert.Empty(NoBanco(api, db => db.ComprasDePagamento.AsNoTracking().ToList()));

        // O que está à venda continua comprando.
        var basico = await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix, plano: PlanosV1.Basico, periodicidade: PlanosV1.Mensal));
        Assert.Equal((PlanosV1.Basico, (decimal?)49.90m), (basico.Plano, basico.Valor));
    }

    [Fact]
    public async Task Quem_ja_assina_no_pix_segue_renovando_com_o_pix_e_o_pro_desligados_e_nada_e_cancelado()
    {
        var (api, admin, _, rui, fim, token) = await ComAvisoAsync();
        var remocoes = Pedidos("DELETE", "subscriptions") + Pedidos("DELETE", "payments");

        await VendaGravadaAsync(admin, [PlanosV1.Basico], [FormasDePagamentoV1.Cartao]);

        // Desligar não cancela nem muda nada: a assinatura segue ativa no Pix e no Pro, e o acesso também.
        var conta = (await AssinaturaDaContaAsync(rui))!;
        Assert.Equal((SituacoesDaAssinaturaV1.Ativa, FormasDePagamentoV1.Pix, PlanosV1.Pro), (conta.Situacao, conta.Forma, conta.Plano));
        Assert.Equal(PlanosV1.Pro, NoBancoRui(api).Plano);
        foreach (var rota in RotasDoPro)
            Assert.NotEqual(HttpStatusCode.Forbidden, (await rui.GetAsync(rota)).StatusCode);
        Assert.Equal(remocoes, Pedidos("DELETE", "subscriptions") + Pedidos("DELETE", "payments"));

        // A renovação pelo link do e-mail cobra o Pix do Pro e soma o período, mesmo fora da venda.
        var aberta = await AbertaAsync(api, token);
        Assert.Equal((PlanosV1.Pro, 100m), (aberta.Plano, aberta.Valor));
        await PagarAsync(api, aberta.Compra!, "evt_renovacao_fora_da_venda");
        Assert.Equal(fim.AddMonths(1).Date, Fim(api).Date);
    }

    [Fact]
    public async Task Quem_ja_assina_no_cartao_troca_para_o_pix_desligado_e_mantem_o_pro_desligado()
    {
        var (api, admin, _, rui, fim) = await AssinanteAsync(Cartao);

        await VendaGravadaAsync(admin, [PlanosV1.Basico], [FormasDePagamentoV1.Cartao]);
        await ContinuaIgualAsync(api, rui, Cartao, fim);

        // A troca da forma da assinatura que já existe não é compra nova: vai para o Pix mesmo com ele fora da venda.
        var trocada = await TrocarAsync(rui, Pix);
        Assert.Equal(Pix, trocada.Forma);
        await ContinuaIgualAsync(api, rui, Pix, fim);
        Assert.Equal(PlanosV1.Pro, NoBancoRui(api).Plano);
    }
}
