using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure.Migrations;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>Os leads (assinaturas-e-leads, item 5) na base de verdade: a carga do que já existe, a retenção, a corrida e o script do Azure SQL.</summary>
public sealed class LeadsTests
{
    private static readonly DateTime Dia = new(2026, 9, 1, 12, 0, 0);

    private static Task<T> NoBancoAsync<T>(BaseDeTeste b, Func<DevKitPageDb, Task<T>> acao) => b.ComAsync(sp => acao(sp.GetRequiredService<DevKitPageDb>()));

    private static Task<List<Lead>> LeadsAsync(BaseDeTeste b) => NoBancoAsync(b, db => db.Leads.AsNoTracking().OrderBy(l => l.Email).ToListAsync());

    private static Task<int> CarregarAsync(BaseDeTeste b) => NoBancoAsync(b, db => db.Database.ExecuteSqlRawAsync(LeadsMigration.Carga));

    private static Task RegistrarAsync(BaseDeTeste b, string email, string etapa) => b.Servicos.GetRequiredService<IRegistroDeLeads>().RegistrarAsync(new AtoDoLead(email, etapa, "Ana"));

    private static Usuario Conta(string email, string nome, Empresa? empresa = null, DateTime? em = null, string papel = Papeis.Dev)
        => new() { Login = email.Length > 0 ? email : nome, Email = email, Nome = nome, Papel = papel, Empresa = empresa, CriadoEmUtc = em ?? Dia };

    private static Empresa Individual(string nome, DateTime em, DateTime? cancelada = null)
        => new() { Nome = nome, Plano = "pro", Assentos = 1, CodigoDeAdesao = nome, Individual = true, CriadaEmUtc = em, AssinaturaCanceladaEmUtc = cancelada };

    private static CompraDePagamento Compra(string codigo, string email, DateTime em, DateTime? paga = null, DateTime? renovaDe = null) => new()
    {
        Codigo = codigo, Gateway = RegrasDosPagamentos.Asaas, Email = email, Nome = "Do checkout", Documento = "52998224725", Telefone = "11987654321", Plano = PlanosV1.Pro,
        Periodicidade = PlanosV1.Mensal, Valor = 99m, Forma = FormasDePagamentoV1.Pix, CobrancaExterna = "pay_" + codigo, CriadaEmUtc = em, AtualizadaEmUtc = em, PagaEmUtc = paga, RenovaDeUtc = renovaDe,
    };

    /// <summary>
    /// Os dados anteriores à versão. Ana fez o caminho inteiro (a demonstração com o e-mail em maiúsculas); Bia só se cadastrou, e o e-mail
    /// falhou; Caio nasceu da compra; Davi abandonou o checkout; Eva só pediu a demonstração, duas vezes. O dev de uma empresa, o que a
    /// deixou, o gestor e o admin não são leads.
    /// </summary>
    private static Task<int> SemearAsync(BaseDeTeste b) => NoBancoAsync(b, async db =>
    {
        var ana = Conta("ana@x.com", "Ana", Individual("ANA", Dia.AddDays(4), Dia.AddDays(9)));
        var bia = Conta("bia@x.com", "Bia");
        var saiu = Conta("saiu@x.com", "Saiu da empresa");
        ana.UltimoLoginEmUtc = bia.UltimoLoginEmUtc = Dia.AddDays(8); // pode ter sido só no site: não prova que entrou no dev.kit
        var deEmpresa = new Empresa { Nome = "Grande", Plano = "Empresarial", Assentos = 5, CodigoDeAdesao = "GRANDE", CriadaEmUtc = Dia };
        db.Usuarios.AddRange(ana, bia, saiu, Conta("caio@x.com", "Caio", Individual("CAIO", Dia.AddDays(2)), Dia.AddDays(2)), Conta("dev@grande.com", "Dev", deEmpresa),
            Conta("gestor@grande.com", "Gestor", deEmpresa, papel: Papeis.Gestor), Conta("", "criado-pelo-admin"));
        db.PedidosDeDemonstracao.AddRange(
            new PedidoDeDemonstracao { Nome = "Ana Souza", Email = "Ana@X.com", Empresa = "Acme", RecebidoEmUtc = Dia.AddDays(-1), ConsentimentoEmUtc = Dia.AddDays(-1) },
            new PedidoDeDemonstracao { Nome = "Eva", Email = "eva@x.com", RecebidoEmUtc = Dia.AddDays(3), ConsentimentoEmUtc = Dia.AddDays(3) },
            new PedidoDeDemonstracao { Nome = "Eva", Email = "eva@x.com", RecebidoEmUtc = Dia, ConsentimentoEmUtc = Dia });
        db.EnviosDeEmail.AddRange(
            new RegistroDeEmail { Usuario = ana, Destinatario = "ana@x.com", Tipo = TiposDeEmailV1.Cadastro, Situacao = SituacoesDoEmailV1.Enviado, CriadoEmUtc = Dia, EnviadoEmUtc = Dia.AddMinutes(1) },
            new RegistroDeEmail { Usuario = bia, Destinatario = "bia@x.com", Tipo = TiposDeEmailV1.Cadastro, Situacao = SituacoesDoEmailV1.Falhou, CriadoEmUtc = Dia, UltimaTentativaEmUtc = Dia.AddHours(1) },
            new RegistroDeEmail { Usuario = saiu, Destinatario = "saiu@x.com", Tipo = TiposDeEmailV1.Adesao, Situacao = SituacoesDoEmailV1.Enviado, CriadoEmUtc = Dia, EnviadoEmUtc = Dia });
        db.LinksDeDownload.Add(new LinkDeDownload
        {
            Usuario = ana, TokenHash = "hash", CriadoEmUtc = Dia, ExpiraEmUtc = Dia.AddDays(1), EnviadoEmUtc = Dia.AddMinutes(1), AbertoEmUtc = Dia.AddMinutes(8), BaixadoEmUtc = Dia.AddMinutes(9), Downloads = 1,
        });
        await db.SaveChangesAsync();
        var maquina = await db.Maquinas.Where(m => m.MaquinaId == "m1").Select(m => m.Id).SingleAsync();
        db.LicencasEmitidas.AddRange(
            new LicencaEmitida { MaquinaId = maquina, UsuarioId = ana.Id, Tipo = TiposDeLicenca.Assinatura, EmitidaEmUtc = Dia.AddHours(3), ValidaAteUtc = Dia.AddDays(30) },
            new LicencaEmitida { MaquinaId = maquina, UsuarioId = ana.Id, Tipo = TiposDeLicenca.Assinatura, EmitidaEmUtc = Dia.AddDays(7), ValidaAteUtc = Dia.AddDays(37) },
            new LicencaEmitida { MaquinaId = maquina, UsuarioId = null, Tipo = TiposDeLicenca.Trial, EmitidaEmUtc = Dia, ValidaAteUtc = Dia.AddDays(14) });
        db.ComprasDePagamento.AddRange(
            Compra("a0", "ana@x.com", Dia.AddDays(3)), Compra("a1", "ana@x.com", Dia.AddDays(4), Dia.AddDays(4)), Compra("a2", "ana@x.com", Dia.AddDays(5), Dia.AddDays(5), renovaDe: Dia.AddDays(5)),
            Compra("c1", "caio@x.com", Dia.AddDays(1), Dia.AddDays(2)), Compra("d1", "davi@x.com", Dia), Compra("r1", "so-renovou@x.com", Dia, Dia, renovaDe: Dia));
        return await db.SaveChangesAsync();
    });

    private static async Task<BaseDeTeste> SemeadaAsync()
    {
        var b = new BaseDeTeste(new() { ["Email:Host"] = "smtp.test" });
        await b.InicializarAsync();
        await b.MaquinaAsync("m1");
        await SemearAsync(b);
        return b;
    }

    [Fact]
    public async Task A_carga_junta_o_que_existe_em_um_lead_por_email_e_nao_inventa_etapa()
    {
        await using var b = await SemeadaAsync();

        Assert.Equal(5, await CarregarAsync(b));

        var leads = await LeadsAsync(b);
        Assert.Equal(["ana@x.com", "bia@x.com", "caio@x.com", "davi@x.com", "eva@x.com"], leads.Select(l => l.Email));
        var ana = leads[0];
        Assert.Equal(("Ana Souza", "Acme", ""), (ana.Nome, ana.Empresa, ana.Origem));
        Assert.Equal(
            [Dia.AddDays(-1), Dia, null, Dia.AddMinutes(1), Dia.AddMinutes(8), Dia.AddMinutes(9), Dia.AddHours(3), Dia.AddDays(3), Dia.AddDays(4), Dia.AddDays(9)],
            RegrasDosLeads.Detalhe(ana).Etapas.Select(e => e.Em?.UtcDateTime));
        Assert.Equal((Dia.AddDays(-1), Dia.AddDays(9)), (ana.PrimeiroContatoEmUtc, ana.UltimaAtividadeEmUtc));
        // O aceite do teste não era guardado: não se inventa. O da demonstração, sim.
        Assert.Equal((null, Dia.AddDays(-1)), (ana.AceiteDoTesteEmUtc, ana.AceiteDaDemonstracaoEmUtc!.Value));

        string[] Feitas(int i) => RegrasDosLeads.Detalhe(leads[i]).Etapas.Where(e => e.Em is not null).Select(e => e.Etapa).ToArray();
        Assert.Equal([EtapasDoLeadV1.PediuTeste, EtapasDoLeadV1.EmailFalhou], Feitas(1)); // o último login, talvez do site, não vira "entrou"
        Assert.Equal([EtapasDoLeadV1.IniciouCompra, EtapasDoLeadV1.Comprou], Feitas(2)); // a conta que nasceu da compra não pediu o teste
        Assert.Equal([EtapasDoLeadV1.IniciouCompra], Feitas(3));
        Assert.Equal(("Do checkout", 0), (leads[3].Nome, RegrasDosLeads.Detalhe(leads[3]).Aceites.Count));
        Assert.Equal([EtapasDoLeadV1.PediuDemonstracao], Feitas(4));
        Assert.Equal((Dia, Dia), (leads[4].PediuDemonstracaoEmUtc!.Value, leads[4].PrimeiroContatoEmUtc));
        Assert.DoesNotContain("52998224725", System.Text.Json.JsonSerializer.Serialize(leads));
    }

    [Fact]
    public async Task A_carga_roda_duas_vezes_sem_duplicar_nem_apagar_o_que_o_admin_escreveu()
    {
        await using var b = await SemeadaAsync();
        await CarregarAsync(b);
        var id = (await LeadsAsync(b))[0].Id;
        await b.ComAsync(sp => sp.GetRequiredService<ILeads>().EditarAsync(id, new LeadEditadoV1(SituacoesDoLeadV1.EmContato, "Ligar segunda"), default));
        var antes = System.Text.Json.JsonSerializer.Serialize(await LeadsAsync(b));

        Assert.Equal(0, await CarregarAsync(b));

        Assert.Equal(antes, System.Text.Json.JsonSerializer.Serialize(await LeadsAsync(b)));
        Assert.Contains("Ligar segunda", antes);
    }

    /// <summary>A base da versão anterior: a migration cria as tabelas e já traz os dados, sem mudar os que existem.</summary>
    [Fact]
    public async Task A_migration_traz_os_dados_da_versao_anterior()
    {
        await using var b = new BaseDeTeste();
        await NoBancoAsync(b, async db =>
        {
            var todas = db.Database.GetMigrations().ToList();
            await db.GetService<IMigrator>().MigrateAsync(todas[todas.IndexOf("20261223180000_Leads") - 1]);
            await UsuarioDaBaseAntiga.InserirAsync(db, "ana@x.com");
            await db.Database.ExecuteSqlRawAsync("UPDATE Usuarios SET Email = Login, Nome = 'Ana'");
            return await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO PedidosDeDemonstracao (Nome, Email, Empresa, Mensagem, ConsentimentoEmUtc, RecebidoEmUtc)
                VALUES ('Ana', 'ANA@x.com', '', '', '2026-08-01 10:00:00', '2026-08-01 10:00:00')
                """);
        });

        await b.InicializarAsync();

        var lead = Assert.Single(await LeadsAsync(b));
        Assert.Equal(new DateTime(2026, 8, 1, 10, 0, 0), lead.PediuDemonstracaoEmUtc);
        Assert.NotNull(lead.PediuTesteEmUtc);
        var (pedidos, conta, pendentes) = await NoBancoAsync(b, async db => (await db.PedidosDeDemonstracao.CountAsync(), await db.Usuarios.CountAsync(u => u.Email == "ana@x.com"), db.Database.HasPendingModelChanges()));
        Assert.Equal((1, 1, false), (pedidos, conta, pendentes));
    }

    [Fact]
    public async Task O_excluido_e_o_vencido_deixam_so_o_hash_e_a_conta_e_a_compra_ficam()
    {
        await using var b = await SemeadaAsync();
        await CarregarAsync(b);
        var antes = await NoBancoAsync(b, async db => (await db.Usuarios.CountAsync(), await db.ComprasDePagamento.CountAsync(), await db.PedidosDeDemonstracao.CountAsync()));
        var ana = (await LeadsAsync(b))[0].Id;

        Assert.True(await b.ComAsync(sp => sp.GetRequiredService<ILeads>().ExcluirAsync(ana, default)));
        Assert.False(await b.ComAsync(sp => sp.GetRequiredService<ILeads>().ExcluirAsync(ana, default)));
        // Uma etapa que não é um pedido da pessoa não o traz de volta.
        foreach (var etapa in EtapasDoLeadV1.Todas.Where(e => !RegrasDosLeads.Cria(e)))
            await RegistrarAsync(b, "ana@x.com", etapa);

        Assert.DoesNotContain(await LeadsAsync(b), l => l.Email == "ana@x.com");
        Assert.Equal([RegrasDosLeads.HashDoEmail("ana@x.com")], await NoBancoAsync(b, db => db.LeadsExcluidos.Select(e => e.EmailHash).ToListAsync()));
        Assert.Equal(antes, await NoBancoAsync(b, async db => (await db.Usuarios.CountAsync(), await db.ComprasDePagamento.CountAsync(), await db.PedidosDeDemonstracao.CountAsync())));

        // Um pedido novo da pessoa, sim: é outro lead, só com o que aconteceu depois.
        await RegistrarAsync(b, "ANA@x.com ", EtapasDoLeadV1.PediuTeste);
        var nova = (await LeadsAsync(b)).Single(l => l.Email == "ana@x.com");
        Assert.Null(nova.ComprouEmUtc);
        Assert.True(await b.ComAsync(sp => sp.GetRequiredService<ILeads>().ExcluirAsync(nova.Id, default))); // o hash já existe: não falha
    }

    [Fact]
    public async Task A_retencao_e_configuravel_e_conta_da_ultima_atividade()
    {
        await using var b = new BaseDeTeste(new() { ["Leads:RetencaoDias"] = "10" });
        await b.InicializarAsync();
        await RegistrarAsync(b, "antigo@x.com", EtapasDoLeadV1.PediuTeste);
        await RegistrarAsync(b, "ativo@x.com", EtapasDoLeadV1.PediuTeste);
        b.Relogio.Agora += TimeSpan.FromDays(9);
        await RegistrarAsync(b, "ativo@x.com", EtapasDoLeadV1.Baixou);
        Task<int> ExpurgarAsync() => b.ComAsync(sp => sp.GetRequiredService<IExpurgoDeLeads>().ExpurgarAsync(default));

        Assert.Equal(0, await ExpurgarAsync());
        b.Relogio.Agora += TimeSpan.FromDays(2);
        Assert.Equal((1, 0), (await ExpurgarAsync(), await ExpurgarAsync()));

        Assert.Equal("ativo@x.com", Assert.Single(await LeadsAsync(b)).Email);
        Assert.Equal(365, new OpcoesDeLeads().RetencaoDias);
    }

    [Fact]
    public async Task Pedidos_simultaneos_da_mesma_pessoa_viram_um_lead_so()
    {
        await using var b = new BaseDeTeste();
        await b.InicializarAsync();
        string[] etapas = [EtapasDoLeadV1.PediuTeste, EtapasDoLeadV1.PediuDemonstracao, EtapasDoLeadV1.IniciouCompra];

        await Task.WhenAll(etapas.Select(e => Task.Run(() => RegistrarAsync(b, "ana@x.com", e))));

        var lead = Assert.Single(await LeadsAsync(b));
        Assert.Equal(etapas.Order(), RegrasDosLeads.Detalhe(lead).Etapas.Where(e => e.Em is not null).Select(e => e.Etapa).Order());
    }

    /// <summary>O envio que a API parada deixou no meio só vira falha quando o worker o encerra: o lead a mostra a partir daí.</summary>
    [Fact]
    public async Task O_email_que_falha_e_o_que_ficou_no_meio_aparecem_no_lead_e_o_reenvio_corrige()
    {
        await using var b = new BaseDeTeste(new() { ["Email:Host"] = "smtp.test" });
        await b.InicializarAsync();
        Task CadastrarAsync(string email) => b.ComAsync(sp => sp.GetRequiredService<IContas>().CadastrarAsync(new CadastroV1("Ana", email, true), default));
        Task<int> WorkerAsync() => b.ComAsync(sp => sp.GetRequiredService<IEnviosDeEmail>().ReenviarPendentesAsync(default));
        async Task<string> EtapaAsync(string email) => RegrasDosLeads.Resumo((await LeadsAsync(b)).Single(l => l.Email == email)).Etapa;

        b.Emails.Responder = _ => ResultadoDoEnvioDeEmail.Falhou("fora do ar");
        await CadastrarAsync("ana@x.com");
        Assert.Equal(EtapasDoLeadV1.EmailFalhou, await EtapaAsync("ana@x.com"));
        b.Emails.Responder = null;
        b.Relogio.Agora += TimeSpan.FromMinutes(2);
        Assert.Equal(1, await WorkerAsync());
        Assert.Equal(EtapasDoLeadV1.EmailEnviado, await EtapaAsync("ana@x.com"));

        await CadastrarAsync("bia@x.com");
        await NoBancoAsync(b, db => db.EnviosDeEmail.Where(e => e.Destinatario == "bia@x.com").ExecuteUpdateAsync(s => s
            .SetProperty(e => e.Situacao, SituacoesDoEmailV1.Pendente).SetProperty(e => e.EnviadoEmUtc, (DateTime?)null).SetProperty(e => e.ProximaTentativaEmUtc, b.Relogio.Agora.UtcDateTime)));
        await NoBancoAsync(b, db => db.Leads.Where(l => l.Email == "bia@x.com").ExecuteUpdateAsync(s => s.SetProperty(l => l.EmailEnviadoEmUtc, (DateTime?)null)));
        b.Relogio.Agora += RegrasDoEmail.PrazoDoReenvio + TimeSpan.FromHours(1);
        await WorkerAsync();
        Assert.Equal(EtapasDoLeadV1.EmailFalhou, await EtapaAsync("bia@x.com"));
    }

    [Fact]
    public void O_script_do_azure_sql_cria_as_tabelas_do_modelo_e_faz_a_mesma_carga()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("Leads.sql").Replace("\r\n", "\n");
        foreach (var tabela in new[] { "Leads", "LeadsExcluidos" })
        {
            var bloco = script[script.IndexOf($"CREATE TABLE [dbo].[{tabela}]", StringComparison.Ordinal)..];
            bloco = bloco[..bloco.IndexOf(");", StringComparison.Ordinal)];
            Assert.Equal(BaseDeTeste.ColunasNoSqlServer(tabela), bloco.Split('\n').Select(l => l.Trim().TrimEnd(',')).Where(l => l.StartsWith('[')));
            Assert.Equal(["Leads.sql"], EsquemaDoBanco.ScriptsQueTrazem(tabela, null)); // o que o /health indica
        }

        using var db = new DevKitPageDb(new DbContextOptionsBuilder<DevKitPageDb>().UseSqlServer("Server=.;Database=modelo").Options);
        var indices = Regex.Matches(db.Database.GenerateCreateScript(), @"CREATE (?:UNIQUE )?INDEX \[IX_Leads_[^;]*;").Select(m => m.Value).ToArray();
        Assert.Equal(3, indices.Length);
        Assert.All(indices, indice => Assert.Contains(indice, script.Replace("[dbo].", string.Empty, StringComparison.Ordinal)));

        // As duas cargas são o mesmo SQL em dois dialetos; o script, que roda de novo, ainda confere os excluídos.
        static string Comum(string sql) => Regex.Replace(sql.Replace("LOWER(LTRIM(RTRIM(", "lower(trim(").Replace(")))", "))").Replace("SUBSTRING(", "substr(").Replace("[", "").Replace("]", "").Replace("dbo.", ""), @"\s+", " ").Trim();
        const string Excluidos = " AND NOT EXISTS (SELECT 1 FROM LeadsExcluidos x WHERE x.EmailHash = CONVERT(nvarchar(64), HASHBYTES('SHA2_256', CONVERT(nvarchar(254), f.Email)), 2))";
        var carga = Comum(script[script.IndexOf("WITH Fatos", StringComparison.Ordinal)..script.LastIndexOf("GO", StringComparison.Ordinal)]);
        Assert.Contains(Comum(Excluidos), carga);
        Assert.Equal(Comum(LeadsMigration.Carga), carga.Replace(Comum(Excluidos), "").Replace("  ", " "));
    }
}
