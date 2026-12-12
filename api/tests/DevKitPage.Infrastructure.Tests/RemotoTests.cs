using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>
/// O controle remoto na infraestrutura: o script do Azure SQL com as colunas do modelo, a migração sem mudança pendente,
/// a conexão contada pelo relógio da API, o isolamento por usuário e a retenção pelo último contato.
/// </summary>
public sealed class RemotoTests
{
    private static HeartbeatV1 Heartbeat(string maquina = "m-1") => new(RemotoV1.Contrato, maquina, "PC", "75", "servico", false, "", false);

    private static async Task<(BaseDeTeste Base, int Ana, int Bia)> BaseAsync()
    {
        var baseDeTeste = new BaseDeTeste();
        await baseDeTeste.InicializarAsync();
        var ids = await baseDeTeste.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            var ana = new Usuario { Login = "ana", Papel = Papeis.Dev, CriadoEmUtc = baseDeTeste.Relogio.Agora.UtcDateTime };
            var bia = new Usuario { Login = "bia", Papel = Papeis.Dev, CriadoEmUtc = baseDeTeste.Relogio.Agora.UtcDateTime };
            db.Usuarios.AddRange(ana, bia);
            await db.SaveChangesAsync();
            return (ana.Id, bia.Id);
        });
        return (baseDeTeste, ids.Item1, ids.Item2);
    }

    [Fact]
    public void Script_do_azure_sql_cria_a_tabela_com_as_colunas_do_modelo()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("Remoto.sql");

        Assert.Contains("OBJECT_ID(N'[dbo].[MaquinasRemotas]', N'U') IS NULL", script);
        foreach (var coluna in BaseDeTeste.ColunasNoSqlServer("MaquinasRemotas"))
            Assert.Contains(coluna, script);
        Assert.Contains("CREATE UNIQUE INDEX [IX_MaquinasRemotas_UsuarioId_MaquinaId]", script);
        Assert.Equal(["Remoto.sql"], EsquemaDoBanco.ScriptsQueTrazem("MaquinasRemotas", null));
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

        Assert.Contains(aplicadas, m => m.EndsWith("_RemotoHeartbeatERetrato", StringComparison.Ordinal));
        Assert.False(pendente);
    }

    [Fact]
    public async Task A_maquina_desconecta_sem_heartbeat_pelo_relogio_da_api_e_fica_so_com_o_dono()
    {
        var (baseDeTeste, ana, bia) = await BaseAsync();
        await using var _ = baseDeTeste;
        await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().RegistrarHeartbeatAsync(ana, Heartbeat(), default));

        var conectada = Assert.Single(await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().MaquinasAsync(ana, default)));
        Assert.True(conectada.Conectada);
        Assert.Equal(RemotoV1.AgenteParado, conectada.EstadoDoAgente);
        Assert.Empty(await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().MaquinasAsync(bia, default)));

        baseDeTeste.Relogio.Agora = baseDeTeste.Relogio.Agora.AddSeconds(RemotoV1.SegundosAteDesconectar + 1);
        Assert.False(Assert.Single(await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().MaquinasAsync(ana, default))).Conectada);
    }

    [Fact]
    public async Task A_retencao_apaga_so_a_maquina_sem_contato_alem_do_prazo()
    {
        var (baseDeTeste, ana, bia) = await BaseAsync();
        await using var _ = baseDeTeste;
        await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().RegistrarHeartbeatAsync(ana, Heartbeat("antiga"), default));
        baseDeTeste.Relogio.Agora = baseDeTeste.Relogio.Agora.AddDays(29);
        await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().RegistrarHeartbeatAsync(bia, Heartbeat("recente"), default));
        baseDeTeste.Relogio.Agora = baseDeTeste.Relogio.Agora.AddDays(2);

        var apagadas = await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IExpurgoDoRemoto>().ExpurgarAsync(default));

        Assert.Equal(1, apagadas);
        var restantes = await baseDeTeste.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().MaquinasRemotas.Select(m => m.MaquinaId).ToListAsync());
        Assert.Equal(["recente"], restantes);
    }

    [Fact]
    public async Task Relogio_adiantado_nao_congela_o_retrato_e_heartbeat_nao_toca_na_foto()
    {
        var (baseDeTeste, ana, bia) = await BaseAsync();
        await using var _ = baseDeTeste;
        var agora = baseDeTeste.Relogio.Agora;
        var futuro = new RetratoV1(RemotoV1.Contrato, "m-1", agora.AddDays(1), [], [], []);
        Assert.True((await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().GravarRetratoAsync(ana, futuro, default))).Aplicado);
        var inicial = (await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().RetratoAsync(ana, "m-1", default)))!;
        Assert.Equal(agora, inicial.Retrato.GeradoEm);
        Assert.Equal(agora, inicial.Maquina.RetratoGeradoEm);
        Assert.False(inicial.Maquina.Conectada); // o contrato atual aceita retrato antes do heartbeat
        Assert.Null(await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().RetratoAsync(bia, "m-1", default)));

        baseDeTeste.Relogio.Agora = agora.AddSeconds(1);
        var seguinte = futuro with { GeradoEm = baseDeTeste.Relogio.Agora };
        Assert.True((await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().GravarRetratoAsync(ana, seguinte, default))).Aplicado);
        var gravado = (await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().RetratoAsync(ana, "m-1", default)))!;
        Assert.Equal(seguinte.GeradoEm, gravado.Retrato.GeradoEm);
        Assert.False((await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().GravarRetratoAsync(ana, seguinte with { GeradoEm = agora }, default))).Aplicado);
        var depoisDoAtrasado = (await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().RetratoAsync(ana, "m-1", default)))!;
        Assert.Equal(JsonSerializer.Serialize(gravado), JsonSerializer.Serialize(depoisDoAtrasado));

        baseDeTeste.Relogio.Agora = agora.AddSeconds(2);
        await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().RegistrarHeartbeatAsync(ana, Heartbeat(), default));
        var depoisDoHeartbeat = (await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().RetratoAsync(ana, "m-1", default)))!;
        Assert.True(depoisDoHeartbeat.Maquina.Conectada);
        Assert.Equal(gravado.Retrato.GeradoEm, depoisDoHeartbeat.Retrato.GeradoEm);
        Assert.Equal(gravado.RecebidoEm, depoisDoHeartbeat.RecebidoEm);
        Assert.Empty(depoisDoHeartbeat.Retrato.Projetos!);

        // Uma foto futura já persistida pela versão anterior também não deve prender o próximo envio válido.
        await baseDeTeste.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().MaquinasRemotas
            .Where(m => m.UsuarioId == ana && m.MaquinaId == "m-1")
            .ExecuteUpdateAsync(m => m.SetProperty(x => x.RetratoGeradoEmUtc, agora.AddDays(1).UtcDateTime)));
        Assert.True((await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().GravarRetratoAsync(ana,
            seguinte with { GeradoEm = baseDeTeste.Relogio.Agora }, default))).Aplicado);
        Assert.Equal(baseDeTeste.Relogio.Agora,
            (await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().RetratoAsync(ana, "m-1", default)))!.Retrato.GeradoEm);
    }

    [Fact]
    public async Task Dois_retratos_simultaneos_conservam_o_mais_novo_e_o_mesmo_carimbo_ainda_pode_ser_atualizado()
    {
        var (baseDeTeste, ana, _) = await BaseAsync();
        await using var fim = baseDeTeste;
        var agora = baseDeTeste.Relogio.Agora;
        var velho = new RetratoV1(RemotoV1.Contrato, "m-1", agora.AddSeconds(-2), [], [], []);
        var novo = velho with { GeradoEm = agora.AddSeconds(-1) };
        // Exercita corrida de primeiro insert e atualização; cada ComAsync usa um escopo/DbContext próprio.
        await Task.WhenAll(
            baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().GravarRetratoAsync(ana, velho, default)),
            baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().GravarRetratoAsync(ana, novo, default)));
        var lido = (await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().RetratoAsync(ana, "m-1", default)))!;
        Assert.Equal(novo.GeradoEm, lido.Retrato.GeradoEm);
        Assert.Equal(1, await baseDeTeste.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().MaquinasRemotas.CountAsync()));
        Assert.True((await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().GravarRetratoAsync(ana, novo, default))).Aplicado);
    }

    private static CatalogoRemotoV1 Catalogo(string maquina, DateTimeOffset gerado)
        => new(RemotoV1.Contrato, maquina, gerado, null, [new WorkItemNoCatalogoV1(812, "Handshake")], [], [], [], []);

    [Fact]
    public void Script_do_azure_sql_cria_a_tabela_do_catalogo_com_as_colunas_do_modelo()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("CatalogoRemoto.sql");

        Assert.Contains("OBJECT_ID(N'[dbo].[CatalogosRemotos]', N'U') IS NULL", script);
        foreach (var coluna in BaseDeTeste.ColunasNoSqlServer("CatalogosRemotos"))
            Assert.Contains(coluna, script);
        Assert.Contains("CREATE UNIQUE INDEX [IX_CatalogosRemotos_UsuarioId_MaquinaId]", script);
        Assert.Contains("REFERENCES [dbo].[Usuarios] ([Id]) ON DELETE CASCADE", script);
        // A verificação do esquema na subida aponta este script quando a tabela falta no Azure SQL.
        Assert.Equal(["CatalogoRemoto.sql"], EsquemaDoBanco.ScriptsQueTrazem("CatalogosRemotos", null));
    }

    [Fact]
    public async Task O_catalogo_so_entra_na_maquina_do_dono_aplica_a_migracao_e_sai_na_retencao()
    {
        var (baseDeTeste, ana, bia) = await BaseAsync();
        await using var _ = baseDeTeste;
        var agora = baseDeTeste.Relogio.Agora;
        var (aplicadas, pendente) = await baseDeTeste.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            return ((await db.Database.GetAppliedMigrationsAsync()).ToArray(), db.Database.HasPendingModelChanges());
        });
        Assert.Contains(aplicadas, m => m.EndsWith("_CatalogoRemoto", StringComparison.Ordinal));
        Assert.False(pendente);

        // Sem o heartbeat (a máquina de outro usuário, ou nenhuma), nada é gravado.
        Assert.Null(await baseDeTeste.ComAsync(sp => sp.GetRequiredService<ICatalogoRemoto>().GravarAsync(ana, Catalogo("m-1", agora), default)));
        await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IRemoto>().RegistrarHeartbeatAsync(ana, Heartbeat("m-1"), default));
        Assert.True((await baseDeTeste.ComAsync(sp => sp.GetRequiredService<ICatalogoRemoto>().GravarAsync(ana, Catalogo("m-1", agora), default)))!.Aplicado);
        Assert.Null(await baseDeTeste.ComAsync(sp => sp.GetRequiredService<ICatalogoRemoto>().GravarAsync(bia, Catalogo("m-1", agora), default)));
        Assert.Null(await baseDeTeste.ComAsync(sp => sp.GetRequiredService<ICatalogoRemoto>().LerAsync(bia, "m-1", default)));
        Assert.Equal(812, (await baseDeTeste.ComAsync(sp => sp.GetRequiredService<ICatalogoRemoto>().LerAsync(ana, "m-1", default)))!.Catalogo.WorkItems![0].Id);

        baseDeTeste.Relogio.Agora = agora.AddDays(31);
        await baseDeTeste.ComAsync(sp => sp.GetRequiredService<IExpurgoDoRemoto>().ExpurgarAsync(default));
        Assert.Equal(0, await baseDeTeste.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().CatalogosRemotos.CountAsync()));
    }
}
