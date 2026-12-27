using System.Text.RegularExpressions;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>O projeto em outra máquina (new-sync, item 8) na base: a migration sobre a base que já existia e o script do Azure SQL com o esquema do modelo.</summary>
public sealed class ProjetoEmOutraMaquinaTests
{
    private static readonly string[] Tabelas = ["EstadosDosProjetos", "ExecucoesDosProjetos", "ProdutosDosUsuarios", "RulesDosProdutos"];

    [Fact]
    public void Script_do_azure_sql_cria_as_tabelas_e_os_indices_do_modelo_e_aumenta_a_descricao()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("ProjetoEmOutraMaquina.sql");
        foreach (var tabela in Tabelas)
        {
            var bloco = script[script.IndexOf($"CREATE TABLE [dbo].[{tabela}]", StringComparison.Ordinal)..];
            bloco = bloco[..bloco.IndexOf(");", StringComparison.Ordinal)];
            Assert.Equal(BaseDeTeste.ColunasNoSqlServer(tabela), bloco.Split('\n').Select(l => SemDefault(l.Trim().TrimEnd(','))).Where(l => l.StartsWith('[')));
            Assert.Equal(["ProjetoEmOutraMaquina.sql"], EsquemaDoBanco.ScriptsQueTrazem(tabela, null)); // o que o /health indica
        }

        Assert.Contains("[Descricao] nvarchar(max) NOT NULL", BaseDeTeste.ColunasNoSqlServer("ItensDeProjetoCompartilhado"));
        using var db = new DevKitPageDb(new DbContextOptionsBuilder<DevKitPageDb>().UseSqlServer("Server=.;Database=modelo").Options);
        var doModelo = Regex.Matches(db.Database.GenerateCreateScript(), @"CREATE (?:UNIQUE )?INDEX \[IX_(?:EstadosDos|ExecucoesDos|ProdutosDos|RulesDos)[^;]*;").Select(m => m.Value).ToArray();
        Assert.Equal(2, doModelo.Length);
        var semEsquema = script.Replace("[dbo].", string.Empty, StringComparison.Ordinal);
        Assert.All(doModelo, indice => Assert.Contains(indice, semEsquema));
        // A base que rodou o script antes da Rule inativa (item 11) ganha a coluna, com as Rules que já existem ativas.
        Assert.Contains("COL_LENGTH(N'[RulesDosProdutos]', N'Ativa') IS NULL", semEsquema);
        Assert.Contains("ADD [Ativa] bit NOT NULL CONSTRAINT [DF_RulesDosProdutos_Ativa] DEFAULT CAST(1 AS bit)", semEsquema);
        // Na base nova também há o default: a API anterior grava a Rule sem conhecer a coluna.
        Assert.Equal(2, Regex.Count(semEsquema, @"\[Ativa\] bit NOT NULL CONSTRAINT \[DF_RulesDosProdutos_Ativa\] DEFAULT CAST\(1 AS bit\)"));
    }

    private static string SemDefault(string coluna) => Regex.Replace(coluna, @" CONSTRAINT \[DF_\w+\] DEFAULT .+$", string.Empty);

    [Fact]
    public async Task A_rule_que_ja_existia_continua_ativa_depois_da_migration_da_inativa()
    {
        await using var b = new BaseDeTeste();
        await b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            await db.GetService<IMigrator>().MigrateAsync("20261226120000_ProjetoEmOutraMaquina");
            var dono = await UsuarioDaBaseAntiga.InserirAsync(db, "ana@solo.com");
            await db.Database.ExecuteSqlAsync($"INSERT INTO ProdutosDosUsuarios (Id, UsuarioId, Nome, NomeNormalizado, Descricao, Versao, CriadoEmUtc, AlteradoEmUtc) VALUES (1, {dono}, 'Portal', 'portal', '', 1, '2026-12-26', '2026-12-26')");
            return await db.Database.ExecuteSqlRawAsync("INSERT INTO RulesDosProdutos (ProdutoId, Chave, Descricao, Conteudo, Stack, Repositorio, Obrigatoria, SomenteComWorkItem, InstrucaoDoAgente, Versao, AlteradaEmUtc) VALUES (1, 'rotas', 'Rotas', 'Use minúsculas.', '', '', 0, 0, 0, 1, '2026-12-26')");
        });

        await b.InicializarAsync();

        var rule = await b.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().RulesDosProdutos.AsNoTracking().SingleAsync());
        Assert.Equal((true, "Use minúsculas.", 1), (rule.Ativa, rule.Conteudo, rule.Versao));
    }

    [Fact]
    public async Task A_migration_so_acrescenta_e_o_projeto_que_ja_existia_continua_igual()
    {
        await using var b = new BaseDeTeste();
        await b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            await db.GetService<IMigrator>().MigrateAsync("20261224120000_TrocasDeForma");
            var dono = await UsuarioDaBaseAntiga.InserirAsync(db, "ana@solo.com");
            db.ProjetosCompartilhados.Add(new ProjetoCompartilhado
            {
                Slug = "portal", Nome = "Portal", Nivel = "usuario", UsuarioId = dono, DonoId = dono, AutorId = dono, Versao = 4,
                Itens = [new ItemDeProjetoCompartilhado { Numero = 1, Titulo = "Item 1", Descricao = "Antes", Situacao = "planejado" }],
            });
            return await db.SaveChangesAsync();
        });

        await b.InicializarAsync();

        var (projeto, pendentes, vazias) = await b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            return (await db.ProjetosCompartilhados.AsNoTracking().Include(p => p.Itens).SingleAsync(), db.Database.HasPendingModelChanges(),
                await db.EstadosDosProjetos.CountAsync() + await db.ExecucoesDosProjetos.CountAsync() + await db.ProdutosDosUsuarios.CountAsync() + await db.RulesDosProdutos.CountAsync());
        });
        Assert.Equal((4, "Antes", false, 0), (projeto.Versao, Assert.Single(projeto.Itens).Descricao, pendentes, vazias));
    }

    [Fact]
    public async Task Apagar_o_projeto_leva_o_estado_e_a_execucao()
    {
        await using var b = new BaseDeTeste();
        await b.InicializarAsync();
        await b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            var dono = await db.Usuarios.Select(u => u.Id).SingleAsync();
            var projeto = new ProjetoCompartilhado { Slug = "portal", Nome = "Portal", Nivel = "usuario", UsuarioId = dono, DonoId = dono, AutorId = dono };
            db.EstadosDosProjetos.Add(new EstadoDoProjeto { Projeto = projeto, Versao = 1 });
            db.ExecucoesDosProjetos.Add(new ExecucaoDoProjeto { Projeto = projeto, Versao = 1, MaquinaId = "m-1", Apelido = "PC" });
            await db.SaveChangesAsync();
            await db.ProjetosCompartilhados.Where(p => p.Id == projeto.Id).ExecuteDeleteAsync();
            Assert.Equal((0, 0), (await db.EstadosDosProjetos.CountAsync(), await db.ExecucoesDosProjetos.CountAsync()));
            return 0;
        });
    }
}
