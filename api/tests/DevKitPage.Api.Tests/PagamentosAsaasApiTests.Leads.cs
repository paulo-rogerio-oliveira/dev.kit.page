using System.Net;
using System.Net.Http.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Api.Tests;

/// <summary>O lead de quem compra pelo Asaas (assinaturas-e-leads, item 5): a compra, a renovação, o cancelamento, o estorno e a volta.</summary>
public sealed partial class PagamentosAsaasApiTests
{
    private static Lead LeadDe(ApiDeTeste api, string email = Rui) => NoBanco(api, db => db.Leads.AsNoTracking().Single(l => l.Email == email));

    private static string Etapa(Lead lead) => RegrasDosLeads.Resumo(lead).Etapa;

    [Fact]
    public async Task O_lead_acompanha_a_compra_o_cancelamento_e_a_volta_e_a_renovacao_nao_conta()
    {
        var (api, _, relogio) = await LojaAsync();
        await ComprarAsync(api, PlanosV1.Pro);
        var comprou = LeadDe(api);
        Assert.Equal((EtapasDoLeadV1.Comprou, true), (Etapa(comprou), comprou.IniciouCompraEmUtc <= comprou.ComprouEmUtc));
        Assert.Equal((null, null, null), (comprou.PediuTesteEmUtc, comprou.BaixouEmUtc, comprou.AceiteDoTesteEmUtc)); // comprar não prova as outras
        Assert.DoesNotContain(CpfLimpo, System.Text.Json.JsonSerializer.Serialize(comprou));

        var rui = await EntrarPeloLinkAsync(api);
        relogio.Adiantado = TimeSpan.FromDays(2);
        Assert.Equal(HttpStatusCode.OK, (await CancelarAsync(rui, "ficou caro")).StatusCode);
        Assert.Equal((EtapasDoLeadV1.Cancelou, comprou.ComprouEmUtc), (Etapa(LeadDe(api)), LeadDe(api).ComprouEmUtc));

        relogio.Adiantado = TimeSpan.FromDays(4);
        await ComprarAsync(api, PlanosV1.Pro);
        var voltou = LeadDe(api);
        Assert.Equal((EtapasDoLeadV1.Comprou, null, comprou.IniciouCompraEmUtc), (Etapa(voltou), voltou.CancelouEmUtc, voltou.IniciouCompraEmUtc));
        Assert.True(voltou.ComprouEmUtc > comprou.ComprouEmUtc);
    }

    /// <summary>A renovação do cartão não é uma compra nova: não muda a data, e não recria o lead que o admin excluiu.</summary>
    [Fact]
    public async Task A_renovacao_nao_muda_nem_recria_o_lead_e_a_compra_e_a_conta_ficam_na_exclusao()
    {
        var (api, admin, relogio) = await LojaAsync();
        await AssinarNoCartaoAsync(api);
        var antes = LeadDe(api);
        relogio.Adiantado = TimeSpan.FromDays(28);

        await AvisarAsync(api, DoCartao("evt_renova", EventosDoAsaas.PagamentoConfirmado, "pay_sub_1_2", "sub_1"));
        Assert.Equal((antes.ComprouEmUtc, antes.UltimaAtividadeEmUtc), (LeadDe(api).ComprouEmUtc, LeadDe(api).UltimaAtividadeEmUtc));
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/admin/leads/{antes.Id}")).StatusCode);
        relogio.Adiantado = TimeSpan.FromDays(58);
        await AvisarAsync(api, DoCartao("evt_renova_2", EventosDoAsaas.PagamentoConfirmado, "pay_sub_1_3", "sub_1"));

        Assert.Equal((0, 3, 1, 1), NoBanco(api, db => (db.Leads.Count(), db.ComprasDePagamento.Count(c => c.Situacao == SituacoesDaCompraV1.Paga), db.Assinaturas.Count(), db.Usuarios.Count(u => u.Email == Rui))));
    }

    /// <summary>O cancelamento que chega pelo webhook: o estorno e a remoção no painel do Asaas.</summary>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task O_estorno_e_a_remocao_no_painel_do_asaas_marcam_o_cancelamento_no_lead(bool estorno)
    {
        var (api, _, _) = await LojaAsync();
        await AssinarNoCartaoAsync(api);

        await AvisarAsync(api, estorno
            ? DoCartao("evt_fim", EventosDoAsaas.PagamentoEstornado, "pay_sub_1_1", "sub_1")
            : DaAssinatura("evt_fim", EventosDoAsaas.AssinaturaRemovida, "sub_1"));

        Assert.Equal(EtapasDoLeadV1.Cancelou, Etapa(LeadDe(api)));
    }

    /// <summary>Critério 2 na compra: sem a tabela dos leads, o checkout abre, o webhook ativa a conta e o cancelamento é gravado.</summary>
    [Fact]
    public async Task Sem_conseguir_registrar_o_lead_a_compra_e_o_cancelamento_concluem()
    {
        var (api, admin, _) = await LojaAsync();
        NoBanco(api, db => db.Database.ExecuteSqlRaw("DROP TABLE Leads"));

        await ComprarAsync(api, PlanosV1.Pro);

        var rui = await EntrarPeloLinkAsync(api);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
        Assert.Equal(HttpStatusCode.OK, (await CancelarAsync(rui)).StatusCode);
        Assert.Equal(SituacoesDaAssinaturaV1.Cancelada, NoBanco(api, db => db.Assinaturas.Single().Situacao));
    }

    /// <summary>O checkout que o Asaas recusou não abriu nada: não é uma compra iniciada.</summary>
    [Fact]
    public async Task O_checkout_recusado_nao_vira_lead()
    {
        var (api, _, _) = await LojaAsync();
        var recusado = await api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", Pedido(FormasDePagamentoV1.Pix, documento: "111.111.111-11"));

        Assert.Equal(HttpStatusCode.BadRequest, recusado.StatusCode);
        Assert.Equal(0, NoBanco(api, db => db.Leads.Count()));
    }
}
