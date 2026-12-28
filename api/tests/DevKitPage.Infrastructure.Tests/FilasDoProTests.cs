using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>
/// A fila do controle remoto de quem comprou o Pro (assinaturas-e-leads, item 10) na base de verdade: quem a recebe, o pagamento e
/// a conferência ao mesmo tempo, a falha do pedido, a fila que falhou no worker e o plano configurado da empresa.
/// </summary>
public sealed class FilasDoProTests
{
    private const string Rui = "rui@solo.com";

    private static async Task<BaseDeTeste> BaseAsync(Dictionary<string, string?>? configuracao = null)
    {
        var b = new BaseDeTeste(configuracao);
        await b.InicializarAsync();
        return b;
    }

    /// <summary>A compra gravada e o pagamento dela pelo webhook do Asaas.</summary>
    private static async Task<bool> ComprarAsync(BaseDeTeste b, string codigo, string plano = PlanosV1.Pro, string email = Rui)
    {
        await CompraAsync(b, codigo, plano, email);
        return await PagarAsync(b, "evt_" + codigo, codigo);
    }

    private static Task<int> CompraAsync(BaseDeTeste b, string codigo, string plano = PlanosV1.Pro, string email = Rui) => b.ComAsync(sp =>
    {
        var db = sp.GetRequiredService<DevKitPageDb>();
        db.ComprasDePagamento.Add(new CompraDePagamento
        {
            Codigo = codigo, Gateway = RegrasDosPagamentos.Asaas, Email = email, Nome = "Rui", Plano = plano, Periodicidade = PlanosV1.Mensal,
            CobrancaExterna = "pay_" + codigo, CriadaEmUtc = b.Relogio.Agora.UtcDateTime, AtualizadaEmUtc = b.Relogio.Agora.UtcDateTime,
        });
        return db.SaveChangesAsync();
    });

    private static Task<bool> PagarAsync(BaseDeTeste b, string evento, string codigo, string tipo = EventosDoAsaas.PagamentoRecebido)
        => b.ComAsync(sp => sp.GetRequiredService<IPagamentos>().ProcessarDoAsaasAsync(
            new EventoDoAsaas(evento, tipo, new CobrancaNoEventoDoAsaas("pay_" + codigo, "cus_1", "RECEIVED", "PIX", 1m, codigo)), default));

    private static Task<int> ConferirAsync(BaseDeTeste b) => b.ComAsync(sp => sp.GetRequiredService<IFilasDoPro>().ConferirAsync(default));

    private static Task<List<RecursoProvisionado>> FilasAsync(BaseDeTeste b)
        => b.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().RecursosProvisionados.AsNoTracking().OrderBy(r => r.Id).ToListAsync());

    private static Task<int> IdAsync(BaseDeTeste b, string login = Rui)
        => b.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().Usuarios.Where(u => u.Login == login).Select(u => u.Id).SingleAsync());

    private static Task<int> SqlAsync(BaseDeTeste b, string sql) => b.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().Database.ExecuteSqlRawAsync(sql));

    private static Task<LiberacaoDaProvisao> LiberacaoAsync(BaseDeTeste b, int usuario)
        => b.ComAsync(sp => sp.GetRequiredService<IProvisao>().LiberacaoAsync(usuario, default));

    /// <summary>O evento repetido, a renovação e a conferência não somam fila, nem com uma cota que permitiria a segunda.</summary>
    [Fact]
    public async Task Repetido_renovacao_e_conferencia_ficam_na_mesma_fila_mesmo_com_cota_para_duas()
    {
        await using var b = await BaseAsync(new() { ["Provisao:MaximoDeFilasPorUsuario"] = "2" });

        Assert.True(await ComprarAsync(b, "c1"));
        Assert.False(await PagarAsync(b, "evt_c1", "c1"));
        await PagarAsync(b, "evt_c1_recebido", "c1", EventosDoAsaas.PagamentoConfirmado);
        Assert.True(await ComprarAsync(b, "c2"));
        Assert.Equal(0, await ConferirAsync(b));

        var fila = Assert.Single(await FilasAsync(b));
        Assert.Equal((ProvisaoV1.TipoFila, "brazilsouth", ProvisaoV1.EstadoPedido), (fila.Tipo, fila.Regiao, fila.Estado));
        var evento = Assert.Single(await b.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().EventosDaProvisao.AsNoTracking().ToListAsync()));
        Assert.Equal((ProvisaoV1.EventoPedido, "pagamento", (long?)fila.Id), (evento.Evento, evento.Autor, evento.RecursoId));
    }

    /// <summary>
    /// A assinatura (item 3): a renovação paga pede a fila de quem ficou sem, uma vez só; e o estorno, que tira o acesso na hora,
    /// deixa a fila como está e não pede outra.
    /// </summary>
    [Fact]
    public async Task A_renovacao_da_assinatura_pede_a_fila_que_falta_e_o_estorno_nao_a_apaga_nem_pede_outra()
    {
        await using var b = await BaseAsync();
        await CompraAsync(b, "c1");
        await SqlAsync(b, "UPDATE ComprasDePagamento SET Recorrente = 1");
        await PagarAsync(b, "evt_c1", "c1");
        await SqlAsync(b, "DELETE FROM RecursosProvisionados");

        foreach (var renovacao in new[] { "c2", "c3" })
        {
            await CompraAsync(b, renovacao);
            Assert.Equal(1, await SqlAsync(b, $"UPDATE ComprasDePagamento SET Recorrente = 1, AssinaturaId = (SELECT Id FROM Assinaturas) WHERE Codigo = '{renovacao}'"));
            Assert.True(await PagarAsync(b, "evt_" + renovacao, renovacao));
        }

        var fila = Assert.Single(await FilasAsync(b)).Id;
        var rui = await IdAsync(b);
        Assert.True((await LiberacaoAsync(b, rui)).SoAFila);

        foreach (var estornada in new[] { "c3", "c2", "c1" })
            await PagarAsync(b, "evt_estorno_" + estornada, estornada, EventosDoAsaas.PagamentoEstornado);

        Assert.False((await LiberacaoAsync(b, rui)).Liberada);
        Assert.Equal(0, await ConferirAsync(b));
        Assert.Equal(fila, Assert.Single(await FilasAsync(b)).Id);
        await SqlAsync(b, "DELETE FROM RecursosProvisionados");
        Assert.Equal(0, await ConferirAsync(b));
    }

    [Theory]
    [InlineData("1")]
    [InlineData("2")]
    public async Task Pagamentos_e_conferencias_simultaneos_criam_uma_fila(string cota)
    {
        await using var b = await BaseAsync(new() { ["Provisao:MaximoDeFilasPorUsuario"] = cota });
        await ComprarAsync(b, "c0");
        await SqlAsync(b, "DELETE FROM RecursosProvisionados");
        foreach (var i in Enumerable.Range(1, 4))
            await CompraAsync(b, $"c{i}");

        await Task.WhenAll(
            Enumerable.Range(1, 4).Select(i => Task.Run(async () => { await PagarAsync(b, $"evt_{i}", $"c{i}"); }))
                .Concat(Enumerable.Range(0, 4).Select(_ => Task.Run(async () => { await ConferirAsync(b); }))));

        Assert.Single(await FilasAsync(b));
    }

    /// <summary>
    /// A conferência pede a fila de quem comprou antes desta versão (com e sem o fim do período gravado) e do Pro comprado por cima do
    /// Pro do admin; e de mais ninguém.
    /// </summary>
    [Fact]
    public async Task A_conferencia_pede_a_de_todo_pro_comprado_em_vigor_e_de_mais_ninguem()
    {
        await using var b = await BaseAsync();
        var agora = b.Relogio.Agora.UtcDateTime;
        await b.ComAsync(async sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            Empresa Empresa(string codigo, bool individual) => new() { Nome = codigo, Plano = "pro", CodigoDeAdesao = codigo, Assentos = 1, Individual = individual, CriadaEmUtc = agora };
            Usuario Com(string login, Empresa? empresa, DateTime? ate = null, string por = "", string plano = PlanosV1.Pro) => new()
            {
                Login = login, Email = login, Papel = Papeis.Dev, Plano = plano, Empresa = empresa, ProPagoAteUtc = ate, PagoAteUtc = ate, PlanoAlteradoPor = por, CriadoEmUtc = agora,
            };
            var bloqueado = Com("bloqueado@x.com", Empresa("E3", true), agora.AddDays(20));
            bloqueado.BloqueadoPeloAdmin = true;
            var revogado = Com("revogado@x.com", Empresa("E4", true), agora.AddDays(20));
            revogado.LicencaRevogadaEmUtc = agora;
            db.Usuarios.AddRange(
                Com("no-prazo@x.com", Empresa("E1", true), agora.AddDays(20), "pagamento"),
                Com("sem-fim@x.com", Empresa("E2", true)),
                Com("admin-e-compra@x.com", null, por: "admin"),
                bloqueado, revogado,
                Com("vencido@x.com", Empresa("E5", true), agora.AddDays(-10), "pagamento"),
                Com("do-admin@x.com", null, por: "admin"),
                Com("admin-e-estorno@x.com", null, por: "admin"),
                Com("empresa@x.com", Empresa("E6", false)),
                Com("basico@x.com", Empresa("E7", true), plano: PlanosV1.Basico));
            foreach (var (email, situacao, ativacao) in new[]
                     {
                         ("admin-e-compra@x.com", SituacoesDaCompraV1.Paga, AtivacoesDaCompraV1.Ativada),
                         ("admin-e-estorno@x.com", SituacoesDaCompraV1.Estornada, AtivacoesDaCompraV1.Ativada),
                         ("empresa@x.com", SituacoesDaCompraV1.Paga, AtivacoesDaCompraV1.SemAtivacao),
                     })
                db.ComprasDePagamento.Add(new CompraDePagamento
                {
                    Codigo = email, Gateway = RegrasDosPagamentos.Asaas, Email = email, Plano = PlanosV1.Pro, Periodicidade = PlanosV1.Mensal, CobrancaExterna = email,
                    Situacao = situacao, Ativacao = ativacao, CriadaEmUtc = agora, AtualizadaEmUtc = agora, PagaEmUtc = agora,
                });
            return await db.SaveChangesAsync();
        });

        Assert.Equal(3, await ConferirAsync(b));

        var comFila = await b.ComAsync(sp =>
        {
            var db = sp.GetRequiredService<DevKitPageDb>();
            return db.Usuarios.Where(u => db.RecursosProvisionados.Any(r => r.UsuarioId == u.Id)).Select(u => u.Login).OrderBy(l => l).ToListAsync();
        });
        Assert.Equal(["admin-e-compra@x.com", "no-prazo@x.com", "sem-fim@x.com"], comFila);
        Assert.Equal(0, await ConferirAsync(b)); // a volta seguinte não pede nada

        // Quem recebe a fila é quem a vê: a mesma regra na permissão.
        foreach (var login in new[] { "admin-e-compra@x.com", "sem-fim@x.com", "do-admin@x.com", "vencido@x.com" })
            Assert.Equal((login, comFila.Contains(login)), (login, (await LiberacaoAsync(b, await IdAsync(b, login))).Liberada));

        // O desbloqueio devolve o acesso, e a fila vem na próxima volta.
        await SqlAsync(b, "UPDATE Usuarios SET BloqueadoPeloAdmin = 0 WHERE Login = 'bloqueado@x.com'");
        Assert.Equal(1, await ConferirAsync(b));
    }

    /// <summary>
    /// O banco recusa a fila de um comprador: a compra fica aprovada e o e-mail sai; a conferência atende os outros, e o que falhou
    /// recebe a fila quando a causa passa.
    /// </summary>
    [Fact]
    public async Task A_falha_ao_pedir_a_fila_nao_desfaz_a_compra_nem_para_a_conferencia_dos_outros()
    {
        await using var b = await BaseAsync();
        await SqlAsync(b, "CREATE TRIGGER sem_fila BEFORE INSERT ON RecursosProvisionados BEGIN SELECT RAISE(ABORT, 'fora do ar'); END");

        Assert.True(await ComprarAsync(b, "c1"));
        Assert.True(await ComprarAsync(b, "c2", email: "lia@solo.com"));

        Assert.Empty(await FilasAsync(b));
        Assert.Equal([Rui, "lia@solo.com"], b.Emails.Mensagens.Select(m => m.Para));
        var compras = await b.ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().ComprasDePagamento.AsNoTracking().ToListAsync());
        Assert.All(compras, c => Assert.Equal((SituacoesDaCompraV1.Paga, AtivacoesDaCompraV1.Ativada), (c.Situacao, c.Ativacao)));

        var (rui, lia) = (await IdAsync(b), await IdAsync(b, "lia@solo.com"));
        await SqlAsync(b, "DROP TRIGGER sem_fila");
        await SqlAsync(b, $"CREATE TRIGGER sem_fila BEFORE INSERT ON RecursosProvisionados WHEN NEW.UsuarioId = {rui} BEGIN SELECT RAISE(ABORT, 'fora do ar'); END");
        Assert.Equal(1, await ConferirAsync(b));
        Assert.Equal([lia], (await FilasAsync(b)).Select(f => f.UsuarioId));

        await SqlAsync(b, "DROP TRIGGER sem_fila");
        Assert.Equal(1, await ConferirAsync(b));
        Assert.Equal([lia, rui], (await FilasAsync(b)).Select(f => f.UsuarioId));
        Assert.Equal(2, b.Emails.Mensagens.Count);
    }

    /// <summary>A fila que falhou de vez no worker espera o Repetir: nem a conferência nem a renovação a pedem em laço. A removida volta.</summary>
    [Fact]
    public async Task A_fila_que_falhou_de_vez_nao_e_pedida_em_laco_e_a_removida_e_pedida_de_novo()
    {
        await using var b = await BaseAsync();
        await ComprarAsync(b, "c1");
        var rui = await IdAsync(b);
        var id = Assert.Single(await FilasAsync(b)).Id;
        Task<T> Motor<T>(Func<IMotorDeProvisao, Task<T>> acao) => b.ComAsync(sp => acao(sp.GetRequiredService<IMotorDeProvisao>()));
        await Motor(m => m.ReservarAsync("w1", default));
        Assert.True(await Motor(m => m.FalharAsync(id, "w1", "sem permissão", transitoria: false, default)));

        Assert.Equal(0, await ConferirAsync(b));
        await ComprarAsync(b, "c2");
        var falha = Assert.Single(await FilasAsync(b));
        Assert.Equal((id, ProvisaoV1.EstadoFalhou), (falha.Id, falha.Estado));
        Assert.Null(await Motor(m => m.ReservarAsync("w1", default)));
        var doAdmin = (await b.ComAsync(sp => sp.GetRequiredService<IGestaoDeUsuarios>().ListarAsync(default))).Single(u => u.Id == rui);
        Assert.Equal((id, ProvisaoV1.EstadoFalhou), (doAdmin.Fila!.Id, doAdmin.Fila.Estado));

        Assert.True((await b.ComAsync(sp => sp.GetRequiredService<IProvisao>().RepetirAsync(rui, Rui, id, default))).Valor!.Novo);
        await Motor(m => m.ReservarAsync("w1", default));
        await Motor(m => m.ConcluirAsync(id, "w1", new RecursoNaNuvem("/s/x", "https://x.queue"), default));

        // O admin a remove: enquanto sai, nada é pedido; removida, o Pro em vigor recebe outra.
        await b.ComAsync(sp => sp.GetRequiredService<IGestaoDeUsuarios>().LiberarRecursoAsync(rui, ProvisaoV1.RecursoProvisao, false, true, "admin", default));
        Assert.Equal(0, await ConferirAsync(b));
        await Motor(m => m.ReservarAsync("w1", default));
        await Motor(m => m.ConcluirAsync(id, "w1", null, default));
        Assert.Equal(1, await ConferirAsync(b));
    }

    /// <summary>O plano configurado (<c>PlanosQueLiberam</c>) é o da empresa: o texto "pro" da empresa individual não abre os aplicativos nem sobrevive ao fim do Pro.</summary>
    [Fact]
    public async Task O_plano_configurado_da_empresa_nao_transforma_a_compra_em_liberacao_completa()
    {
        await using var b = await BaseAsync(new() { ["Provisao:PlanosQueLiberam:0"] = "pro" });
        await ComprarAsync(b, "c1");
        var rui = await IdAsync(b);

        Assert.Equal(new LiberacaoDaProvisao(ProvisaoV1.OrigemPlano, SoAFila: true), await LiberacaoAsync(b, rui));
        b.Relogio.Agora = b.Relogio.Agora.AddDays(40);
        Assert.Equal(new LiberacaoDaProvisao(ProvisaoV1.OrigemNenhuma, SoAFila: false), await LiberacaoAsync(b, rui));
    }
}
