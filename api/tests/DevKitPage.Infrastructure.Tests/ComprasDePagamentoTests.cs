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

    /// <summary>A falha ao gravar o envio do e-mail não é "já processado": o Asaas tem de reenviar o evento da compra paga.</summary>
    [Fact]
    public async Task Pagamento_com_a_gravacao_do_envio_falhando_nao_se_perde_e_o_reenvio_ativa_a_compra()
    {
        var codigo = RegrasDosPagamentos.NovoCodigo();
        await CompraAsync(codigo, "pay_1");
        Task<bool> Avisar() => Com(sp => sp.GetRequiredService<IPagamentos>().ProcessarDoAsaasAsync(Evento("evt_1", EventosDoAsaas.PagamentoRecebido, "pay_1", codigo), default));
        await Com(sp => sp.GetRequiredService<DevKitPageDb>().Database.ExecuteSqlRawAsync("ALTER TABLE EnviosDeEmail RENAME TO EnviosGuardados"));

        await Assert.ThrowsAsync<DbUpdateException>(Avisar);

        Assert.False(await Com(sp => sp.GetRequiredService<DevKitPageDb>().EventosDePagamento.AnyAsync()));
        Assert.Equal(SituacoesDaCompraV1.Pendente, await Com(sp => sp.GetRequiredService<DevKitPageDb>().ComprasDePagamento.Select(c => c.Situacao).SingleAsync()));
        await Com(sp => sp.GetRequiredService<DevKitPageDb>().Database.ExecuteSqlRawAsync("ALTER TABLE EnviosGuardados RENAME TO EnviosDeEmail"));
        Assert.True(await Avisar());
        Assert.Single(_base.Emails.Mensagens, m => m.Para == "rui@solo.com");
    }

    /// <summary>A duplicidade REAL continua inofensiva: o mesmo evento em pedidos simultâneos é processado uma vez, sem erro.</summary>
    [Fact]
    public async Task O_mesmo_evento_em_pedidos_simultaneos_e_processado_uma_vez_sem_erro()
    {
        var codigo = RegrasDosPagamentos.NovoCodigo();
        await CompraAsync(codigo, "pay_1");

        var respostas = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => Task.Run(() =>
            Com(sp => sp.GetRequiredService<IPagamentos>().ProcessarDoAsaasAsync(Evento("evt_1", EventosDoAsaas.PagamentoRecebido, "pay_1", codigo), default)))));

        Assert.Single(respostas, processado => processado);
        Assert.Single(_base.Emails.Mensagens);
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
        // Vêm depois: a Ativacao, do PeriodoPago.sql, as da assinatura, do Assinaturas.sql, e a da troca, do TrocasDeForma.sql.
        string[] depois = ["[Ativacao]", "[Recorrente]", "[AssinaturaId]", "[RenovaDeUtc]", "[CheckoutExterno]", "[AssinaturaExterna]", "[RemocaoPedidaEmUtc]", "[TrocaId]"];
        foreach (var coluna in BaseDeTeste.ColunasNoSqlServer("ComprasDePagamento").Where(c => !depois.Any(d => c.StartsWith(d, StringComparison.Ordinal))))
            Assert.Contains(coluna, script);
        Assert.Contains("CREATE UNIQUE INDEX [IX_ComprasDePagamento_Codigo]", script);
        Assert.Contains("CREATE INDEX [IX_ComprasDePagamento_CobrancaExterna]", script);
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|DELETE|UPDATE|INSERT)\b", comandos); // só acrescenta
    }
}
