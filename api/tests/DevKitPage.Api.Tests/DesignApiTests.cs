using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Api.Tests;

/// <summary>
/// O design compartilhado (US #669) de ponta a ponta, sob <c>/api/design</c>: o envio multipart (PNG + metadados), a
/// visibilidade por escopo (usuário × equipe × empresa × outra empresa, e quem não tem empresa), o link estável da
/// imagem, a idempotência do reenvio e o conflito, quem apaga, o teto do usuário e a sincronização incremental.
/// </summary>
public sealed class DesignApiTests : IDisposable
{
    private const string Repo = "https://github.com/acme/portal";

    private readonly ApiDeTeste _api = new();

    public void Dispose() => _api.Dispose();

    /// <summary>Um PNG mínimo (a assinatura e o IHDR) com as dimensões pedidas e uma "semente" que muda o hash.</summary>
    public static byte[] Png(int largura = 600, int altura = 400, byte semente = 1)
    {
        var png = new List<byte> { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, (byte)'I', (byte)'H', (byte)'D', (byte)'R' };
        png.AddRange(BitConverter.GetBytes(largura).Reverse());
        png.AddRange(BitConverter.GetBytes(altura).Reverse());
        png.AddRange([8, 6, 0, 0, 0, 0, 0, 0, 0, semente]);
        return png.ToArray();
    }

    /// <summary>O multipart do envio: os metadados como campos e o PNG em <c>imagem</c>.</summary>
    public static MultipartFormDataContent Envio(string tela, byte[] png, int? numero = null, string tipo = "captura", int? basis = null,
        string? nivel = null, string? time = null, string repositorio = Repo, string branch = "feature/dev/semana5")
    {
        var corpo = new MultipartFormDataContent
        {
            { new StringContent(repositorio), "repositorio" },
            { new StringContent(tela), "tela" },
            { new StringContent($"Tela {tela}"), "nome" },
            { new StringContent(tipo), "tipo" },
            { new StringContent(tipo == "proposta" ? "proposta" : "web"), "origem" },
            { new StringContent("http://localhost/" + tela), "alvo" },
            { new StringContent("light"), "tema" },
            { new StringContent(branch), "branch" },
            { new StringContent("3f9c2a1"), "commit" },
            { new StringContent("agente"), "autorTipo" },
            { new StringContent("claude"), "runner" },
        };
        if (numero is { } n) corpo.Add(new StringContent(n.ToString(System.Globalization.CultureInfo.InvariantCulture)), "numero");
        if (basis is { } b) corpo.Add(new StringContent(b.ToString(System.Globalization.CultureInfo.InvariantCulture)), "base");
        if (nivel is not null) corpo.Add(new StringContent(nivel), "nivel");
        if (time is not null) corpo.Add(new StringContent(time), "time");
        var imagem = new ByteArrayContent(png);
        imagem.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        corpo.Add(imagem, "imagem", $"{tela}.png");
        return corpo;
    }

    private async Task<(HttpClient Ana, HttpClient Bia, HttpClient Gestor, HttpClient Caio)> EmpresasAsync()
    {
        var admin = await _api.AdminAsync();
        var a = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var b = await ApiDeTeste.EmpresaAsync(admin, "Empresa B");
        var (ana, _) = await _api.DevPorAdesaoAsync(a.CodigoDeAdesao, "ana@a.com");
        var (bia, _) = await _api.DevPorAdesaoAsync(a.CodigoDeAdesao, "bia@a.com");
        var gestor = await _api.GestorAsync(admin, a.Id, "gestor.a");
        var (caio, _) = await _api.DevPorAdesaoAsync(b.CodigoDeAdesao, "caio@b.com");
        return (ana, bia, gestor, caio);
    }

    private static async Task<ProjetoDeDesignV1[]> ProjetosAsync(HttpClient cliente, string consulta = "")
        => (await cliente.GetFromJsonAsync<ProjetoDeDesignV1[]>("/api/design/projetos" + consulta))!;

    /// <summary>O dono concede o acesso (o usuário pelo login/e-mail) e devolve a resposta.</summary>
    private static Task<HttpResponseMessage> ConcederAsync(HttpClient dono, long projeto, string usuario, string papel)
        => dono.PostAsJsonAsync($"/api/design/projetos/{projeto}/acessos", new ConcessaoDeAcessoV1(usuario, papel));

    private static async Task<AcessosDoDesignV1> AcessosAsync(HttpClient cliente, long projeto)
        => (await cliente.GetFromJsonAsync<AcessosDoDesignV1>($"/api/design/projetos/{projeto}/acessos"))!;

    /// <summary>A Ana envia a primeira versão do repositório (fica dona do projeto) e devolve o número do projeto.</summary>
    private static async Task<long> ProjetoDaAnaAsync(HttpClient ana, string tela = "home", string? nivel = null)
    {
        var resposta = await ana.PostAsync("/api/design/versoes", Envio(tela, Png(semente: 41), nivel: nivel));
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        return (await resposta.Content.ReadFromJsonAsync<VersaoEnviadaV1>())!.Projeto;
    }

    /// <summary>
    /// (projeto visual · item 5) A rota leve das propostas fixadas num plano: só a tela e a versão de cada referência (a
    /// conferência do tipo e do hash é do Board), o mesmo repositório em dois níveis volta duas vezes (o Board aponta a
    /// ambiguidade), quem não tem acesso não vê nada, e o pedido fora da forma é 400 com o motivo.
    /// </summary>
    [Fact]
    public async Task As_propostas_do_plano_trazem_so_a_tela_e_a_versao_pedidas_e_respeitam_o_acesso()
    {
        var (ana, bia, _, caio) = await EmpresasAsync();
        var proposta = Png(semente: 7);
        Assert.Equal(HttpStatusCode.Created, (await ana.PostAsync("/api/design/versoes", Envio("checkout", Png(semente: 6), numero: 1, nivel: "empresa"))).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await ana.PostAsync("/api/design/versoes", Envio("checkout", proposta, numero: 2, tipo: "proposta", basis: 1, nivel: "empresa"))).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await ana.PostAsync("/api/design/versoes", Envio("home", Png(semente: 8), numero: 1, nivel: "empresa"))).StatusCode);
        var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(proposta)).ToLowerInvariant();
        var pedido = new PedidoDePropostasV1([
            new ReferenciaDePropostaV1(DesignV1.IdentidadeDoCache("github.com/acme/portal"), "checkout", 2, hash),
            new ReferenciaDePropostaV1("github-com-outro-repo-0123456789abcdef", "checkout", 2, hash)]);

        var resposta = await ana.PostAsJsonAsync("/api/design/propostas", pedido);
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        var projeto = Assert.Single((await resposta.Content.ReadFromJsonAsync<ProjetoDeDesignV1[]>())!);
        var versao = Assert.Single(Assert.Single(projeto.Telas).Versoes);
        Assert.Equal(("checkout", 2, "proposta", hash, $"/api/design/{projeto.Id}/checkout/v2"),
            (projeto.Telas[0].Id, versao.Numero, versao.Tipo, versao.Sha256, versao.Link));

        // O mesmo repositório no nível usuário da Ana: os dois escopos voltam, e o Board diz que a referência está ambígua.
        Assert.Equal(HttpStatusCode.Created, (await ana.PostAsync("/api/design/versoes", Envio("checkout", Png(semente: 6), numero: 1, nivel: "usuario"))).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await ana.PostAsync("/api/design/versoes",
            Envio("checkout", proposta, numero: 2, tipo: "proposta", basis: 1, nivel: "usuario"))).StatusCode);
        var dois = (await (await ana.PostAsJsonAsync("/api/design/propostas", pedido)).Content.ReadFromJsonAsync<ProjetoDeDesignV1[]>())!;
        Assert.Equal(new[] { "empresa", "usuario" }, dois.Select(p => p.Nivel).Order());

        // Quem não tem acesso ao projeto não vê nada dele (nem que existe); o pedido torto é recusado com o motivo.
        foreach (var semAcesso in new[] { bia, caio })
            Assert.Empty((await (await semAcesso.PostAsJsonAsync("/api/design/propostas", pedido)).Content.ReadFromJsonAsync<ProjetoDeDesignV1[]>())!);
        var torto = await ana.PostAsJsonAsync("/api/design/propostas", new PedidoDePropostasV1([pedido.Referencias![0] with { Versao = 0 }]));
        Assert.Equal(HttpStatusCode.BadRequest, torto.StatusCode);
        Assert.Equal("Referência de proposta inválida: informe projeto, tela, versão positiva e hash SHA-256.",
            (await torto.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ProblemDetails>())!.Detail);
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PostAsJsonAsync("/api/design/propostas", new PedidoDePropostasV1([]))).StatusCode);
    }

    [Fact]
    public async Task A_versao_enviada_fica_no_projeto_do_repositorio_com_o_branch_como_atributo_e_o_link_estavel()
    {
        var (ana, bia, _, _) = await EmpresasAsync();
        var png = Png(1440, 900);

        var resposta = await ana.PostAsync("/api/design/versoes", Envio("checkout", png, numero: 1, nivel: "empresa"));
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var enviada = (await resposta.Content.ReadFromJsonAsync<VersaoEnviadaV1>())!;
        Assert.True(enviada.Nova);
        Assert.Equal((1440, 900, "feature/dev/semana5", "3f9c2a1", "agente"), (enviada.Versao.Largura, enviada.Versao.Altura, enviada.Versao.Branch, enviada.Versao.Commit, enviada.Versao.AutorTipo));
        Assert.Equal($"/api/design/{enviada.Projeto}/checkout/v1", enviada.Versao.Link);
        Assert.Equal(resposta.Headers.Location!.ToString(), enviada.Versao.Link);

        // Outro branch do MESMO repositório (escrito de outro jeito) cai no mesmo projeto: o branch é atributo.
        var outroBranch = await ana.PostAsync("/api/design/versoes", Envio("checkout", Png(semente: 2), tipo: "proposta", basis: 1, nivel: "empresa",
            repositorio: "git@github.com:Acme/Portal.git", branch: "feature/dev/semana4"));
        Assert.Equal(HttpStatusCode.Created, outroBranch.StatusCode);
        var projeto = Assert.Single(await ProjetosAsync(ana));
        Assert.Equal(("github.com/acme/portal", "empresa", "dono", "Nome de ana@a.com"), (projeto.Chave, projeto.Nivel, projeto.Papel, projeto.Dono));
        Assert.Equal(new[] { ("feature/dev/semana5", 1), ("feature/dev/semana4", 2) },
            Assert.Single(projeto.Telas).Versoes.Select(v => (v.Branch, v.Numero)));

        // O link estável devolve o PNG para quem tem acesso ao projeto — a colega, só depois que a dona lhe dá acesso.
        Assert.Equal(HttpStatusCode.NotFound, (await bia.GetAsync(enviada.Versao.Link)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ConcederAsync(ana, enviada.Projeto, "bia@a.com", "leitor")).StatusCode);
        var imagem = await bia.GetAsync(enviada.Versao.Link);
        Assert.Equal(HttpStatusCode.OK, imagem.StatusCode);
        Assert.Equal("image/png", imagem.Content.Headers.ContentType!.MediaType);
        Assert.Equal(png, await imagem.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task A_visibilidade_e_o_acesso_o_dono_e_quem_ele_autorizou_e_o_nivel_so_filtra_o_time()
    {
        var (ana, bia, gestor, caio) = await EmpresasAsync();
        await ana.PostAsync("/api/design/versoes", Envio("empresa", Png(semente: 1), nivel: "empresa"));
        await ana.PostAsync("/api/design/versoes", Envio("vendas", Png(semente: 2), nivel: "time", time: "Vendas"));
        await ana.PostAsync("/api/design/versoes", Envio("minha", Png(semente: 3), nivel: "usuario"));

        static string[] Niveis(ProjetoDeDesignV1[] projetos) => projetos.Select(p => p.Nivel).Order().ToArray();

        var daAna = await ProjetosAsync(ana);
        Assert.Equal(new[] { "empresa", "time", "usuario" }, Niveis(daAna));
        Assert.All(daAna, p => Assert.Equal("dono", p.Papel));
        // Sem acesso, a colega e o gestor da mesma empresa não veem nada — nem pelo link, nem pelo número.
        Assert.Empty(await ProjetosAsync(bia));
        Assert.Empty(await ProjetosAsync(gestor));
        var daEmpresa = daAna.Single(p => p.Nivel == "empresa");
        Assert.Equal(HttpStatusCode.NotFound, (await bia.GetAsync(daEmpresa.Telas[0].Versoes[0].Link)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bia.GetAsync($"/api/design/projetos/{daEmpresa.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bia.GetAsync($"/api/design/projetos/{daEmpresa.Id}/acessos")).StatusCode);

        // Com o acesso, ela vê o que a dona liberou, com o papel; o time declarado ainda filtra o nível time.
        foreach (var p in daAna)
            Assert.Equal(HttpStatusCode.OK, (await ConcederAsync(ana, p.Id, "bia@a.com", "leitor")).StatusCode);
        Assert.Equal(new[] { "empresa", "time", "usuario" }, Niveis(await ProjetosAsync(bia)));
        Assert.All(await ProjetosAsync(bia), p => Assert.Equal(("leitor", "Nome de ana@a.com"), (p.Papel, p.Dono)));
        Assert.Equal(new[] { "empresa", "time", "usuario" }, Niveis(await ProjetosAsync(bia, "?time=vendas")));
        Assert.Equal(new[] { "empresa", "usuario" }, Niveis(await ProjetosAsync(bia, "?time=suporte")));
        Assert.Empty(await ProjetosAsync(gestor));

        // A outra empresa não ganha acesso nem vê nada — nem pelo link.
        Assert.Equal(HttpStatusCode.NotFound, (await ConcederAsync(ana, daEmpresa.Id, "caio@b.com", "leitor")).StatusCode);
        Assert.Empty(await ProjetosAsync(caio));
        Assert.Equal(HttpStatusCode.NotFound, (await caio.GetAsync(daEmpresa.Telas[0].Versoes[0].Link)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await caio.GetAsync($"/api/design/projetos/{daEmpresa.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.CreateClient().GetAsync("/api/design/projetos")).StatusCode);
        // O time sem nome é recusado.
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PostAsync("/api/design/versoes", Envio("x", Png(semente: 4), nivel: "time"))).StatusCode);
    }

    [Fact]
    public async Task Quem_nao_tem_empresa_guarda_o_design_no_nivel_usuario()
    {
        var admin = await _api.AdminAsync();
        var a = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (ana, _) = await _api.DevPorAdesaoAsync(a.CodigoDeAdesao, "ana@a.com");
        var (solo, _) = await _api.UsuarioAsync(admin, "solo", Papeis.Dev);

        // Pediu empresa, mas não tem: fica no nível usuário.
        Assert.Equal(HttpStatusCode.Created, (await solo.PostAsync("/api/design/versoes", Envio("home", Png(), nivel: "empresa"))).StatusCode);

        var dele = Assert.Single(await ProjetosAsync(solo));
        Assert.Equal("usuario", dele.Nivel);
        Assert.Empty(await ProjetosAsync(ana));
        var uso = (await solo.GetFromJsonAsync<UsoDoDesignV1>("/api/design/uso"))!;
        Assert.Equal((1, "individual"), (uso.Versoes, uso.Plano));
    }

    [Fact]
    public async Task O_reenvio_do_mesmo_png_e_idempotente_e_outro_png_no_mesmo_numero_e_conflito()
    {
        var (ana, _, _, _) = await EmpresasAsync();
        var png = Png(semente: 7);

        Assert.Equal(HttpStatusCode.Created, (await ana.PostAsync("/api/design/versoes", Envio("login", png, numero: 3))).StatusCode);
        var reenvio = await ana.PostAsync("/api/design/versoes", Envio("login", png, numero: 3));
        Assert.Equal(HttpStatusCode.OK, reenvio.StatusCode);
        Assert.False((await reenvio.Content.ReadFromJsonAsync<VersaoEnviadaV1>())!.Nova);
        Assert.Equal(HttpStatusCode.Conflict, (await ana.PostAsync("/api/design/versoes", Envio("login", Png(semente: 8), numero: 3))).StatusCode);

        // Sem número, a próxima da tela.
        var seguinte = (await (await ana.PostAsync("/api/design/versoes", Envio("login", Png(semente: 9)))).Content.ReadFromJsonAsync<VersaoEnviadaV1>())!;
        Assert.Equal(4, seguinte.Versao.Numero);
        Assert.Single(Assert.Single(await ProjetosAsync(ana)).Telas[0].Versoes, v => v.Numero == 3);

        // O que não é PNG nem chega ao banco.
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PostAsync("/api/design/versoes", Envio("login", [1, 2, 3]))).StatusCode);
    }

    [Fact]
    public async Task Apaga_a_versao_o_autor_ou_o_gestor_e_o_terceiro_recebe_403()
    {
        var (ana, bia, gestor, _) = await EmpresasAsync();
        var v1 = (await (await ana.PostAsync("/api/design/versoes", Envio("perfil", Png(semente: 1)))).Content.ReadFromJsonAsync<VersaoEnviadaV1>())!;
        var v2 = (await (await ana.PostAsync("/api/design/versoes", Envio("perfil", Png(semente: 2)))).Content.ReadFromJsonAsync<VersaoEnviadaV1>())!;
        await ConcederAsync(ana, v1.Projeto, "bia@a.com", "editor");
        await ConcederAsync(ana, v1.Projeto, "gestor.a", "leitor");

        var daBia = Assert.Single(await ProjetosAsync(bia)).Telas[0].Versoes;
        Assert.All(daBia, v => Assert.False(v.PodeApagar));
        Assert.Equal(HttpStatusCode.Forbidden, (await bia.DeleteAsync(v1.Versao.Link)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.DeleteAsync(v1.Versao.Link)).StatusCode);
        Assert.False(Assert.Single(Assert.Single(await ProjetosAsync(gestor)).Telas[0].Versoes).PodeApagar);
        Assert.Equal(HttpStatusCode.Forbidden, (await gestor.DeleteAsync(v2.Versao.Link)).StatusCode);
        var acessoDoGestor = (await AcessosAsync(ana, v2.Projeto)).Acessos.Single(a => a.Usuario.Login == "gestor.a");
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync($"/api/design/projetos/{v2.Projeto}/acessos/{acessoDoGestor.Usuario.Id}",
            new ConcessaoDeAcessoV1(null, "editor"))).StatusCode);
        Assert.True(Assert.Single(Assert.Single(await ProjetosAsync(gestor)).Telas[0].Versoes).PodeApagar);
        Assert.Equal(HttpStatusCode.OK, (await gestor.DeleteAsync(v2.Versao.Link)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await gestor.DeleteAsync(v2.Versao.Link)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await ana.GetAsync(v2.Versao.Link)).StatusCode);

        // A tela sem versão nenhuma sai da lista.
        Assert.Empty(Assert.Single(await ProjetosAsync(ana)).Telas);
    }

    [Fact]
    public async Task A_sincronizacao_incremental_traz_so_os_projetos_alterados_desde_a_ultima()
    {
        var (ana, bia, _, _) = await EmpresasAsync();
        var um = (await (await ana.PostAsync("/api/design/versoes", Envio("a", Png(semente: 1), repositorio: "https://github.com/acme/um")))
            .Content.ReadFromJsonAsync<VersaoEnviadaV1>())!.Projeto;
        await ConcederAsync(ana, um, "bia@a.com", "leitor");
        var marco = Assert.Single(await ProjetosAsync(bia)).AtualizadoEm;

        Assert.Empty(await ProjetosAsync(bia, $"?desde={Uri.EscapeDataString(marco.ToString("O"))}"));
        var dois = (await (await ana.PostAsync("/api/design/versoes", Envio("b", Png(semente: 2), repositorio: "https://github.com/acme/dois")))
            .Content.ReadFromJsonAsync<VersaoEnviadaV1>())!.Projeto;
        // O projeto novo só chega à colega com o acesso: a concessão conta como alteração para a sincronização dela.
        Assert.Empty(await ProjetosAsync(bia, $"?desde={Uri.EscapeDataString(marco.ToString("O"))}"));
        await ConcederAsync(ana, dois, "bia@a.com", "leitor");
        var novos = await ProjetosAsync(bia, $"?desde={Uri.EscapeDataString(marco.ToString("O"))}");
        Assert.Equal("github.com/acme/dois", Assert.Single(novos).Chave);
    }

    /// <summary>
    /// Versões já enviadas pelo usuário, direto no banco e num projeto só dele: a tela <c>semeada</c>, da v1 à v<paramref name="quantas"/>.
    /// Devolve o número do projeto.
    /// </summary>
    private async Task<long> SemearVersoesAsync(string login, int quantas, long bytes = 100)
    {
        using var escopo = _api.Services.CreateScope();
        var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
        var autor = db.Usuarios.Single(u => u.Login == login);
        var agora = DateTime.UtcNow;
        var projeto = new ProjetoDeDesign
        {
            EmpresaId = autor.EmpresaId, Espaco = autor.EmpresaId is { } empresa ? $"empresa:{empresa}" : $"usuario:{autor.Id}",
            Nivel = "usuario", UsuarioId = autor.Id, DonoId = autor.Id, Repositorio = "https://github.com/acme/antigo",
            Chave = "github.com/acme/antigo", CriadoEmUtc = agora, AtualizadoEmUtc = agora,
            Telas = [new TelaDeDesign { Identificador = "semeada", Nome = "Semeada", Versoes = [.. Enumerable.Range(1, quantas).Select(n => new VersaoDeDesign
            {
                Numero = n, Tipo = "captura", Tema = "light", Origem = "web", AutorId = autor.Id, AutorTipo = "agente",
                CriadaEmUtc = agora, EnviadaEmUtc = agora, Sha256 = $"{n:D64}", Bytes = bytes, ChaveDaImagem = $"semeada/{autor.Id}/v{n}.png",
            })] }],
        };
        db.ProjetosDeDesign.Add(projeto);
        await db.SaveChangesAsync();
        return projeto.Id;
    }

    private static async Task<UsoDoDesignV1> UsoAsync(HttpClient cliente) => (await cliente.GetFromJsonAsync<UsoDoDesignV1>("/api/design/uso"))!;

    private static async Task<string> MotivoAsync(HttpResponseMessage resposta)
        => (await resposta.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ProblemDetails>())!.Detail!;

    [Fact]
    public async Task O_teto_e_de_quem_envia_a_colega_da_mesma_empresa_continua_enviando()
    {
        var (ana, bia, _, _) = await EmpresasAsync();
        await SemearVersoesAsync("ana@a.com", 499);

        // A 500ª entra no projeto da empresa; a seguinte é recusada, com o teto do usuário e o que ele mesmo pode fazer.
        var enviada = await ana.PostAsync("/api/design/versoes", Envio("home", Png(semente: 1), nivel: "empresa"));
        Assert.Equal(HttpStatusCode.Created, enviada.StatusCode);
        var estouro = await ana.PostAsync("/api/design/versoes", Envio("home", Png(semente: 2), nivel: "empresa"));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, estouro.StatusCode);
        Assert.Equal("O teto de cada usuário é de 500 versões de design, e você já enviou 500: apague versões suas para enviar outra.",
            await MotivoAsync(estouro));

        // A colega envia no MESMO projeto (editora) e só o que ela enviou conta para ela.
        var projeto = (await enviada.Content.ReadFromJsonAsync<VersaoEnviadaV1>())!.Projeto;
        Assert.Equal(HttpStatusCode.OK, (await ConcederAsync(ana, projeto, "bia@a.com", "editor")).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await bia.PostAsync("/api/design/versoes", Envio("home", Png(semente: 3), nivel: "empresa"))).StatusCode);
        var daAna = await UsoAsync(ana);
        var daBia = await UsoAsync(bia);
        Assert.Equal((500, 500, 2048L * 1024 * 1024, "Empresarial"), (daAna.Versoes, daAna.TetoDeVersoes, daAna.TetoDeBytes, daAna.Plano));
        Assert.Equal((1, 500, (long)Png().Length), (daBia.Versoes, daBia.TetoDeVersoes, daBia.Bytes));
    }

    [Fact]
    public async Task Sem_empresa_e_no_admin_o_teto_e_o_mesmo_em_versoes_e_em_tamanho()
    {
        var admin = await _api.AdminAsync();
        var (solo, _) = await _api.UsuarioAsync(admin, "solo", Papeis.Dev);
        var (cheio, _) = await _api.UsuarioAsync(admin, "cheio", Papeis.Dev);
        await SemearVersoesAsync("solo", 499);
        await SemearVersoesAsync("admin", 500);
        await SemearVersoesAsync("cheio", 1, bytes: 2048L * 1024 * 1024);

        Assert.Equal(HttpStatusCode.Created, (await solo.PostAsync("/api/design/versoes", Envio("home", Png(semente: 1)))).StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await solo.PostAsync("/api/design/versoes", Envio("home", Png(semente: 2)))).StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await admin.PostAsync("/api/design/versoes", Envio("home", Png(semente: 3)))).StatusCode);
        var uso = await UsoAsync(solo);
        Assert.Equal((500, 500, "individual"), (uso.Versoes, uso.TetoDeVersoes, uso.Plano));

        var peloTamanho = await cheio.PostAsync("/api/design/versoes", Envio("home", Png(semente: 4)));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, peloTamanho.StatusCode);
        Assert.Contains("O teto de cada usuário é de 2048 MB de imagens de design", await MotivoAsync(peloTamanho));
    }

    [Fact]
    public async Task Quem_ja_passou_do_teto_nao_perde_versao_e_so_volta_a_enviar_abaixo_dele()
    {
        var (ana, _, _, _) = await EmpresasAsync();
        var projeto = await SemearVersoesAsync("ana@a.com", 502);

        Assert.Equal(502, (await UsoAsync(ana)).Versoes);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await ana.PostAsync("/api/design/versoes", Envio("home", Png()))).StatusCode);
        Assert.Equal(502, Assert.Single(Assert.Single(await ProjetosAsync(ana)).Telas).Versoes.Count);

        foreach (var numero in new[] { 1, 2 })
            Assert.Equal(HttpStatusCode.OK, (await ana.DeleteAsync(DesignV1.Link(projeto, "semeada", numero))).StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await ana.PostAsync("/api/design/versoes", Envio("home", Png()))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.DeleteAsync(DesignV1.Link(projeto, "semeada", 3))).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await ana.PostAsync("/api/design/versoes", Envio("home", Png()))).StatusCode);
    }

    [Fact]
    public async Task A_versao_apagada_pelo_gestor_devolve_a_vaga_a_quem_a_enviou_e_o_reenvio_da_recusada_entra()
    {
        var (ana, bia, gestor, _) = await EmpresasAsync();
        await SemearVersoesAsync("bia@a.com", 499);
        var projeto = await ProjetoDaAnaAsync(ana, nivel: "empresa");
        await ConcederAsync(ana, projeto, "bia@a.com", "editor");
        await ConcederAsync(ana, projeto, "gestor.a", "editor");
        var daBia = (await (await bia.PostAsync("/api/design/versoes", Envio("home", Png(semente: 1), numero: 2, nivel: "empresa")))
            .Content.ReadFromJsonAsync<VersaoEnviadaV1>())!;
        var recusada = Png(semente: 2);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await bia.PostAsync("/api/design/versoes", Envio("home", recusada, numero: 3, nivel: "empresa"))).StatusCode);

        // O gestor apaga a versão da Bia: a vaga é dela, e não dele nem da dona do projeto.
        Assert.Equal(HttpStatusCode.OK, (await gestor.DeleteAsync(daBia.Versao.Link)).StatusCode);
        Assert.Equal((499, 1, 0), ((await UsoAsync(bia)).Versoes, (await UsoAsync(ana)).Versoes, (await UsoAsync(gestor)).Versoes));

        // O "Tentar de novo" do dev.kit: a mesma versão recusada (o número e o PNG), pela mesma rota, agora entra.
        var reenvio = await bia.PostAsync("/api/design/versoes", Envio("home", recusada, numero: 3, nivel: "empresa"));
        Assert.Equal(HttpStatusCode.Created, reenvio.StatusCode);
        Assert.Equal(3, (await reenvio.Content.ReadFromJsonAsync<VersaoEnviadaV1>())!.Versao.Numero);
        Assert.Equal(500, (await UsoAsync(bia)).Versoes);
    }

    [Fact]
    public async Task Envios_ao_mesmo_tempo_na_ultima_vaga_nao_passam_do_teto()
    {
        var (ana, _, _, _) = await EmpresasAsync();
        await SemearVersoesAsync("ana@a.com", 499);

        // Repositórios diferentes: o índice único de (tela, número) não ajuda, quem segura é a vez do usuário.
        var respostas = await Task.WhenAll(Enumerable.Range(1, 6).Select(i => ana.PostAsync("/api/design/versoes",
            Envio("home", Png(semente: (byte)i), repositorio: $"https://github.com/acme/repo{i}"))));

        Assert.Single(respostas, r => r.StatusCode == HttpStatusCode.Created);
        Assert.Equal(5, respostas.Count(r => r.StatusCode == HttpStatusCode.RequestEntityTooLarge));
        Assert.Equal(500, (await UsoAsync(ana)).Versoes);
    }

    [Fact]
    public async Task O_teto_por_usuario_vem_da_configuracao()
    {
        using var api = new ApiDeTeste(tetoDoDesign: 2);
        var (ana, _) = await api.UsuarioAsync(await api.AdminAsync(), "ana", Papeis.Dev);

        Assert.Equal(HttpStatusCode.Created, (await ana.PostAsync("/api/design/versoes", Envio("t", Png(semente: 1)))).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await ana.PostAsync("/api/design/versoes", Envio("t", Png(semente: 2)))).StatusCode);
        Assert.Contains("2 versões", await MotivoAsync(await ana.PostAsync("/api/design/versoes", Envio("t", Png(semente: 3)))));
        Assert.Equal(2, (await UsoAsync(ana)).TetoDeVersoes);
    }

    [Fact]
    public async Task O_dono_concede_altera_e_remove_o_acesso_e_so_ele_gere()
    {
        var (ana, bia, gestor, _) = await EmpresasAsync();
        var projeto = await ProjetoDaAnaAsync(ana);

        // O dono vê os candidatos da empresa (os outros, sem ele); ninguém tem acesso ainda.
        var inicio = await AcessosAsync(ana, projeto);
        Assert.Equal(("ana@a.com", "dono"), (inicio.Dono!.Login, inicio.Papel));
        Assert.Empty(inicio.Acessos);
        Assert.Equal(new[] { "bia@a.com", "gestor.a" }, inicio.Candidatos.Select(c => c.Login));

        var concedido = await ConcederAsync(ana, projeto, "BIA@a.com", "leitor");
        Assert.Equal(HttpStatusCode.OK, concedido.StatusCode);
        var daBia = Assert.Single((await concedido.Content.ReadFromJsonAsync<AcessosDoDesignV1>())!.Acessos);
        Assert.Equal(("bia@a.com", "leitor"), (daBia.Usuario.Login, daBia.Papel));
        // De novo é conflito; papel torto e o próprio dono, recusa.
        Assert.Equal(HttpStatusCode.Conflict, (await ConcederAsync(ana, projeto, "bia@a.com", "editor")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await ConcederAsync(ana, projeto, "gestor.a", "dono")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await ConcederAsync(ana, projeto, "ana@a.com", "editor")).StatusCode);

        // A leitora vê a lista, mas não a gere — e a recusa diz quem é o dono; os candidatos só o dono vê.
        var vistoPelaBia = await AcessosAsync(bia, projeto);
        Assert.Equal(("leitor", 0), (vistoPelaBia.Papel, vistoPelaBia.Candidatos.Count));
        var proibido = await ConcederAsync(bia, projeto, "gestor.a", "leitor");
        Assert.Equal(HttpStatusCode.Forbidden, proibido.StatusCode);
        Assert.Contains("Só o dono do projeto (Nome de ana@a.com)", await proibido.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.Forbidden, (await bia.DeleteAsync($"/api/design/projetos/{projeto}/acessos/{daBia.Usuario.Id}")).StatusCode);

        // O dono muda o papel e remove; quem saiu volta a não ver o projeto.
        var alterado = await ana.PutAsJsonAsync($"/api/design/projetos/{projeto}/acessos/{daBia.Usuario.Id}", new ConcessaoDeAcessoV1(null, "editor"));
        Assert.Equal("editor", Assert.Single((await alterado.Content.ReadFromJsonAsync<AcessosDoDesignV1>())!.Acessos).Papel);
        Assert.Equal("editor", Assert.Single(await ProjetosAsync(bia)).Papel);
        Assert.Equal(HttpStatusCode.OK, (await ana.DeleteAsync($"/api/design/projetos/{projeto}/acessos/{daBia.Usuario.Id}")).StatusCode);
        Assert.Empty(await ProjetosAsync(bia));
        Assert.Equal(HttpStatusCode.NotFound, (await ana.DeleteAsync($"/api/design/projetos/{projeto}/acessos/{daBia.Usuario.Id}")).StatusCode);
        Assert.Empty(await ProjetosAsync(gestor));
    }

    [Fact]
    public async Task O_leitor_e_quem_nao_tem_acesso_nao_enviam_e_a_recusa_diz_o_usuario_o_projeto_e_o_papel()
    {
        var (ana, bia, gestor, _) = await EmpresasAsync();
        var projeto = await ProjetoDaAnaAsync(ana, nivel: "empresa"); // (projeto sync) o envio sem nível é do usuário: o compartilhado pede o nível

        // Sem acesso: 403 com o motivo, no lugar do conflito sem causa — e nada é gravado.
        var semAcesso = await bia.PostAsync("/api/design/versoes", Envio("home", Png(semente: 50), nivel: "empresa"));
        Assert.Equal(HttpStatusCode.Forbidden, semAcesso.StatusCode);
        var motivo = await semAcesso.Content.ReadAsStringAsync();
        Assert.Contains("O usuário bia@a.com não pode enviar versões ao projeto de design https://github.com/acme/portal", motivo);
        Assert.Contains("exige o papel editor", motivo);
        Assert.Contains("não tem acesso ao projeto", motivo);
        Assert.Contains("Peça ao dono (Nome de ana@a.com)", motivo);

        // Leitora: vê e baixa, mas não envia.
        await ConcederAsync(ana, projeto, "bia@a.com", "leitor");
        var leitora = await bia.PostAsync("/api/design/versoes", Envio("home", Png(semente: 51), nivel: "empresa"));
        Assert.Equal(HttpStatusCode.Forbidden, leitora.StatusCode);
        Assert.Contains("tem o papel leitor", await leitora.Content.ReadAsStringAsync());
        Assert.Single(Assert.Single(await ProjetosAsync(bia)).Telas[0].Versoes);

        // Editora: envia, e a versão fica no projeto da dona.
        var daBia = Assert.Single((await AcessosAsync(ana, projeto)).Acessos).Usuario.Id;
        await ana.PutAsJsonAsync($"/api/design/projetos/{projeto}/acessos/{daBia}", new ConcessaoDeAcessoV1(null, "editor"));
        var editora = await bia.PostAsync("/api/design/versoes", Envio("home", Png(semente: 52), nivel: "empresa"));
        Assert.Equal(HttpStatusCode.Created, editora.StatusCode);
        Assert.Equal(projeto, (await editora.Content.ReadFromJsonAsync<VersaoEnviadaV1>())!.Projeto);

        // O gestor também precisa do acesso para enviar.
        Assert.Equal(HttpStatusCode.Forbidden, (await gestor.PostAsync("/api/design/versoes", Envio("home", Png(semente: 53), nivel: "empresa"))).StatusCode);
    }

    [Fact]
    public async Task O_dono_nao_se_remove_e_a_transferencia_exige_a_confirmacao_e_o_deixa_editor()
    {
        var (ana, bia, _, _) = await EmpresasAsync();
        var projeto = await ProjetoDaAnaAsync(ana);
        var dona = (await AcessosAsync(ana, projeto)).Dono!;

        Assert.Equal(HttpStatusCode.BadRequest, (await ana.DeleteAsync($"/api/design/projetos/{projeto}/acessos/{dona.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PutAsJsonAsync($"/api/design/projetos/{projeto}/acessos/{dona.Id}", new ConcessaoDeAcessoV1(null, "leitor"))).StatusCode);

        var semConfirmar = await ana.PostAsJsonAsync($"/api/design/projetos/{projeto}/dono", new TransferenciaDeDonoV1("bia@a.com", false));
        Assert.Equal(HttpStatusCode.BadRequest, semConfirmar.StatusCode);
        Assert.Contains("confirmação explícita", await semConfirmar.Content.ReadAsStringAsync());
        Assert.Equal("dono", (await AcessosAsync(ana, projeto)).Papel);

        var transferido = await ana.PostAsJsonAsync($"/api/design/projetos/{projeto}/dono", new TransferenciaDeDonoV1("bia@a.com", true));
        Assert.Equal(HttpStatusCode.OK, transferido.StatusCode);
        var depois = await AcessosAsync(bia, projeto);
        Assert.Equal(("bia@a.com", "dono"), (depois.Dono!.Login, depois.Papel));
        Assert.Equal(new[] { ("ana@a.com", "editor") }, depois.Acessos.Select(a => (a.Usuario.Login, a.Papel)));
        // A antiga dona não gere mais.
        Assert.Equal(HttpStatusCode.Forbidden, (await ConcederAsync(ana, projeto, "gestor.a", "leitor")).StatusCode);
    }
}
