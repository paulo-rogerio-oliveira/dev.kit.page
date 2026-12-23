using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace DevKitPage.Api.Tests;

/// <summary>
/// O modo demonstração da API (projeto previa-completa, item 1): a recusa em Production e fora do SQLite, as integrações
/// simuladas e a chave efêmera da licença, a semente idempotente e cada conta entrando direto até a rota do seu início.
/// </summary>
public sealed class ModoDeDemonstracaoApiTests
{
    /// <summary>O modo ligado, com o que a configuração de produção traria — e que o modo tem de ignorar.</summary>
    private static Dictionary<string, string?> Demonstracao(params (string Chave, string Valor)[] extras)
    {
        var configuracao = new Dictionary<string, string?>
        {
            ["Demo:Ativo"] = "true",
            ["Email:Host"] = "smtp.producao.test",
            ["Pagamentos:UrlDoCheckout"] = "https://gateway.test/checkout?email={email}&plano={plano}",
            ["Remoto:Fila"] = OpcoesDoRemoto.FilaAzure,
            ["Design:Armazem"] = OpcoesDoDesign.Blob,
        };
        foreach (var (chave, valor) in extras)
            configuracao[chave] = valor;
        return configuracao;
    }

    private static string Mensagens(Exception erro)
    {
        var textos = new List<string>();
        for (var atual = erro; atual is not null; atual = atual.InnerException)
            textos.Add(atual.Message);
        if (erro is AggregateException agregada)
            textos.AddRange(agregada.InnerExceptions.Select(e => e.Message));
        return string.Join(" | ", textos);
    }

    [Fact]
    public void Recusa_a_subida_em_Production()
    {
        using var api = new ApiDeTeste("Production", configuracao: Demonstracao());
        var erro = Assert.ThrowsAny<Exception>(() => api.CreateClient());
        Assert.Contains("Modo demonstração (Demo:Ativo) recusado: ASPNETCORE_ENVIRONMENT é Production", Mensagens(erro));
    }

    [Fact]
    public void Recusa_a_subida_fora_do_SQLite()
    {
        using var api = new ApiDeTeste(configuracao: Demonstracao(("Banco:Provider", OpcoesDoBanco.SqlServer),
            ("ConnectionStrings:DevKitPage", "Server=127.0.0.1,1;Database=nao-existe;User Id=x;Password=y;TrustServerCertificate=true")));
        var erro = Assert.ThrowsAny<Exception>(() => api.CreateClient());
        Assert.Contains("o modo só sobe no SQLite", Mensagens(erro));
    }

    [Theory]
    [InlineData(true, "Production", "Sqlite", "Production")]
    [InlineData(true, "production", "Sqlite", "Production")]
    [InlineData(true, "Development", "SqlServer", "SQLite")]
    [InlineData(true, "Development", "", "SQLite")]
    [InlineData(true, "Development", "Sqlite", "")]
    [InlineData(true, "Testing", "sqlite", "")]
    [InlineData(false, "Production", "SqlServer", "")]
    public void Regra_da_recusa(bool ativo, string ambiente, string provider, string trecho)
    {
        var motivo = RegrasDoModoDeDemonstracao.MotivoDaRecusa(ativo, ambiente, provider);
        if (trecho.Length == 0)
            Assert.Equal(string.Empty, motivo);
        else
            Assert.Contains(trecho, motivo);
    }

    [Fact]
    public async Task Desligado_a_previa_nao_traz_contas_e_a_semente_nao_roda()
    {
        using var api = new ApiDeTeste();
        var cliente = api.CreateClient();
        var previa = (await cliente.GetFromJsonAsync<PreviaV1>("/api/previa"))!;
        Assert.False(previa.Demonstracao);
        Assert.Empty(previa.Contas);

        // Sem o modo, nenhuma conta de demonstração existe: a senha fixa não entra.
        var conta = RegrasDoModoDeDemonstracao.Contas.Single(c => c.Login == "pro.demo");
        var login = await cliente.PostAsJsonAsync("/api/auth/login", new LoginRequest(conta.Login, conta.Senha));
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
        var admin = await cliente.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", "demo-admin-2026"));
        Assert.Equal(HttpStatusCode.Unauthorized, admin.StatusCode);

        // E a configuração fica como veio: a licença com a chave configurada.
        Assert.Equal(Convert.ToBase64String(ApiDeTeste.SementeDaLicenca),
            api.Services.GetRequiredService<IOptions<OpcoesDeLicenca>>().Value.ChavePrivada);
    }

    [Fact]
    public async Task Ligado_simula_as_integracoes_e_assina_com_chave_efemera()
    {
        using var api = new ApiDeTeste(configuracao: Demonstracao());
        using var outra = new ApiDeTeste(configuracao: Demonstracao());
        var cliente = api.CreateClient();
        outra.CreateClient();

        var previa = (await cliente.GetFromJsonAsync<PreviaV1>("/api/previa"))!;
        Assert.True(previa.Demonstracao);
        Assert.Equal(RegrasDoModoDeDemonstracao.Contas, previa.Contas);

        // A licença: nunca a configurada (a de "produção" dos testes), 32 bytes, e outra a cada processo.
        var chave = api.Services.GetRequiredService<IOptions<OpcoesDeLicenca>>().Value.ChavePrivada;
        var daOutra = outra.Services.GetRequiredService<IOptions<OpcoesDeLicenca>>().Value.ChavePrivada;
        Assert.NotEqual(Convert.ToBase64String(ApiDeTeste.SementeDaLicenca), chave);
        Assert.Equal(32, Convert.FromBase64String(chave).Length);
        Assert.NotEqual(chave, daOutra);
        Assert.Equal(chave, api.Services.GetRequiredService<IOptions<OpcoesDeLicenca>>().Value.ChavePrivada);

        // O e-mail no log, a fila simulada e o design em disco, por cima da configuração.
        Assert.Equal(string.Empty, api.Services.GetRequiredService<IOptions<OpcoesDeEmail>>().Value.Host);
        Assert.Equal(OpcoesDoRemoto.FilaSimulada, api.Services.GetRequiredService<IOptions<OpcoesDoRemoto>>().Value.Fila);
        Assert.Equal(OpcoesDoDesign.Disco, api.Services.GetRequiredService<IOptions<OpcoesDoDesign>>().Value.Armazem);

        // O checkout simulado, mesmo com a URL do gateway configurada.
        var checkout = await cliente.PostAsJsonAsync("/api/pagamentos/checkout", new CheckoutV1("novo@demo.invalid", "Novo", "individual-mensal"));
        Assert.Equal(HttpStatusCode.OK, checkout.StatusCode);
        var criado = (await checkout.Content.ReadFromJsonAsync<CheckoutCriadoV1>())!;
        Assert.True(criado.Simulado);
        Assert.StartsWith("/compra-concluida?simulado=1", criado.Url);

        // (projeto sync + pagamento-asaas) O Pro anual pelo preço da semente, simulado mesmo com a chave do Asaas configurada.
        using var comAsaas = new ApiDeTeste(configuracao: Demonstracao(("Pagamentos:Asaas:ApiKey", "chave-do-sandbox-que-o-modo-ignora")));
        Assert.Equal(string.Empty, comAsaas.Services.GetRequiredService<IOptions<OpcoesDoAsaas>>().Value.ApiKey);
        var pro = await comAsaas.CreateClient().PostAsJsonAsync("/api/pagamentos/checkout", new CheckoutV1("pro@demo.invalid", "Pro", PlanosV1.Pro, PlanosV1.Anual));
        Assert.Equal(HttpStatusCode.OK, pro.StatusCode);
        var doPro = (await pro.Content.ReadFromJsonAsync<CheckoutCriadoV1>())!;
        Assert.True(doPro.Simulado);
        Assert.Equal((PlanosV1.Pro, PlanosV1.Anual, 790m), (doPro.Plano, doPro.Periodicidade, doPro.Valor));
    }

    [Fact]
    public async Task Cada_conta_entra_sem_troca_de_senha_e_abre_a_rota_do_seu_inicio()
    {
        using var api = new ApiDeTeste(configuracao: Demonstracao());
        foreach (var conta in RegrasDoModoDeDemonstracao.Contas)
        {
            var cliente = api.CreateClient();
            var resposta = await cliente.PostAsJsonAsync("/api/auth/login", new LoginRequest(conta.Login, conta.Senha));
            Assert.True(resposta.StatusCode == HttpStatusCode.OK, $"{conta.Login}: {resposta.StatusCode}");
            var login = (await resposta.Content.ReadFromJsonAsync<LoginResponse>())!;
            Assert.False(login.DeveTrocarSenha, conta.Login);
            Assert.Equal(conta.Papel, login.Papel);
            cliente.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.Token);

            // A rota inicial do perfil e o que ela lê da API: o Uso (painel) para o admin e o gestor; a conta e o Board para o dev.
            switch (conta.RotaInicial)
            {
                case "/dashboard":
                    Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync("/api/dashboard/maquinas")).StatusCode);
                    break;
                case "/board":
                    // (projeto sync) O controle remoto é do Pro: o Básico abre a conta e recebe o 403 do plano no Board.
                    var conta2 = (await cliente.GetFromJsonAsync<ContaV1>("/api/conta"))!;
                    var esperado = conta.Login == "pro.demo" ? PlanosV1.Pro : PlanosV1.Basico;
                    Assert.Equal(esperado, conta2.Plano);
                    var remoto = await cliente.GetAsync("/api/remoto/maquinas");
                    if (esperado == PlanosV1.Pro)
                        Assert.Equal(HttpStatusCode.OK, remoto.StatusCode);
                    else
                    {
                        Assert.Equal(HttpStatusCode.Forbidden, remoto.StatusCode);
                        Assert.Contains(PlanosV1.CodigoPlanoBasico, await remoto.Content.ReadAsStringAsync());
                    }
                    break;
                default:
                    Assert.Fail($"Rota inicial sem conferência: {conta.RotaInicial}");
                    break;
            }
        }
    }

    [Fact]
    public async Task A_semente_traz_o_conteudo_de_cada_perfil()
    {
        using var api = new ApiDeTeste(configuracao: Demonstracao());
        var pro = await EntrarAsync(api, "pro.demo");
        var contaDoPro = (await pro.GetFromJsonAsync<ContaV1>("/api/conta"))!;
        Assert.True(contaDoPro.Individual);
        Assert.True(contaDoPro.AssinaturaAtiva);
        Assert.Equal(PlanosV1.Pro, contaDoPro.Plano);
        var projetos = (await pro.GetFromJsonAsync<ProjetoV1[]>("/api/projetos"))!;
        var projeto = Assert.Single(projetos);
        Assert.Equal((RegrasDoModoDeDemonstracao.ProjetoDoPro, 3), (projeto.Slug, projeto.Itens.Count));
        var design = Assert.Single((await pro.GetFromJsonAsync<ProjetoDeDesignV1[]>("/api/design/projetos"))!);
        Assert.Equal(RegrasDoModoDeDemonstracao.TelaDoPro, Assert.Single(design.Telas).Id);

        var gratis = await EntrarAsync(api, "gratis.demo");
        var contaGratis = (await gratis.GetFromJsonAsync<ContaV1>("/api/conta"))!;
        Assert.False(contaGratis.AssinaturaAtiva);
        Assert.Null(contaGratis.Empresa);
        // (projeto sync) Os Projetos são do Pro: o gratuito, no Básico, recebe o 403 do plano.
        Assert.Equal(PlanosV1.Basico, contaGratis.Plano);
        var projetosDoGratis = await gratis.GetAsync("/api/projetos");
        Assert.Equal(HttpStatusCode.Forbidden, projetosDoGratis.StatusCode);
        Assert.Contains(PlanosV1.CodigoPlanoBasico, await projetosDoGratis.Content.ReadAsStringAsync());

        var gestora = await EntrarAsync(api, "gestora.demo");
        var empresa = (await gestora.GetFromJsonAsync<EmpresaDoGestorV1>("/api/empresa"))!;
        Assert.Equal(RegrasDoModoDeDemonstracao.Empresa, empresa.Nome);

        var admin = await EntrarAsync(api, "admin");
        var usuarios = (await admin.GetFromJsonAsync<UsuarioResumo[]>("/api/usuarios"))!;
        Assert.Equal(RegrasDoModoDeDemonstracao.Contas.Select(c => c.Login).Order(), usuarios.Select(u => u.Login).Order());
        var relatos = await admin.GetAsync("/api/relatos");
        Assert.Equal(HttpStatusCode.OK, relatos.StatusCode);
        Assert.Contains(SementeDeDemonstracao.TextoDoRelato, await relatos.Content.ReadAsStringAsync());

        // (projeto sync) A aba Planos do admin: os preços da semente e o Pro no plano dele.
        var precos = (await admin.GetFromJsonAsync<System.Text.Json.JsonElement>("/api/planos/precos")).GetProperty("precos");
        Assert.Equal(RegrasDoModoDeDemonstracao.Precos.Count, precos.GetArrayLength());
        var planos = await admin.GetStringAsync("/api/planos");
        Assert.Contains("pro.demo", planos);
    }

    [Fact]
    public async Task A_semente_e_idempotente()
    {
        using var api = new ApiDeTeste(configuracao: Demonstracao());
        api.CreateClient();
        var antes = await ContagemAsync(api);
        Assert.Equal((5, 2, 1, 1, 1, 1, 4), antes);

        // A semente de novo, e a inicialização inteira de novo (a segunda subida): nada duplica.
        using (var escopo = api.Services.CreateScope())
            await escopo.ServiceProvider.GetRequiredService<SementeDeDemonstracao>().SemearAsync();
        using (var escopo = api.Services.CreateScope())
            await escopo.ServiceProvider.GetRequiredService<InicializadorDaBase>().InicializarAsync();
        Assert.Equal(antes, await ContagemAsync(api));

        // E a senha continua a da demonstração, sem troca pendente.
        var cliente = await EntrarAsync(api, "admin");
        Assert.NotNull(cliente);
    }

    [Fact]
    public void A_imagem_de_exemplo_e_um_PNG_valido_e_deterministico()
    {
        var png = ImagemDeExemplo.Png();
        Assert.Equal(png, ImagemDeExemplo.Png());
        Assert.Equal((ImagemDeExemplo.Largura, ImagemDeExemplo.Altura), RegrasDoDesign.DimensoesDoPng(png));
    }

    [Fact]
    public void O_manifesto_da_previa_descreve_a_API_e_as_mesmas_contas_sem_segredo()
    {
        var pasta = new DirectoryInfo(AppContext.BaseDirectory);
        while (pasta is not null && !File.Exists(Path.Combine(pasta.FullName, ".devkit", "previa.json")))
            pasta = pasta.Parent;
        Assert.NotNull(pasta);
        using var manifesto = System.Text.Json.JsonDocument.Parse(File.ReadAllText(Path.Combine(pasta.FullName, ".devkit", "previa.json")));
        var raiz = manifesto.RootElement;
        Assert.Equal(1, raiz.GetProperty("versao").GetInt32());
        var api = raiz.GetProperty("api");
        Assert.Equal("api/src/DevKitPage.Api/DevKitPage.Api.csproj", api.GetProperty("projeto").GetString());
        Assert.True(File.Exists(Path.Combine(pasta.FullName, api.GetProperty("projeto").GetString()!)));
        Assert.Equal(("DevKitPage.Api.dll", "/api", "/health", "/api/previa"), (api.GetProperty("dll").GetString(),
            api.GetProperty("prefixo").GetString(), api.GetProperty("saude").GetString(), api.GetProperty("estado").GetString()));

        var ambiente = api.GetProperty("ambiente").EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetString()!);
        Assert.Equal("true", ambiente[OpcoesDoModoDeDemonstracao.Variavel]);
        Assert.Equal("Sqlite", ambiente["Banco__Provider"]);
        Assert.NotEqual(RegrasDoModoDeDemonstracao.Producao, ambiente["ASPNETCORE_ENVIRONMENT"]);
        Assert.Contains("127.0.0.1:{porta}", ambiente["ASPNETCORE_URLS"]);
        Assert.StartsWith("Data Source={pasta}/", ambiente["ConnectionStrings__DevKitPage"]);
        // Nenhum segredo: nem o do JWT, nem a chave da licença, nem conexão de nuvem — o modo gera ou simula cada um.
        Assert.DoesNotContain(ambiente.Keys, chave => chave.Contains("Segredo", StringComparison.OrdinalIgnoreCase)
            || chave.Contains("ChavePrivada", StringComparison.OrdinalIgnoreCase) || chave.Contains("Senha", StringComparison.OrdinalIgnoreCase)
            || chave.Contains("ConexaoDoBlob", StringComparison.OrdinalIgnoreCase) || chave.Contains("REPO_KEY", StringComparison.OrdinalIgnoreCase));
        Assert.Equal(string.Empty, raiz.GetProperty("front").GetProperty("ambiente").GetProperty("VITE_API_URL").GetString());

        var contas = raiz.GetProperty("contas").EnumerateArray()
            .Select(c => (c.GetProperty("login").GetString(), c.GetProperty("senha").GetString(), c.GetProperty("perfil").GetString(),
                c.GetProperty("papel").GetString(), c.GetProperty("rotaInicial").GetString()))
            .ToList();
        Assert.Equal(RegrasDoModoDeDemonstracao.Contas.Select(c => ((string?)c.Login, (string?)c.Senha, (string?)c.Perfil, (string?)c.Papel, (string?)c.RotaInicial)), contas);
    }

    private static async Task<(int Usuarios, int Empresas, int Projetos, int Telas, int Versoes, int Relatos, int Precos)> ContagemAsync(ApiDeTeste api)
    {
        using var escopo = api.Services.CreateScope();
        var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
        return (await db.Usuarios.CountAsync(), await db.Empresas.CountAsync(), await db.ProjetosCompartilhados.CountAsync(),
            await db.TelasDeDesign.CountAsync(), await db.VersoesDeDesign.CountAsync(), await db.Relatos.CountAsync(),
            await db.PrecosDosPlanos.CountAsync());
    }

    private static async Task<HttpClient> EntrarAsync(ApiDeTeste api, string login)
    {
        var conta = RegrasDoModoDeDemonstracao.Contas.Single(c => c.Login == login);
        var cliente = api.CreateClient();
        var resposta = await cliente.PostAsJsonAsync("/api/auth/login", new LoginRequest(conta.Login, conta.Senha));
        resposta.EnsureSuccessStatusCode();
        var sessao = (await resposta.Content.ReadFromJsonAsync<LoginResponse>())!;
        Assert.False(sessao.DeveTrocarSenha);
        cliente.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", sessao.Token);
        return cliente;
    }
}
