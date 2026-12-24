using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>
/// A assinatura (assinaturas-e-leads, item 3) na base de verdade: a base anterior à versão, os avisos com a API reiniciando ou em duas
/// instâncias, o e-mail que esperou enquanto a pessoa pagou e o script do Azure SQL.
/// </summary>
public sealed class AssinaturasTests
{
    private const string Rui = "rui@solo.com";

    private static Task<int> CompraAsync(BaseDeTeste b, string codigo, bool recorrente = true) => b.ComAsync(async sp =>
    {
        var db = sp.GetRequiredService<DevKitPageDb>();
        db.ComprasDePagamento.Add(new CompraDePagamento
        {
            Codigo = codigo, Gateway = RegrasDosPagamentos.Asaas, Email = Rui, Nome = "Rui", Plano = PlanosV1.Pro, Periodicidade = PlanosV1.Mensal, Valor = 99m,
            Forma = FormasDePagamentoV1.Pix, ClienteExterno = "cus_1", CobrancaExterna = "pay_" + codigo, Recorrente = recorrente,
            CriadaEmUtc = b.Relogio.Agora.UtcDateTime, AtualizadaEmUtc = b.Relogio.Agora.UtcDateTime,
        });
        return await db.SaveChangesAsync();
    });

    private static Task<bool> PagarAsync(BaseDeTeste b, string codigo) => b.ComAsync(sp => sp.GetRequiredService<IPagamentos>().ProcessarDoAsaasAsync(
        new EventoDoAsaas("evt_" + codigo, EventosDoAsaas.PagamentoRecebido, new CobrancaNoEventoDoAsaas("pay_" + codigo, "cus_1", "RECEIVED", "PIX", 99m, codigo)), default));

    private static Task<int> RotinaAsync(BaseDeTeste b) => b.ComAsync(sp => sp.GetRequiredService<IAssinaturas>().ProcessarAsync(default));

    private static async Task<DateTime> AssinarAsync(BaseDeTeste b)
    {
        await b.InicializarAsync();
        await CompraAsync(b, "c1");
        await PagarAsync(b, "c1");
        return await b.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().Assinaturas.Select(a => a.PeriodoAteUtc!.Value).SingleAsync());
    }

    private static MensagemDeEmail[] Avisos(BaseDeTeste b) => b.Emails.Mensagens.Where(m => m.Texto.Contains("/renovar?token=", StringComparison.Ordinal)).ToArray();

    /// <summary>
    /// A base da versão anterior, com uma compra já paga e o período gravado: a migração não a transforma em assinatura, o acesso é o
    /// mesmo e ninguém recebe aviso de renovação.
    /// </summary>
    [Fact]
    public async Task Base_anterior_a_versao_nao_ganha_assinatura_nem_muda_o_acesso()
    {
        await using var b = new BaseDeTeste();
        var pagoAte = b.Relogio.Agora.UtcDateTime.Date.AddDays(3).AddSeconds(-1);
        await b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            // A última migration antes da Assinaturas.
            var todas = db.Database.GetMigrations().ToList();
            await db.GetService<IMigrator>().MigrateAsync(todas[todas.IndexOf("20261223150000_Assinaturas") - 1]);
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO Empresas (Id, Nome, Plano, Assentos, CodigoDeAdesao, CriadaEmUtc, Individual, AssinaturaExterna)
                VALUES (1, 'Rui', 'pro', 1, 'AAAA', '2026-09-01', 1, 'cus_1')
                """);
            await UsuarioDaBaseAntiga.InserirAsync(db, Rui, empresaId: 1);
            await db.Database.ExecuteSqlAsync($"UPDATE Usuarios SET Plano = 'pro', PagoAteUtc = {pagoAte}, ProPagoAteUtc = {pagoAte} WHERE Login = {Rui}");
            return await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO ComprasDePagamento (Codigo, Gateway, Email, Nome, Documento, Telefone, Plano, Periodicidade, Valor, Forma, Situacao, ClienteExterno,
                    CobrancaExterna, UrlDaFatura, PixCopiaECola, LinhaDigitavel, UrlDoBoleto, CriadaEmUtc, AtualizadaEmUtc, PagaEmUtc, Ativacao)
                VALUES ('c1', 'asaas', 'rui@solo.com', '', '', '', 'pro', 'mensal', '99.9', 'boleto', 'paga', 'cus_1', 'pay_c1', '', '', '', '', '2026-09-05', '2026-09-05', '2026-09-05', 'ativada')
                """);
        });

        await b.InicializarAsync();

        var (assinaturas, compra, usuario, pendentes) = await b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            return (await db.Assinaturas.CountAsync(), await db.ComprasDePagamento.AsNoTracking().SingleAsync(), await db.Usuarios.AsNoTracking().SingleAsync(u => u.Login == Rui),
                db.Database.HasPendingModelChanges());
        });
        Assert.Equal((0, false, false, false), (assinaturas, compra.Recorrente, usuario.RenovacaoEncerrada, pendentes));
        Assert.Equal((pagoAte, string.Empty), (usuario.PagoAteUtc!.Value, compra.AssinaturaExterna));
        Assert.True((await b.ComAsync(sp => sp.GetRequiredService<IPlanos>().DoUsuarioAsync(usuario.Id, default)))!.Libera(PlanosV1.RecursoProjetos));
        Assert.Equal(0, await RotinaAsync(b));
        Assert.Empty(b.Emails.Mensagens);
    }

    /// <summary>
    /// A API reinicia entre as voltas — outro processo, a mesma base —: cada aviso sai uma vez. Duas instâncias ao mesmo tempo também
    /// não repetem.
    /// </summary>
    [Fact]
    public async Task Cada_aviso_sai_uma_vez_com_a_api_reiniciando_e_com_duas_instancias()
    {
        var arquivo = Path.Combine(Path.GetTempPath(), $"devkitpage-assinaturas-{Guid.NewGuid():N}.db");
        var mesma = new Dictionary<string, string?> { ["ConnectionStrings:DevKitPage"] = $"Data Source={arquivo}" };
        try
        {
            DateTime fim;
            await using (var primeira = new BaseDeTeste(mesma))
                fim = await AssinarAsync(primeira);

            foreach (var (dia, assunto) in new[] { (-5, "Renove o seu plano"), (0, "vence em"), (3, "Último aviso") })
            {
                await using var a = new BaseDeTeste(mesma);
                await using var b = new BaseDeTeste(mesma);
                a.Relogio.Agora = b.Relogio.Agora = new DateTimeOffset(fim.Date.AddDays(dia).AddHours(15), TimeSpan.Zero);
                await a.InicializarAsync(); // a subida da API

                var pedidos = await Task.WhenAll(Enumerable.Range(0, 6).Select(i => Task.Run(() => RotinaAsync(i % 2 == 0 ? a : b))));

                Assert.Equal(1, pedidos.Sum());
                Assert.Contains(assunto, Assert.Single(Avisos(a).Concat(Avisos(b))).Assunto);
                await using var reiniciada = new BaseDeTeste(mesma);
                reiniciada.Relogio.Agora = a.Relogio.Agora.AddHours(2);
                Assert.Equal(0, await RotinaAsync(reiniciada));
                Assert.Empty(reiniciada.Emails.Mensagens);
            }
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            File.Delete(arquivo);
        }
    }

    /// <summary>A API parada por dias manda só o último aviso devido, e não os três de uma vez.</summary>
    [Fact]
    public async Task Api_parada_manda_so_o_ultimo_aviso_devido()
    {
        await using var b = new BaseDeTeste();
        var fim = await AssinarAsync(b);
        b.Relogio.Agora = new DateTimeOffset(fim.Date.AddDays(1).AddHours(15), TimeSpan.Zero);

        Assert.Equal((1, 0), (await RotinaAsync(b), await RotinaAsync(b)));

        Assert.Contains("vence em", Assert.Single(Avisos(b)).Assunto);
    }

    /// <summary>O aviso que ficou na fila do SMTP não sai depois que a pessoa pagou: ele cobraria um período já pago.</summary>
    [Fact]
    public async Task Aviso_que_esperava_o_smtp_nao_sai_depois_do_pagamento()
    {
        await using var b = new BaseDeTeste(new() { ["Email:Host"] = "smtp.test" });
        var fim = await AssinarAsync(b);
        b.Relogio.Agora = new DateTimeOffset(fim.Date.AddDays(-5).AddHours(15), TimeSpan.Zero);
        b.Emails.Responder = _ => ResultadoDoEnvioDeEmail.Falhou("fora do ar");
        Assert.Equal(1, await RotinaAsync(b));
        b.Emails.Responder = null;
        await CompraAsync(b, "c2");
        await PagarAsync(b, "c2");

        b.Relogio.Agora += TimeSpan.FromMinutes(2);
        await b.ComAsync(sp => sp.GetRequiredService<IEnviosDeEmail>().ReenviarPendentesAsync(default));

        Assert.Empty(Avisos(b));
        Assert.Equal(SituacoesDoEmailV1.Falhou, await b.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().EnviosDeEmail
            .Where(e => e.Tipo == TiposDeEmailV1.RenovacaoAntes).Select(e => e.Situacao).SingleAsync()));
    }

    /// <summary>O banco só aceita uma forma ativa por assinatura e uma assinatura por usuário; o histórico não tem limite.</summary>
    [Fact]
    public async Task So_uma_forma_ativa_por_assinatura()
    {
        await using var b = new BaseDeTeste();
        await AssinarAsync(b);
        Task<int> FormaAsync(DateTime? fim) => b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            db.FormasDaAssinatura.Add(new FormaDaAssinatura { AssinaturaId = await db.Assinaturas.Select(a => a.Id).SingleAsync(), Forma = FormasDePagamentoV1.Cartao, FimEmUtc = fim });
            return await db.SaveChangesAsync();
        });

        Assert.Equal((1, 1), (await FormaAsync(DateTime.UtcNow), await FormaAsync(DateTime.UtcNow)));
        await Assert.ThrowsAsync<DbUpdateException>(() => FormaAsync(null));
    }

    [Fact]
    public void Script_do_azure_sql_cria_as_tabelas_as_colunas_e_os_indices_do_modelo()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("Assinaturas.sql");
        foreach (var tabela in new[] { "Assinaturas", "FormasDaAssinatura", "AvisosDaAssinatura", "LinksDeRenovacao" })
        {
            var bloco = script[script.IndexOf($"CREATE TABLE [dbo].[{tabela}]", StringComparison.Ordinal)..];
            bloco = bloco[..bloco.IndexOf(");", StringComparison.Ordinal)];
            // Vêm depois, do TrocasDeForma.sql (item 11).
            string[] daTroca = ["[BandeiraDoCartao]", "[TentativasDeRemocao]", "[ErroDaRemocao]", "[AjustePedidoEmUtc]"];
            Assert.Equal(BaseDeTeste.ColunasNoSqlServer(tabela).Where(c => !daTroca.Any(d => c.StartsWith(d, StringComparison.Ordinal))), bloco.Split('\n').Select(l => l.Trim().TrimEnd(',')).Where(l => l.StartsWith('[')));
            Assert.Equal(["Assinaturas.sql"], EsquemaDoBanco.ScriptsQueTrazem(tabela, null)); // o que o /health indica
        }

        foreach (var (tabela, coluna) in new[] { ("Usuarios", "RenovacaoEncerrada"), ("ComprasDePagamento", "Recorrente"), ("ComprasDePagamento", "AssinaturaId"), ("ComprasDePagamento", "RenovaDeUtc"),
            ("ComprasDePagamento", "CheckoutExterno"), ("ComprasDePagamento", "AssinaturaExterna"), ("ComprasDePagamento", "RemocaoPedidaEmUtc") })
        {
            Assert.Contains($"IF COL_LENGTH(N'[dbo].[{tabela}]', N'{coluna}') IS NULL", script);
            Assert.Contains($"ADD {BaseDeTeste.ColunasNoSqlServer(tabela).Single(c => c.StartsWith($"[{coluna}]", StringComparison.Ordinal))}", script);
            Assert.Equal(["Assinaturas.sql"], EsquemaDoBanco.ScriptsQueTrazem(tabela, coluna));
        }

        // Os índices, com o mesmo nome, as mesmas colunas e o mesmo filtro que o EnsureCreated criaria.
        using var db = new DevKitPageDb(new DbContextOptionsBuilder<DevKitPageDb>().UseSqlServer("Server=.;Database=modelo").Options);
        var doModelo = Regex.Matches(db.Database.GenerateCreateScript(), @"CREATE (?:UNIQUE )?INDEX \[IX_(?:Assinaturas_|FormasDaAssinatura_|AvisosDaAssinatura_|LinksDeRenovacao_|ComprasDePagamento_Assinatura)[^;]*;")
            .Select(m => m.Value).ToArray();
        Assert.Equal(9, doModelo.Length);
        var semEsquema = script.Replace("[dbo].", string.Empty, StringComparison.Ordinal);
        Assert.All(doModelo, indice => Assert.Contains(indice, semEsquema));
    }
}
