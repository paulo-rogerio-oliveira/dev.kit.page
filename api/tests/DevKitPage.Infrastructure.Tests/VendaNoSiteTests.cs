using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>
/// A Venda no site na base (bugs-v9, item 3): a migration e o script do Azure SQL, a gravação com a auditoria, e a base SEM a tabela
/// (o script ainda não aplicado) — tudo continua à venda e só a gravação é recusada, com o script a aplicar.
/// </summary>
public sealed class VendaNoSiteTests : IAsyncLifetime
{
    private readonly BaseDeTeste _base = new();

    public Task InitializeAsync() => _base.InicializarAsync();

    public async Task DisposeAsync() => await _base.DisposeAsync();

    private Task<T> Venda<T>(Func<IVendaNoSite, Task<T>> acao) => _base.ComAsync(sp => acao(sp.GetRequiredService<IVendaNoSite>()));

    [Fact]
    public async Task A_migration_traz_a_tabela_vazia_e_nao_deixa_mudanca_de_modelo_pendente()
    {
        var (aplicadas, pendente, linhas) = await _base.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            return ((await db.Database.GetAppliedMigrationsAsync()).ToArray(), db.Database.HasPendingModelChanges(), await db.ItensDaVenda.CountAsync());
        });

        Assert.Contains(aplicadas, m => m.EndsWith("_VendaNoSite", StringComparison.Ordinal));
        Assert.False(pendente);
        Assert.Equal(0, linhas);
    }

    [Fact]
    public void Script_do_azure_sql_cria_a_tabela_do_modelo_e_so_acrescenta()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("VendaNoSite.sql");

        Assert.Contains("IF OBJECT_ID(N'[dbo].[VendaNoSite]', N'U') IS NULL", script);
        foreach (var coluna in BaseDeTeste.ColunasNoSqlServer("VendaNoSite"))
            Assert.Contains(coluna, script);
        Assert.Contains("CREATE UNIQUE INDEX [IX_VendaNoSite_Tipo_Chave] ON [dbo].[VendaNoSite] ([Tipo], [Chave]);", script);
        Assert.Equal(["VendaNoSite.sql"], EsquemaDoBanco.ScriptsQueTrazem(VendaNoSite.Tabela, null));
    }

    [Fact]
    public async Task So_o_que_muda_ganha_linha_e_auditoria_e_religar_guarda_quem_religou()
    {
        var desligada = await Venda(v => v.AlterarAsync(new AlteracaoDaVendaV1([PlanosV1.Basico], [FormasDePagamentoV1.Pix]), "admin", default));
        Assert.NotNull(desligada.Valor);
        var linhas = await _base.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().ItensDaVenda.AsNoTracking().OrderBy(i => i.Id).ToListAsync());
        Assert.Equal([(RegrasDaVenda.Plano, PlanosV1.Pro, false, "admin"), (RegrasDaVenda.Forma, FormasDePagamentoV1.Cartao, false, "admin")],
            linhas.Select(i => (i.Tipo, i.Chave, i.Ligado, i.AlteradoPor)));
        Assert.All(linhas, i => Assert.Equal(_base.Relogio.Agora.UtcDateTime, i.AlteradoEmUtc));

        _base.Relogio.Agora = _base.Relogio.Agora.AddMinutes(5);
        await Venda(v => v.AlterarAsync(new AlteracaoDaVendaV1(PlanosV1.Todos.ToArray(), [FormasDePagamentoV1.Pix]), "outro.admin", default));
        var oferta = await Venda(v => v.OfertaAsync(default));
        Assert.Equal(PlanosV1.Todos, oferta.Planos);
        Assert.Equal([FormasDePagamentoV1.Pix], oferta.Formas);
        var pro = await _base.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().ItensDaVenda.AsNoTracking().SingleAsync(i => i.Chave == PlanosV1.Pro));
        Assert.Equal((true, "outro.admin", _base.Relogio.Agora.UtcDateTime), (pro.Ligado, pro.AlteradoPor, pro.AlteradoEmUtc));
    }

    /// <summary>
    /// O Azure SQL sem o <c>VendaNoSite.sql</c>: a verificação da subida aponta a tabela, a leitura pública e o checkout seguem vendendo
    /// tudo (sem 500), e a gravação do admin é recusada com o script a aplicar.
    /// </summary>
    [Fact]
    public async Task Sem_a_tabela_tudo_continua_a_venda_e_so_a_gravacao_e_recusada_com_o_script()
    {
        var esquema = _base.Servicos.GetRequiredService<EsquemaDoBanco>();
        await _base.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            await db.Database.ExecuteSqlRawAsync("DROP TABLE VendaNoSite");
            await esquema.VerificarAsync(db, NullLogger.Instance);
            return 0;
        });
        Assert.False(esquema.TemATabela(VendaNoSite.Tabela));

        var oferta = await Venda(v => v.OfertaAsync(default));
        Assert.Equal(PlanosV1.Todos, oferta.Planos);
        Assert.Equal(FormasDePagamentoV1.AVenda, oferta.Formas);
        Assert.All((await Venda(v => v.LerAsync(default))).Planos, p => Assert.True(p.Ligado));

        var gravacao = await Venda(v => v.AlterarAsync(new AlteracaoDaVendaV1([PlanosV1.Basico], [FormasDePagamentoV1.Pix]), "admin", default));
        Assert.Equal(FalhaNaGestao.Conflito, gravacao.Falha);
        Assert.Contains("api/scripts/sqlserver/VendaNoSite.sql", gravacao.Mensagem, StringComparison.Ordinal);
    }
}
