using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>A tabela das Novidades (termos, item 4): a migration do SQLite, o script do Azure SQL e a revisão como token de concorrência.</summary>
public sealed class NovidadesTests : IAsyncLifetime
{
    private readonly BaseDeTeste _base = new();

    public Task InitializeAsync() => _base.InicializarAsync();

    public async Task DisposeAsync() => await _base.DisposeAsync();

    [Fact]
    public async Task A_migration_traz_a_tabela_vazia_e_nao_deixa_mudanca_de_modelo_pendente()
    {
        var (aplicadas, pendente, linhas) = await _base.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            return ((await db.Database.GetAppliedMigrationsAsync()).ToArray(), db.Database.HasPendingModelChanges(), await db.Novidades.CountAsync());
        });

        Assert.Contains(aplicadas, m => m.EndsWith("_Novidades", StringComparison.Ordinal));
        Assert.False(pendente);
        Assert.Equal(0, linhas);
    }

    [Fact]
    public async Task O_script_do_azure_sql_e_a_migration_trazem_as_mesmas_colunas()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("Novidades.sql");
        var noSqlite = await _base.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().Database
            .SqlQueryRaw<string>("SELECT name AS Value FROM pragma_table_info('Novidades')").ToListAsync());

        var colunas = BaseDeTeste.ColunasNoSqlServer("Novidades");
        foreach (var coluna in colunas)
            Assert.Contains(coluna, script);
        Assert.Equal(colunas.Count(), noSqlite.Count);
        Assert.All(noSqlite, coluna => Assert.Contains($"[{coluna}] ", script, StringComparison.Ordinal));
        Assert.Contains("CREATE UNIQUE INDEX [IX_Novidades_Versao] ON [dbo].[Novidades] ([Versao]);", script);
        Assert.Equal(["Novidades.sql"], EsquemaDoBanco.ScriptsQueTrazem(Novidades.Tabela, null));
    }

    /// <summary>A versão saiu enquanto o admin gravava outro número nela: a data é da anterior e não acompanha o número novo.</summary>
    [Fact]
    public async Task A_data_vista_durante_a_troca_do_numero_nao_passa_para_o_numero_novo()
    {
        var criada = await _base.ComAsync(sp => sp.GetRequiredService<INovidades>().CriarAsync(new EnvioDaNovidadeV1("9", "Nove"), "admin", default));
        var id = criada.Valor!.Id;
        var alterada = await _base.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            // Antes do UPDATE da alteração, outra leitura marca a 9 como publicada.
            db.SavingChanges += (_, _) => db.Database.ExecuteSqlRaw("UPDATE Novidades SET SaiuEmUtc = '2027-01-05 00:00:00', Superada = 1");
            return await sp.GetRequiredService<INovidades>().AlterarAsync(id, new EnvioDaNovidadeV1("10", "Dez", Revisao: 1), "admin", default);
        });

        Assert.Equal(("10", NovidadesV1.VaiSair, null, 2), (alterada.Valor!.Versao, alterada.Valor.Situacao, alterada.Valor.SaiuEm, alterada.Valor.Revisao));
        Assert.False(await _base.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().Novidades.Where(n => n.Id == id).Select(n => n.Superada).SingleAsync()));
    }
}
