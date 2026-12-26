using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using DevKitPage.Provisao;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace DevKitPage.Api.Tests;

/// <summary>
/// A compra do Pro provisiona o controle remoto (assinaturas-e-leads, item 10), do aviso de pagamento ao comando aceito, com o
/// executor do worker e o provedor simulado: quem compra, o Básico, o que a compra NÃO libera, a falha com reinício e o fim do Pro.
/// </summary>
public sealed partial class ProvisaoApiTests
{
    private const string Rui = "rui@solo.com";
    private const string MaquinaDoRui = "maquina-do-rui";

    /// <summary>O relógio da API: parte de agora, porque o JWT é conferido pelo relógio do sistema, e só anda para a frente.</summary>
    private sealed class RelogioAdiantado : TimeProvider
    {
        public TimeSpan Adiantado { get; set; }

        public override DateTimeOffset GetUtcNow() => DateTimeOffset.UtcNow + Adiantado;
    }

    private readonly RelogioAdiantado _relogio = new();

    /// <summary>A API com o relógio do teste e, ao lado, o que o worker usa: o provedor simulado, sem demora.</summary>
    private ApiDeTeste Loja() => new(planoDosUsuarios: PlanosV1.Basico, configurarServicos: s =>
    {
        s.AddSingleton<TimeProvider>(_relogio);
        s.AddSingleton<IProvedorDeNuvem, ProvedorSimulado>();
        s.Configure<OpcoesDoWorker>(o => o.SimulacaoSegundos = 0);
    });

    private async Task ComprarAsync(ApiDeTeste api, string evento, string plano, string email = Rui)
    {
        var aviso = new AvisoDoGatewayV1(evento, TiposDeAviso.PagamentoAprovado, new DadosDoAvisoV1(email, "Rui", "sub_1", plano, PlanosV1.Mensal));
        var corpo = JsonSerializer.Serialize(aviso, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        using var pedido = new HttpRequestMessage(HttpMethod.Post, "/api/pagamentos/webhook") { Content = new StringContent(corpo, Encoding.UTF8, "application/json") };
        pedido.Headers.Add(RegrasDoGateway.Cabecalho, RegrasDoGateway.Assinar(ApiDeTeste.SegredoDoWebhook, corpo, _relogio.GetUtcNow()));
        (await api.CreateClient().SendAsync(pedido)).EnsureSuccessStatusCode();
    }

    /// <summary>O worker de verdade, com o provedor simulado, até não haver pedido.</summary>
    private static async Task<int> TrabalharAsync(IServiceProvider servicos)
    {
        using var worker = ActivatorUtilities.CreateInstance<ExecutorDaProvisao>(servicos);
        var feitos = 0;
        while (await worker.ProcessarUmAsync(default))
            feitos++;
        return feitos;
    }

    private static Task ConferirAsync(IServiceProvider servicos)
        => new ConferenciaDasFilasDoPro(servicos.GetRequiredService<IServiceScopeFactory>(), NullLogger<ConferenciaDasFilasDoPro>.Instance).ConferirAsync(default);

    private static async Task<T> NoBancoAsync<T>(IServiceProvider servicos, Func<DevKitPageDb, Task<T>> acao)
    {
        using var escopo = servicos.CreateScope();
        return await acao(escopo.ServiceProvider.GetRequiredService<DevKitPageDb>());
    }

    private static Task<HttpResponseMessage> ComandarAsync(HttpClient cliente, string id)
        => cliente.PostAsJsonAsync("/api/remoto/comandos", new ComandoNovoV1(id, MaquinaDoRui, ConversaV1.ComandoMensagem, "Como está o projeto?", null, ConversaV1.DispositivoCelular));

    private static async Task<HttpClient> EntrarAsync(ApiDeTeste api) => await api.EntrarAsync(Rui, api.Emails.TokenPara(Rui));

    private static async Task<UsuarioResumo> NaListaAsync(HttpClient admin) => (await admin.GetFromJsonAsync<UsuarioResumo[]>("/api/usuarios"))!.Single(u => u.Login == Rui);

    [Theory]
    [InlineData("novo")]
    [InlineData("teste")]
    [InlineData("basico")]
    public async Task A_compra_do_pro_pede_uma_fila_que_fica_pronta_e_recebe_o_comando(string comprador)
    {
        using var api = Loja();
        var rui = comprador == "teste" ? await api.ContaDeTesteAsync(Rui) : null;
        if (comprador == "basico")
        {
            await ComprarAsync(api, "evt_basico", PlanosV1.Basico);
            rui = await EntrarAsync(api);
        }

        await ComprarAsync(api, "evt_pro", PlanosV1.Pro);
        await ComprarAsync(api, "evt_pro", PlanosV1.Pro); // o reenvio do gateway
        await ComprarAsync(api, "evt_renovacao", PlanosV1.Pro);
        rui ??= await EntrarAsync(api);

        var permissao = (await rui.GetFromJsonAsync<PermissaoDeProvisaoV1>("/api/provisao/permissao"))!;
        Assert.Equal((true, ProvisaoV1.OrigemPlano), (permissao.Liberada, permissao.Origem));
        Assert.Empty(permissao.Aplicativos!);
        var fila = Assert.Single((await rui.GetFromJsonAsync<RecursoProvisionadoV1[]>("/api/provisao/recursos"))!);
        Assert.Equal((ProvisaoV1.TipoFila, permissao.RegiaoPadrao, ProvisaoV1.EstadoPedido), (fila.Tipo, fila.Regiao, fila.Estado));
        var pedido = Assert.Single((await rui.GetFromJsonAsync<DetalheDoRecursoV1>($"/api/provisao/recursos/{fila.Id}"))!.Eventos);
        Assert.Equal((ProvisaoV1.EventoPedido, "pagamento"), (pedido.Evento, pedido.Autor));

        Assert.Equal(1, await TrabalharAsync(api.Services));

        Assert.Equal(ProvisaoV1.EstadoPronto, (await rui.GetFromJsonAsync<DetalheDoRecursoV1>($"/api/provisao/recursos/{fila.Id}"))!.Recurso.Estado);
        await HeartbeatAsync(rui);
        Assert.Equal(HttpStatusCode.Accepted, (await ComandarAsync(rui, "c-1")).StatusCode);
        Assert.Equal(fila.Nome, Assert.Single(api.Fila.Enviadas).Fila.Conta);
    }

    private static async Task HeartbeatAsync(HttpClient cliente)
        => (await cliente.PostAsJsonAsync("/api/remoto/heartbeat",
            new HeartbeatV1(RemotoV1.Contrato, MaquinaDoRui, "PC", "75", RemotoV1.OrigemServico, true, RemotoV1.AgenteAtivo, false))).EnsureSuccessStatusCode();

    [Fact]
    public async Task A_compra_do_basico_nao_pede_fila_e_a_provisao_segue_nao_liberada()
    {
        using var api = Loja();
        await ComprarAsync(api, "evt_basico", PlanosV1.Basico);
        await ConferirAsync(api.Services);
        var rui = await EntrarAsync(api);

        var permissao = (await rui.GetFromJsonAsync<PermissaoDeProvisaoV1>("/api/provisao/permissao"))!;
        Assert.Equal((false, ProvisaoV1.OrigemNenhuma), (permissao.Liberada, permissao.Origem));
        Assert.Equal(HttpStatusCode.Forbidden, (await rui.GetAsync("/api/provisao/recursos")).StatusCode);
        Assert.False(await NoBancoAsync(api.Services, db => db.RecursosProvisionados.AnyAsync()));
    }

    /// <summary>A compra dá a fila: acompanhar e repetir. Criar, remover e os aplicativos pagos esperam o admin.</summary>
    [Fact]
    public async Task A_compra_do_pro_nao_libera_os_aplicativos_nem_criar_ou_remover_a_fila()
    {
        using var api = Loja();
        var admin = await api.AdminAsync();
        await ComprarAsync(api, "evt_pro", PlanosV1.Pro);
        var rui = await EntrarAsync(api);
        var id = (await NaListaAsync(admin)).Id;
        var fila = Assert.Single((await rui.GetFromJsonAsync<RecursoProvisionadoV1[]>("/api/provisao/recursos"))!).Id;
        Task<HttpResponseMessage> PedirAplicativo() => rui.PostAsJsonAsync("/api/provisao/aplicativos", new PedidoDeAplicativoV1(ProvisaoV1.TipoAppService, "api-pedidos", null, "F1"));

        foreach (var resposta in new[]
                 {
                     await PedirAplicativo(),
                     await rui.GetAsync("/api/provisao/cota"),
                     await rui.PostAsJsonAsync("/api/provisao/filas", new PedidoDeFilaV1("eastus2")),
                     await rui.DeleteAsync($"/api/provisao/recursos/{fila}"),
                     await rui.PostAsJsonAsync($"/api/provisao/recursos/{fila}/remover", new RemocaoComSegundoFatorV1("123456")),
                 })
            Assert.Equal((HttpStatusCode.Forbidden, ProvisaoV1.CodigoNaoLiberada), (resposta.StatusCode, await CodigoAsync(resposta)));

        // Com a liberação do admin, o aplicativo entra — e, retirada, o que falhou não volta pela compra; a fila que falhou, sim.
        (await LiberarAsync(admin, id)).EnsureSuccessStatusCode();
        var pedido = await PedirAplicativo();
        Assert.Equal(HttpStatusCode.Accepted, pedido.StatusCode);
        var aplicativo = (await pedido.Content.ReadFromJsonAsync<RecursoProvisionadoV1>())!.Id;
        (await LiberarAsync(admin, id, liberado: false)).EnsureSuccessStatusCode();
        await NoBancoAsync(api.Services, db => db.RecursosProvisionados.ExecuteUpdateAsync(s => s.SetProperty(r => r.Estado, ProvisaoV1.EstadoFalhou)));

        var doAplicativo = await rui.PostAsync($"/api/provisao/recursos/{aplicativo}/repetir", null);
        Assert.Equal((HttpStatusCode.Forbidden, ProvisaoV1.CodigoNaoLiberada), (doAplicativo.StatusCode, await CodigoAsync(doAplicativo)));
        Assert.Equal(HttpStatusCode.Accepted, (await rui.PostAsync($"/api/provisao/recursos/{fila}/repetir", null)).StatusCode);
    }

    /// <summary>A fila não pôde ser gravada na hora da compra, e a API reinicia: a conferência da API nova a pede.</summary>
    [Fact]
    public async Task A_falha_ao_pedir_a_fila_mantem_a_compra_e_o_email_e_a_api_reiniciada_pede_depois()
    {
        using var api = Loja();
        _ = api.CreateClient();
        await NoBancoAsync(api.Services, db => db.Database.ExecuteSqlRawAsync(
            "CREATE TRIGGER sem_fila BEFORE INSERT ON RecursosProvisionados BEGIN SELECT RAISE(ABORT, 'fora do ar'); END"));

        await ComprarAsync(api, "evt_pro", PlanosV1.Pro);

        Assert.Single(api.Emails.Mensagens, m => m.Para == Rui);
        var rui = await EntrarAsync(api);
        Assert.Equal(PlanosV1.Pro, (await rui.GetFromJsonAsync<ContaV1>("/api/conta"))!.Plano);
        Assert.Empty((await rui.GetFromJsonAsync<RecursoProvisionadoV1[]>("/api/provisao/recursos"))!);

        await NoBancoAsync(api.Services, db => db.Database.ExecuteSqlRawAsync("DROP TRIGGER sem_fila"));
        using var reiniciada = api.WithWebHostBuilder(_ => { }); // outro host, a mesma base
        Assert.Contains(reiniciada.Services.GetServices<Microsoft.Extensions.Hosting.IHostedService>(), s => s is ConferenciaDasFilasDoPro);
        await ConferirAsync(reiniciada.Services);
        await ConferirAsync(reiniciada.Services);

        var fila = Assert.Single((await rui.GetFromJsonAsync<RecursoProvisionadoV1[]>("/api/provisao/recursos"))!);
        Assert.Equal("pagamento", Assert.Single((await rui.GetFromJsonAsync<DetalheDoRecursoV1>($"/api/provisao/recursos/{fila.Id}"))!.Eventos).Autor);
    }

    [Fact]
    public async Task Vencido_o_pro_o_controle_remoto_recusa_a_fila_fica_com_o_admin_e_o_novo_pagamento_a_reusa()
    {
        using var api = Loja();
        var admin = await api.AdminAsync();
        await ComprarAsync(api, "evt_1", PlanosV1.Pro);
        var rui = await EntrarAsync(api);
        await TrabalharAsync(api.Services);
        await HeartbeatAsync(rui);
        var fila = (await NaListaAsync(admin)).Fila!;

        _relogio.Adiantado = TimeSpan.FromDays(40); // um mês e a tolerância
        await ConferirAsync(api.Services);

        var comando = await ComandarAsync(rui, "c-1");
        Assert.Equal((HttpStatusCode.Forbidden, PlanosV1.CodigoPlanoBasico), (comando.StatusCode, await CodigoAsync(comando)));
        Assert.False((await rui.GetFromJsonAsync<PermissaoDeProvisaoV1>("/api/provisao/permissao"))!.Liberada);
        Assert.Equal(HttpStatusCode.Forbidden, (await rui.GetAsync("/api/provisao/recursos")).StatusCode);
        var vencido = await NaListaAsync(admin);
        Assert.Equal((PlanosV1.Basico, fila), (vencido.Plano, vencido.Fila));
        Assert.Equal((ProvisaoV1.OperacaoCriar, ProvisaoV1.EstadoPronto), (fila.Operacao, fila.Estado));

        await ComprarAsync(api, "evt_2", PlanosV1.Pro);
        await HeartbeatAsync(rui);
        Assert.Equal(HttpStatusCode.Accepted, (await ComandarAsync(rui, "c-2")).StatusCode);
        Assert.Equal(fila.Nome, Assert.Single(api.Fila.Enviadas).Fila.Conta);
        Assert.Equal([fila.Id], (await rui.GetFromJsonAsync<RecursoProvisionadoV1[]>("/api/provisao/recursos"))!.Select(r => r.Id));

        // Vencido de novo: a ação de hoje do admin remove a fila, e ela não volta.
        _relogio.Adiantado = TimeSpan.FromDays(80);
        (await admin.PutAsJsonAsync($"/api/usuarios/{vencido.Id}/recursos/provisao", new LiberacaoDeRecursoV1(false, RemoverFila: true))).EnsureSuccessStatusCode();
        Assert.Equal(1, await TrabalharAsync(api.Services));
        await ConferirAsync(api.Services);
        Assert.Null((await NaListaAsync(admin)).Fila);
    }
}
