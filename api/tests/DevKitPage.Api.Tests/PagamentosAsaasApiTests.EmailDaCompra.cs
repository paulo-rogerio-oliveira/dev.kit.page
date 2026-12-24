using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Api.Tests;

/// <summary>
/// O que a rota anônima diz da compra paga (assinaturas-e-leads, item 6): a validade, a ativação e a situação do e-mail, com o
/// reenvio — sem o endereço, sem dizer se a conta já existia e sem encher a caixa do comprador.
/// </summary>
public sealed partial class PagamentosAsaasApiTests
{
    private static readonly ResultadoDoEnvioDeEmail FalhaTemporaria = ResultadoDoEnvioDeEmail.Falhou("fora do ar");
    private static readonly ResultadoDoEnvioDeEmail FalhaDefinitiva = ResultadoDoEnvioDeEmail.Falhou("a caixa não existe", definitiva: true);

    private static async Task<string> ReenviarAsync(ApiDeTeste api, string compra)
    {
        var resposta = await api.CreateClient().PostAsync($"/api/pagamentos/compras/{compra}/reenviar-email", null);
        Assert.Equal(HttpStatusCode.Accepted, resposta.StatusCode);
        return await resposta.Content.ReadAsStringAsync();
    }

    private static (DateOnly?, string?, string?) Resultado(CompraV1 compra) => (compra.AcessoAte, compra.Ativacao, compra.Email);

    [Theory]
    [InlineData(PlanosV1.Pro, PlanosV1.Mensal)]
    [InlineData(PlanosV1.Basico, PlanosV1.Anual)]
    public async Task A_compra_paga_diz_a_validade_a_ativacao_e_o_email_e_a_pendente_e_a_estornada_nao(string plano, string periodicidade)
    {
        var (api, _, relogio) = await LojaAsync();
        var compra = (await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix, Rui, plano: plano, periodicidade: periodicidade))).Compra!;
        Assert.Equal((null, null, null), Resultado(await CompraAsync(api, compra)));

        await PagarAsync(api, compra, "evt_paga");
        var ate = DateOnly.FromDateTime(relogio.Hoje).AddMonths(periodicidade == PlanosV1.Anual ? 12 : 1);
        Assert.Equal((ate, AtivacoesDaCompraV1.Ativada, EmailsDaCompraV1.Enviado), Resultado(await CompraAsync(api, compra)));

        await PagarAsync(api, compra, "evt_estorno", EventosDoAsaas.PagamentoEstornado);
        var estornada = await CompraAsync(api, compra);
        Assert.Equal((SituacoesDaCompraV1.Estornada, (null, null, null)), (estornada.Situacao, Resultado(estornada)));
    }

    /// <summary>Requisito NEGATIVO: quem compra pela primeira vez, quem testava e quem já tinha tempo pago recebem a mesma resposta.</summary>
    [Fact]
    public async Task A_resposta_da_compra_nao_traz_o_email_nem_diz_se_a_conta_ja_existia()
    {
        var (api, _, _) = await LojaAsync();
        await ContaDeTesteAsync(api, "bia@solo.com");
        await ComprarAsync(api, PlanosV1.Pro, email: "lia@solo.com");

        var respostas = new List<string>();
        foreach (var email in new[] { "novo@solo.com", "bia@solo.com", "lia@solo.com" })
        {
            var codigo = await ComprarAsync(api, PlanosV1.Pro, email: email);
            var json = (await api.CreateClient().GetFromJsonAsync<JsonObject>($"/api/pagamentos/compras/{codigo}"))!;
            Assert.DoesNotContain("solo.com", json.ToJsonString());
            foreach (var daCobranca in new[] { "codigo", "criadaEm", "pagaEm", "urlDaFatura" })
                json.Remove(daCobranca);
            respostas.Add(json.ToJsonString());
        }

        Assert.Single(respostas.Distinct());
        // A conta que já tinha um mês continua somando os dois: só a resposta anônima não conta isso.
        Assert.True(NoBancoRui(api, "lia@solo.com").ProPagoAteUtc > NoBancoRui(api, "novo@solo.com").ProPagoAteUtc!.Value.AddDays(20));
    }

    [Fact]
    public async Task O_reenvio_responde_igual_para_qualquer_codigo_e_so_a_compra_paga_manda_o_email()
    {
        var (api, admin, relogio) = await LojaAsync();
        var paga = await ComprarAsync(api, PlanosV1.Pro);
        var pendente = (await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix, "bia@solo.com"))).Compra!;
        var estornada = await ComprarAsync(api, PlanosV1.Pro, email: "lia@solo.com");
        await PagarAsync(api, estornada, "evt_estorno", EventosDoAsaas.PagamentoEstornado);
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        await api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@a.com");
        var daEmpresa = await ComprarAsync(api, PlanosV1.Pro, email: "ana@a.com");
        Assert.Equal((null, AtivacoesDaCompraV1.SemAtivacao, EmailsDaCompraV1.Enviado), Resultado(await CompraAsync(api, daEmpresa)));
        relogio.Adiantado = TimeSpan.FromMinutes(2);
        var antes = api.Emails.Mensagens.Count;

        var respostas = new List<string>();
        foreach (var codigo in new[] { pendente, estornada, new string('0', 32), "nao-e-codigo" })
            respostas.Add(await ReenviarAsync(api, codigo));
        Assert.Equal(antes, api.Emails.Mensagens.Count);
        respostas.Add(await ReenviarAsync(api, paga));
        respostas.Add(await ReenviarAsync(api, daEmpresa));

        Assert.Single(respostas.Distinct());
        Assert.DoesNotContain("@", respostas[0]);
        // O pedido pode não mandar nada (a espera, o limite, a compra que não é paga): o texto traz as condições, e não afirma o envio.
        Assert.Contains("Se ainda der para reenviar", respostas[0]);
        Assert.Contains($"um minuto entre um envio e outro, e cada compra tem até {RegrasDosPagamentos.MaximoDeReenviosDoEmail} reenvios", respostas[0]);
        Assert.Equal([(Rui, "/definir-senha?token="), ("ana@a.com", "suporte")],
            api.Emails.Mensagens.Skip(antes).Select(m => (m.Para, m.Texto.Contains("/definir-senha?token=", StringComparison.Ordinal) ? "/definir-senha?token=" : "suporte")));
        await EntrarPeloLinkAsync(api); // o link reenviado abre a conta
    }

    /// <summary>Os pedidos seguidos: um por minuto e no máximo cinco a mais, para ninguém encher a caixa do comprador.</summary>
    [Fact]
    public async Task O_reenvio_espera_um_minuto_e_para_no_limite_da_compra()
    {
        var (api, _, relogio) = await LojaAsync();
        var compra = await ComprarAsync(api, PlanosV1.Pro);

        await ReenviarAsync(api, compra);
        Assert.Single(api.Emails.Mensagens); // acabou de sair

        for (var pedido = 1; pedido <= RegrasDosPagamentos.MaximoDeReenviosDoEmail + 2; pedido++)
        {
            relogio.Adiantado = TimeSpan.FromMinutes(2 * pedido);
            await ReenviarAsync(api, compra);
            await ReenviarAsync(api, compra);
            Assert.Equal(1 + Math.Min(pedido, RegrasDosPagamentos.MaximoDeReenviosDoEmail), api.Emails.Mensagens.Count);
        }

        Assert.All(api.Emails.Mensagens, m => Assert.Equal(Rui, m.Para));
    }

    [Fact]
    public async Task Pedidos_ao_mesmo_tempo_mandam_um_email_so()
    {
        var (api, _, relogio) = await LojaAsync();
        var compra = await ComprarAsync(api, PlanosV1.Pro);
        relogio.Adiantado = TimeSpan.FromMinutes(2);

        await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => ReenviarAsync(api, compra)));

        Assert.Equal(2, api.Emails.Mensagens.Count);
    }

    /// <summary>O que está em nova tentativa é antecipado no MESMO envio; o que falhou de vez ganha outro.</summary>
    [Fact]
    public async Task O_email_que_nao_saiu_aparece_tentando_ou_falhou_e_o_reenvio_nao_duplica()
    {
        var (api, _, relogio) = await LojaAsync();
        api.Emails.Falha = FalhaTemporaria;
        var tentando = await ComprarAsync(api, PlanosV1.Pro);
        Assert.Equal(EmailsDaCompraV1.Tentando, (await CompraAsync(api, tentando)).Email);
        api.Emails.Falha = FalhaDefinitiva;
        var falhou = await ComprarAsync(api, PlanosV1.Pro, email: "bia@solo.com");
        Assert.Equal(EmailsDaCompraV1.Falhou, (await CompraAsync(api, falhou)).Email);
        api.Emails.Falha = null;

        await ReenviarAsync(api, tentando);
        Assert.Empty(api.Emails.Mensagens); // a espera vale também para a falha
        relogio.Adiantado = TimeSpan.FromMinutes(2);
        await ReenviarAsync(api, tentando);
        await ReenviarAsync(api, falhou);

        Assert.Equal([Rui, "bia@solo.com"], api.Emails.Mensagens.Select(m => m.Para));
        Assert.Equal((EmailsDaCompraV1.Enviado, EmailsDaCompraV1.Enviado), ((await CompraAsync(api, tentando)).Email, (await CompraAsync(api, falhou)).Email));
        Assert.Equal((1, 2), NoBanco(api, db => (db.EnviosDeEmail.Count(e => e.Destinatario == Rui), db.EnviosDeEmail.Count(e => e.Destinatario == "bia@solo.com"))));
    }

    /// <summary>Cada compra responde pelo e-mail dela: a falha da segunda não muda a primeira, que também não reenvia mais.</summary>
    [Fact]
    public async Task A_compra_seguinte_nao_muda_a_situacao_da_anterior_que_deixa_de_reenviar()
    {
        var (api, _, relogio) = await LojaAsync();
        var primeira = await ComprarAsync(api, PlanosV1.Pro);
        relogio.Adiantado = TimeSpan.FromDays(3);
        api.Emails.Falha = FalhaDefinitiva;
        var segunda = await ComprarAsync(api, PlanosV1.Pro);
        api.Emails.Falha = null;
        Assert.Equal((EmailsDaCompraV1.Enviado, EmailsDaCompraV1.Falhou), ((await CompraAsync(api, primeira)).Email, (await CompraAsync(api, segunda)).Email));

        relogio.Adiantado = TimeSpan.FromDays(4);
        await ReenviarAsync(api, primeira);
        Assert.Single(api.Emails.Mensagens);
        await ReenviarAsync(api, segunda);
        Assert.Equal(2, api.Emails.Mensagens.Count);
    }

    /// <summary>A renovação conta do período que ela renova, também quando é paga antes do vencimento.</summary>
    [Fact]
    public async Task A_renovacao_paga_diz_o_fim_do_periodo_novo()
    {
        var (api, _, relogio) = await LojaAsync();
        await AssinarNoCartaoAsync(api);
        var fim = DateOnly.FromDateTime(NoBancoRui(api).ProPagoAteUtc!.Value);
        relogio.Adiantado = TimeSpan.FromDays(25);

        await AvisarAsync(api, DoCartao("evt_renova", EventosDoAsaas.PagamentoConfirmado, "pay_sub_1_2", "sub_1"));

        var renovacao = NoBanco(api, db => db.ComprasDePagamento.AsNoTracking().OrderByDescending(c => c.Id).First());
        Assert.NotNull(renovacao.AssinaturaId);
        Assert.Equal((fim.AddMonths(1), AtivacoesDaCompraV1.Ativada, EmailsDaCompraV1.Enviado), Resultado(await CompraAsync(api, renovacao.Codigo)));
        Assert.Equal(DateOnly.FromDateTime(NoBancoRui(api).ProPagoAteUtc!.Value), (await CompraAsync(api, renovacao.Codigo)).AcessoAte);
    }

    [Fact]
    public async Task O_reenvio_tem_limite_por_ip()
    {
        var (api, _, _) = await LojaAsync(new() { ["Conta:LimitePorMinuto"] = "2" });
        var anonimo = api.CreateClient();
        var respostas = new List<HttpStatusCode>();
        for (var i = 0; i < 3; i++)
            respostas.Add((await anonimo.PostAsync($"/api/pagamentos/compras/{new string((char)('0' + i), 32)}/reenviar-email", null)).StatusCode);

        Assert.Equal([HttpStatusCode.Accepted, HttpStatusCode.Accepted, HttpStatusCode.TooManyRequests], respostas);
    }
}
