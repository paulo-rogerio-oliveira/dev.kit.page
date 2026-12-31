using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>
/// O registro e o reenvio dos e-mails (assinaturas-e-leads, item 1) na base de verdade, com o relógio do teste: a espera
/// crescente e o teto, o reinício da API, duas instâncias ao mesmo tempo, o link que continua valendo e o script do Azure SQL.
/// </summary>
public sealed class EnviosDeEmailTests : IAsyncLifetime
{
    private const string Ana = "ana@solo.com";

    private static readonly ResultadoDoEnvioDeEmail Fora = ResultadoDoEnvioDeEmail.Falhou("O servidor está fora.");

    private readonly BaseDeTeste _base = new(new() { ["Email:Host"] = "smtp.test" });

    public Task InitializeAsync() => _base.InicializarAsync();

    public async Task DisposeAsync() => await _base.DisposeAsync();

    private static Task CadastrarAsync(BaseDeTeste b, string email = Ana)
        => b.ComAsync(sp => sp.GetRequiredService<IContas>().CadastrarAsync(new CadastroV1("Ana", email, true), default));

    private static Task<int> VoltaAsync(BaseDeTeste b) => b.ComAsync(sp => sp.GetRequiredService<IEnviosDeEmail>().ReenviarPendentesAsync(default));

    private static Task<List<RegistroDeEmail>> EnviosAsync(BaseDeTeste b)
        => b.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().EnviosDeEmail.AsNoTracking().OrderBy(e => e.Id).ToListAsync());

    private static Task<string> DefinirSenhaAsync(BaseDeTeste b, string token)
        => b.ComAsync(sp => sp.GetRequiredService<IContas>().DefinirSenhaAsync(token, "senhaNova2026x", default));

    /// <summary>Outra API sobre a MESMA base: o que sobra de um reinício é só o que está no banco.</summary>
    private BaseDeTeste Reiniciada()
    {
        var nova = new BaseDeTeste(new()
        {
            ["Email:Host"] = "smtp.test",
            ["ConnectionStrings:DevKitPage"] = _base.Servicos.GetRequiredService<IConfiguration>().GetConnectionString("DevKitPage"),
        });
        nova.Relogio.Agora = _base.Relogio.Agora;
        return nova;
    }

    [Fact]
    public async Task A_espera_cresce_a_cada_falha_e_para_no_teto()
    {
        _base.Emails.Responder = _ => Fora;
        await CadastrarAsync(_base);

        var esperas = new List<TimeSpan>();
        while ((await EnviosAsync(_base)).Single() is { ProximaTentativaEmUtc: { } proxima })
        {
            var espera = proxima - _base.Relogio.Agora.UtcDateTime;
            esperas.Add(espera);
            // Antes da hora, a volta do worker não tenta.
            _base.Relogio.Agora += espera - TimeSpan.FromSeconds(1);
            var antes = (await EnviosAsync(_base)).Single().Tentativas;
            await VoltaAsync(_base);
            Assert.Equal(antes, (await EnviosAsync(_base)).Single().Tentativas);
            _base.Relogio.Agora += TimeSpan.FromSeconds(1);
            await VoltaAsync(_base);
        }

        Assert.Equal(RegrasDoEmail.MaximoDeTentativas - 1, esperas.Count);
        Assert.Equal(esperas.Order(), esperas);
        Assert.Equal(esperas.Count, esperas.Distinct().Count());
        var envio = (await EnviosAsync(_base)).Single();
        Assert.Equal((SituacoesDoEmailV1.Falhou, RegrasDoEmail.MaximoDeTentativas, "O servidor está fora."), (envio.Situacao, envio.Tentativas, envio.UltimoErro));
        _base.Emails.Responder = null;
        _base.Relogio.Agora += TimeSpan.FromHours(1);
        Assert.Equal(0, await VoltaAsync(_base));
    }

    [Fact]
    public async Task O_reinicio_nao_perde_o_pendente_nem_repete_o_que_saiu()
    {
        await CadastrarAsync(_base, "saiu@solo.com");
        // A API cai com o envio na mão: a exceção interrompe a tentativa sem gravar o resultado dela.
        _base.Emails.Responder = _ => throw new InvalidOperationException("a API caiu");
        await CadastrarAsync(_base);
        Assert.Equal([SituacoesDoEmailV1.Enviado, SituacoesDoEmailV1.Pendente], (await EnviosAsync(_base)).Select(e => e.Situacao));

        await using var nova = Reiniciada();
        Assert.Equal(0, await VoltaAsync(nova)); // a reserva ainda vale: pode ser outra instância enviando
        nova.Relogio.Agora += RegrasDoEmail.DuracaoDaReserva;
        Assert.Equal(1, await VoltaAsync(nova));

        Assert.Equal(Ana, Assert.Single(nova.Emails.Mensagens).Para);
        Assert.Equal(string.Empty, await DefinirSenhaAsync(nova, nova.Emails.TokenPara(Ana)));
        nova.Relogio.Agora += TimeSpan.FromHours(1);
        Assert.Equal(0, await VoltaAsync(nova));
        Assert.Equal([1, 2], (await EnviosAsync(nova)).Select(e => e.Tentativas));
    }

    /// <summary>O gateway não repete o aviso já gravado: o envio da compra tem de estar na MESMA transação dele.</summary>
    [Fact]
    public async Task A_compra_aprovada_com_a_api_caindo_no_envio_ainda_entrega_o_link()
    {
        var aviso = new AvisoDoGatewayV1("evt_1", TiposDeAviso.PagamentoAprovado, new DadosDoAvisoV1(Ana, "Ana", "sub_1", PlanosV1.Pro));
        _base.Emails.Responder = _ => throw new InvalidOperationException("a API caiu");
        Assert.True(await _base.ComAsync(sp => sp.GetRequiredService<IPagamentos>().ProcessarAsync(aviso, default)));

        await using var nova = Reiniciada();
        Assert.False(await nova.ComAsync(sp => sp.GetRequiredService<IPagamentos>().ProcessarAsync(aviso, default)));
        Assert.Empty(nova.Emails.Mensagens);
        nova.Relogio.Agora += RegrasDoEmail.DuracaoDaReserva;
        Assert.Equal(1, await VoltaAsync(nova));

        Assert.Equal("Bem-vindo ao dev.kit: defina a sua senha", Assert.Single(nova.Emails.Mensagens).Assunto);
        Assert.Equal(string.Empty, await DefinirSenhaAsync(nova, nova.Emails.TokenPara(Ana)));
    }

    [Fact]
    public async Task Duas_instancias_na_mesma_volta_entregam_uma_vez_so()
    {
        _base.Emails.Responder = _ => Fora;
        await CadastrarAsync(_base);
        _base.Emails.Responder = null;
        _base.Relogio.Agora += TimeSpan.FromMinutes(1);

        // As duas leram a fila antes de qualquer uma reservar: só quem troca a reserva lida envia.
        var voltas = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Task.Run(() => VoltaAsync(_base))));

        Assert.Equal(1, voltas.Sum());
        Assert.Single(_base.Emails.Mensagens);
        Assert.Equal(2, (await EnviosAsync(_base)).Single().Tentativas);
    }

    [Fact]
    public async Task O_mesmo_cadastro_em_pedidos_simultaneos_cria_uma_conta_e_responde_sem_erro()
    {
        await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => Task.Run(() => CadastrarAsync(_base))));

        Assert.Equal(1, await _base.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().Usuarios.CountAsync(u => u.Email == Ana)));
        Assert.NotEmpty(_base.Emails.Mensagens);
    }

    [Fact]
    public async Task O_link_que_chegou_vale_ate_outro_sair_e_o_novo_invalida_o_anterior()
    {
        await CadastrarAsync(_base);
        var primeiro = _base.Emails.TokenPara(Ana);
        _base.Emails.Responder = _ => Fora;
        await _base.ComAsync(async sp => { await sp.GetRequiredService<IContas>().PedirLinkAsync(Ana, default); return 0; });

        // O segundo não saiu: quem tem o primeiro não fica sem link.
        Assert.Contains("senha", await _base.ComAsync(sp => sp.GetRequiredService<IContas>().DefinirSenhaAsync(primeiro, "x", default)), StringComparison.OrdinalIgnoreCase);
        _base.Emails.Responder = null;
        _base.Relogio.Agora += TimeSpan.FromMinutes(1);
        Assert.Equal(1, await VoltaAsync(_base));

        Assert.StartsWith("Este link já foi usado", await DefinirSenhaAsync(_base, primeiro));
        Assert.Equal(string.Empty, await DefinirSenhaAsync(_base, _base.Emails.TokenPara(Ana)));
    }

    [Fact]
    public async Task O_pedido_mais_novo_do_mesmo_tipo_encerra_o_antigo_que_falhou()
    {
        _base.Emails.Responder = _ => Fora;
        await CadastrarAsync(_base);
        _base.Emails.Responder = null;
        await CadastrarAsync(_base);
        _base.Relogio.Agora += TimeSpan.FromMinutes(1);

        Assert.Equal(0, await VoltaAsync(_base));

        Assert.Single(_base.Emails.Mensagens);
        var antigo = (await EnviosAsync(_base))[0];
        Assert.Equal((SituacoesDoEmailV1.Falhou, null), (antigo.Situacao, antigo.ProximaTentativaEmUtc));
        Assert.StartsWith("Substituído", antigo.UltimoErro);
        var reenvio = await _base.ComAsync(sp => sp.GetRequiredService<IEnviosDeEmail>().ReenviarAsync(antigo.Id, default));
        Assert.Equal(FalhaNaGestao.Conflito, reenvio.Falha);
    }

    [Fact]
    public async Task A_conta_bloqueada_depois_do_pedido_nao_recebe_o_link()
    {
        _base.Emails.Responder = _ => Fora;
        await CadastrarAsync(_base);
        _base.Emails.Responder = null;
        await _base.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().Usuarios.Where(u => u.Email == Ana)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.BloqueadoPeloAdmin, true)));
        _base.Relogio.Agora += TimeSpan.FromMinutes(1);

        Assert.Equal(0, await VoltaAsync(_base));

        Assert.Empty(_base.Emails.Mensagens);
        Assert.Null((await EnviosAsync(_base)).Single().ProximaTentativaEmUtc);
    }

    /// <summary>Sem a configuração o envio espera sem gastar as tentativas; configurado, sai — mas não o que já ficou velho.</summary>
    [Fact]
    public async Task Sem_smtp_o_envio_espera_a_configuracao_ate_o_prazo()
    {
        await using var sem = new BaseDeTeste(new() { ["Email:Host"] = "" });
        await sem.InicializarAsync();
        sem.Emails.Responder = _ => ResultadoDoEnvioDeEmail.Falhou("Email:Host não configurado: nenhum e-mail sai.");
        await CadastrarAsync(sem, "velho@solo.com");
        sem.Relogio.Agora += TimeSpan.FromHours(71);
        await CadastrarAsync(sem);
        sem.Relogio.Agora += TimeSpan.FromHours(2);
        Assert.Equal(0, await VoltaAsync(sem));

        var envios = await EnviosAsync(sem);
        Assert.Equal([1, 1], envios.Select(e => e.Tentativas));
        Assert.Null(envios[0].ProximaTentativaEmUtc);

        await using var com = new BaseDeTeste(new()
        {
            ["Email:Host"] = "smtp.test",
            ["ConnectionStrings:DevKitPage"] = sem.Servicos.GetRequiredService<IConfiguration>().GetConnectionString("DevKitPage"),
        });
        com.Relogio.Agora = sem.Relogio.Agora;
        Assert.Equal(1, await VoltaAsync(com));
        Assert.Equal(Ana, Assert.Single(com.Emails.Mensagens).Para);
    }

    /// <summary>O remetente padrão e o usuário sem senha também seguram a fila, sem gastar as tentativas.</summary>
    [Theory]
    [InlineData("Email:Remetente", OpcoesDeEmail.RemetentePadrao)]
    [InlineData("Email:Usuario", "conta-sem-senha")]
    public async Task Com_o_smtp_incompleto_o_envio_espera_sem_gastar_tentativa(string chave, string valor)
    {
        _base.Emails.Responder = _ => Fora;
        await CadastrarAsync(_base);
        _base.Relogio.Agora += TimeSpan.FromHours(1);
        await using (var incompleta = new BaseDeTeste(new()
        {
            ["Email:Host"] = "smtp.test",
            [chave] = valor,
            ["ConnectionStrings:DevKitPage"] = _base.Conexao,
        }))
        {
            incompleta.Relogio.Agora = _base.Relogio.Agora;
            Assert.Equal(0, await VoltaAsync(incompleta));
            Assert.Empty(incompleta.Emails.Mensagens);
        }

        Assert.Equal(1, (await EnviosAsync(_base)).Single().Tentativas);
        _base.Emails.Responder = null;
        Assert.Equal(1, await VoltaAsync(_base));
    }

    [Fact]
    public async Task Sem_a_url_do_site_o_email_com_link_relativo_nao_sai()
    {
        await using var semSite = new BaseDeTeste(new() { ["Email:Host"] = "smtp.test", ["Conta:UrlDoSite"] = "" });
        await semSite.InicializarAsync();
        await CadastrarAsync(semSite);

        Assert.Empty(semSite.Emails.Mensagens);
        Assert.StartsWith("Conta:UrlDoSite não configurada", (await EnviosAsync(semSite)).Single().UltimoErro);
    }

    [Fact]
    public async Task O_registro_nao_guarda_o_corpo_nem_o_token_e_o_expurgo_respeita_a_retencao()
    {
        await CadastrarAsync(_base);
        var token = _base.Emails.TokenPara(Ana);
        var linha = System.Text.Json.JsonSerializer.Serialize((await EnviosAsync(_base)).Single());
        Assert.DoesNotContain(token, linha);
        Assert.DoesNotContain("definir-senha", linha);

        Task<int> Expurgar() => _base.ComAsync(sp => sp.GetRequiredService<IExpurgoDeEmails>().ExpurgarAsync(default));
        _base.Relogio.Agora += TimeSpan.FromDays(89);
        Assert.Equal(0, await Expurgar());
        _base.Relogio.Agora += TimeSpan.FromDays(2);
        Assert.Equal(1, await Expurgar());
    }

    [Fact]
    public async Task A_migration_deixa_o_modelo_em_dia()
        => Assert.False(await _base.ComAsync(sp => Task.FromResult(sp.GetRequiredService<DevKitPageDb>().Database.HasPendingModelChanges())));

    [Fact]
    public void Script_do_azure_sql_cria_a_tabela_com_as_colunas_e_os_indices_do_modelo()
    {
        var script = BaseDeTeste.ScriptDoAzureSql("EnviosDeEmail.sql");

        Assert.Contains("IF OBJECT_ID(N'[dbo].[EnviosDeEmail]', N'U') IS NULL", script);
        foreach (var coluna in BaseDeTeste.ColunasNoSqlServer("EnviosDeEmail"))
            Assert.Contains(coluna, script);
        foreach (var indice in new[] { "ProximaTentativaEmUtc", "CriadoEmUtc", "UsuarioId_Tipo" })
            Assert.Contains($"CREATE INDEX [IX_EnviosDeEmail_{indice}]", script);
        Assert.Contains("REFERENCES [dbo].[Usuarios] ([Id]) ON DELETE CASCADE", script);
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|UPDATE|INSERT|ALTER)\b", comandos); // só acrescenta
    }
}
