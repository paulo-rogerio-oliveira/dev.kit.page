using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>
/// Os produtos do usuário (projeto login-sinc, item 1) na base de verdade: a migration, o script do Azure SQL com as colunas do
/// modelo e duas máquinas gravando a mesma versão ao mesmo tempo.
/// </summary>
public sealed class ProdutosDoUsuarioTests
{
    private static EnvioDeProdutoV1 Envio(int? versao = null) => new("Alfa", [], versao);

    [Fact]
    public void Script_do_azure_sql_cria_a_tabela_com_as_colunas_e_os_indices_do_modelo()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("ProdutosDoUsuario.sql");

        Assert.Contains("OBJECT_ID(N'[dbo].[ProdutosDoUsuario]', N'U') IS NULL", script);
        foreach (var coluna in BaseDeTeste.ColunasNoSqlServer("ProdutosDoUsuario"))
            Assert.Contains(coluna, script);
        Assert.Contains("CREATE UNIQUE INDEX [IX_ProdutosDoUsuario_UsuarioId_Chave]", script);
        Assert.Contains("CREATE INDEX [IX_ProdutosDoUsuario_UsuarioId_AtualizadoEmUtc]", script);
    }

    [Fact]
    public async Task A_migracao_cria_a_tabela_e_nao_deixa_mudanca_de_modelo_pendente()
    {
        await using var baseDeTeste = new BaseDeTeste();
        await baseDeTeste.InicializarAsync();

        var (aplicadas, pendente) = await baseDeTeste.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            return ((await db.Database.GetAppliedMigrationsAsync()).ToArray(), db.Database.HasPendingModelChanges());
        });

        Assert.Contains(aplicadas, m => m.EndsWith("_ProdutosDoUsuario", StringComparison.Ordinal));
        Assert.False(pendente);
    }

    [Fact]
    public async Task Duas_maquinas_com_a_mesma_versao_uma_grava_e_a_outra_recebe_o_conflito()
    {
        await using var baseDeTeste = new BaseDeTeste();
        await baseDeTeste.InicializarAsync();
        var usuario = await baseDeTeste.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().Usuarios.Select(u => u.Id).SingleAsync());
        await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IProdutosDoUsuario>().GravarAsync(usuario, Envio(), default));

        // A segunda máquina já leu a v1 no contexto dela quando a primeira grava a v2.
        var perdedora = await baseDeTeste.ComAsync(async sp =>
        {
            await sp.GetRequiredService<DevKitPageDb>().ProdutosDoUsuario.SingleAsync();
            var vencedora = await baseDeTeste.ComAsync(outra => outra.GetRequiredService<IProdutosDoUsuario>().GravarAsync(usuario, Envio(1), default));
            Assert.Equal((FalhaNaGestao.Nenhuma, 2), (vencedora.Falha, vencedora.Produto!.Versao));
            return await sp.GetRequiredService<IProdutosDoUsuario>().GravarAsync(usuario, Envio(1), default);
        });

        Assert.Equal((FalhaNaGestao.Conflito, 2), (perdedora.Falha, perdedora.Produto!.Versao));
    }
}
