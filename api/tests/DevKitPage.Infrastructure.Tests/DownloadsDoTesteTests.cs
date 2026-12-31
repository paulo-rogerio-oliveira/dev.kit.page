using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>O link de baixar o teste (assinaturas-e-leads, item 4) na base de verdade: o hash, a validade, o uso e o script do Azure SQL.</summary>
public sealed class DownloadsDoTesteTests : IAsyncLifetime
{
    private const string Ana = "ana@teste.com";

    private readonly BaseDeTeste _base = new(new() { ["Email:Host"] = "smtp.test", ["Conta:DownloadsPorLink"] = "3" });

    public Task InitializeAsync() => _base.InicializarAsync();

    public async Task DisposeAsync() => await _base.DisposeAsync();

    private Task CadastrarAsync() => _base.ComAsync(sp => sp.GetRequiredService<IContas>().CadastrarAsync(new CadastroV1("Ana", Ana, true), default));

    private Task<T> ComDownloadsAsync<T>(Func<IDownloadsDoTeste, Task<T>> acao) => _base.ComAsync(sp => acao(sp.GetRequiredService<IDownloadsDoTeste>()));

    private Task<List<LinkDeDownload>> LinksAsync() => _base.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().LinksDeDownload.AsNoTracking().OrderBy(l => l.Id).ToListAsync());

    private async Task<RecusaDoLink> ConferirAsync(string token) => (await ComDownloadsAsync(d => d.ConferirAsync(token, default))).Recusa;

    [Fact]
    public async Task O_banco_guarda_so_o_hash_e_o_link_vale_ate_a_validade()
    {
        await CadastrarAsync();
        var token = _base.Emails.TokenDoDownloadPara(Ana);

        var link = Assert.Single(await LinksAsync());
        Assert.Equal(ChaveDeMaquina.Hash(token), link.TokenHash);
        Assert.DoesNotContain(token, System.Text.Json.JsonSerializer.Serialize(link));
        Assert.Equal(link.CriadoEmUtc.AddHours(24), link.ExpiraEmUtc);

        _base.Relogio.Agora += TimeSpan.FromHours(24) - TimeSpan.FromSeconds(1);
        Assert.Equal(RecusaDoLink.Nenhuma, await ConferirAsync(token));
        _base.Relogio.Agora += TimeSpan.FromSeconds(1);
        Assert.Equal(RecusaDoLink.Vencido, await ConferirAsync(token));
        Assert.Equal(RecusaDoLink.Vencido, await ComDownloadsAsync(d => d.ConsumirAsync(link.Id, default)));
        Assert.Equal(0, Assert.Single(await LinksAsync()).Downloads);
    }

    [Fact]
    public async Task Downloads_simultaneos_nao_passam_do_teto()
    {
        await CadastrarAsync();
        var id = Assert.Single(await LinksAsync()).Id;

        var usos = await Task.WhenAll(Enumerable.Range(0, 10).Select(_ => Task.Run(() => ComDownloadsAsync(d => d.ConsumirAsync(id, default)))));

        Assert.Equal(3, usos.Count(r => r == RecusaDoLink.Nenhuma));
        Assert.Equal(7, usos.Count(r => r == RecusaDoLink.Esgotado));
        Assert.Equal(3, Assert.Single(await LinksAsync()).Downloads);
    }

    /// <summary>Como o link da senha: o que já chegou só deixa de valer quando outro SAI.</summary>
    [Fact]
    public async Task O_link_novo_so_substitui_o_anterior_quando_o_email_sai()
    {
        await CadastrarAsync();
        var primeiro = _base.Emails.TokenDoDownloadPara(Ana);
        _base.Emails.Responder = _ => ResultadoDoEnvioDeEmail.Falhou("O servidor está fora.");
        await CadastrarAsync();
        Assert.Equal(RecusaDoLink.Nenhuma, await ConferirAsync(primeiro));
        Assert.Null((await LinksAsync())[1].EnviadoEmUtc);

        _base.Emails.Responder = null;
        _base.Relogio.Agora += TimeSpan.FromMinutes(1);
        Assert.Equal(1, await _base.ComAsync(sp => sp.GetRequiredService<IEnviosDeEmail>().ReenviarPendentesAsync(default)));

        Assert.Equal(RecusaDoLink.Vencido, await ConferirAsync(primeiro));
        Assert.Equal(RecusaDoLink.Nenhuma, await ConferirAsync(_base.Emails.TokenDoDownloadPara(Ana)));
    }

    /// <summary>A abertura e o download guardam a PRIMEIRA vez: é o que o acompanhamento dos leads lê.</summary>
    [Fact]
    public async Task A_abertura_e_o_download_guardam_a_primeira_data()
    {
        await CadastrarAsync();
        var token = _base.Emails.TokenDoDownloadPara(Ana);
        var id = Assert.Single(await LinksAsync()).Id;
        var inicio = _base.Relogio.Agora.UtcDateTime;

        for (var i = 0; i < 2; i++)
        {
            await ComDownloadsAsync(d => d.AbrirAsync(token, default));
            await ComDownloadsAsync(d => d.ConsumirAsync(id, default));
            await ComDownloadsAsync(async d => { await d.ConcluirAsync(id); return 0; });
            _base.Relogio.Agora += TimeSpan.FromHours(1);
        }

        var link = Assert.Single(await LinksAsync());
        Assert.Equal((inicio, inicio, inicio, 2), (link.EnviadoEmUtc, link.AbertoEmUtc, link.BaixadoEmUtc, link.Downloads));
    }

    [Fact]
    public void Script_do_azure_sql_cria_a_tabela_com_as_colunas_e_os_indices_do_modelo()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("LinksDeDownload.sql");

        Assert.Contains("IF OBJECT_ID(N'[dbo].[LinksDeDownload]', N'U') IS NULL", script);
        foreach (var coluna in BaseDeTeste.ColunasNoSqlServer("LinksDeDownload"))
            Assert.Contains(coluna, script);
        Assert.Contains("CREATE UNIQUE INDEX [IX_LinksDeDownload_TokenHash]", script);
        Assert.Contains("CREATE INDEX [IX_LinksDeDownload_UsuarioId]", script);
        Assert.Contains("REFERENCES [dbo].[Usuarios] ([Id]) ON DELETE CASCADE", script);
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|UPDATE|INSERT|ALTER)\b", comandos); // só acrescenta
    }
}
