using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Api.Tests;

/// <summary>
/// A ativação do plano comprado (assinaturas-e-leads, item 2), do checkout ao acesso, com o relógio do teste: cada tipo de
/// comprador, o Básico e o Pro, o fim do período com a tolerância, o evento repetido e quem comprou antes desta versão.
/// </summary>
public sealed partial class PagamentosAsaasApiTests
{
    private const string Rui = "rui@solo.com";
    private static readonly string[] RotasDoPro = ["/api/remoto/maquinas", "/api/projetos", "/api/design/projetos"];

    /// <summary>O relógio da API: parte de agora, porque o JWT é conferido pelo relógio do sistema, e só anda para a frente.</summary>
    private sealed class RelogioDaCompra : TimeProvider
    {
        public TimeSpan Adiantado { get; set; }

        public override DateTimeOffset GetUtcNow() => DateTimeOffset.UtcNow + Adiantado;

        public DateTime Hoje => GetUtcNow().UtcDateTime.Date;
    }

    private int _eventos;

    /// <summary>O id da máquina de quem compra (só letras, dígitos e hífen).</summary>
    private static string MaquinaDe(string email) => "maquina-de-" + email.Replace('@', '-').Replace('.', '-');

    private async Task<(ApiDeTeste Api, HttpClient Admin, RelogioDaCompra Relogio)> LojaAsync(Dictionary<string, string?>? extra = null)
    {
        var relogio = new RelogioDaCompra();
        var (api, _) = Nova(relogio: relogio, extra: extra);
        var admin = await api.AdminAsync();
        (await admin.PutAsJsonAsync("/api/planos/precos", new AlteracaoDePrecosV1(
            [.. PlanosV1.Todos.SelectMany(p => PlanosV1.Periodicidades.Select(d => new PrecoNovoV1(p, d, 100m)))]))).EnsureSuccessStatusCode();
        return (api, admin, relogio);
    }

    /// <summary>O checkout e o pagamento confirmado pelo webhook; devolve o código da compra.</summary>
    private async Task<string> ComprarAsync(ApiDeTeste api, string plano, string periodicidade = PlanosV1.Mensal, string email = Rui)
    {
        var compra = (await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Pix, email, plano: plano, periodicidade: periodicidade))).Compra!;
        await PagarAsync(api, compra, $"evt_{++_eventos}");
        return compra;
    }

    private static async Task<bool> PagarAsync(ApiDeTeste api, string compra, string evento, string tipo = EventosDoAsaas.PagamentoRecebido)
    {
        var resposta = await WebhookAsync(api, Evento(evento, tipo, "pay_?", compra));
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        return (await resposta.Content.ReadFromJsonAsync<JsonObject>())!["processado"]!.GetValue<bool>();
    }

    /// <summary>A pessoa define a senha pelo último link, entra e registra a máquina dela.</summary>
    private static async Task<HttpClient> EntrarPeloLinkAsync(ApiDeTeste api, string email = Rui)
    {
        (await api.CreateClient().PostAsJsonAsync("/api/conta/definir-senha", new DefinirSenhaV1(api.Emails.TokenPara(email), ApiDeTeste.NovaSenha))).EnsureSuccessStatusCode();
        var cliente = api.CreateClient();
        var login = await cliente.PostAsJsonAsync("/api/auth/login", new LoginRequest(email, ApiDeTeste.NovaSenha));
        login.EnsureSuccessStatusCode();
        cliente.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await login.Content.ReadFromJsonAsync<LoginResponse>())!.Token);
        await api.MaquinaAsync(MaquinaDe(email));
        cliente.DefaultRequestHeaders.Add(ContratoV1.CabecalhoDaChave, api.Chaves[MaquinaDe(email)]);
        return cliente;
    }

    private static async Task<HttpClient> ContaDeTesteAsync(ApiDeTeste api, string email = Rui)
    {
        (await api.CreateClient().PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Rui", email, true))).EnsureSuccessStatusCode();
        return await EntrarPeloLinkAsync(api, email);
    }

    private static async Task<(HttpStatusCode Status, LicencaV1? Licenca, string? Detalhe)> RenovarAsync(HttpClient cliente, string? atual = null)
    {
        var resposta = await cliente.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1(atual));
        return resposta.IsSuccessStatusCode
            ? (resposta.StatusCode, await resposta.Content.ReadFromJsonAsync<LicencaV1>(), null)
            : (resposta.StatusCode, null, (await resposta.Content.ReadFromJsonAsync<JsonObject>())!["detail"]!.GetValue<string>());
    }

    /// <summary>
    /// O plano que vale agora é o MESMO na conta, no login novo, na renovação da sessão, no heartbeat, nas listas do admin e nas rotas
    /// do Pro (200, ou 403 <c>plano-basico</c>).
    /// </summary>
    private static async Task ValeAsync(HttpClient cliente, HttpClient admin, ApiDeTeste api, string plano, string email = Rui)
    {
        string[] recursos = plano == PlanosV1.Pro ? [PlanosV1.RecursoControleRemoto, PlanosV1.RecursoProjetos, PlanosV1.RecursoDesign] : [];
        var conta = (await cliente.GetFromJsonAsync<ContaV1>("/api/conta"))!;
        Assert.Equal(plano, conta.Plano);
        Assert.Equal(recursos, conta.Recursos!);

        var login = (await (await api.CreateClient().PostAsJsonAsync("/api/auth/login", new LoginRequest(email, ApiDeTeste.NovaSenha))).Content.ReadFromJsonAsync<LoginResponse>())!;
        var sessao = (await (await cliente.PostAsync("/api/auth/renovar", null)).Content.ReadFromJsonAsync<LoginResponse>())!;
        foreach (var resposta in new[] { login, sessao })
        {
            Assert.Equal(plano, resposta.Plano);
            Assert.Equal(recursos, resposta.Recursos!);
        }

        var heartbeat = (await (await cliente.PostAsJsonAsync("/api/remoto/heartbeat", new HeartbeatV1(RemotoV1.Contrato, MaquinaDe(email), "PC", "75", RemotoV1.OrigemServico, false, null, false))).Content.ReadFromJsonAsync<HeartbeatRecebidoV1>())!;
        Assert.Equal(plano, heartbeat.Plano);
        Assert.Equal(plano, (await admin.GetFromJsonAsync<UsuarioDoPlanoV1[]>("/api/planos"))!.Single(u => u.Login == email).Plano);
        Assert.Equal(plano, (await admin.GetFromJsonAsync<UsuarioResumo[]>("/api/usuarios"))!.Single(u => u.Login == email).Plano);

        foreach (var rota in RotasDoPro)
        {
            var resposta = await cliente.GetAsync(rota);
            Assert.Equal((rota, plano == PlanosV1.Pro ? HttpStatusCode.OK : HttpStatusCode.Forbidden), (rota, resposta.StatusCode));
            if (plano != PlanosV1.Pro)
                Assert.Equal(PlanosV1.CodigoPlanoBasico, (await resposta.Content.ReadFromJsonAsync<JsonObject>())!["codigo"]!.GetValue<string>());
        }
    }

    private static Usuario NoBancoRui(ApiDeTeste api, string email = Rui) => NoBanco(api, db => db.Usuarios.AsNoTracking().Include(u => u.Empresa).Single(u => u.Login == email));

    [Theory]
    [InlineData(PlanosV1.Basico, PlanosV1.Mensal, "Básico")]
    [InlineData(PlanosV1.Pro, PlanosV1.Anual, "Pro")]
    public async Task Comprador_novo_recebe_o_plano_comprado_ate_o_fim_do_periodo_e_o_link_da_senha(string plano, string periodicidade, string titulo)
    {
        var (api, admin, relogio) = await LojaAsync();
        var ate = periodicidade == PlanosV1.Anual ? relogio.Hoje.AddYears(1) : relogio.Hoje.AddMonths(1);

        await ComprarAsync(api, plano, periodicidade);

        var carta = Assert.Single(api.Emails.Mensagens);
        Assert.Contains("/definir-senha?token=", carta.Texto);
        Assert.Contains($"Plano {titulo}, com acesso até {ate:dd'/'MM'/'yyyy}.", carta.Texto);
        var rui = await EntrarPeloLinkAsync(api);
        await ValeAsync(rui, admin, api, plano);
        Assert.Equal(ate, (await rui.GetFromJsonAsync<ContaV1>("/api/conta"))!.PagoAte!.Value.UtcDateTime.Date);
        Assert.Equal(HttpStatusCode.OK, (await RenovarAsync(rui)).Status);
        Assert.Equal(AtivacoesDaCompraV1.Ativada, Assert.Single((await admin.GetFromJsonAsync<CompraDoAdminV1[]>("/api/admin/pagamentos/compras"))!).Ativacao);
    }

    /// <summary>A conta de teste, no prazo ou vencida: ganha a empresa individual e o plano, e a licença volta a renovar na hora.</summary>
    [Theory]
    [InlineData(PlanosV1.Pro, 0)]
    [InlineData(PlanosV1.Pro, 20)]
    [InlineData(PlanosV1.Basico, 20)]
    public async Task Conta_de_teste_que_compra_ganha_a_empresa_o_plano_e_a_licenca(string plano, int diasDepoisDoCadastro)
    {
        var (api, admin, relogio) = await LojaAsync();
        var rui = await ContaDeTesteAsync(api);
        var doTeste = await RenovarAsync(rui);
        Assert.Equal(HttpStatusCode.OK, doTeste.Status);
        await ValeAsync(rui, admin, api, PlanosV1.Basico);
        relogio.Adiantado = TimeSpan.FromDays(diasDepoisDoCadastro);
        // No prazo, a licença recém-emitida ainda não renova (409); vencido o teste, é recusada (403).
        Assert.Equal(diasDepoisDoCadastro > 0 ? HttpStatusCode.Forbidden : HttpStatusCode.Conflict, (await RenovarAsync(rui, doTeste.Licenca!.Conteudo)).Status);

        await ComprarAsync(api, plano);

        await ValeAsync(rui, admin, api, plano);
        var conta = (await rui.GetFromJsonAsync<ContaV1>("/api/conta"))!;
        Assert.Equal((true, true, relogio.Hoje.AddMonths(1)), (conta.Individual, conta.AssinaturaAtiva, conta.PagoAte!.Value.UtcDateTime.Date));
        var paga = await RenovarAsync(rui, doTeste.Licenca.Conteudo); // a compra abre a janela
        Assert.Equal(HttpStatusCode.OK, paga.Status);
        Assert.True(paga.Licenca!.ValidaAte > relogio.GetUtcNow().AddDays(27));
        Assert.Equal((1, "cus_000001"), (NoBancoRui(api).Empresa!.Assentos, NoBancoRui(api).Empresa!.AssinaturaExterna));

        // Já tinha senha: a confirmação com o plano e a validade, sem link.
        var carta = api.Emails.Mensagens.Last();
        Assert.Equal(("Pagamento aprovado: o seu plano do dev.kit está ativo", Rui), (carta.Assunto, carta.Para));
        Assert.Contains($"até {relogio.Hoje.AddMonths(1):dd'/'MM'/'yyyy}", carta.Texto);
        Assert.DoesNotContain("token=", carta.Texto);
    }

    [Fact]
    public async Task Conta_individual_ativa_soma_o_periodo_e_a_cancelada_e_reativada()
    {
        var (api, admin, relogio) = await LojaAsync();
        await ComprarAsync(api, PlanosV1.Pro);
        var rui = await EntrarPeloLinkAsync(api);

        relogio.Adiantado = TimeSpan.FromDays(10);
        await ComprarAsync(api, PlanosV1.Pro);
        var somado = relogio.Hoje.AddDays(-10).AddMonths(1).AddMonths(1);
        Assert.Equal((somado, somado), (NoBancoRui(api).PagoAteUtc!.Value.Date, NoBancoRui(api).ProPagoAteUtc!.Value.Date));

        // Cancelada, a licença segue até o fim do que foi pago (item 3); a compra nova reativa.
        NoBanco(api, db => db.Empresas.Where(e => e.Individual).ExecuteUpdate(s => s.SetProperty(e => e.AssinaturaCanceladaEmUtc, DateTime.UtcNow)));
        Assert.Equal(HttpStatusCode.OK, (await RenovarAsync(rui)).Status);
        Assert.False((await rui.GetFromJsonAsync<ContaV1>("/api/conta"))!.AssinaturaAtiva);
        await ComprarAsync(api, PlanosV1.Pro, PlanosV1.Anual);
        Assert.Equal(HttpStatusCode.OK, (await RenovarAsync(rui)).Status);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
        Assert.Equal(somado.AddYears(1), NoBancoRui(api).PagoAteUtc!.Value.Date);
        Assert.Equal(1, NoBanco(api, db => db.Empresas.Count(e => e.Individual)));
        Assert.Equal(3, api.Emails.Mensagens.Count); // o link da primeira e uma confirmação por compra
    }

    /// <summary>A conta de empresa e a do admin não mudam: a compra fica paga e sem ativação, e o comprador sabe que o suporte trata.</summary>
    [Fact]
    public async Task Conta_de_empresa_ou_de_administracao_nao_muda_e_a_compra_aparece_paga_sem_ativacao()
    {
        var (api, admin, _) = await LojaAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        await api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@a.com");
        await api.DefinirPlanoAsync("ana@a.com", PlanosV1.Basico);
        await api.UsuarioAsync(admin, "chefe@devkit.test", Papeis.Admin);
        string Foto() => NoBanco(api, db => System.Text.Json.JsonSerializer.Serialize(new
        {
            Empresas = db.Empresas.AsNoTracking().OrderBy(e => e.Id).ToList(),
            Usuarios = db.Usuarios.AsNoTracking().OrderBy(u => u.Id).ToList(),
        }));
        var antes = Foto();

        foreach (var email in new[] { "ana@a.com", "chefe@devkit.test" })
        {
            var compra = await ComprarAsync(api, PlanosV1.Pro, email: email);

            var doAdmin = (await admin.GetFromJsonAsync<CompraDoAdminV1[]>("/api/admin/pagamentos/compras"))!.Single(c => c.Codigo == compra);
            Assert.Equal((SituacoesDaCompraV1.Paga, AtivacoesDaCompraV1.SemAtivacao), (doAdmin.Situacao, doAdmin.Ativacao));
            var carta = api.Emails.Mensagens.Last();
            Assert.Equal((email, "Pagamento aprovado: o suporte do dev.kit vai tratar a sua compra"), (carta.Para, carta.Assunto));
            Assert.DoesNotContain("token=", carta.Texto);
        }

        Assert.Equal(antes, Foto());
    }

    [Fact]
    public async Task Conta_bloqueada_ou_revogada_guarda_o_periodo_mas_so_o_admin_devolve_o_acesso()
    {
        var (api, admin, _) = await LojaAsync();
        await ComprarAsync(api, PlanosV1.Pro);
        var rui = await EntrarPeloLinkAsync(api);
        var id = NoBancoRui(api).Id;
        (await admin.PostAsJsonAsync($"/api/usuarios/{id}/licenca/revogar", new RevogacaoDeLicencaV1("fraude"))).EnsureSuccessStatusCode();

        var compra = await ComprarAsync(api, PlanosV1.Pro);

        Assert.Equal(HttpStatusCode.Forbidden, (await RenovarAsync(rui)).Status);
        Assert.NotNull(NoBancoRui(api).LicencaRevogadaEmUtc);
        Assert.Equal(AtivacoesDaCompraV1.SemAtivacao, (await admin.GetFromJsonAsync<CompraDoAdminV1[]>("/api/admin/pagamentos/compras"))!.Single(c => c.Codigo == compra).Ativacao);
        Assert.Contains("suporte", api.Emails.Mensagens.Last().Assunto);
    }

    /// <summary>O período vence: na tolerância tudo segue; depois, a licença não renova e o Pro fecha; o pagamento novo devolve tudo.</summary>
    [Theory]
    [InlineData(null, 3)]
    [InlineData("0", 0)]
    public async Task Vencido_o_periodo_e_a_tolerancia_o_acesso_para_e_o_novo_pagamento_devolve_tudo(string? configurada, int tolerancia)
    {
        var (api, admin, relogio) = await LojaAsync(configurada is null ? null : new() { ["Licencas:ToleranciaDoPagamentoDias"] = configurada });
        var compra = relogio.GetUtcNow();
        await ComprarAsync(api, PlanosV1.Pro);
        var rui = await EntrarPeloLinkAsync(api);
        var corte = NoBancoRui(api).PagoAteUtc!.Value.AddDays(tolerancia); // o fim do dia

        relogio.Adiantado = corte - compra.UtcDateTime - TimeSpan.FromHours(1);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
        var ultima = await RenovarAsync(rui);
        Assert.Equal(HttpStatusCode.OK, ultima.Status);
        Assert.Equal(corte, ultima.Licenca!.ValidaAte.UtcDateTime); // nunca além do que foi pago

        relogio.Adiantado = corte - compra.UtcDateTime + TimeSpan.FromMinutes(1);
        await ValeAsync(rui, admin, api, PlanosV1.Basico);
        var vencida = await RenovarAsync(rui, ultima.Licenca.Conteudo);
        Assert.Equal((HttpStatusCode.Forbidden, RespostasDaRenovacao.Para(RecusaDaRenovacao.LicencaVencida).Detalhe), (vencida.Status, vencida.Detalhe));
        Assert.Equal(PlanosV1.Pro, NoBancoRui(api).Plano); // o plano comprado continua gravado

        await ComprarAsync(api, PlanosV1.Pro);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
        Assert.Equal(HttpStatusCode.OK, (await RenovarAsync(rui, ultima.Licenca.Conteudo)).Status);
        Assert.Equal(relogio.Hoje.AddMonths(1), NoBancoRui(api).PagoAteUtc!.Value.Date); // de agora, sem cobrar o atraso
    }

    [Fact]
    public async Task Evento_repetido_e_o_received_depois_do_confirmed_nao_somam_periodo_nem_repetem_o_email()
    {
        var (api, _, _) = await LojaAsync();
        var compra = (await CheckoutAsync(api, Pedido(FormasDePagamentoV1.Cartao))).Compra!;

        Assert.True(await PagarAsync(api, compra, "evt_a", EventosDoAsaas.PagamentoConfirmado));
        var ate = NoBancoRui(api).PagoAteUtc;
        Assert.False(await PagarAsync(api, compra, "evt_a", EventosDoAsaas.PagamentoConfirmado));
        Assert.True(await PagarAsync(api, compra, "evt_b", EventosDoAsaas.PagamentoRecebido));

        Assert.Equal(ate, NoBancoRui(api).PagoAteUtc);
        Assert.Single(api.Emails.Mensagens);
    }

    [Fact]
    public async Task Basico_comprado_com_o_pro_no_prazo_espera_o_pro_terminar_e_vencido_vale_na_hora()
    {
        var (api, admin, relogio) = await LojaAsync();
        var compra = relogio.GetUtcNow().UtcDateTime;
        await ComprarAsync(api, PlanosV1.Pro);
        var rui = await EntrarPeloLinkAsync(api);
        var fimDoPro = NoBancoRui(api).ProPagoAteUtc!.Value;

        await ComprarAsync(api, PlanosV1.Basico);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
        Assert.Contains($"Plano Pro até {fimDoPro:dd'/'MM'/'yyyy}; depois, plano Básico até", api.Emails.Mensagens.Last().Texto);

        // O Pro termina no dia (o Básico já está pago: não há atraso a tolerar), e a licença segue.
        relogio.Adiantado = fimDoPro - compra + TimeSpan.FromMinutes(1);
        await ValeAsync(rui, admin, api, PlanosV1.Basico);
        Assert.Equal(HttpStatusCode.OK, (await RenovarAsync(rui)).Status);

        // Tudo vencido: o Básico comprado agora vale na hora, sem Pro.
        relogio.Adiantado += TimeSpan.FromDays(60);
        Assert.Equal(HttpStatusCode.Forbidden, (await RenovarAsync(rui)).Status);
        await ComprarAsync(api, PlanosV1.Basico);
        await ValeAsync(rui, admin, api, PlanosV1.Basico);
        Assert.Equal(HttpStatusCode.OK, (await RenovarAsync(rui)).Status);
        Assert.Equal((PlanosV1.Basico, (DateTime?)null), (NoBancoRui(api).Plano, NoBancoRui(api).ProPagoAteUtc));
    }

    /// <summary>O Pro do admin não é rebaixado pela compra do Básico nem vence, nem para quem comprou, deixou vencer e o recebeu dele.</summary>
    [Fact]
    public async Task Pro_dado_pelo_admin_nao_e_rebaixado_pela_compra_nem_vence()
    {
        var (api, admin, relogio) = await LojaAsync();
        var rui = await ContaDeTesteAsync(api);
        var id = NoBancoRui(api).Id;
        (await admin.PutAsJsonAsync($"/api/usuarios/{id}/plano", new AlteracaoDePlanoV1(PlanosV1.Pro))).EnsureSuccessStatusCode();

        await ComprarAsync(api, PlanosV1.Basico);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
        relogio.Adiantado = TimeSpan.FromDays(400);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);

        await ComprarAsync(api, PlanosV1.Pro, email: "lia@solo.com");
        var lia = NoBancoRui(api, "lia@solo.com").Id;
        relogio.Adiantado += TimeSpan.FromDays(40);
        Assert.Equal(PlanosV1.Basico, (await PlanoDaLiaAsync()).Plano);
        (await admin.PutAsJsonAsync($"/api/usuarios/{lia}/plano", new AlteracaoDePlanoV1(PlanosV1.Pro))).EnsureSuccessStatusCode();
        relogio.Adiantado += TimeSpan.FromDays(400);
        var depois = await PlanoDaLiaAsync();
        Assert.Equal((PlanosV1.Pro, "admin", (DateTimeOffset?)null), (depois.Plano, depois.AlteradoPor, depois.ProPagoAte));

        async Task<UsuarioDoPlanoV1> PlanoDaLiaAsync() => (await admin.GetFromJsonAsync<UsuarioDoPlanoV1[]>("/api/planos"))!.Single(u => u.Login == "lia@solo.com");
    }

    private static async Task<UsuarioDoPlanoV1> DarPlanoAsync(HttpClient admin, int usuario, string plano)
    {
        var resposta = await admin.PutAsJsonAsync($"/api/usuarios/{usuario}/plano", new AlteracaoDePlanoV1(plano));
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        return (await resposta.Content.ReadFromJsonAsync<UsuarioDoPlanoV1>())!;
    }

    /// <summary>
    /// O admin dá o Pro a quem tem um Pro comprado que ainda vale (item 12), no prazo ou na tolerância: ele deixa de vencer, o que foi
    /// pago fica como está, e as compras seguintes não o rebaixam nem lhe põem prazo.
    /// </summary>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Pro_dado_pelo_admin_sobre_o_pro_comprado_nao_vence_nem_ganha_prazo_na_compra_seguinte(bool naTolerancia)
    {
        var (api, admin, relogio) = await LojaAsync();
        await ComprarAsync(api, PlanosV1.Pro);
        var rui = await EntrarPeloLinkAsync(api);
        var (id, fim, pagamentos) = (NoBancoRui(api).Id, Fim(api), Pagamentos());
        if (naTolerancia)
            IrPara(relogio, fim.AddDays(1));
        var antes = relogio.GetUtcNow();

        var dado = await DarPlanoAsync(admin, id, PlanosV1.Pro);

        Assert.Equal((PlanosV1.Pro, "admin", (DateTimeOffset?)null, fim), (dado.Plano, dado.AlteradoPor, dado.ProPagoAte, dado.PagoAte!.Value.UtcDateTime));
        Assert.InRange(dado.AlteradoEm!.Value, antes, relogio.GetUtcNow());
        Assert.Equal(pagamentos, Pagamentos());

        IrPara(relogio, fim.AddDays(4)); // depois da tolerância, quando o Pro comprado já teria parado
        await ValeAsync(rui, admin, api, PlanosV1.Pro);

        foreach (var plano in PlanosV1.Todos)
        {
            await ComprarAsync(api, plano);
            var depois = NoBancoRui(api);
            Assert.Equal((PlanosV1.Pro, (DateTime?)null, "admin"), (depois.Plano, depois.ProPagoAteUtc, depois.PlanoAlteradoPor));
        }
        IrPara(relogio, Fim(api).AddDays(40));
        await ValeAsync(rui, admin, api, PlanosV1.Pro);

        string Pagamentos() => NoBanco(api, db => System.Text.Json.JsonSerializer.Serialize(new
        {
            Compras = db.ComprasDePagamento.AsNoTracking().ToList(),
            Assinaturas = db.Assinaturas.AsNoTracking().ToList(),
        }));
    }

    /// <summary>Dar o Pro não mexe na assinatura do cartão: ela segue ativa no Asaas, e nem a renovação nem o cancelamento dela tiram o Pro.</summary>
    [Fact]
    public async Task Pro_dado_pelo_admin_nao_cancela_a_assinatura_em_curso_e_ela_nao_lhe_poe_prazo()
    {
        var (api, admin, relogio) = await LojaAsync();
        await AssinarNoCartaoAsync(api);
        var rui = await EntrarPeloLinkAsync(api);
        var fim = Fim(api);

        await DarPlanoAsync(admin, NoBancoRui(api).Id, PlanosV1.Pro);

        Assert.Equal(0, Pedidos("DELETE", "subscriptions"));
        Assert.Equal(SituacoesDaAssinaturaV1.Ativa, (await AssinaturaDaContaAsync(rui))!.Situacao);

        IrPara(relogio, fim.Date.AddHours(12));
        await AvisarAsync(api, DoCartao("evt_p2", EventosDoAsaas.PagamentoConfirmado, "pay_2", "sub_1"));
        Assert.True(Fim(api) > fim); // a renovação foi cobrada e somada ao que está pago
        Assert.Equal((PlanosV1.Pro, (DateTime?)null, "admin"), (NoBancoRui(api).Plano, NoBancoRui(api).ProPagoAteUtc, NoBancoRui(api).PlanoAlteradoPor));

        (await CancelarAsync(rui)).EnsureSuccessStatusCode();
        IrPara(relogio, Fim(api).AddDays(4));
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
    }

    [Fact]
    public async Task Repetir_o_pro_do_admin_nao_reescreve_a_auditoria_e_as_outras_trocas_seguem_como_antes()
    {
        var (api, admin, relogio) = await LojaAsync();
        await ComprarAsync(api, PlanosV1.Pro);
        var rui = await EntrarPeloLinkAsync(api);
        var id = NoBancoRui(api).Id;
        var (chefe, _) = await api.UsuarioAsync(admin, "chefe@devkit.test", Papeis.Admin);

        // NEGATIVO: quem comprou não tira o prazo do próprio Pro.
        Assert.Equal(HttpStatusCode.Forbidden, (await rui.PutAsJsonAsync($"/api/usuarios/{id}/plano", new AlteracaoDePlanoV1(PlanosV1.Pro))).StatusCode);
        Assert.NotNull(NoBancoRui(api).ProPagoAteUtc);

        var dado = await DarPlanoAsync(admin, id, PlanosV1.Pro);
        relogio.Adiantado = TimeSpan.FromDays(1);
        var repetido = await DarPlanoAsync(chefe, id, PlanosV1.Pro);
        Assert.Equal((dado.AlteradoEm, "admin", (DateTimeOffset?)null), (repetido.AlteradoEm, repetido.AlteradoPor, repetido.ProPagoAte));

        var ultima = repetido.AlteradoEm;
        foreach (var plano in new[] { PlanosV1.Basico, PlanosV1.Pro })
        {
            var trocado = await DarPlanoAsync(chefe, id, plano);
            Assert.Equal((plano, "chefe@devkit.test", (DateTimeOffset?)null, dado.PagoAte), (trocado.Plano, trocado.AlteradoPor, trocado.ProPagoAte, trocado.PagoAte));
            Assert.True(trocado.AlteradoEm > ultima);
            ultima = trocado.AlteradoEm;
            await ValeAsync(rui, admin, api, plano);
        }
    }

    [Fact]
    public async Task Validade_definida_pelo_admin_continua_valendo_antes_do_periodo_pago()
    {
        var (api, admin, relogio) = await LojaAsync();
        await ComprarAsync(api, PlanosV1.Pro, PlanosV1.Anual);
        var rui = await EntrarPeloLinkAsync(api);
        (await admin.PutAsJsonAsync($"/api/usuarios/{NoBancoRui(api).Id}/licenca",
            new DefinicaoDeLicencaV1(ModosDaValidade.AteData, null, DateOnly.FromDateTime(relogio.Hoje.AddDays(5)), null, "piloto"))).EnsureSuccessStatusCode();

        Assert.Equal(relogio.Hoje.AddDays(5), (await RenovarAsync(rui)).Licenca!.ValidaAte.UtcDateTime.Date);
        relogio.Adiantado = TimeSpan.FromDays(7);
        Assert.Equal(HttpStatusCode.Forbidden, (await RenovarAsync(rui)).Status);
    }

    /// <summary>Quem comprou antes desta versão: o acesso não muda com o tempo, o admin vê a lista e a decisão dele a tira de lá.</summary>
    [Fact]
    public async Task Quem_comprou_antes_do_periodo_gravado_mantem_o_acesso_ate_o_admin_decidir()
    {
        var (api, admin, relogio) = await LojaAsync();
        var compra = await ComprarAsync(api, PlanosV1.Pro);
        var rui = await EntrarPeloLinkAsync(api);
        // Como a versão anterior deixava a conta e a compra.
        NoBanco(api, db => db.Usuarios.Where(u => u.Login == Rui).ExecuteUpdate(s => s.SetProperty(u => u.PagoAteUtc, (DateTime?)null)
            .SetProperty(u => u.ProPagoAteUtc, (DateTime?)null).SetProperty(u => u.LicencaAlteradaEmUtc, (DateTime?)null)));
        NoBanco(api, db => db.ComprasDePagamento.ExecuteUpdate(s => s.SetProperty(c => c.Ativacao, string.Empty)));
        var fim = relogio.Hoje.AddMonths(1);

        relogio.Adiantado = TimeSpan.FromDays(200);
        await ValeAsync(rui, admin, api, PlanosV1.Pro);
        Assert.Equal(HttpStatusCode.OK, (await RenovarAsync(rui)).Status);
        var item = Assert.Single(await ListaAsync());
        Assert.Equal((Rui, PlanosV1.Pro, compra, fim), (item.Usuario.Login, item.Usuario.Plano, Assert.Single(item.Compras).Codigo, item.PeriodoEstimadoAte!.Value.UtcDateTime.Date));

        // A decisão: o Básico, com a licença até uma data.
        (await admin.PutAsJsonAsync($"/api/usuarios/{item.Usuario.Id}/plano", new AlteracaoDePlanoV1(PlanosV1.Basico))).EnsureSuccessStatusCode();
        Assert.Single(await ListaAsync()); // a licença ainda está sem fim
        (await admin.PutAsJsonAsync($"/api/usuarios/{item.Usuario.Id}/licenca",
            new DefinicaoDeLicencaV1(ModosDaValidade.AteData, null, DateOnly.FromDateTime(relogio.Hoje.AddDays(5)), null, "compra antiga"))).EnsureSuccessStatusCode();
        Assert.Empty(await ListaAsync());
        await ValeAsync(rui, admin, api, PlanosV1.Basico);

        async Task<CompradorSemPeriodoV1[]> ListaAsync() => (await admin.GetFromJsonAsync<CompradorSemPeriodoV1[]>("/api/planos/sem-periodo"))!;
    }

    /// <summary>(item 8) O que a tela Pagamentos pede: quem mantém o Pro só sai da lista com a validade E o Pro confirmado pelo admin.</summary>
    [Fact]
    public async Task Pro_comprado_antes_do_periodo_gravado_so_sai_da_lista_com_a_validade_e_o_plano_decididos()
    {
        var (api, admin, relogio) = await LojaAsync();
        await ComprarAsync(api, PlanosV1.Pro);
        NoBanco(api, db => db.Usuarios.Where(u => u.Login == Rui).ExecuteUpdate(s => s.SetProperty(u => u.PagoAteUtc, (DateTime?)null)
            .SetProperty(u => u.ProPagoAteUtc, (DateTime?)null)));
        NoBanco(api, db => db.ComprasDePagamento.ExecuteUpdate(s => s.SetProperty(c => c.Ativacao, string.Empty)));
        var antes = Assert.Single(await ListaAsync()).Usuario;
        Assert.Equal((PlanosV1.Pro, RegrasDoPeriodoPago.AutorDaCompra, (DateTimeOffset?)null), (antes.Plano, antes.AlteradoPor, antes.ProPagoAte));

        (await admin.PutAsJsonAsync($"/api/usuarios/{antes.Id}/licenca",
            new DefinicaoDeLicencaV1(ModosDaValidade.AteData, null, DateOnly.FromDateTime(relogio.Hoje.AddDays(30)), null, "compra antiga"))).EnsureSuccessStatusCode();
        Assert.Equal(RegrasDoPeriodoPago.AutorDaCompra, Assert.Single(await ListaAsync()).Usuario.AlteradoPor); // falta o plano
        Assert.True((await admin.GetFromJsonAsync<UsuarioResumo[]>("/api/usuarios"))!.Single(u => u.Id == antes.Id).Licenca!.DefinidaPeloAdmin);

        (await admin.PutAsJsonAsync($"/api/usuarios/{antes.Id}/plano", new AlteracaoDePlanoV1(PlanosV1.Pro))).EnsureSuccessStatusCode();
        Assert.Empty(await ListaAsync());

        async Task<CompradorSemPeriodoV1[]> ListaAsync() => (await admin.GetFromJsonAsync<CompradorSemPeriodoV1[]>("/api/planos/sem-periodo"))!;
    }
}
