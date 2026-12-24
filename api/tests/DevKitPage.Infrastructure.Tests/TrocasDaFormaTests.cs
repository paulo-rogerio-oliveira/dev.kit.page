using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>A troca da forma de pagamento (assinaturas-e-leads, item 11) na base de verdade: a migration sobre a assinatura que já existia, a troca aberta única e o script do Azure SQL.</summary>
public sealed class TrocasDaFormaTests
{
    /// <summary>A assinatura da versão anterior continua igual depois da migration, e a API anterior ainda grava sem as colunas novas.</summary>
    [Fact]
    public async Task Migration_so_acrescenta_e_a_gravacao_da_versao_anterior_continua_valendo()
    {
        const string Forma = "INSERT INTO FormasDaAssinatura (AssinaturaId, Forma, AssinaturaExterna, FinalDoCartao, Compra, InicioEmUtc, FimEmUtc) VALUES (1, 'cartao', {0}, '2220', 'c1', '2026-12-01', {1})";
        await using var b = new BaseDeTeste();
        await b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            await db.GetService<IMigrator>().MigrateAsync("20261223180000_Leads");
            await UsuarioDaBaseAntiga.InserirAsync(db, "rui@solo.com");
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO Assinaturas (Id, UsuarioId, Plano, Periodicidade, Valor, Situacao, ClienteExterno, PeriodoAteUtc, CriadaEmUtc, AtualizadaEmUtc, CanceladaPor, MotivoDoCancelamento)
                SELECT 1, Id, 'pro', 'mensal', '99.9', 'ativa', 'cus_1', '2027-01-23', '2026-12-01', '2026-12-01', '', '' FROM Usuarios WHERE Login = 'rui@solo.com'
                """);
            return await db.Database.ExecuteSqlRawAsync(Forma, "sub_1", null!);
        });

        await b.InicializarAsync();

        var (formas, assinatura, trocas, pendentes) = await b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            await db.Database.ExecuteSqlRawAsync(Forma, "sub_0", "2026-12-01"); // a API anterior, durante a publicação
            return (await db.FormasDaAssinatura.AsNoTracking().OrderBy(f => f.Id).ToListAsync(), await db.Assinaturas.AsNoTracking().SingleAsync(), await db.TrocasDeForma.CountAsync(),
                db.Database.HasPendingModelChanges());
        });
        Assert.Equal((0, false, 99.9m, SituacoesDaAssinaturaV1.Ativa), (trocas, pendentes, assinatura.Valor, assinatura.Situacao));
        Assert.Equal(["sub_1", "sub_0"], formas.Select(f => f.AssinaturaExterna));
        Assert.All(formas, f => Assert.Equal((string.Empty, 0, string.Empty, (DateTime?)null), (f.BandeiraDoCartao, f.TentativasDeRemocao, f.ErroDaRemocao, f.AjustePedidoEmUtc)));
    }

    /// <summary>O banco só aceita uma troca aberta por assinatura; o histórico não tem limite.</summary>
    [Fact]
    public async Task So_uma_troca_aberta_por_assinatura()
    {
        await using var b = new BaseDeTeste();
        await b.InicializarAsync();
        await b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            db.Assinaturas.Add(new Assinatura { Usuario = new Usuario { Login = "rui@solo.com", Email = "rui@solo.com", Papel = Papeis.Dev } });
            return await db.SaveChangesAsync();
        });
        Task<int> TrocaAsync(DateTime? fim) => b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            db.TrocasDeForma.Add(new TrocaDeForma { AssinaturaId = await db.Assinaturas.Select(a => a.Id).SingleAsync(), De = "pix", Para = "cartao", EncerradaEmUtc = fim });
            return await db.SaveChangesAsync();
        });

        Assert.Equal((1, 1, 1), (await TrocaAsync(DateTime.UtcNow), await TrocaAsync(DateTime.UtcNow), await TrocaAsync(null)));
        await Assert.ThrowsAsync<DbUpdateException>(() => TrocaAsync(null));
    }

    [Fact]
    public void Script_do_azure_sql_cria_a_tabela_as_colunas_e_os_indices_do_modelo()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("TrocasDeForma.sql");
        var bloco = script[script.IndexOf("CREATE TABLE [dbo].[TrocasDeForma]", StringComparison.Ordinal)..];
        bloco = bloco[..bloco.IndexOf(");", StringComparison.Ordinal)];
        Assert.Equal(BaseDeTeste.ColunasNoSqlServer("TrocasDeForma"), bloco.Split('\n').Select(l => l.Trim().TrimEnd(',')).Where(l => l.StartsWith('[')));
        Assert.Equal(["TrocasDeForma.sql"], EsquemaDoBanco.ScriptsQueTrazem("TrocasDeForma", null)); // o que o /health indica

        foreach (var (tabela, coluna) in new[] { ("FormasDaAssinatura", "BandeiraDoCartao"), ("FormasDaAssinatura", "TentativasDeRemocao"), ("FormasDaAssinatura", "ErroDaRemocao"),
            ("FormasDaAssinatura", "AjustePedidoEmUtc"), ("ComprasDePagamento", "TrocaId") })
        {
            Assert.Contains($"IF COL_LENGTH(N'[dbo].[{tabela}]', N'{coluna}') IS NULL", script);
            var semRestricao = Regex.Replace(script, @" CONSTRAINT \[DF_\w+\]", string.Empty);
            Assert.Contains($"ADD {BaseDeTeste.ColunasNoSqlServer(tabela).Single(c => c.StartsWith($"[{coluna}]", StringComparison.Ordinal))}", semRestricao);
            Assert.Equal(["TrocasDeForma.sql"], EsquemaDoBanco.ScriptsQueTrazem(tabela, coluna));
        }

        using var db = new DevKitPageDb(new DbContextOptionsBuilder<DevKitPageDb>().UseSqlServer("Server=.;Database=modelo").Options);
        var doModelo = Regex.Matches(db.Database.GenerateCreateScript(), @"CREATE (?:UNIQUE )?INDEX \[IX_(?:TrocasDeForma_|ComprasDePagamento_Troca)[^;]*;").Select(m => m.Value).ToArray();
        Assert.Equal(2, doModelo.Length);
        var semEsquema = script.Replace("[dbo].", string.Empty, StringComparison.Ordinal);
        Assert.All(doModelo, indice => Assert.Contains(indice, semEsquema));
    }
}
