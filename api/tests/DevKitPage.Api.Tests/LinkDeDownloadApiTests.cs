using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Api.Tests;

/// <summary>
/// O teste de 14 dias só é baixado pelo link do e-mail (assinaturas-e-leads, item 4): o token que baixa, as recusas, abrir sem
/// consumir, o pedido de outro link e quem continua baixando logado.
/// </summary>
public sealed class LinkDeDownloadApiTests : IDisposable
{
    private const string Ana = "ana@teste.com";

    private readonly ApiDeTeste _api = new(planoDosUsuarios: PlanosV1.Basico);

    public void Dispose() => _api.Dispose();

    private static async Task CadastrarAsync(ApiDeTeste api, string email = Ana)
        => Assert.Equal(HttpStatusCode.Accepted, (await api.CreateClient().PostAsJsonAsync("/api/conta/cadastro", new CadastroV1("Ana", email, true))).StatusCode);

    private static Task<HttpResponseMessage> PedirAsync(ApiDeTeste api, string acao, string? token)
        => api.CreateClient().PostAsJsonAsync($"/api/versoes/link/{acao}", new TokenDoDownloadV1(token));

    private static async Task<(HttpStatusCode Status, string? Codigo)> RecusaAsync(HttpResponseMessage resposta)
        => (resposta.StatusCode, (await resposta.Content.ReadFromJsonAsync<JsonElement>()).TryGetProperty("codigo", out var c) ? c.GetString() : null);

    private static async Task<T> ComBancoAsync<T>(ApiDeTeste api, Func<DevKitPageDb, Task<T>> acao)
    {
        using var escopo = api.Services.CreateScope();
        return await acao(escopo.ServiceProvider.GetRequiredService<DevKitPageDb>());
    }

    private static Task<List<LinkDeDownload>> LinksAsync(ApiDeTeste api)
        => ComBancoAsync(api, db => db.LinksDeDownload.AsNoTracking().OrderBy(l => l.Id).ToListAsync());

    [Fact]
    public async Task O_token_do_email_baixa_o_zip_sem_login_e_registra_o_envio_a_abertura_e_o_download()
    {
        await CadastrarAsync(_api);
        var token = _api.Emails.TokenDoDownloadPara(Ana);
        var enviado = Assert.Single(await LinksAsync(_api));
        Assert.NotNull(enviado.EnviadoEmUtc);
        Assert.Equal((null, null, 0), (enviado.AbertoEmUtc, enviado.BaixadoEmUtc, enviado.Downloads));
        Assert.NotEqual(token, enviado.TokenHash);
        Assert.Equal(ChaveDeMaquina.Hash(token), enviado.TokenHash);

        var abriu = await PedirAsync(_api, "abrir", token);
        Assert.Equal(HttpStatusCode.OK, abriu.StatusCode);
        var pagina = (await abriu.Content.ReadFromJsonAsync<LinkDeDownloadV1>())!;
        Assert.Equal(5, pagina.DownloadsRestantes);
        Assert.InRange(pagina.ValeAte, DateTimeOffset.UtcNow.AddHours(23), DateTimeOffset.UtcNow.AddHours(24));

        var zip = await PedirAsync(_api, "download", token);

        Assert.Equal(HttpStatusCode.OK, zip.StatusCode);
        Assert.Equal(("application/zip", "devkit-136.zip"), (zip.Content.Headers.ContentType!.MediaType, zip.Content.Headers.ContentDisposition!.FileName));
        Assert.Equal(_api.GitHub.Zip, await zip.Content.ReadAsByteArrayAsync());
        var baixado = Assert.Single(await LinksAsync(_api));
        Assert.NotNull(baixado.AbertoEmUtc);
        Assert.NotNull(baixado.BaixadoEmUtc);
        Assert.Equal(1, baixado.Downloads);
    }

    /// <summary>Requisito NEGATIVO: o leitor de e-mail que segue o link (GET), e a página aberta várias vezes, não gastam o link.</summary>
    [Fact]
    public async Task Abrir_o_link_sem_agir_nao_consome_nem_conta_como_download()
    {
        await CadastrarAsync(_api);
        var token = _api.Emails.TokenDoDownloadPara(Ana);

        for (var i = 0; i < 8; i++)
            Assert.Equal(5, (await (await PedirAsync(_api, "abrir", token)).Content.ReadFromJsonAsync<LinkDeDownloadV1>())!.DownloadsRestantes);
        foreach (var acao in new[] { "abrir", "download" })
            Assert.NotEqual(HttpStatusCode.OK, (await _api.CreateClient().GetAsync($"/api/versoes/link/{acao}?token={Uri.EscapeDataString(token)}")).StatusCode);

        var link = Assert.Single(await LinksAsync(_api));
        Assert.Equal((0, null), (link.Downloads, link.BaixadoEmUtc));
        Assert.DoesNotContain(_api.GitHub.Pedidos, p => p.Endereco.AbsolutePath.EndsWith("/releases/assets/11", StringComparison.Ordinal));
    }

    [Fact]
    public async Task O_link_aceita_poucas_repeticoes_e_o_esgotado_orienta_a_pedir_outro()
    {
        using var api = new ApiDeTeste(configuracao: new Dictionary<string, string?> { ["Conta:DownloadsPorLink"] = "2" });
        await CadastrarAsync(api);
        var token = api.Emails.TokenDoDownloadPara(Ana);

        Assert.Equal(HttpStatusCode.OK, (await PedirAsync(api, "download", token)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await PedirAsync(api, "download", token)).StatusCode);
        var terceiro = await PedirAsync(api, "download", token);

        var recusa = await terceiro.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(HttpStatusCode.Gone, terceiro.StatusCode);
        Assert.Equal(CodigosDoDownloadV1.LinkEsgotado, recusa.GetProperty("codigo").GetString());
        Assert.Contains("Peça outro", recusa.GetProperty("detail").GetString());
        Assert.Equal((HttpStatusCode.Gone, CodigosDoDownloadV1.LinkEsgotado), await RecusaAsync(await PedirAsync(api, "abrir", token)));
    }

    [Fact]
    public async Task O_link_vencido_e_recusado()
    {
        await CadastrarAsync(_api);
        var token = _api.Emails.TokenDoDownloadPara(Ana);
        await ComBancoAsync(_api, db => db.LinksDeDownload.ExecuteUpdateAsync(s => s.SetProperty(l => l.ExpiraEmUtc, DateTime.UtcNow.AddSeconds(-1))));

        foreach (var acao in new[] { "abrir", "download" })
            Assert.Equal((HttpStatusCode.Gone, CodigosDoDownloadV1.LinkVencido), await RecusaAsync(await PedirAsync(_api, acao, token)));
    }

    /// <summary>
    /// Requisito NEGATIVO: o adulterado, o de outro tipo (o da senha, o JWT do login), o vazio e o de uma conta bloqueada recebem a
    /// MESMA resposta — nada diz se a conta existe. E o token do download não define a senha de ninguém.
    /// </summary>
    [Fact]
    public async Task O_token_adulterado_de_outro_tipo_ou_de_conta_bloqueada_recebe_a_mesma_recusa()
    {
        await CadastrarAsync(_api);
        var token = _api.Emails.TokenDoDownloadPara(Ana);
        var daSenha = _api.Emails.TokenPara(Ana);
        await CadastrarAsync(_api, "bia@teste.com");
        var deBloqueada = _api.Emails.TokenDoDownloadPara("bia@teste.com");
        await ComBancoAsync(_api, db => db.Usuarios.Where(u => u.Email == "bia@teste.com").ExecuteUpdateAsync(s => s.SetProperty(u => u.BloqueadoPeloAdmin, true)));
        var jwt = (await _api.AdminAsync()).DefaultRequestHeaders.Authorization!.Parameter;

        foreach (var acao in new[] { "abrir", "download" })
        {
            var recusas = new List<(HttpStatusCode, string?, string?)>();
            foreach (var errado in new[] { token[..^1] + (token[^1] == 'A' ? 'B' : 'A'), token + "x", daSenha, jwt, deBloqueada, "", null })
            {
                var resposta = await PedirAsync(_api, acao, errado);
                var corpo = await resposta.Content.ReadFromJsonAsync<JsonElement>();
                recusas.Add((resposta.StatusCode, corpo.GetProperty("codigo").GetString(), corpo.GetProperty("detail").GetString()));
            }

            var unica = Assert.Single(recusas.Distinct());
            Assert.Equal((HttpStatusCode.NotFound, CodigosDoDownloadV1.LinkInvalido), (unica.Item1, unica.Item2));
        }

        var senha = await _api.CreateClient().PostAsJsonAsync("/api/conta/definir-senha", new DefinirSenhaV1(token, ApiDeTeste.NovaSenha));
        Assert.Equal(HttpStatusCode.BadRequest, senha.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await PedirAsync(_api, "download", token)).StatusCode); // e o certo continua valendo
    }

    [Fact]
    public async Task O_cadastro_repetido_manda_links_novos_e_invalida_os_anteriores()
    {
        await CadastrarAsync(_api);
        var (senhaAntiga, downloadAntigo) = (_api.Emails.TokenPara(Ana), _api.Emails.TokenDoDownloadPara(Ana));
        await CadastrarAsync(_api, "outra@teste.com");
        await CadastrarAsync(_api);
        var (senhaNova, downloadNovo) = (_api.Emails.TokenPara(Ana), _api.Emails.TokenDoDownloadPara(Ana));

        Assert.Equal((HttpStatusCode.Gone, CodigosDoDownloadV1.LinkVencido), await RecusaAsync(await PedirAsync(_api, "download", downloadAntigo)));
        var anonimo = _api.CreateClient();
        Assert.Equal(HttpStatusCode.BadRequest, (await anonimo.PostAsJsonAsync("/api/conta/definir-senha", new DefinirSenhaV1(senhaAntiga, ApiDeTeste.NovaSenha))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await PedirAsync(_api, "download", downloadNovo)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await anonimo.PostAsJsonAsync("/api/conta/definir-senha", new DefinirSenhaV1(senhaNova, ApiDeTeste.NovaSenha))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await PedirAsync(_api, "download", _api.Emails.TokenDoDownloadPara("outra@teste.com"))).StatusCode); // o de outra conta não é tocado
    }

    /// <summary>Com o GitHub fora do ar o link não perde download; o interrompido gasta um, não conta como baixado e recomeça.</summary>
    [Fact]
    public async Task O_pacote_indisponivel_nao_gasta_o_link_e_o_download_interrompido_recomeca()
    {
        var pacotes = new PacotesQueFalham();
        using var api = new ApiDeTeste(configurarServicos: s => s.AddSingleton<IReleasesDoDevKit>(pacotes));
        await CadastrarAsync(api);
        var token = api.Emails.TokenDoDownloadPara(Ana);

        pacotes.Modo = PacotesQueFalham.Falha.Indisponivel;
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await PedirAsync(api, "download", token)).StatusCode);
        Assert.Equal(0, Assert.Single(await LinksAsync(api)).Downloads);

        pacotes.Modo = PacotesQueFalham.Falha.NoMeio;
        await Assert.ThrowsAnyAsync<Exception>(async () => await (await PedirAsync(api, "download", token)).Content.ReadAsByteArrayAsync());
        var interrompido = Assert.Single(await LinksAsync(api));
        Assert.Equal((1, null), (interrompido.Downloads, interrompido.BaixadoEmUtc));

        pacotes.Modo = PacotesQueFalham.Falha.Nenhuma;
        Assert.Equal(PacotesQueFalham.Zip, await (await PedirAsync(api, "download", token)).Content.ReadAsByteArrayAsync());
        var completo = Assert.Single(await LinksAsync(api));
        Assert.Equal(2, completo.Downloads);
        Assert.NotNull(completo.BaixadoEmUtc);
    }

    [Fact]
    public async Task O_download_pelo_link_divide_o_limite_por_ip_dos_downloads()
    {
        using var api = new ApiDeTeste(downloadsPorHora: 2);
        await CadastrarAsync(api);
        var token = api.Emails.TokenDoDownloadPara(Ana);

        var respostas = new List<HttpStatusCode>();
        for (var i = 0; i < 3; i++)
            respostas.Add((await PedirAsync(api, "download", token)).StatusCode);

        Assert.Equal([HttpStatusCode.OK, HttpStatusCode.OK, HttpStatusCode.TooManyRequests], respostas);
    }

    [Fact]
    public async Task A_conta_de_teste_logada_recebe_o_codigo_proprio_e_pede_o_link_para_o_proprio_email()
    {
        var ana = await _api.ContaDeTesteAsync(Ana);
        var anterior = _api.Emails.TokenDoDownloadPara(Ana);

        var direto = await ana.GetAsync("/api/versoes/ultima/download");
        Assert.Equal((HttpStatusCode.Forbidden, CodigosDoDownloadV1.TestePeloEmail), await RecusaAsync(direto));
        Assert.DoesNotContain(_api.GitHub.Pedidos, p => p.Endereco.AbsolutePath.EndsWith("/releases/assets/11", StringComparison.Ordinal));

        var pedido = await ana.PostAsync("/api/versoes/link", null);
        Assert.Equal(HttpStatusCode.Accepted, pedido.StatusCode);
        Assert.Equal(new EnvioDoLinkV1($"Enviamos o link de download para {Ana}. Ele vale 24 horas.", true), await pedido.Content.ReadFromJsonAsync<EnvioDoLinkV1>());

        var novo = _api.Emails.TokenDoDownloadPara(Ana);
        Assert.NotEqual(anterior, novo);
        Assert.DoesNotContain(novo, await pedido.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.OK, (await PedirAsync(_api, "download", novo)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.CreateClient().PostAsync("/api/versoes/link", null)).StatusCode);
    }

    /// <summary>A resposta não diz que enviou quando o e-mail não saiu, e a conta sem e-mail sabe o que fazer.</summary>
    [Fact]
    public async Task O_pedido_do_link_diz_a_verdade_quando_o_email_nao_sai()
    {
        using var smtp = new ServidorSmtpDeMentira();
        using var api = new ApiDeTeste(planoDosUsuarios: PlanosV1.Basico, configuracao: smtp.Configuracao(),
            configurarServicos: s => s.AddSingleton<IEnvioDeEmail, EnvioDeEmail>());
        await CadastrarAsync(api);
        var ana = await api.EntrarAsync(Ana, Assert.Single(smtp.Cartas).Token);

        smtp.Modo = ModoDoSmtp.Indisponivel;
        var depois = (await (await ana.PostAsync("/api/versoes/link", null)).Content.ReadFromJsonAsync<EnvioDoLinkV1>())!;
        smtp.Modo = ModoDoSmtp.RecusaDestinatario;
        var nunca = (await (await ana.PostAsync("/api/versoes/link", null)).Content.ReadFromJsonAsync<EnvioDoLinkV1>())!;

        Assert.False(depois.Enviado);
        Assert.Contains("tentar de novo", depois.Mensagem);
        Assert.False(nunca.Enviado);
        Assert.Contains("Não foi possível", nunca.Mensagem);
        // O link que já tinha chegado continua valendo: nenhum mais novo saiu.
        Assert.Equal(HttpStatusCode.OK, (await PedirAsync(api, "download", Assert.Single(smtp.Cartas).TokenDoDownload)).StatusCode);

        var (semEmail, _) = await api.UsuarioAsync(await api.AdminAsync(), "caio.dev", Papeis.Dev);
        Assert.Equal(HttpStatusCode.Forbidden, (await semEmail.GetAsync("/api/versoes/ultima/download")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await semEmail.PostAsync("/api/versoes/link", null)).StatusCode);
    }

    [Fact]
    public async Task Pedir_outro_pelo_link_vencido_manda_ao_dono_e_responde_igual_para_qualquer_token()
    {
        await CadastrarAsync(_api);
        var vencido = _api.Emails.TokenDoDownloadPara(Ana);
        await CadastrarAsync(_api, "bia@teste.com");
        var deBloqueada = _api.Emails.TokenDoDownloadPara("bia@teste.com");
        await ComBancoAsync(_api, db => db.Usuarios.Where(u => u.Email == "bia@teste.com").ExecuteUpdateAsync(s => s.SetProperty(u => u.BloqueadoPeloAdmin, true)));
        await ComBancoAsync(_api, db => db.LinksDeDownload.ExecuteUpdateAsync(s => s.SetProperty(l => l.ExpiraEmUtc, DateTime.UtcNow.AddSeconds(-1))));
        var antes = _api.Emails.Mensagens.Count;

        var doDono = await PedirAsync(_api, "reenviar", vencido);
        var respostas = new List<(HttpStatusCode, string)> { (doDono.StatusCode, await doDono.Content.ReadAsStringAsync()) };
        foreach (var errado in new[] { "nao-existe", deBloqueada, null })
        {
            var resposta = await PedirAsync(_api, "reenviar", errado);
            respostas.Add((resposta.StatusCode, await resposta.Content.ReadAsStringAsync()));
        }

        Assert.Equal(HttpStatusCode.Accepted, Assert.Single(respostas.Distinct()).Item1);
        Assert.DoesNotContain(Ana, respostas[0].Item2);
        Assert.Equal(antes + 1, _api.Emails.Mensagens.Count);
        Assert.Equal(HttpStatusCode.OK, (await PedirAsync(_api, "download", _api.Emails.TokenDoDownloadPara(Ana))).StatusCode);
    }

    /// <summary>Assinante (a compra individual), dev e gestor de empresa, Pro dado pelo admin e o próprio admin baixam logados, como antes.</summary>
    [Fact]
    public async Task Assinante_usuario_de_empresa_e_admin_continuam_baixando_logados()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (dev, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "dev@a.com");
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestor.a");
        await ComprarAsync("rui@solo.com");
        var assinante = await _api.EntrarAsync("rui@solo.com", _api.Emails.TokenPara("rui@solo.com"));
        var pro = await _api.ContaDeTesteAsync("pro@solo.com");
        await _api.DefinirPlanoAsync("pro@solo.com", PlanosV1.Pro); // a troca do plano vale na hora, com o mesmo token do login

        await BaixamLogadosAsync(("dev", dev), ("gestor", gestor), ("assinante", assinante), ("pro", pro), ("admin", admin));
    }

    /// <summary>
    /// O admin que define a validade grava o tipo da licença, e o "trial" fica na conta: ele não tira o download logado do usuário de
    /// empresa nem do assinante. Quem só teve o teste prorrogado continua baixando pelo link.
    /// </summary>
    [Fact]
    public async Task O_tipo_trial_gravado_pelo_admin_nao_tira_o_download_do_usuario_de_empresa_nem_do_assinante()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (dev, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "dev@a.com");
        await ComprarAsync("rui@solo.com");
        var assinante = await _api.EntrarAsync("rui@solo.com", _api.Emails.TokenPara("rui@solo.com"));
        var teste = await _api.ContaDeTesteAsync(Ana);
        foreach (var email in new[] { "dev@a.com", "rui@solo.com", Ana })
        {
            var id = await ComBancoAsync(_api, db => db.Usuarios.Where(u => u.Email == email).Select(u => u.Id).SingleAsync());
            (await admin.PutAsJsonAsync($"/api/usuarios/{id}/licenca",
                new DefinicaoDeLicencaV1(ModosDaValidade.Somar, Dias: 10, Tipo: TiposDaLicencaDoUsuario.Trial, Motivo: "prorrogação"))).EnsureSuccessStatusCode();
        }

        await BaixamLogadosAsync(("dev", dev), ("assinante", assinante));
        Assert.Equal((HttpStatusCode.Forbidden, CodigosDoDownloadV1.TestePeloEmail), await RecusaAsync(await teste.GetAsync("/api/versoes/ultima/download")));
    }

    /// <summary>O aviso do gateway: a compra individual aprovada.</summary>
    private async Task ComprarAsync(string email)
    {
        var corpo = JsonSerializer.Serialize(new AvisoDoGatewayV1("evt_1", TiposDeAviso.PagamentoAprovado, new DadosDoAvisoV1(email, "Rui", "sub_1", PlanosV1.Basico)),
            new JsonSerializerOptions(JsonSerializerDefaults.Web));
        using var aviso = new HttpRequestMessage(HttpMethod.Post, "/api/pagamentos/webhook") { Content = new StringContent(corpo, Encoding.UTF8, "application/json") };
        aviso.Headers.Add(RegrasDoGateway.Cabecalho, RegrasDoGateway.Assinar(ApiDeTeste.SegredoDoWebhook, corpo, DateTimeOffset.UtcNow));
        (await _api.CreateClient().SendAsync(aviso)).EnsureSuccessStatusCode();
    }

    private async Task BaixamLogadosAsync(params (string Quem, HttpClient Cliente)[] contas)
    {
        foreach (var (quem, cliente) in contas)
        {
            var zip = await cliente.GetAsync("/api/versoes/ultima/download");
            Assert.True(zip.StatusCode == HttpStatusCode.OK, $"{quem}: {zip.StatusCode}");
            Assert.Equal(_api.GitHub.Zip, await zip.Content.ReadAsByteArrayAsync());
        }
    }

    /// <summary>As releases com um pacote que não abre, ou que quebra no meio da transmissão.</summary>
    private sealed class PacotesQueFalham : IReleasesDoDevKit
    {
        public enum Falha { Nenhuma, Indisponivel, NoMeio }

        public static readonly byte[] Zip = [1, 2, 3, 4, 5, 6];

        public Falha Modo { get; set; }

        public Task<IReadOnlyList<ReleaseDoDevKit>?> EstaveisAsync(CancellationToken ct)
            => Task.FromResult<IReadOnlyList<ReleaseDoDevKit>?>([new ReleaseDoDevKit(136, "v136", "dev.kit 136", DateTimeOffset.UtcNow, [], 11, "devkit-136.zip", Zip.Length, null)]);

        public Task<PacoteAberto?> AbrirPacoteAsync(ReleaseDoDevKit release, CancellationToken ct)
            => Task.FromResult(Modo == Falha.Indisponivel ? null : new PacoteAberto(Modo == Falha.NoMeio ? new Quebrado() : new MemoryStream(Zip), Zip.Length, new MemoryStream()));

        public Task<IReadOnlyList<VersaoPublicada>?> PublicadasAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<VersaoPublicada>?>(null);

        public Task<IReadOnlyList<ReleaseDoCatalogo>?> CatalogosAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<ReleaseDoCatalogo>?>(null);

        public Task<ManifestoDoCatalogoV1?> ManifestoAsync(ReleaseDoCatalogo release, CancellationToken ct) => Task.FromResult<ManifestoDoCatalogoV1?>(null);

        public Task<PacoteAberto?> AbrirPacoteAsync(ReleaseDoCatalogo release, CancellationToken ct) => Task.FromResult<PacoteAberto?>(null);

        private sealed class Quebrado() : MemoryStream(Zip)
        {
            public override async Task CopyToAsync(Stream destination, int bufferSize, CancellationToken cancellationToken)
            {
                await destination.WriteAsync(Zip.AsMemory(0, 2), cancellationToken);
                throw new IOException("a conexão com o GitHub caiu");
            }
        }
    }
}
