using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>
/// As compras pelo Asaas (pagamento-asaas, item 1) na base de verdade: a migration cria a tabela, o webhook ativa a compra
/// pela aprovação de sempre uma vez só (a idempotência pelo id do evento) e o script do Azure SQL repete as colunas do modelo.
/// </summary>
public sealed class ComprasDePagamentoTests : IAsyncLifetime
{
    private readonly BaseDeTeste _base = new(new() { ["Conta:UrlDoSite"] = "https://site.test" });

    public Task InitializeAsync() => _base.InicializarAsync();

    public async Task DisposeAsync() => await _base.DisposeAsync();

    private Task<T> Com<T>(Func<IServiceProvider, Task<T>> acao) => _base.ComAsync(acao);

    private Task<int> CompraAsync(string codigo, string cobranca) => Com(async sp =>
    {
        var db = sp.GetRequiredService<DevKitPageDb>();
        db.ComprasDePagamento.Add(new CompraDePagamento
        {
            Codigo = codigo, Gateway = RegrasDosPagamentos.Asaas, Email = "rui@solo.com", Nome = "Rui", Documento = "52998224725", Plano = PlanosV1.Pro,
            Periodicidade = PlanosV1.Anual, Valor = 990m, Forma = FormasDePagamentoV1.Pix, ClienteExterno = "cus_1", CobrancaExterna = cobranca,
            CriadaEmUtc = DateTime.UtcNow, AtualizadaEmUtc = DateTime.UtcNow,
        });
        return await db.SaveChangesAsync();
    });

    private static EventoDoAsaas Evento(string id, string evento, string cobranca, string? referencia)
        => new(id, evento, new CobrancaNoEventoDoAsaas(cobranca, "cus_1", "RECEIVED", "PIX", 990m, referencia));

    [Fact]
    public async Task Pagamento_do_asaas_ativa_a_compra_uma_vez_e_o_reenvio_nao_duplica()
    {
        var codigo = RegrasDosPagamentos.NovoCodigo();
        await CompraAsync(codigo, "pay_1");

        Assert.True(await Com(sp => sp.GetRequiredService<IPagamentos>().ProcessarDoAsaasAsync(Evento("evt_1", EventosDoAsaas.PagamentoRecebido, "pay_1", codigo), default)));
        Assert.False(await Com(sp => sp.GetRequiredService<IPagamentos>().ProcessarDoAsaasAsync(Evento("evt_1", EventosDoAsaas.PagamentoRecebido, "pay_1", codigo), default)));

        var compra = await Com(sp => sp.GetRequiredService<DevKitPageDb>().ComprasDePagamento.AsNoTracking().SingleAsync());
        Assert.Equal(SituacoesDaCompraV1.Paga, compra.Situacao);
        Assert.NotNull(compra.PagaEmUtc);
        var rui = await Com(sp => sp.GetRequiredService<DevKitPageDb>().Usuarios.Include(u => u.Empresa).AsNoTracking().SingleAsync(u => u.Email == "rui@solo.com"));
        Assert.Equal((PlanosV1.Pro, true, "cus_1"), (rui.Plano, rui.Empresa!.Individual, rui.Empresa.AssinaturaExterna));
        Assert.Single(_base.Emails.Mensagens, m => m.Para == "rui@solo.com");
        Assert.Equal(["PAYMENT_RECEIVED"], await Com(sp => sp.GetRequiredService<DevKitPageDb>().EventosDePagamento.Select(e => e.Tipo).ToListAsync()));
    }

    [Fact]
    public async Task Evento_sem_cobranca_ou_de_outra_cobranca_e_registrado_sem_efeito()
    {
        Assert.True(await Com(sp => sp.GetRequiredService<IPagamentos>().ProcessarDoAsaasAsync(new EventoDoAsaas("evt_a", "PAYMENT_RECEIVED", null), default)));
        Assert.True(await Com(sp => sp.GetRequiredService<IPagamentos>().ProcessarDoAsaasAsync(Evento("evt_b", EventosDoAsaas.PagamentoRecebido, "pay_x", null), default)));

        Assert.Equal(2, await Com(sp => sp.GetRequiredService<DevKitPageDb>().EventosDePagamento.CountAsync()));
        Assert.False(await Com(sp => sp.GetRequiredService<DevKitPageDb>().Usuarios.AnyAsync(u => u.Email == "rui@solo.com")));
    }

    [Fact]
    public void Script_do_azure_sql_cria_a_tabela_com_as_colunas_e_os_indices_do_modelo()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("ComprasDePagamento.sql");

        Assert.Contains("OBJECT_ID(N'[dbo].[ComprasDePagamento]', N'U') IS NULL", script);
        foreach (var coluna in BaseDeTeste.ColunasNoSqlServer("ComprasDePagamento"))
            Assert.Contains(coluna, script);
        Assert.Contains("CREATE UNIQUE INDEX [IX_ComprasDePagamento_Codigo]", script);
        Assert.Contains("CREATE INDEX [IX_ComprasDePagamento_CobrancaExterna]", script);
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|DELETE|UPDATE|INSERT)\b", comandos); // só acrescenta
    }
}
