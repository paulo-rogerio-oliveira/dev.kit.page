using System.Net;
using System.Net.Http.Json;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Api.Tests;

/// <summary>
/// As versões do dev.kit pelas GitHub Releases (US #405, #406), de ponta a ponta no processo com o GitHub
/// de mentira: a última estável anônima, o download em streaming — COM LOGIN desde o new-direction (item 8), que
/// reverteu o download anônimo da US #425, e limitado por IP —, o token que vai ao api.github.com e NUNCA ao cliente nem ao
/// armazenamento, o 503 genérico e o 404.
/// </summary>
public sealed class VersoesApiTests : IDisposable
{
    private readonly ApiDeTeste _api = new();

    public void Dispose() => _api.Dispose();

    [Fact]
    public async Task Ultima_e_anonima_e_traz_a_versao_estavel_com_destaques_tamanho_e_sha()
    {
        var resposta = await _api.CreateClient().GetAsync("/api/versoes/ultima");
        var texto = await resposta.Content.ReadAsStringAsync();
        var versao = (await resposta.Content.ReadFromJsonAsync<VersaoV1>())!;

        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        Assert.Equal((136, "v136", "dev.kit 136"), (versao.Versao, versao.Tag, versao.Nome)); // a v137 é prerelease; o rascunho e a "nightly" ficam de fora
        Assert.Equal(new DateTimeOffset(2026, 10, 9, 18, 0, 0, TimeSpan.Zero), versao.PublicadaEm);
        Assert.Equal(new[] { "\"Precisa de você\" no Board", "Aviso de nova versão no app" }, versao.Destaques);
        Assert.Equal((200_000L, GitHubDeMentira.Sha256), (versao.TamanhoBytes, versao.Sha256));
        Assert.Equal(("/api/versoes/136/download", false), (versao.UrlDownload, versao.LoginObrigatorio));
        // A tag inteira: a versão completa é o próprio inteiro; as novidades são o corpo da release.
        Assert.Equal("136", versao.VersaoCompleta);
        Assert.Equal("## Novidades\n- **\"Precisa de você\"** no Board\n- Aviso de nova versão no app\n\nObrigado!", versao.Novidades); // o link fica só o texto
        // O token foi ao GitHub, e nada dele (nem o endereço do GitHub) volta ao cliente.
        Assert.All(_api.GitHub.Pedidos.Where(p => p.Endereco.Host == "api.github.com"),
            p => Assert.Equal($"Bearer {ApiDeTeste.TokenDoGitHub}", p.Authorization));
        Assert.DoesNotContain(ApiDeTeste.TokenDoGitHub, texto);
        Assert.DoesNotContain("github", texto, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(resposta.Headers.Concat(resposta.Content.Headers), h => h.Value.Any(v => v.Contains(ApiDeTeste.TokenDoGitHub, StringComparison.Ordinal)));
    }

    [Fact]
    public async Task Ultima_fica_em_cache_e_nao_consulta_o_github_a_cada_visita()
    {
        var cliente = _api.CreateClient();

        for (var i = 0; i < 3; i++)
            (await cliente.GetAsync("/api/versoes/ultima")).EnsureSuccessStatusCode();

        Assert.Single(_api.GitHub.Pedidos, p => p.Endereco.AbsolutePath.EndsWith("/releases", StringComparison.Ordinal));
    }

    /// <summary>O dev logado (papel dev, sem empresa nem painel): é quem baixa o dev.kit desde o new-direction (item 8).</summary>
    private async Task<HttpClient> DevAsync(ApiDeTeste api)
        => (await api.UsuarioAsync(await api.AdminAsync(), "ana.dev", Papeis.Dev)).Cliente;

    /// <summary>
    /// new-direction, item 8 (reverte a US #425): o download EXIGE o login — o anônimo recebe 401 nas duas rotas, sem a API
    /// pedir o asset ao GitHub; a última versão (o número, o tamanho, o sha) continua anônima para os clientes antigos.
    /// </summary>
    [Fact]
    public async Task Download_anonimo_recebe_401_e_nao_chega_ao_github()
    {
        var anonimo = _api.CreateClient();

        var porNumero = await anonimo.GetAsync("/api/versoes/136/download");
        var alias = await anonimo.GetAsync("/api/versoes/ultima/download");
        var ultima = await anonimo.GetAsync("/api/versoes/ultima");

        Assert.Equal((HttpStatusCode.Unauthorized, HttpStatusCode.Unauthorized), (porNumero.StatusCode, alias.StatusCode));
        Assert.Equal(HttpStatusCode.OK, ultima.StatusCode);
        // O /ultima lê o .sha256 publicado ao lado (o asset 12); o ZIP (o asset 11 e o .zip no armazenamento) nunca é pedido.
        Assert.DoesNotContain(_api.GitHub.Pedidos, p => p.Endereco.AbsolutePath.EndsWith("/releases/assets/11", StringComparison.Ordinal));
        Assert.DoesNotContain(_api.GitHub.Pedidos, p => p.Endereco.AbsolutePath.EndsWith(".zip", StringComparison.Ordinal));
        Assert.Empty(await porNumero.Content.ReadAsByteArrayAsync());
    }

    /// <summary>O token inválido (assinatura de outro segredo, ou lixo) também é 401: só o login de verdade baixa.</summary>
    [Fact]
    public async Task Download_com_token_invalido_recebe_401()
    {
        var falso = _api.CreateClient();
        falso.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", "nao-e-um-jwt");

        Assert.Equal(HttpStatusCode.Unauthorized, (await falso.GetAsync("/api/versoes/ultima/download")).StatusCode);
    }

    /// <summary>
    /// O CONTRATO do dev.kit instalado (assinaturas-e-leads, item 4): o <c>PacoteDaVersao</c> do git.kit lê o número em
    /// <c>GET /api/versoes/ultima</c>, pede <c>api/versoes/{n}/download</c> com o Bearer do login e grava o corpo do 200. A conta de
    /// TESTE atualiza por ele, embora o site a mande baixar pelo link do e-mail.
    /// </summary>
    [Fact]
    public async Task A_atualizacao_do_devkit_instalado_por_uma_conta_de_teste_continua_baixando_por_numero()
    {
        var teste = await _api.ContaDeTesteAsync("ana@teste.com");
        var versao = (await _api.CreateClient().GetFromJsonAsync<VersaoV1>("/api/versoes/ultima"))!;
        Assert.Equal($"/api/versoes/{versao.Versao}/download", versao.UrlDownload);

        var pacote = await teste.GetAsync($"api/versoes/{versao.Versao}/download", HttpCompletionOption.ResponseHeadersRead);

        Assert.Equal(HttpStatusCode.OK, pacote.StatusCode);
        Assert.Equal(_api.GitHub.Zip.Length, pacote.Content.Headers.ContentLength); // o progresso da tela sai daqui
        Assert.Equal(_api.GitHub.Zip, await pacote.Content.ReadAsByteArrayAsync());
        Assert.Equal(HttpStatusCode.NotFound, (await teste.GetAsync("api/versoes/999/download")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await teste.GetAsync("/api/versoes/ultima/download")).StatusCode);
    }

    [Fact]
    public async Task Download_logado_recebe_200_com_o_zip()
    {
        var dev = await DevAsync(_api);

        var resposta = await dev.GetAsync("/api/versoes/136/download");

        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        Assert.Equal(_api.GitHub.Zip, await resposta.Content.ReadAsByteArrayAsync());
    }

    /// <summary>
    /// O ALIAS PERMANENTE (US #467 · task #471): o endereço que continua valendo na próxima versão — com login desde o
    /// new-direction (item 8), e sempre o zip da ÚLTIMA estável, com o nome dela.
    /// </summary>
    [Fact]
    public async Task Ultima_download_e_o_alias_logado_do_zip_da_ultima_estavel()
    {
        var resposta = await (await DevAsync(_api)).GetAsync("/api/versoes/ultima/download");

        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        Assert.Equal("application/zip", resposta.Content.Headers.ContentType!.MediaType);
        Assert.Equal("devkit-136.zip", resposta.Content.Headers.ContentDisposition!.FileName); // a v137 é prerelease
        Assert.Equal(_api.GitHub.Zip, await resposta.Content.ReadAsByteArrayAsync());
        Assert.DoesNotContain(resposta.Headers.Concat(resposta.Content.Headers), h => h.Value.Any(v => v.Contains("github", StringComparison.OrdinalIgnoreCase)));
    }

    [Fact]
    public async Task Ultima_download_sem_versao_estavel_e_503()
    {
        _api.GitHub.Releases = """[ { "tag_name": "v137", "draft": false, "prerelease": true, "published_at": "2026-10-10T12:00:00Z", "assets": [ { "id": 21, "name": "devkit-137.zip", "size": 1 } ] } ]""";
        using var semChave = new ApiDeTeste(repoKey: null);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await (await DevAsync(_api)).GetAsync("/api/versoes/ultima/download")).StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await (await DevAsync(semChave)).GetAsync("/api/versoes/ultima/download")).StatusCode);
        Assert.Empty(semChave.GitHub.Pedidos);
    }

    /// <summary>O alias conta na MESMA cota por IP do download por número: é o mesmo download, por outro endereço.</summary>
    [Fact]
    public async Task Ultima_download_divide_o_limite_por_ip_com_o_download_por_numero()
    {
        using var limitada = new ApiDeTeste(downloadsPorHora: 2);
        var cliente = await DevAsync(limitada);

        var respostas = new[]
        {
            (await cliente.GetAsync("/api/versoes/ultima/download")).StatusCode,
            (await cliente.GetAsync("/api/versoes/136/download")).StatusCode,
            (await cliente.GetAsync("/api/versoes/ultima/download")).StatusCode,
        };

        Assert.Equal(new[] { HttpStatusCode.OK, HttpStatusCode.OK, HttpStatusCode.TooManyRequests }, respostas);
    }

    [Fact]
    public async Task Download_logado_continua_com_limite_por_ip()
    {
        using var limitada = new ApiDeTeste(downloadsPorHora: 2);
        var cliente = await DevAsync(limitada);

        var respostas = new List<HttpStatusCode>();
        for (var i = 0; i < 3; i++)
            respostas.Add((await cliente.GetAsync("/api/versoes/135/download")).StatusCode);

        Assert.Equal(new[] { HttpStatusCode.OK, HttpStatusCode.OK, HttpStatusCode.TooManyRequests }, respostas);
        // O catálogo (anônimo) divide a mesma cota por IP.
        Assert.Equal(HttpStatusCode.TooManyRequests, (await cliente.GetAsync("/api/catalogo/base/download")).StatusCode);
    }

    [Fact]
    public async Task Download_transmite_o_zip_e_o_token_nao_vai_ao_armazenamento_nem_volta_ao_cliente()
    {
        var admin = await _api.AdminAsync();

        var resposta = await admin.GetAsync("/api/versoes/136/download", HttpCompletionOption.ResponseHeadersRead);
        var bytes = await resposta.Content.ReadAsByteArrayAsync();

        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        Assert.Equal("application/zip", resposta.Content.Headers.ContentType!.MediaType);
        Assert.Equal("devkit-136.zip", resposta.Content.Headers.ContentDisposition!.FileName);
        Assert.Equal(_api.GitHub.Zip.Length, resposta.Content.Headers.ContentLength);
        Assert.Equal(_api.GitHub.Zip, bytes);

        var asset = Assert.Single(_api.GitHub.Pedidos, p => p.Endereco.AbsolutePath.EndsWith("/releases/assets/11", StringComparison.Ordinal));
        Assert.Equal($"Bearer {ApiDeTeste.TokenDoGitHub}", asset.Authorization);
        Assert.Contains("application/octet-stream", asset.Aceita);
        var armazenamento = Assert.Single(_api.GitHub.Pedidos, p => p.Endereco.Host == "objects.githubusercontent.com" && p.Endereco.AbsolutePath.EndsWith(".zip", StringComparison.Ordinal));
        Assert.Null(armazenamento.Authorization); // o 302 foi seguido SEM o token
        Assert.DoesNotContain(resposta.Headers.Concat(resposta.Content.Headers), h => h.Value.Any(v => v.Contains("github", StringComparison.OrdinalIgnoreCase)));
    }

    [Fact]
    public async Task Download_de_versao_antiga_estavel_funciona_e_inexistente_ou_prerelease_e_404()
    {
        var admin = await _api.AdminAsync();

        var antiga = await admin.GetAsync("/api/versoes/135/download");
        var inexistente = await admin.GetAsync("/api/versoes/999/download");
        var prerelease = await admin.GetAsync("/api/versoes/137/download");

        Assert.Equal(HttpStatusCode.OK, antiga.StatusCode);
        Assert.Equal(new byte[] { 1, 2, 3, 4 }, await antiga.Content.ReadAsByteArrayAsync());
        Assert.Equal(HttpStatusCode.NotFound, inexistente.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, prerelease.StatusCode);
    }

    // ----- projeto versoes-e-novidades (item 2): maior.menor a partir da 9, compatível com os clientes 8 -----

    /// <summary>
    /// As releases da linha 9: a v9 (o zip de 4 bytes), a v9.1 (o zip grande, com o .sha256) — e o que fica de fora: a
    /// v8.1 (maior.menor antes da 9), a v9.01 (menor com zero à esquerda) e a v9.1.0 (três partes a partir da 9), todas
    /// estáveis e publicadas DEPOIS, para provar que não viram a "última".
    /// </summary>
    private const string ReleasesDaLinha9 = """
        [
          { "tag_name": "v8.1", "name": "8.1 não existe", "draft": false, "prerelease": false, "published_at": "2026-12-20T12:00:00Z",
            "body": "", "assets": [ { "id": 13, "name": "devkit-8.1.zip", "size": 4, "digest": null } ] },
          { "tag_name": "v9.01", "name": "ilegível", "draft": false, "prerelease": false, "published_at": "2026-12-20T12:00:00Z",
            "body": "", "assets": [ { "id": 13, "name": "devkit-9.01.zip", "size": 4, "digest": null } ] },
          { "tag_name": "v9.1.0", "name": "ambígua", "draft": false, "prerelease": false, "published_at": "2026-12-20T12:00:00Z",
            "body": "", "assets": [ { "id": 13, "name": "devkit-9.1.0.zip", "size": 4, "digest": null } ] },
          { "tag_name": "v9.1", "name": "dev.kit 9.1", "draft": false, "prerelease": false, "published_at": "2026-12-16T18:00:00Z",
            "body": "# dev.kit 9.1\r\n- Versões maior.menor\r\n- Novidades no repositório\r\n",
            "assets": [ { "id": 11, "name": "devkit-9.1.zip", "size": 200000, "digest": null }, { "id": 12, "name": "devkit-9.1.zip.sha256", "size": 80, "digest": null } ] },
          { "tag_name": "v9", "name": "dev.kit 9", "draft": false, "prerelease": false, "published_at": "2026-12-01T18:00:00Z",
            "body": "- A 9", "assets": [ { "id": 13, "name": "devkit-9.zip", "size": 4, "digest": "sha256:{{SHA}}" } ] }
        ]
        """;

    private void UsarLinha9() => _api.GitHub.Releases = ReleasesDaLinha9.Replace("{{SHA}}", new string('a', 64), StringComparison.Ordinal);

    [Fact]
    public async Task Ultima_com_maior_menor_mantem_o_inteiro_e_serve_a_versao_completa_e_as_novidades()
    {
        UsarLinha9();

        var versao = (await _api.CreateClient().GetFromJsonAsync<VersaoV1>("/api/versoes/ultima"))!;

        Assert.Equal((9, "9.1", "v9.1"), (versao.Versao, versao.VersaoCompleta, versao.Tag)); // a 8.1, a 9.01 e a 9.1.0 ficam de fora
        Assert.Equal("/api/versoes/9.1/download", versao.UrlDownload);
        Assert.Equal(new[] { "Versões maior.menor", "Novidades no repositório" }, versao.Destaques);
        Assert.Equal("# dev.kit 9.1\n- Versões maior.menor\n- Novidades no repositório", versao.Novidades);
    }

    /// <summary>
    /// O CONTRATO ANTIGO intacto: o JSON que um cliente 8 lê continua com <c>versao</c> NÚMERO inteiro (9, nunca "9.1"
    /// nem 9.1) e o <c>urlDownload</c> que ele segue entrega o pacote da 9.1 — e os campos novos só se acrescentam.
    /// </summary>
    [Fact]
    public async Task Cliente_8_le_versao_inteira_e_baixa_o_pacote_da_9_1_pela_url_que_recebe()
    {
        UsarLinha9();
        var cliente = _api.CreateClient();

        using var json = System.Text.Json.JsonDocument.Parse(await cliente.GetStringAsync("/api/versoes/ultima"));
        var raiz = json.RootElement;
        Assert.Equal(System.Text.Json.JsonValueKind.Number, raiz.GetProperty("versao").ValueKind);
        Assert.True(raiz.GetProperty("versao").TryGetInt32(out var inteiro));
        Assert.Equal(9, inteiro);
        foreach (var campo in new[] { "tag", "nome", "publicadaEm", "destaques", "tamanhoBytes", "sha256", "urlDownload", "loginObrigatorio" })
            Assert.True(raiz.TryGetProperty(campo, out _), $"o campo {campo} do contrato antigo sumiu");
        Assert.Equal("9.1", raiz.GetProperty("versaoCompleta").GetString());

        // O zip exige o login desde o new-direction (item 8); a última versão (acima) continua anônima.
        var download = await (await DevAsync(_api)).GetAsync(raiz.GetProperty("urlDownload").GetString());
        Assert.Equal(HttpStatusCode.OK, download.StatusCode);
        Assert.Equal("devkit-9.1.zip", download.Content.Headers.ContentDisposition!.FileName);
        Assert.Equal(_api.GitHub.Zip, await download.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task Download_pela_versao_completa_e_exato_e_pelo_inteiro_e_a_mais_nova_da_linha()
    {
        UsarLinha9();
        var cliente = await DevAsync(_api);

        var completa =await cliente.GetAsync("/api/versoes/9.1/download");
        var inteira = await cliente.GetAsync("/api/versoes/9/download");   // a rota inteira de sempre: a mais nova da 9
        var exataDa9 = await cliente.GetAsync("/api/versoes/9.0/download"); // a 9 exata

        Assert.Equal(HttpStatusCode.OK, completa.StatusCode);
        Assert.Equal(_api.GitHub.Zip, await completa.Content.ReadAsByteArrayAsync());
        Assert.Equal(HttpStatusCode.OK, inteira.StatusCode);
        Assert.Equal("devkit-9.1.zip", inteira.Content.Headers.ContentDisposition!.FileName);
        Assert.Equal(_api.GitHub.Zip, await inteira.Content.ReadAsByteArrayAsync());
        Assert.Equal(HttpStatusCode.OK, exataDa9.StatusCode);
        Assert.Equal("devkit-9.zip", exataDa9.Content.Headers.ContentDisposition!.FileName);
        Assert.Equal(new byte[] { 1, 2, 3, 4 }, await exataDa9.Content.ReadAsByteArrayAsync());
    }

    [Theory]
    [InlineData("8.1")]    // maior.menor antes da 9: não é versão
    [InlineData("9.2")]    // não publicada
    [InlineData("9.01")]   // menor com zero à esquerda
    [InlineData("9.1.0")]  // três partes: não casa com a rota
    [InlineData("v9.1")]   // a rota não leva o v
    [InlineData("abc")]
    [InlineData("10")]
    public async Task Download_de_versao_inexistente_ou_invalida_e_404(string pedida)
    {
        UsarLinha9();

        // Logado (o anônimo é 401 antes de a versão ser lida): o 404 é da versão, não do login.
        var resposta = await (await DevAsync(_api)).GetAsync($"/api/versoes/{pedida}/download");

        Assert.Equal(HttpStatusCode.NotFound, resposta.StatusCode);
    }

    [Fact]
    public async Task Sem_REPO_KEY_e_503_sem_chamar_o_github()
    {
        using var semChave = new ApiDeTeste(repoKey: null);
        var admin = await semChave.AdminAsync();

        var ultima = await semChave.CreateClient().GetAsync("/api/versoes/ultima");
        var download = await admin.GetAsync("/api/versoes/136/download");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, ultima.StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, download.StatusCode);
        Assert.Contains("indisponível", await ultima.Content.ReadAsStringAsync());
        Assert.Empty(semChave.GitHub.Pedidos);
    }

    [Fact]
    public async Task GitHub_fora_do_ar_e_503_generico_sem_o_corpo_do_github_e_sem_cache_da_falha()
    {
        _api.GitHub.ForaDoAr = true;
        var cliente = _api.CreateClient();

        var fora = await cliente.GetAsync("/api/versoes/ultima");
        var texto = await fora.Content.ReadAsStringAsync();
        _api.GitHub.ForaDoAr = false;
        var deVolta = await cliente.GetAsync("/api/versoes/ultima");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, fora.StatusCode);
        Assert.DoesNotContain("segredo-interno-do-github", texto);
        Assert.DoesNotContain(ApiDeTeste.TokenDoGitHub, texto);
        Assert.Equal(HttpStatusCode.OK, deVolta.StatusCode); // a falha não ficou em cache
    }

    [Fact]
    public async Task Sem_release_estavel_com_zip_e_503()
    {
        _api.GitHub.Releases = """[ { "tag_name": "v137", "draft": false, "prerelease": true, "published_at": "2026-10-10T12:00:00Z", "assets": [ { "id": 21, "name": "devkit-137.zip", "size": 1 } ] } ]""";

        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await _api.CreateClient().GetAsync("/api/versoes/ultima")).StatusCode);
    }

    [Fact]
    public async Task Login_obrigatorio_reflete_a_variavel_na_politica_e_na_ultima_versao()
    {
        using var obrigatorio = new ApiDeTeste(loginObrigatorio: true);

        var desligada = (await _api.CreateClient().GetFromJsonAsync<PoliticaDeLoginV1>("/api/auth/politica"))!;
        var ligada = (await obrigatorio.CreateClient().GetFromJsonAsync<PoliticaDeLoginV1>("/api/auth/politica"))!;
        var versao = (await obrigatorio.CreateClient().GetFromJsonAsync<VersaoV1>("/api/versoes/ultima"))!;

        Assert.False(desligada.LoginObrigatorio);
        Assert.True(ligada.LoginObrigatorio);
        Assert.True(versao.LoginObrigatorio);
    }

    [Fact]
    public async Task Politica_nao_depende_do_github()
    {
        using var semChave = new ApiDeTeste(repoKey: null, loginObrigatorio: true);

        var politica = await semChave.CreateClient().GetAsync("/api/auth/politica");

        Assert.Equal(HttpStatusCode.OK, politica.StatusCode);
        Assert.True((await politica.Content.ReadFromJsonAsync<PoliticaDeLoginV1>())!.LoginObrigatorio);
    }

    /// <summary>
    /// Basta estar AUTENTICADO (new-direction, item 8): qualquer papel baixa, e a troca de senha pendente não impede — o
    /// convidado com a senha temporária já entrou com a conta dele.
    /// </summary>
    [Fact]
    public async Task Download_logado_vale_para_o_dev_e_para_a_troca_pendente()
    {
        var admin = await _api.AdminAsync();
        var (dev, login) = await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);
        var criado = (await (await admin.PostAsJsonAsync("/api/usuarios", new UsuarioNovo("bia.dev", "", Papeis.Dev, null))).Content.ReadFromJsonAsync<UsuarioComSenha>())!;
        var comTroca = _api.CreateClient();
        var token = (await (await comTroca.PostAsJsonAsync("/api/auth/login", new LoginRequest("bia.dev", criado.SenhaTemporaria))).Content.ReadFromJsonAsync<LoginResponse>())!.Token;
        comTroca.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);

        Assert.Equal(Papeis.Dev, login.Papel);
        Assert.Equal(HttpStatusCode.OK, (await dev.GetAsync("/api/versoes/136/download")).StatusCode);
        // O token com a troca pendente é um login (a US #405 o recusava com 403; aqui só o anônimo é recusado).
        Assert.Equal(HttpStatusCode.OK, (await comTroca.GetAsync("/api/versoes/136/download")).StatusCode);
    }
}
