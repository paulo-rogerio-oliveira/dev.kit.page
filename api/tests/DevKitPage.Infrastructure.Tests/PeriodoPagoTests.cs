using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>
/// O período pago (assinaturas-e-leads, item 2) na base de verdade: a base anterior à versão, os pagamentos simultâneos e o
/// script do Azure SQL.
/// </summary>
public sealed class PeriodoPagoTests
{
    private static async Task CompraAsync(BaseDeTeste b, string codigo, string plano = PlanosV1.Pro, string email = "rui@solo.com") => await b.ComAsync(async sp =>
    {
        var db = sp.GetRequiredService<DevKitPageDb>();
        db.ComprasDePagamento.Add(new CompraDePagamento
        {
            Codigo = codigo, Gateway = RegrasDosPagamentos.Asaas, Email = email, Nome = "Rui", Plano = plano, Periodicidade = PlanosV1.Mensal,
            CobrancaExterna = "pay_" + codigo, CriadaEmUtc = b.Relogio.Agora.UtcDateTime, AtualizadaEmUtc = b.Relogio.Agora.UtcDateTime,
        });
        return await db.SaveChangesAsync();
    });

    private static Task<bool> PagarAsync(BaseDeTeste b, string evento, string codigo, string tipo = EventosDoAsaas.PagamentoRecebido)
        => b.ComAsync(sp => sp.GetRequiredService<IPagamentos>().ProcessarDoAsaasAsync(
            new EventoDoAsaas(evento, tipo, new CobrancaNoEventoDoAsaas("pay_" + codigo, "cus_1", "RECEIVED", "PIX", 1m, codigo)), default));

    private static Task<Usuario> UsuarioAsync(BaseDeTeste b, string login = "rui@solo.com")
        => b.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().Usuarios.AsNoTracking().Include(u => u.Empresa).SingleAsync(u => u.Login == login));

    /// <summary>
    /// A base da versão anterior, com quem comprou o Pro, quem pagou com a conta de teste (e só ficou no log) e um dev de empresa: a
    /// migração não corta nem dá acesso a ninguém, e o admin vê os dois compradores.
    /// </summary>
    [Fact]
    public async Task Base_anterior_a_versao_nao_muda_o_acesso_de_ninguem_e_o_admin_ve_quem_comprou()
    {
        await using var b = new BaseDeTeste();
        await b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            await db.GetService<IMigrator>().MigrateAsync("20261223090000_EnviosDeEmail");
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO Empresas (Id, Nome, Plano, Assentos, CodigoDeAdesao, CriadaEmUtc, Individual, AssinaturaExterna)
                VALUES (1, 'Rui', 'pro', 1, 'AAAA', '2026-09-01', 1, 'cus_1'), (2, 'Empresa A', 'Empresarial', 10, 'BBBB', '2026-09-01', 0, '')
                """);
            await UsuarioDaBaseAntiga.InserirAsync(db, "rui@solo.com", empresaId: 1);
            await UsuarioDaBaseAntiga.InserirAsync(db, "lia@solo.com");
            await UsuarioDaBaseAntiga.InserirAsync(db, "dev@a.com", empresaId: 2);
            await UsuarioDaBaseAntiga.InserirAsync(db, "teste@solo.com");
            await db.Database.ExecuteSqlRawAsync("UPDATE Usuarios SET Plano = 'pro' WHERE Login = 'rui@solo.com'");
            foreach (var (codigo, email) in new[] { ("c1", "rui@solo.com"), ("c2", "lia@solo.com") })
                await db.Database.ExecuteSqlAsync($"""
                    INSERT INTO ComprasDePagamento (Codigo, Gateway, Email, Nome, Documento, Telefone, Plano, Periodicidade, Valor, Forma, Situacao, ClienteExterno,
                        CobrancaExterna, UrlDaFatura, PixCopiaECola, LinhaDigitavel, UrlDoBoleto, CriadaEmUtc, AtualizadaEmUtc, PagaEmUtc)
                    VALUES ({codigo}, 'asaas', {email}, '', '', '', 'pro', 'mensal', '99.9', 'pix', 'paga', 'cus_1', {codigo}, '', '', '', '', '2026-09-20', '2026-09-20', '2026-09-20')
                    """);
            return await db.SaveChangesAsync();
        });

        await b.InicializarAsync();

        b.Relogio.Agora = b.Relogio.Agora.AddYears(1); // muito depois do período de qualquer compra
        var rui = await UsuarioAsync(b);
        Assert.Equal((null, null, null), (rui.PagoAteUtc, rui.ProPagoAteUtc, rui.SenhaDefinidaEmUtc));
        Assert.Equal(RecusaDaRenovacao.Nenhuma, RegrasDeLicenca.Avaliar(rui, rui.Empresa, null, b.Relogio.Agora, 7));
        Assert.True((await b.ComAsync(sp => sp.GetRequiredService<IPlanos>().DoUsuarioAsync(rui.Id, default)))!.Libera(PlanosV1.RecursoProjetos));
        Assert.Null((await UsuarioAsync(b, "lia@solo.com")).EmpresaId);

        var lista = await b.ComAsync(sp => sp.GetRequiredService<IPlanos>().SemPeriodoAsync(default));
        Assert.Equal([("lia@solo.com", "c2"), ("rui@solo.com", "c1")], lista.Select(i => (i.Usuario.Login, Assert.Single(i.Compras).Codigo)));
        Assert.All(lista, i => Assert.Equal(new DateOnly(2026, 10, 20), DateOnly.FromDateTime(i.PeriodoEstimadoAte!.Value.UtcDateTime)));
        Assert.All(lista, i => Assert.Null(i.Compras[0].Ativacao));

        // O admin confirma o Pro e tira o prazo: decidido, sai da lista.
        var id = lista[1].Usuario.Id;
        await b.ComAsync(sp => sp.GetRequiredService<IPlanos>().AlterarAsync(id, PlanosV1.Pro, 0, "admin", default));
        await b.ComAsync(sp => sp.GetRequiredService<ILicencasDosUsuarios>().DefinirAsync(id, new DefinicaoDeLicencaV1(ModosDaValidade.SemPrazo, null, null, null, "cliente"), "admin", default));
        Assert.Equal("lia@solo.com", Assert.Single(await b.ComAsync(sp => sp.GetRequiredService<IPlanos>().SemPeriodoAsync(default))).Usuario.Login);
        Assert.False(await b.ComAsync(sp => Task.FromResult(sp.GetRequiredService<DevKitPageDb>().Database.HasPendingModelChanges())));
    }

    /// <summary>Dois eventos DIFERENTES da mesma compra (o CONFIRMED e o RECEIVED do cartão) ao mesmo tempo: um período e um e-mail.</summary>
    [Fact]
    public async Task Confirmed_e_received_simultaneos_somam_um_periodo_e_mandam_um_email()
    {
        await using var b = new BaseDeTeste();
        await b.InicializarAsync();
        await CompraAsync(b, "c1");

        await Task.WhenAll(Enumerable.Range(0, 6).Select(i => Task.Run(() =>
            PagarAsync(b, $"evt_{i}", "c1", i % 2 == 0 ? EventosDoAsaas.PagamentoConfirmado : EventosDoAsaas.PagamentoRecebido))));

        Assert.Equal(b.Relogio.Agora.UtcDateTime.Date.AddMonths(1), (await UsuarioAsync(b)).PagoAteUtc!.Value.Date);
        Assert.Single(b.Emails.Mensagens);
    }

    [Fact]
    public async Task Duas_compras_simultaneas_da_mesma_conta_somam_os_dois_periodos()
    {
        await using var b = new BaseDeTeste();
        await b.InicializarAsync();
        await CompraAsync(b, "c0");
        await PagarAsync(b, "evt_0", "c0");
        foreach (var i in Enumerable.Range(1, 4))
            await CompraAsync(b, $"c{i}");

        await Task.WhenAll(Enumerable.Range(1, 4).Select(i => Task.Run(() => PagarAsync(b, $"evt_{i}", $"c{i}"))));

        Assert.Equal(b.Relogio.Agora.UtcDateTime.Date.AddMonths(5), (await UsuarioAsync(b)).ProPagoAteUtc!.Value.Date);
    }

    /// <summary>Quem definiu a senha enquanto o e-mail da compra esperava o SMTP recebe a confirmação, e não outro link.</summary>
    [Fact]
    public async Task Email_da_compra_reenviado_depois_da_senha_definida_vira_a_confirmacao()
    {
        await using var b = new BaseDeTeste(new() { ["Email:Host"] = "smtp.test" });
        await b.InicializarAsync();
        b.Emails.Responder = _ => ResultadoDoEnvioDeEmail.Falhou("fora do ar");
        await CompraAsync(b, "c1");
        await PagarAsync(b, "evt_1", "c1");
        await b.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().Usuarios.Where(u => u.Login == "rui@solo.com")
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.SenhaDefinidaEmUtc, b.Relogio.Agora.UtcDateTime)));

        b.Emails.Responder = null;
        b.Relogio.Agora += TimeSpan.FromMinutes(2);
        Assert.Equal(1, await b.ComAsync(sp => sp.GetRequiredService<IEnviosDeEmail>().ReenviarPendentesAsync(default)));

        Assert.DoesNotContain("token=", Assert.Single(b.Emails.Mensagens).Texto);
    }

    [Fact]
    public void Script_do_azure_sql_acrescenta_as_colunas_do_modelo_uma_vez()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("PeriodoPago.sql");
        foreach (var (tabela, coluna) in new[] { ("Usuarios", "PagoAteUtc"), ("Usuarios", "ProPagoAteUtc"), ("Usuarios", "SenhaDefinidaEmUtc"), ("ComprasDePagamento", "Ativacao") })
        {
            Assert.Contains($"IF COL_LENGTH(N'[dbo].[{tabela}]', N'{coluna}') IS NULL", script);
            var doModelo = BaseDeTeste.ColunasNoSqlServer(tabela).Single(c => c.StartsWith($"[{coluna}]", StringComparison.Ordinal));
            Assert.Contains($"ADD {doModelo}", script);
            Assert.Equal(["PeriodoPago.sql"], EsquemaDoBanco.ScriptsQueTrazem(tabela, coluna)); // o que o /health indica
        }
    }
}
