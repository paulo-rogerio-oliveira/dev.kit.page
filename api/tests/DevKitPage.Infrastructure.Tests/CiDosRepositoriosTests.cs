using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>
/// O CI dos repositórios na base (funcionamento-workflow, item 3): a migration e o script do Azure SQL, a leitura atrasada que não
/// apaga a nova, os ajustes ao mesmo tempo (um grava, o outro é conflito) e uma parte que não apaga a outra.
/// </summary>
public sealed class CiDosRepositoriosTests : IAsyncLifetime
{
    private const string Repositorio = "https://github.com/acme/app";
    private readonly BaseDeTeste _base = new();
    private EscopoDoDesign _ana = null!;

    public async Task InitializeAsync()
    {
        await _base.InicializarAsync();
        _ana = new(await _base.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().Usuarios.Select(u => u.Id).SingleAsync()), null, false);
    }

    public async Task DisposeAsync() => await _base.DisposeAsync();

    private Task<T> Ci<T>(Func<ICiDosRepositorios, Task<T>> acao) => _base.ComAsync(sp => acao(sp.GetRequiredService<ICiDosRepositorios>()));

    private Task<LeituraDoCiRecebidaV1> Ler(string workflow, DateTimeOffset em, string repositorio = Repositorio)
        => Ci(c => c.GravarLeituraAsync(_ana, new(repositorio, CiDosRepositoriosV1.Automatico, [workflow], em), default));

    private Task<ResultadoDoAjusteDoCi> Ajustar(string workflow, int? versao, EscopoDoDesign? quem = null)
        => Ci(c => c.GravarAjusteAsync(quem ?? _ana, new(Repositorio, CiDosRepositoriosV1.ModoWorkflows, [workflow], VersaoEsperada: versao), default));

    [Fact]
    public async Task A_migration_traz_a_tabela_e_nao_deixa_mudanca_de_modelo_pendente()
    {
        var (aplicadas, pendente) = await _base.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            return ((await db.Database.GetAppliedMigrationsAsync()).ToArray(), db.Database.HasPendingModelChanges());
        });

        Assert.Contains(aplicadas, m => m.EndsWith("_CiDosRepositorios", StringComparison.Ordinal));
        Assert.False(pendente);
    }

    [Fact]
    public void Script_do_azure_sql_cria_a_tabela_do_modelo_e_so_acrescenta()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("CiDosRepositorios.sql");

        Assert.Contains("IF OBJECT_ID(N'[dbo].[CiDosRepositorios]', N'U') IS NULL", script);
        foreach (var coluna in BaseDeTeste.ColunasNoSqlServer("CiDosRepositorios"))
            Assert.Contains(coluna, script);
        foreach (var indice in new[] { "UNIQUE INDEX [IX_CiDosRepositorios_Espaco_Chave]", "INDEX [IX_CiDosRepositorios_EmpresaId]", "INDEX [IX_CiDosRepositorios_LeituraAutorId]", "INDEX [IX_CiDosRepositorios_AjusteAutorId]" })
            Assert.Contains("CREATE " + indice, script);
        Assert.Equal(["CiDosRepositorios.sql"], EsquemaDoBanco.ScriptsQueTrazem("CiDosRepositorios", null));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|UPDATE|INSERT|ALTER)\b|\bDELETE\s+FROM\b", comandos);
    }

    [Fact]
    public async Task A_leitura_atrasada_nao_apaga_a_nova_e_a_do_relogio_adiantado_nao_segura_as_outras()
    {
        var t = _base.Relogio.Agora;
        Assert.True((await Ler("ci-1", t.AddMinutes(-10))).Aplicada);
        Assert.True((await Ler("ci-2", t.AddMinutes(-5))).Aplicada);

        var atrasada = await Ler("ci-velho", t.AddMinutes(-7));
        Assert.False(atrasada.Aplicada);
        Assert.Equal(["ci-2"], atrasada.Ci.Workflows);
        Assert.Equal(t.AddMinutes(-5), atrasada.Ci.Leitura!.LidaEm);

        // A máquina com o relógio um dia adiantado: vale a hora da API, e a leitura seguinte entra.
        Assert.Equal(t, (await Ler("ci-3", t.AddDays(1))).Ci.Leitura!.LidaEm);
        _base.Relogio.Agora = t.AddMinutes(1);
        Assert.True((await Ler("ci-4", t.AddMinutes(1))).Aplicada);
        Assert.Equal(["ci-4"], Assert.Single(await Ci(c => c.ListarAsync(_ana, null, default))).Workflows);
    }

    [Fact]
    public async Task Leituras_simultaneas_do_mesmo_repositorio_deixam_a_mais_nova_numa_linha_so()
    {
        var t = _base.Relogio.Agora;
        var respostas = await Task.WhenAll(Enumerable.Range(1, 12).Select(i => Task.Run(() => Ler($"ci-{i}", t.AddMinutes(-i)))));

        Assert.True(respostas[0].Aplicada);
        Assert.Equal(["ci-1"], Assert.Single(await Ci(c => c.ListarAsync(_ana, null, default))).Workflows);
    }

    [Fact]
    public async Task Dois_ajustes_ao_mesmo_tempo_gravam_um_e_o_outro_e_conflito_com_o_atual()
    {
        foreach (var versao in new int?[] { null, 1 }) // o primeiro ajuste (insert) e o seguinte (update)
        {
            var resultados = await Task.WhenAll(Enumerable.Range(1, 8).Select(i => Task.Run(() => Ajustar($"v{versao}-ci-{i}", versao))));

            var gravado = Assert.Single(resultados, r => r.Gravado);
            Assert.All(resultados, r => Assert.Equal(gravado.Atual.Workflows, r.Atual.Workflows));
            Assert.Equal((versao ?? 0) + 1, gravado.Atual.Ajuste!.Versao);
        }
    }

    [Fact]
    public async Task O_reenvio_do_mesmo_ajuste_e_idempotente_e_o_de_outra_pessoa_e_conflito()
    {
        Assert.True((await Ajustar("ci", null)).Gravado);
        var reenvio = await Ajustar("ci", null);
        Assert.True(reenvio.Gravado);
        Assert.Equal(1, reenvio.Atual.Ajuste!.Versao);

        Assert.False((await Ajustar("outro", null)).Gravado);
        Assert.False((await Ajustar("ci", 7)).Gravado);

        // A versão esperada de um ajuste que não existe é conflito, e não cria linha.
        var inexistente = await Ci(c => c.GravarAjusteAsync(_ana, new("https://github.com/acme/novo", CiDosRepositoriosV1.ModoSemCi, VersaoEsperada: 2), default));
        Assert.False(inexistente.Gravado);
        Assert.Equal(CiDosRepositoriosV1.SemLeitura, inexistente.Atual.Origem);
        Assert.Single(await Ci(c => c.ListarAsync(_ana, null, default)));
    }

    [Fact]
    public async Task A_leitura_nao_mexe_no_ajuste_nem_o_ajuste_na_leitura_e_voltar_ao_automatico_mantem_a_versao()
    {
        var t = _base.Relogio.Agora;
        await Ajustar("do-time", null);
        var lida = await Ler("achado", t.AddMinutes(-1), "git@github.com:Acme/App.git"); // a mesma linha, por outra forma da URL
        Assert.True(lida.Aplicada);
        Assert.Equal((CiDosRepositoriosV1.Ajuste, 1), (lida.Ci.Origem, lida.Ci.Ajuste!.Versao));
        Assert.Equal(["do-time"], lida.Ci.Workflows);
        Assert.Equal(["achado"], lida.Ci.Leitura!.Workflows);

        Assert.Equal(["achado"], (await Ajustar("do-time-2", 1)).Atual.Leitura!.Workflows);
        var volta = await Ci(c => c.GravarAjusteAsync(_ana, new(Repositorio, CiDosRepositoriosV1.ModoAutomatico, VersaoEsperada: 2), default));
        Assert.True(volta.Gravado);
        Assert.Equal((CiDosRepositoriosV1.Automatico, 3), (volta.Atual.Origem, volta.Atual.Ajuste!.Versao));
        Assert.Equal(["achado"], volta.Atual.Workflows);
        Assert.False((await Ajustar("tarde-demais", 1)).Gravado);
    }
}
