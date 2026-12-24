using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api.Tests;

/// <summary>
/// A licença e a compra (US #425, fases 4 e 5) de ponta a ponta: o trial assinado no registro da máquina, a
/// renovação que exige o login E a chave da máquina (e cada recusa), o 503 sem a chave privada; o aviso do gateway
/// verificado e idempotente, o cancelamento que corta a renovação e a empresa individual que publica para si.
/// </summary>
public sealed class LicencasApiTests : IDisposable
{
    private const string Impressao = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    private readonly ApiDeTeste _api = new();

    public void Dispose() => _api.Dispose();

    private static ConteudoDaLicenca? Ler(LicencaV1? licenca) => LicencaAssinada.Ler(licenca?.Conteudo, Ed25519.ChavePublica(ApiDeTeste.SementeDaLicenca));

    private async Task<MachineRegistrationResponseV1> RegistrarAsync(string maquina, string? impressao = Impressao)
        => (await (await _api.CreateClient().PostAsJsonAsync("/api/maquinas/registrar",
            new MachineRegistrationV1(maquina, "151", ApiDeTeste.CodigoDeRegistro, Impressao: impressao))).Content.ReadFromJsonAsync<MachineRegistrationResponseV1>())!;

    [Fact]
    public async Task Registro_com_a_impressao_devolve_o_trial_assinado_e_reinstalar_nao_reinicia()
    {
        var primeiro = await RegistrarAsync("maquina-1");
        var reinstalada = await RegistrarAsync("maquina-reinstalada");
        var semImpressao = await RegistrarAsync("maquina-antiga", impressao: null);

        var lida = Ler(primeiro.Trial)!;
        Assert.Equal((TiposDeLicenca.Trial, "maquina-1"), (lida.Tipo, lida.Maquina));
        Assert.Equal(14, Math.Round((lida.ValidaAte - lida.EmitidaEm).TotalDays));
        Assert.Equal(primeiro.Trial!.ValidaAte, reinstalada.Trial!.ValidaAte); // conta do primeiro registro da impressão
        Assert.Equal("maquina-reinstalada", Ler(reinstalada.Trial)!.Maquina);
        Assert.Null(semImpressao.Trial); // o dev.kit antigo segue sem trial assinado
    }

    [Fact]
    public async Task Renovacao_exige_o_login_e_a_chave_da_maquina_e_emite_30_dias()
    {
        var admin = await _api.AdminAsync();
        var a = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (ana, _) = await _api.DevPorAdesaoAsync(a.CodigoDeAdesao, "ana@a.com");
        var maquina = await _api.MaquinaAsync("maquina-1");

        var semMaquina = await ana.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1());
        var semLogin = await maquina.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1());
        ana.DefaultRequestHeaders.Add(ContratoV1.CabecalhoDaChave, _api.Chaves["maquina-1"]);
        var renovada = await ana.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1());
        var licenca = (await renovada.Content.ReadFromJsonAsync<LicencaV1>())!;
        var cedo = await ana.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1(licenca.Conteudo));

        Assert.Equal(HttpStatusCode.Unauthorized, semMaquina.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, semLogin.StatusCode);
        Assert.Equal(HttpStatusCode.OK, renovada.StatusCode);
        var lida = Ler(licenca)!;
        Assert.Equal((TiposDeLicenca.Assinatura, "maquina-1", "ana@a.com"), (lida.Tipo, lida.Maquina, lida.Usuario));
        Assert.Equal(30, Math.Round((lida.ValidaAte - lida.EmitidaEm).TotalDays));
        Assert.Equal(HttpStatusCode.Conflict, cedo.StatusCode); // a janela abre no 7º dia
    }

    [Fact]
    public async Task Renovacao_forcada_do_login_sem_a_licenca_atual_renova_dentro_da_janela()
    {
        // O contrato de que o login do dev.kit depende (cf. #590): a renovação forçada (relogar, "Renovar agora") vai
        // SEM a licença atual e emite os 30 dias de novo; com ela, dentro dos 7 dias, a resposta segue 409.
        var admin = await _api.AdminAsync();
        var a = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (ana, _) = await _api.DevPorAdesaoAsync(a.CodigoDeAdesao, "ana@a.com");
        await _api.MaquinaAsync("maquina-1");
        ana.DefaultRequestHeaders.Add(ContratoV1.CabecalhoDaChave, _api.Chaves["maquina-1"]);
        var primeira = (await (await ana.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1())).Content.ReadFromJsonAsync<LicencaV1>())!;

        var apresentada = await ana.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1(primeira.Conteudo));
        var forcada = await ana.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1(LicencaAtual: null));

        Assert.Equal(HttpStatusCode.Conflict, apresentada.StatusCode);
        Assert.Equal(HttpStatusCode.OK, forcada.StatusCode);
        var lida = Ler(await forcada.Content.ReadFromJsonAsync<LicencaV1>())!;
        Assert.Equal((TiposDeLicenca.Assinatura, "ana@a.com", 30d), (lida.Tipo, lida.Usuario, Math.Round((lida.ValidaAte - lida.EmitidaEm).TotalDays)));
    }

    [Fact]
    public async Task Renovacao_recusa_o_bloqueado()
    {
        var admin = await _api.AdminAsync();
        var a = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (ana, _) = await _api.DevPorAdesaoAsync(a.CodigoDeAdesao, "ana@a.com");
        await _api.MaquinaAsync("maquina-1");
        ana.DefaultRequestHeaders.Add(ContratoV1.CabecalhoDaChave, _api.Chaves["maquina-1"]);
        var id = (await admin.GetFromJsonAsync<UsuarioResumo[]>("/api/usuarios"))!.Single(u => u.Login == "ana@a.com").Id;
        (await admin.PutAsJsonAsync($"/api/usuarios/{id}/bloqueio", new BloqueioDoUsuario(true))).EnsureSuccessStatusCode();

        var bloqueada = await ana.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1());

        Assert.Equal(HttpStatusCode.Forbidden, bloqueada.StatusCode);
        Assert.Equal(Resposta("UsuarioBloqueado").Detalhe, (await bloqueada.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ProblemDetails>())!.Detail);
    }

    /// <summary>
    /// O bug de 26/10, de ponta a ponta: quem baixa o dev.kit registra a máquina (o trial assinado), entra com a conta do
    /// TESTE (sem empresa) e pede a renovação como o dev.kit pede — sem licença de assinatura gravada. Antes, 403 "não é de
    /// uma empresa com assinatura"; agora renova, com a licença limitada ao fim do teste, e renova de novo na janela.
    /// </summary>
    [Fact]
    public async Task O_usuario_do_teste_renova_ate_o_fim_do_teste()
    {
        var registro = await RegistrarAsync("maquina-trial");
        var admin = await _api.AdminAsync();
        var (trial, _) = await _api.UsuarioAsync(admin, "teste@solo.com", Papeis.Dev);
        trial.DefaultRequestHeaders.Add(ContratoV1.CabecalhoDaChave, registro.Chave);
        var resumo = (await admin.GetFromJsonAsync<UsuarioResumo[]>("/api/usuarios"))!.Single(u => u.Login == "teste@solo.com");
        var fimDoTeste = RegrasDeLicenca.FimDoTeste(resumo.Licenca!.Inicio.UtcDateTime, RegrasDeLicenca.DiasDoTeste);

        var renovada = await trial.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1());
        var licenca = (await renovada.Content.ReadFromJsonAsync<LicencaV1>())!;
        var lida = Ler(licenca)!;

        Assert.Equal(HttpStatusCode.OK, renovada.StatusCode);
        Assert.Equal((TiposDeLicenca.Assinatura, "maquina-trial", "teste@solo.com"), (lida.Tipo, lida.Maquina, lida.Usuario));
        Assert.Equal(fimDoTeste, lida.ValidaAte); // não passa do fim do teste (os 30 dias de sempre seriam mais)
        Assert.True(lida.ValidaAte > Ler(registro.Trial)!.EmitidaEm);
        // Com a licença nova apresentada, a janela é a de quem assina: no 7º dia, ou a 7 dias do fim (do teste).
        Assert.Equal(HttpStatusCode.Conflict, (await trial.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1(licenca.Conteudo))).StatusCode);
        // O admin vê o usuário do teste com a validade do teste, e não "automática".
        Assert.Equal((TiposDaLicencaDoUsuario.Trial, fimDoTeste, false), (resumo.Licenca.Tipo, resumo.Licenca.ValidaAte!.Value, resumo.Licenca.DefinidaPeloAdmin));
        // A própria conta diz até quando vai o teste (assinaturas-e-leads, item 7); com o Pro dado pelo admin ela não é de teste, e
        // a do admin não tem um.
        Assert.Null((await trial.GetFromJsonAsync<ContaV1>("/api/conta"))!.TesteAte);
        await _api.DefinirPlanoAsync("teste@solo.com", PlanosV1.Basico);
        Assert.Equal(fimDoTeste, (await trial.GetFromJsonAsync<ContaV1>("/api/conta"))!.TesteAte);
        Assert.Null((await admin.GetFromJsonAsync<ContaV1>("/api/conta"))!.TesteAte);
    }

    [Fact]
    public async Task Sem_a_chave_privada_a_renovacao_e_503_e_o_registro_segue_sem_trial()
    {
        using var semChave = new ApiDeTeste(comLicenca: false);
        var admin = await semChave.AdminAsync();
        await semChave.MaquinaAsync("maquina-1");
        admin.DefaultRequestHeaders.Add(ContratoV1.CabecalhoDaChave, semChave.Chaves["maquina-1"]);

        var registro = (await (await semChave.CreateClient().PostAsJsonAsync("/api/maquinas/registrar",
            new MachineRegistrationV1("maquina-2", "151", ApiDeTeste.CodigoDeRegistro, Impressao: Impressao))).Content.ReadFromJsonAsync<MachineRegistrationResponseV1>())!;
        var renovar = await admin.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1());

        Assert.NotEmpty(registro.Chave);
        Assert.Null(registro.Trial);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, renovar.StatusCode);
        // Bug de 27/10: a 503 diz o motivo (a chave que falta), e não "tente de novo em alguns minutos"; o /health também.
        Assert.Equal(Resposta("Indisponivel").Detalhe, (await renovar.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ProblemDetails>())!.Detail);
        var saude = await semChave.CreateClient().GetStringAsync("/health");
        Assert.Equal("Degraded", saude);
    }

    // ----- O contrato das respostas da renovação (bug de 27/10, Rule de impacto "Licença") -----

    private sealed record RespostaDoContrato(string Recusa, int Status, string Detalhe);

    private sealed record ContratoDasRespostas(IReadOnlyList<RespostaDoContrato> Respostas);

    /// <summary>
    /// O <c>respostas.json</c> do <c>ContratoDaRenovacao/</c> (em <c>DevKitPage.Core.Tests</c>) — o MESMO arquivo está no
    /// git.kit, onde o aviso da licença vencida confere que mostra cada mensagem com o status.
    /// </summary>
    private static IReadOnlyList<RespostaDoContrato> Respostas()
    {
        for (var pasta = new DirectoryInfo(AppContext.BaseDirectory); pasta is not null; pasta = pasta.Parent)
        {
            var arquivo = Path.Combine(pasta.FullName, "DevKitPage.Core.Tests", "ContratoDaRenovacao", "respostas.json");
            if (File.Exists(arquivo))
                return System.Text.Json.JsonSerializer.Deserialize<ContratoDasRespostas>(File.ReadAllText(arquivo),
                    new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))!.Respostas;
        }

        throw new DirectoryNotFoundException("DevKitPage.Core.Tests/ContratoDaRenovacao/respostas.json não encontrado.");
    }

    private static RespostaDoContrato Resposta(string recusa) => Respostas().Single(r => r.Recusa == recusa);

    [Fact]
    public void Cada_recusa_responde_o_status_e_a_mensagem_do_contrato()
    {
        var recusas = Enum.GetValues<RecusaDaRenovacao>().Where(r => r != RecusaDaRenovacao.Nenhuma).ToArray();

        foreach (var recusa in recusas)
            Assert.Equal((Resposta(recusa.ToString()).Status, Resposta(recusa.ToString()).Detalhe), RespostasDaRenovacao.Para(recusa));
        Assert.Equal((503, RespostasDaRenovacao.Indisponivel), (Resposta("Indisponivel").Status, Resposta("Indisponivel").Detalhe));
        Assert.Equal(recusas.Length + 1, Respostas().Count); // nenhuma resposta do contrato sem dono na API
    }

    private async Task<HttpResponseMessage> AvisarAsync(object aviso, string? segredo = ApiDeTeste.SegredoDoWebhook, DateTimeOffset? em = null)
    {
        var corpo = System.Text.Json.JsonSerializer.Serialize(aviso, new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web));
        using var pedido = new HttpRequestMessage(HttpMethod.Post, "/api/pagamentos/webhook") { Content = new StringContent(corpo, Encoding.UTF8, "application/json") };
        if (segredo is not null)
            pedido.Headers.Add(RegrasDoGateway.Cabecalho, RegrasDoGateway.Assinar(segredo, corpo, em ?? DateTimeOffset.UtcNow));
        return await _api.CreateClient().SendAsync(pedido);
    }

    [Fact]
    public async Task Webhook_recusa_a_assinatura_invalida_e_o_aviso_velho()
    {
        var aviso = new AvisoDoGatewayV1("evt_1", TiposDeAviso.PagamentoAprovado, new DadosDoAvisoV1("rui@solo.com", "Rui", "sub_1", "Individual"));

        Assert.Equal(HttpStatusCode.Unauthorized, (await AvisarAsync(aviso, segredo: null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await AvisarAsync(aviso, segredo: "outro")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await AvisarAsync(aviso, em: DateTimeOffset.UtcNow.AddHours(-1))).StatusCode);
        Assert.Empty(_api.Emails.Mensagens);
    }

    [Fact]
    public async Task Pagamento_repetido_nao_duplica_e_o_cancelamento_corta_a_renovacao()
    {
        var aviso = new AvisoDoGatewayV1("evt_1", TiposDeAviso.PagamentoAprovado, new DadosDoAvisoV1("rui@solo.com", "Rui", "sub_1", "Individual"));

        var primeiro = await AvisarAsync(aviso);
        var repetido = await AvisarAsync(aviso);

        Assert.Equal((HttpStatusCode.OK, HttpStatusCode.OK), (primeiro.StatusCode, repetido.StatusCode));
        Assert.Contains("true", await primeiro.Content.ReadAsStringAsync());
        Assert.Contains("false", await repetido.Content.ReadAsStringAsync());
        Assert.Single(_api.Emails.Mensagens); // um link, uma conta

        // O comprador define a senha pelo link, entra, vê a conta individual e renova na máquina dele.
        var anonimo = _api.CreateClient();
        (await anonimo.PostAsJsonAsync("/api/conta/definir-senha", new DefinirSenhaV1(_api.Emails.TokenPara("rui@solo.com"), ApiDeTeste.NovaSenha))).EnsureSuccessStatusCode();
        var rui = _api.CreateClient();
        var login = (await (await rui.PostAsJsonAsync("/api/auth/login", new LoginRequest("rui@solo.com", ApiDeTeste.NovaSenha))).Content.ReadFromJsonAsync<LoginResponse>())!;
        rui.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.Token);
        await _api.MaquinaAsync("maquina-do-rui");
        rui.DefaultRequestHeaders.Add(ContratoV1.CabecalhoDaChave, _api.Chaves["maquina-do-rui"]);

        var conta = (await rui.GetFromJsonAsync<ContaV1>("/api/conta"))!;
        Assert.Equal((true, true, "https://gateway.test/portal"), (conta.Individual, conta.AssinaturaAtiva, conta.UrlGerenciarAssinatura));
        Assert.Equal(HttpStatusCode.OK, (await rui.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1())).StatusCode);

        (await AvisarAsync(new AvisoDoGatewayV1("evt_2", TiposDeAviso.AssinaturaCancelada, new DadosDoAvisoV1(null, null, "sub_1", null)))).EnsureSuccessStatusCode();

        // Cancelada, a licença ainda renova até o fim do período pago (assinaturas-e-leads, item 3).
        Assert.Equal(HttpStatusCode.OK, (await rui.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1())).StatusCode);
        Assert.False((await rui.GetFromJsonAsync<ContaV1>("/api/conta"))!.AssinaturaAtiva);
    }

    /// <summary>
    /// (assinaturas-e-leads, item 2) A conta de teste que paga vira assinante na hora: o plano comprado, a licença além do fim do
    /// teste e a confirmação por e-mail, sem outro link de senha (ela já tem a dela). O aviso repetido não soma período nem escreve.
    /// </summary>
    [Fact]
    public async Task Conta_de_teste_que_paga_recebe_o_plano_e_a_licenca_do_periodo_uma_vez()
    {
        const string email = "teste@solo.com";
        (await _api.CreateClient().PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Teste", email, true))).EnsureSuccessStatusCode();
        (await _api.CreateClient().PostAsJsonAsync("/api/conta/definir-senha", new DefinirSenhaV1(_api.Emails.TokenPara(email), ApiDeTeste.NovaSenha))).EnsureSuccessStatusCode();
        var teste = _api.CreateClient();
        var login = (await (await teste.PostAsJsonAsync("/api/auth/login", new LoginRequest(email, ApiDeTeste.NovaSenha))).Content.ReadFromJsonAsync<LoginResponse>())!;
        teste.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.Token);
        await _api.MaquinaAsync("maquina-do-teste");
        teste.DefaultRequestHeaders.Add(ContratoV1.CabecalhoDaChave, _api.Chaves["maquina-do-teste"]);
        var doTeste = Ler(await (await teste.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1())).Content.ReadFromJsonAsync<LicencaV1>())!;
        var aviso = new AvisoDoGatewayV1("evt_pago", TiposDeAviso.PagamentoAprovado, new DadosDoAvisoV1(email, "Teste", "sub_9", PlanosV1.Pro, PlanosV1.Mensal));

        Assert.Contains("true", await (await AvisarAsync(aviso)).Content.ReadAsStringAsync());
        Assert.Contains("false", await (await AvisarAsync(aviso)).Content.ReadAsStringAsync());

        var conta = (await teste.GetFromJsonAsync<ContaV1>("/api/conta"))!;
        Assert.Equal((true, true, PlanosV1.Pro), (conta.Individual, conta.AssinaturaAtiva, conta.Plano));
        Assert.Null(conta.TesteAte); // quem paga deixa de estar em teste
        Assert.Equal([PlanosV1.RecursoControleRemoto, PlanosV1.RecursoProjetos, PlanosV1.RecursoDesign], conta.Recursos!);
        Assert.Contains(conta.PagoAte!.Value.UtcDateTime.Date, new[] { DateTime.UtcNow.Date.AddMonths(1), DateTime.UtcNow.AddMinutes(-5).Date.AddMonths(1) });
        var paga = Ler(await (await teste.PostAsJsonAsync("/api/licencas/renovar", new RenovacaoV1())).Content.ReadFromJsonAsync<LicencaV1>())!;
        Assert.True(paga.ValidaAte > doTeste.ValidaAte);
        Assert.Equal(2, _api.Emails.Mensagens.Count); // o link do cadastro e a confirmação da compra
        Assert.DoesNotContain("token=", _api.Emails.Mensagens[^1].Texto);
    }

    [Fact]
    public async Task Individual_publica_assina_e_sincroniza_no_proprio_catalogo_e_nao_ve_o_de_outros()
    {
        var admin = await _api.AdminAsync();
        var outra = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (ana, _) = await _api.DevPorAdesaoAsync(outra.CodigoDeAdesao, "ana@a.com");
        var daAna = (await (await ana.PostAsJsonAsync("/api/catalogo/empresa", new PublicacaoV1(TiposDeItem.Skill, "skill-da-ana", "", "{}"))).Content.ReadFromJsonAsync<PublicacaoFeitaV1>())!;
        (await AvisarAsync(new AvisoDoGatewayV1("evt_1", TiposDeAviso.PagamentoAprovado, new DadosDoAvisoV1("rui@solo.com", "Rui", "sub_1", "Individual")))).EnsureSuccessStatusCode();
        (await _api.CreateClient().PostAsJsonAsync("/api/conta/definir-senha", new DefinirSenhaV1(_api.Emails.TokenPara("rui@solo.com"), ApiDeTeste.NovaSenha))).EnsureSuccessStatusCode();
        var rui = _api.CreateClient();
        rui.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",
            (await (await rui.PostAsJsonAsync("/api/auth/login", new LoginRequest("rui@solo.com", ApiDeTeste.NovaSenha))).Content.ReadFromJsonAsync<LoginResponse>())!.Token);

        var publicada = (await (await rui.PostAsJsonAsync("/api/catalogo/empresa", new PublicacaoV1(TiposDeItem.Skill, "minha-skill", "Só minha", "{\"name\":\"minha-skill\"}"))).Content.ReadFromJsonAsync<PublicacaoFeitaV1>())!;
        (await rui.PostAsync($"/api/catalogo/empresa/{publicada.Id}/assinatura", null)).EnsureSuccessStatusCode();

        Assert.Equal("minha-skill", Assert.Single((await rui.GetFromJsonAsync<ItemAssinadoV1[]>("/api/catalogo/empresa/assinados"))!).Nome);
        Assert.Equal(new[] { "minha-skill" }, (await rui.GetFromJsonAsync<ItemDaEmpresaV1[]>("/api/catalogo/empresa"))!.Select(i => i.Nome));
        Assert.Equal(HttpStatusCode.Forbidden, (await rui.PostAsync($"/api/catalogo/empresa/{daAna.Id}/assinatura", null)).StatusCode);
    }

    [Fact]
    public async Task Checkout_sem_gateway_configurado_vai_para_o_simulado()
    {
        // (projeto sync) O checkout cobra o preço gravado pelo admin: o valor antigo do site (individual-mensal) é o Básico mensal.
        var admin = await _api.AdminAsync();
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync("/api/planos/precos",
            new AlteracaoDePrecosV1([new PrecoNovoV1(PlanosV1.Basico, PlanosV1.Mensal, 49.90m)]))).StatusCode);
        var checkout = await _api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", new CheckoutV1("rui@solo.com", "Rui", "individual-mensal"));
        var torto = await _api.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", new CheckoutV1("nao-e-email", null, "individual-mensal"));

        var criado = (await checkout.Content.ReadFromJsonAsync<CheckoutCriadoV1>())!;
        Assert.Equal(("/compra-concluida?simulado=1&plano=basico&periodicidade=mensal", true, 49.90m), (criado.Url, criado.Simulado, criado.Valor));
        Assert.Equal(HttpStatusCode.BadRequest, torto.StatusCode);
    }
}
