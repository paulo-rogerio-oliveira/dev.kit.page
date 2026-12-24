using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace DevKitPage.Api.Tests;

/// <summary>
/// Os planos Básico e Pro do usuário (projeto sync, item 1): o Básico é o padrão do cadastro; só o admin troca o plano e grava
/// os preços; o controle remoto (remoto, conversa, decisões, push e vínculo da máquina), os Projetos, o Design e os Produtos só abrem no Pro
/// — conferido a cada requisição, também com o token da máquina — e o admin passa sempre; o heartbeat diz ao dev.kit o plano.
/// Aqui os usuários dos helpers nascem no Básico (o padrão real), e o Pro é dado pela rota do admin.
/// </summary>
public sealed class PlanosApiTests : IDisposable
{
    private readonly ApiDeTeste _api = new(planoDosUsuarios: PlanosV1.Basico);
    private readonly List<ECDsa> _chaves = [];

    public void Dispose()
    {
        foreach (var chave in _chaves)
            chave.Dispose();
        _api.Dispose();
    }

    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    /// <summary>A recusa do plano: 403 com o codigo plano-basico, o plano e o recurso.</summary>
    private static async Task RecusadoPeloPlanoAsync(HttpResponseMessage resposta, string recurso, string rota)
    {
        Assert.True(resposta.StatusCode == HttpStatusCode.Forbidden, $"{rota}: esperado 403 do plano, veio {(int)resposta.StatusCode}.");
        using var corpo = JsonDocument.Parse(await resposta.Content.ReadAsStringAsync());
        Assert.Equal(PlanosV1.CodigoPlanoBasico, corpo.RootElement.GetProperty("codigo").GetString());
        Assert.Equal(PlanosV1.Basico, corpo.RootElement.GetProperty("plano").GetString());
        Assert.Equal(recurso, corpo.RootElement.GetProperty("recurso").GetString());
    }

    /// <summary>A resposta é a da rota, e não a recusa do plano (o 403 com o codigo plano-basico).</summary>
    private static async Task NaoBarradoPeloPlanoAsync(HttpResponseMessage resposta, string rota)
    {
        var texto = await resposta.Content.ReadAsStringAsync();
        Assert.False(resposta.StatusCode == HttpStatusCode.Forbidden && texto.Contains(PlanosV1.CodigoPlanoBasico, StringComparison.Ordinal),
            $"{rota}: barrado pelo plano ({(int)resposta.StatusCode}).");
    }

    /// <summary>As rotas do Pro, uma por grupo, com o recurso de cada uma (o corpo mínimo; o conteúdo não importa ao plano).</summary>
    private static IEnumerable<(string Rota, Func<HttpClient, Task<HttpResponseMessage>> Chamar, string Recurso)> RotasDoPro()
    {
        var cr = PlanosV1.RecursoControleRemoto;
        yield return ("GET /api/remoto/maquinas", c => c.GetAsync("/api/remoto/maquinas"), cr);
        yield return ("PUT /api/remoto/retrato", c => c.PutAsJsonAsync("/api/remoto/retrato", Retrato("m-plano")), cr);
        yield return ("GET /api/remoto/maquinas/{id}/catalogo", c => c.GetAsync("/api/remoto/maquinas/m-plano/catalogo"), cr);
        yield return ("POST /api/remoto/comandos (conversa)", c => c.PostAsJsonAsync("/api/remoto/comandos", new { }), cr);
        yield return ("GET /api/remoto/maquinas/{id}/decisoes", c => c.GetAsync("/api/remoto/maquinas/m-plano/decisoes"), cr);
        yield return ("GET /api/remoto/segundo-fator (decisões)", c => c.GetAsync("/api/remoto/segundo-fator"), cr);
        yield return ("GET /api/remoto/push", c => c.GetAsync("/api/remoto/push"), cr);
        yield return ("DELETE /api/remoto/maquinas/{id}/vinculo", c => c.DeleteAsync("/api/remoto/maquinas/m-plano/vinculo"), cr);
        yield return ("POST /api/auth/cliente-da-maquina", c => c.PostAsJsonAsync("/" + ClientCredentialsV1.RotaDoRegistro, new ClienteDaMaquinaV1("x")), cr);
        var pr = PlanosV1.RecursoProjetos;
        yield return ("GET /api/projetos", c => c.GetAsync("/api/projetos"), pr);
        yield return ("PUT /api/projetos (envio)", c => c.PutAsJsonAsync("/api/projetos", Projeto("plano")), pr);
        yield return ("GET /api/projetos/{id}", c => c.GetAsync("/api/projetos/1"), pr);
        yield return ("GET /api/projetos/resumos", c => c.GetAsync("/api/projetos/resumos"), pr);
        yield return ("GET /api/projetos/{id}/acessos", c => c.GetAsync("/api/projetos/1/acessos"), pr);
        yield return ("GET /api/projetos/{id}/artefatos/pedidos", c => c.GetAsync("/api/projetos/1/artefatos/pedidos"), pr);
        yield return ("DELETE /api/projetos/{id}", c => c.DeleteAsync("/api/projetos/1"), pr);
        var de = PlanosV1.RecursoDesign;
        yield return ("GET /api/design/projetos", c => c.GetAsync("/api/design/projetos"), de);
        yield return ("POST /api/design/versoes (envio)", c => c.PostAsync("/api/design/versoes", DesignApiTests.Envio("home", DesignApiTests.Png())), de);
        yield return ("GET /api/design/{projeto}/{tela}/v{n} (PNG)", c => c.GetAsync("/api/design/1/home/v1"), de);
        yield return ("GET /api/design/projetos/{id}/acessos", c => c.GetAsync("/api/design/projetos/1/acessos"), de);
        var pd = PlanosV1.RecursoProdutos;
        yield return ("GET /api/produtos", c => c.GetAsync("/api/produtos"), pd);
        yield return ("GET /api/produtos?desde=", c => c.GetAsync("/api/produtos?desde=2026-01-01T00:00:00Z"), pd);
        yield return ("PUT /api/produtos (envio)", c => c.PutAsJsonAsync("/api/produtos", ProdutosDoUsuarioApiTests.Envio("Plano")), pd);
    }

    private static RetratoV1 Retrato(string maquina) => new(RemotoV1.Contrato, maquina, DateTimeOffset.UtcNow, [], [], []);

    private static HeartbeatV1 Heartbeat(string maquina) => new(RemotoV1.Contrato, maquina, "PC", "75", RemotoV1.OrigemServico, false, null, false);

    private static EnvioDeProjetoV1 Projeto(string slug, string? nivel = null)
        => new(slug, $"Projeto {slug}", nivel, null, ["https://github.com/acme/portal"], $"feature/dev/projeto-{slug}", false, "O que o dev quer.",
            [], true, 1, "feature/dev/semana5", ProjetosV1.AguardandoAprovacao, null,
            [new ItemDoProjetoV1(1, "Item 1", "o que fazer", "planejar-e-executar", ["https://github.com/acme/portal"], ["Core"], [], 1, 0, ProjetosV1.ItemPlanejado)]);

    private static async Task<UsuarioResumo> ResumoAsync(HttpClient admin, string login)
        => (await admin.GetFromJsonAsync<UsuarioResumo[]>("/api/usuarios"))!.Single(u => u.Login == login);

    private static Task<HttpResponseMessage> PlanoAsync(HttpClient admin, int usuario, string plano)
        => admin.PutAsJsonAsync($"/api/usuarios/{usuario}/plano", new AlteracaoDePlanoV1(plano));

    [Fact]
    public async Task O_usuario_nasce_no_basico_e_os_contratos_levam_o_plano_e_os_recursos()
    {
        var admin = await _api.AdminAsync();
        var (dev, login) = await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (porAdesao, loginDaAdesao) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "bia@a.com");

        // O padrão é o Básico, sem recurso do site: no login, na conta e na lista do admin.
        Assert.Equal((PlanosV1.Basico, 0), (login.Plano, login.Recursos!.Count));
        Assert.Equal((PlanosV1.Basico, 0), (loginDaAdesao.Plano, loginDaAdesao.Recursos!.Count));
        var conta = (await dev.GetFromJsonAsync<ContaV1>("/api/conta"))!;
        Assert.Equal((PlanosV1.Basico, 0), (conta.Plano, conta.Recursos!.Count));
        var resumo = await ResumoAsync(admin, "ana.dev");
        Assert.Equal((PlanosV1.Basico, 0), (resumo.Plano, resumo.RecursosDoPlano!.Count));
        Assert.Equal(PlanosV1.Basico, (await porAdesao.GetFromJsonAsync<ContaV1>("/api/conta"))!.Plano);

        // O admin tem todos os recursos, qualquer que seja o plano dele (o semeado fica no Básico).
        var doAdmin = (await admin.GetFromJsonAsync<ContaV1>("/api/conta"))!;
        Assert.Equal(PlanosV1.Basico, doAdmin.Plano);
        Assert.Equal(PlanosV1.RecursosDoPro, doAdmin.Recursos!);

        // No Pro, os recursos do Pro aparecem no login seguinte e na conta.
        Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, resumo.Id, PlanosV1.Pro)).StatusCode);
        var novoLogin = (await (await _api.CreateClient().PostAsJsonAsync("/api/auth/login", new LoginRequest("ana.dev", ApiDeTeste.NovaSenha)))
            .Content.ReadFromJsonAsync<LoginResponse>())!;
        Assert.Equal(PlanosV1.Pro, novoLogin.Plano);
        Assert.Equal(PlanosV1.RecursosDoPro, novoLogin.Recursos!);
        Assert.Equal(PlanosV1.RecursosDoPro, (await dev.GetFromJsonAsync<ContaV1>("/api/conta"))!.Recursos!);
    }

    /// <summary>O cliente antigo, que não conhece os campos novos, lê o login e a conta como antes (campos novos opcionais).</summary>
    private sealed record LoginAntigo(string Token, DateTimeOffset ExpiraEm, bool DeveTrocarSenha, string Login, bool EhAdmin, string Papel, string? Empresa);

    private sealed record ContaAntiga(string Login, string Nome, string Email, string Papel, string? Empresa, bool Individual, bool AssinaturaAtiva,
        string? UrlGerenciarAssinatura, bool LoginObrigatorio);

    private sealed record HeartbeatRecebidoAntigo(string MaquinaId, DateTimeOffset RecebidoEm, int IntervaloSegundos, IReadOnlyList<string>? Recursos);

    [Fact]
    public async Task O_cliente_antigo_ignora_os_campos_novos_do_login_da_conta_e_do_heartbeat()
    {
        var admin = await _api.AdminAsync();
        await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);
        var resposta = await _api.CreateClient().PostAsJsonAsync("/api/auth/login", new LoginRequest("ana.dev", ApiDeTeste.NovaSenha));
        var json = await resposta.Content.ReadAsStringAsync();

        using (var documento = JsonDocument.Parse(json))
        {
            Assert.Equal(PlanosV1.Basico, documento.RootElement.GetProperty("plano").GetString());
            Assert.Equal(JsonValueKind.Array, documento.RootElement.GetProperty("recursos").ValueKind);
        }

        var antigo = JsonSerializer.Deserialize<LoginAntigo>(json, Web)!;
        Assert.Equal(("ana.dev", Papeis.Dev, false), (antigo.Login, antigo.Papel, antigo.DeveTrocarSenha));
        var cliente = _api.CreateClient();
        cliente.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", antigo.Token);
        var contaAntiga = JsonSerializer.Deserialize<ContaAntiga>(await cliente.GetStringAsync("/api/conta"), Web)!;
        Assert.Equal(("ana.dev", Papeis.Dev), (contaAntiga.Login, contaAntiga.Papel));
        var heartbeat = await cliente.PostAsJsonAsync("/api/remoto/heartbeat", Heartbeat("m-antiga"));
        var recebidoAntigo = JsonSerializer.Deserialize<HeartbeatRecebidoAntigo>(await heartbeat.Content.ReadAsStringAsync(), Web)!;
        Assert.Equal(("m-antiga", RemotoV1.IntervaloDoHeartbeatSegundos), (recebidoAntigo.MaquinaId, recebidoAntigo.IntervaloSegundos));
        Assert.Equal(RemotoV1.RecursosForaDoPro, recebidoAntigo.Recursos!);
    }

    [Fact]
    public async Task So_o_admin_troca_o_plano_com_auditoria_e_dev_e_gestor_recebem_403_nas_rotas_de_plano()
    {
        var admin = await _api.AdminAsync();
        var (dev, _) = await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestor.a");
        var ana = await ResumoAsync(admin, "ana.dev");
        var doAdmin = await ResumoAsync(admin, "admin");

        foreach (var cliente in new[] { dev, gestor })
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await cliente.GetAsync("/api/planos")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await PlanoAsync(cliente, ana.Id, PlanosV1.Pro)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await cliente.PutAsJsonAsync("/api/planos/precos",
                new AlteracaoDePrecosV1([new PrecoNovoV1(PlanosV1.Pro, PlanosV1.Mensal, 1m)]))).StatusCode);
        }
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.CreateClient().GetAsync("/api/planos")).StatusCode);
        Assert.Equal(PlanosV1.Basico, (await ResumoAsync(admin, "ana.dev")).Plano); // nada mudou pelas recusas

        // O admin troca: 200 com a auditoria; inválido 400, inexistente 404, o próprio 400.
        var antes = DateTimeOffset.UtcNow.AddSeconds(-5);
        var troca = await PlanoAsync(admin, ana.Id, PlanosV1.Pro);
        Assert.Equal(HttpStatusCode.OK, troca.StatusCode);
        var trocado = (await troca.Content.ReadFromJsonAsync<UsuarioDoPlanoV1>())!;
        Assert.Equal((PlanosV1.Pro, "admin"), (trocado.Plano, trocado.AlteradoPor));
        Assert.Equal(PlanosV1.RecursosDoPro, trocado.Recursos);
        Assert.True(trocado.AlteradoEm > antes);
        Assert.Equal(HttpStatusCode.BadRequest, (await PlanoAsync(admin, ana.Id, "ouro")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await PlanoAsync(admin, 9999, PlanosV1.Pro)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await PlanoAsync(admin, doAdmin.Id, PlanosV1.Pro)).StatusCode);

        // A aba Planos: o papel, a empresa, o plano e quem trocou.
        var lista = (await admin.GetFromJsonAsync<UsuarioDoPlanoV1[]>("/api/planos"))!;
        var linha = lista.Single(u => u.Login == "ana.dev");
        Assert.Equal((Papeis.Dev, PlanosV1.Pro, "admin"), (linha.Papel, linha.Plano, linha.AlteradoPor));
        var doGestor = lista.Single(u => u.Login == "gestor.a");
        Assert.Equal((Papeis.Gestor, "Empresa A", PlanosV1.Basico, (DateTimeOffset?)null), (doGestor.Papel, doGestor.Empresa, doGestor.Plano, doGestor.AlteradoEm));
        Assert.Equal(PlanosV1.RecursosDoPro, lista.Single(u => u.Login == "admin").Recursos);
    }

    [Fact]
    public async Task O_basico_e_barrado_no_controle_remoto_nos_projetos_no_design_e_nos_produtos_o_pro_e_o_admin_passam()
    {
        var admin = await _api.AdminAsync();
        var (ana, _) = await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestor.a");

        // O Básico — o dev e o gestor — recebe o 403 do plano em cada grupo.
        foreach (var cliente in new[] { ana, gestor })
            foreach (var (rota, chamar, recurso) in RotasDoPro())
                await RecusadoPeloPlanoAsync(await chamar(cliente), recurso, rota);

        // O admin passa em todas (a resposta é a da rota — 200, 404, 400, ou o 401 da chave da máquina que falta —, e não a do plano).
        foreach (var (rota, chamar, _) in RotasDoPro())
            await NaoBarradoPeloPlanoAsync(await chamar(admin), rota);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/remoto/maquinas")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/projetos")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/design/projetos")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/produtos")).StatusCode);

        // No Pro, a mesma Ana passa — conferido a cada requisição, sem novo login.
        Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, (await ResumoAsync(admin, "ana.dev")).Id, PlanosV1.Pro)).StatusCode);
        foreach (var (rota, chamar, _) in RotasDoPro())
            await NaoBarradoPeloPlanoAsync(await chamar(ana), rota);
        Assert.Equal(HttpStatusCode.OK, (await ana.GetAsync("/api/remoto/maquinas")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.GetAsync("/api/projetos")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.GetAsync("/api/design/projetos")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.GetAsync("/api/produtos")).StatusCode);

        // E volta a ser barrada quando o admin a devolve ao Básico.
        Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, (await ResumoAsync(admin, "ana.dev")).Id, PlanosV1.Basico)).StatusCode);
        await RecusadoPeloPlanoAsync(await ana.GetAsync("/api/remoto/maquinas"), PlanosV1.RecursoControleRemoto, "GET /api/remoto/maquinas");
    }

    [Fact]
    public async Task O_heartbeat_devolve_os_recursos_do_plano_do_dono()
    {
        var admin = await _api.AdminAsync();
        var (ana, _) = await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);

        var basico = (await (await ana.PostAsJsonAsync("/api/remoto/heartbeat", Heartbeat("m-ana"))).Content.ReadFromJsonAsync<HeartbeatRecebidoV1>())!;
        // No Básico: sem o controle remoto e sem os recursos das rotas do Pro; ficam os da matriz, que segue aberta.
        Assert.Equal(PlanosV1.Basico, basico.Plano);
        Assert.Equal(RemotoV1.RecursosForaDoPro, basico.Recursos!);
        Assert.DoesNotContain(PlanosV1.RecursoControleRemoto, basico.Recursos!);
        Assert.DoesNotContain(RemotoV1.RecursoFalasDoDesktop, basico.Recursos!);
        Assert.DoesNotContain(CicloDosItensV1.Recurso, basico.Recursos!);
        Assert.Contains(DevKit.Matrix.VersoesDaMatrix.RecursoObrigacoes, basico.Recursos!);

        Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, (await ResumoAsync(admin, "ana.dev")).Id, PlanosV1.Pro)).StatusCode);
        var pro = (await (await ana.PostAsJsonAsync("/api/remoto/heartbeat", Heartbeat("m-ana"))).Content.ReadFromJsonAsync<HeartbeatRecebidoV1>())!;
        Assert.Equal(PlanosV1.Pro, pro.Plano);
        Assert.Contains(PlanosV1.RecursoControleRemoto, pro.Recursos!);
        Assert.Contains(RemotoV1.RecursoFalasDoDesktop, pro.Recursos!);

        var doAdmin = (await (await admin.PostAsJsonAsync("/api/remoto/heartbeat", Heartbeat("m-admin"))).Content.ReadFromJsonAsync<HeartbeatRecebidoV1>())!;
        Assert.Contains(PlanosV1.RecursoControleRemoto, doAdmin.Recursos!);
    }

    [Fact]
    public async Task O_token_da_maquina_vale_pelo_plano_do_dono_a_cada_chamada()
    {
        var admin = await _api.AdminAsync();
        var (ana, _) = await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);
        var id = (await ResumoAsync(admin, "ana.dev")).Id;
        await _api.MaquinaAsync("m-ana");

        // O vínculo é do Pro: no Básico, 403 do plano.
        var chave = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        _chaves.Add(chave);
        await RecusadoPeloPlanoAsync(await RegistrarAsync(ana, "m-ana", chave), PlanosV1.RecursoControleRemoto, "vínculo no Básico");

        Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, id, PlanosV1.Pro)).StatusCode);
        var registro = await RegistrarAsync(ana, "m-ana", chave);
        Assert.Equal(HttpStatusCode.OK, registro.StatusCode);
        var anuncio = (await registro.Content.ReadFromJsonAsync<ClienteDaMaquinaRegistradoV1>())!;
        var maquina = await ComTokenAsync(anuncio, chave);
        Assert.Equal(HttpStatusCode.OK, (await maquina.PutAsJsonAsync("/api/remoto/retrato", Retrato("m-ana"))).StatusCode);

        // O dono volta ao Básico: o MESMO token da máquina é barrado na chamada seguinte, e o heartbeat diz por quê.
        Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, id, PlanosV1.Basico)).StatusCode);
        await RecusadoPeloPlanoAsync(await maquina.PutAsJsonAsync("/api/remoto/retrato", Retrato("m-ana")), PlanosV1.RecursoControleRemoto, "retrato pela máquina");
        var heartbeat = (await (await maquina.PostAsJsonAsync("/api/remoto/heartbeat", Heartbeat("m-ana"))).Content.ReadFromJsonAsync<HeartbeatRecebidoV1>())!;
        Assert.Equal(PlanosV1.Basico, heartbeat.Plano);
        Assert.Equal(RemotoV1.RecursosForaDoPro, heartbeat.Recursos!);

        // De volta ao Pro, o token abre de novo.
        Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, id, PlanosV1.Pro)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await maquina.PutAsJsonAsync("/api/remoto/retrato", Retrato("m-ana"))).StatusCode);
    }

    private async Task<HttpResponseMessage> RegistrarAsync(HttpClient usuario, string maquina, ECDsa chave)
    {
        using var pedido = new HttpRequestMessage(HttpMethod.Post, "/" + ClientCredentialsV1.RotaDoRegistro)
        {
            Content = JsonContent.Create(new ClienteDaMaquinaV1(Convert.ToBase64String(chave.ExportSubjectPublicKeyInfo()))),
        };
        pedido.Headers.Add(ContratoV1.CabecalhoDaChave, _api.Chaves[maquina]);
        return await usuario.SendAsync(pedido);
    }

    private async Task<HttpClient> ComTokenAsync(ClienteDaMaquinaRegistradoV1 anuncio, ECDsa chave)
    {
        var agora = DateTime.UtcNow;
        var assercao = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = anuncio.ClientId,
            Audience = anuncio.Audiencia,
            IssuedAt = agora,
            NotBefore = agora,
            Expires = agora.AddSeconds(60),
            Claims = new Dictionary<string, object>
            {
                [JwtRegisteredClaimNames.Sub] = anuncio.ClientId,
                [JwtRegisteredClaimNames.Jti] = Guid.NewGuid().ToString("N"),
            },
            SigningCredentials = new SigningCredentials(new ECDsaSecurityKey(chave), SecurityAlgorithms.EcdsaSha256),
        });
        var resposta = await _api.CreateClient().PostAsync("/" + ClientCredentialsV1.RotaDoToken, new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["grant_type"] = ClientCredentialsV1.GrantType,
            ["client_assertion_type"] = ClientCredentialsV1.TipoDaAssercao,
            ["client_assertion"] = assercao,
        }));
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        var cliente = _api.CreateClient();
        cliente.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await resposta.Content.ReadFromJsonAsync<TokenDoClienteV1>())!.AccessToken);
        return cliente;
    }

    [Fact]
    public async Task O_que_foi_gravado_no_pro_fica_guardado_no_basico_e_volta_a_abrir_no_pro()
    {
        var admin = await _api.AdminAsync();
        var (ana, _) = await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);
        var id = (await ResumoAsync(admin, "ana.dev")).Id;
        Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, id, PlanosV1.Pro)).StatusCode);
        var projeto = (await (await ana.PutAsJsonAsync("/api/projetos", Projeto("guardado"))).Content.ReadFromJsonAsync<ProjetoV1>())!;
        var versao = (await (await ana.PostAsync("/api/design/versoes", DesignApiTests.Envio("home", DesignApiTests.Png(semente: 9)))).Content.ReadFromJsonAsync<VersaoEnviadaV1>())!;
        Assert.Equal(HttpStatusCode.Created, (await ana.PutAsJsonAsync("/api/produtos", ProdutosDoUsuarioApiTests.Envio("Guardado"))).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, id, PlanosV1.Basico)).StatusCode);
        await RecusadoPeloPlanoAsync(await ana.GetAsync($"/api/projetos/{projeto.Id}"), PlanosV1.RecursoProjetos, "projeto no Básico");
        await RecusadoPeloPlanoAsync(await ana.GetAsync(versao.Versao.Link), PlanosV1.RecursoDesign, "PNG no Básico");
        await RecusadoPeloPlanoAsync(await ana.GetAsync("/api/produtos"), PlanosV1.RecursoProdutos, "produtos no Básico");

        Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, id, PlanosV1.Pro)).StatusCode);
        Assert.Equal("guardado", (await ana.GetFromJsonAsync<ProjetoV1>($"/api/projetos/{projeto.Id}"))!.Slug);
        Assert.Equal(DesignApiTests.Png(semente: 9), await ana.GetByteArrayAsync(versao.Versao.Link));
        Assert.Equal("Guardado", Assert.Single((await ana.GetFromJsonAsync<ProdutoV1[]>("/api/produtos"))!).Nome);
    }

    [Fact]
    public async Task O_envio_sem_nivel_e_do_usuario_o_colega_nao_ve_e_o_dono_baixa_em_outra_sessao()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var (ana, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@a.com");
        var (bia, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "bia@a.com");
        foreach (var login in new[] { "ana@a.com", "bia@a.com" })
            Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, (await ResumoAsync(admin, login)).Id, PlanosV1.Pro)).StatusCode);

        // O envio do projeto e do design SEM nível: grava no nível usuário, dono = a Ana.
        var criacao = await ana.PutAsJsonAsync("/api/projetos", Projeto("pessoal"));
        Assert.Equal(HttpStatusCode.Created, criacao.StatusCode);
        var projeto = (await criacao.Content.ReadFromJsonAsync<ProjetoV1>())!;
        Assert.Equal(NiveisDeConvencao.Usuario, projeto.Nivel);
        var envio = await ana.PostAsync("/api/design/versoes", DesignApiTests.Envio("home", DesignApiTests.Png(semente: 21)));
        Assert.Equal(HttpStatusCode.Created, envio.StatusCode);
        var versao = (await envio.Content.ReadFromJsonAsync<VersaoEnviadaV1>())!;
        var doDesign = (await ana.GetFromJsonAsync<ProjetoDeDesignV1[]>("/api/design/projetos"))!.Single(p => p.Id == versao.Projeto);
        Assert.Equal(NiveisDeConvencao.Usuario, doDesign.Nivel);

        // A Bia, da MESMA empresa e no Pro, não vê nem baixa nada disso.
        Assert.DoesNotContain((await bia.GetFromJsonAsync<ProjetoV1[]>("/api/projetos"))!, p => p.Id == projeto.Id);
        Assert.Equal(HttpStatusCode.NotFound, (await bia.GetAsync($"/api/projetos/{projeto.Id}")).StatusCode);
        Assert.DoesNotContain((await bia.GetFromJsonAsync<ProjetoDeDesignV1[]>("/api/design/projetos"))!, p => p.Id == versao.Projeto);
        Assert.Equal(HttpStatusCode.NotFound, (await bia.GetAsync(versao.Versao.Link)).StatusCode);

        // A Ana, em OUTRA sessão (outra máquina: um login novo), baixa o projeto, o design e o PNG.
        var outra = _api.CreateClient();
        var login2 = (await (await outra.PostAsJsonAsync("/api/auth/login", new LoginRequest("ana@a.com", ApiDeTeste.NovaSenha))).Content.ReadFromJsonAsync<LoginResponse>())!;
        outra.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login2.Token);
        Assert.Equal("pessoal", (await outra.GetFromJsonAsync<ProjetoV1>($"/api/projetos/{projeto.Id}"))!.Slug);
        Assert.Contains((await outra.GetFromJsonAsync<ProjetoV1[]>("/api/projetos"))!, p => p.Id == projeto.Id);
        Assert.Contains((await outra.GetFromJsonAsync<ProjetoDeDesignV1[]>("/api/design/projetos"))!, p => p.Id == versao.Projeto);
        Assert.Equal(DesignApiTests.Png(semente: 21), await outra.GetByteArrayAsync(versao.Versao.Link));

    }

    [Fact]
    public async Task So_o_admin_grava_os_precos_a_leitura_e_anonima_e_o_checkout_usa_o_preco_gravado()
    {
        var admin = await _api.AdminAsync();
        var (dev, _) = await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Empresa A");
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestor.a");
        var anonimo = _api.CreateClient();

        // Sem preço gravado: a lista vazia e o checkout 409 (preco-indefinido).
        Assert.Empty((await anonimo.GetFromJsonAsync<PrecosDosPlanosV1>("/api/planos/precos"))!.Precos);
        var semPreco = await anonimo.PostAsJsonAsync("/api/pagamentos/checkout", new CheckoutV1("rui@solo.com", "Rui", PlanosV1.Pro, PlanosV1.Anual));
        Assert.Equal(HttpStatusCode.Conflict, semPreco.StatusCode);
        Assert.Contains(PlanosV1.CodigoPrecoIndefinido, await semPreco.Content.ReadAsStringAsync());

        // Só o admin grava: dev e gestor 403, anônimo 401.
        var precos = new AlteracaoDePrecosV1([new PrecoNovoV1(PlanosV1.Pro, PlanosV1.Anual, 990m), new PrecoNovoV1(PlanosV1.Pro, PlanosV1.Mensal, 99.90m)]);
        Assert.Equal(HttpStatusCode.Forbidden, (await dev.PutAsJsonAsync("/api/planos/precos", precos)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await gestor.PutAsJsonAsync("/api/planos/precos", precos)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonimo.PutAsJsonAsync("/api/planos/precos", precos)).StatusCode);
        Assert.Empty((await anonimo.GetFromJsonAsync<PrecosDosPlanosV1>("/api/planos/precos"))!.Precos);

        // O valor positivo, até duas casas, plano e periodicidade conhecidos: o resto é 400.
        foreach (var invalido in new[] { 0m, -10m, 10.123m })
            Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync("/api/planos/precos",
                new AlteracaoDePrecosV1([new PrecoNovoV1(PlanosV1.Pro, PlanosV1.Mensal, invalido)]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync("/api/planos/precos",
            new AlteracaoDePrecosV1([new PrecoNovoV1("ouro", PlanosV1.Mensal, 10m)]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync("/api/planos/precos",
            new AlteracaoDePrecosV1([new PrecoNovoV1(PlanosV1.Pro, "semanal", 10m)]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync("/api/planos/precos", new AlteracaoDePrecosV1([]))).StatusCode);

        var gravacao = await admin.PutAsJsonAsync("/api/planos/precos", precos);
        Assert.Equal(HttpStatusCode.OK, gravacao.StatusCode);
        var gravados = (await gravacao.Content.ReadFromJsonAsync<PrecosDosPlanosV1>())!.Precos;
        Assert.Equal(new (string, string, decimal, string?)[] { (PlanosV1.Pro, PlanosV1.Mensal, 99.90m, "admin"), (PlanosV1.Pro, PlanosV1.Anual, 990m, "admin") },
            gravados.Select(p => (p.Plano, p.Periodicidade, p.Valor, p.AlteradoPor)));

        // A leitura anônima traz os valores, sem o login de quem gravou.
        var publicos = (await anonimo.GetFromJsonAsync<PrecosDosPlanosV1>("/api/planos/precos"))!.Precos;
        Assert.Equal(new[] { 99.90m, 990m }, publicos.Select(p => p.Valor));
        Assert.All(publicos, p => Assert.Null(p.AlteradoPor));
        Assert.All(publicos, p => Assert.Equal(PlanosV1.Moeda, p.Moeda));

        // O checkout cobra o gravado, e um "valor" mandado pelo cliente é ignorado.
        var comValorDoCliente = await anonimo.PostAsync("/api/pagamentos/checkout", new StringContent(
            """{ "email": "rui@solo.com", "nome": "Rui", "plano": "pro", "periodicidade": "anual", "valor": 1 }""", Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.OK, comValorDoCliente.StatusCode);
        var criado = (await comValorDoCliente.Content.ReadFromJsonAsync<CheckoutCriadoV1>())!;
        Assert.Equal((PlanosV1.Pro, PlanosV1.Anual, (decimal?)990m), (criado.Plano, criado.Periodicidade, criado.Valor));
        Assert.Equal(HttpStatusCode.BadRequest, (await anonimo.PostAsJsonAsync("/api/pagamentos/checkout",
            new CheckoutV1("rui@solo.com", "Rui", PlanosV1.Pro, "semanal"))).StatusCode);

        // A compra aprovada de antes do reajuste: a conta nasce no Pro, e o reajuste não reprocessa nem muda a cobrança feita.
        Assert.Equal(HttpStatusCode.OK, (await AvisarAsync(new AvisoDoGatewayV1("evt-1", TiposDeAviso.PagamentoAprovado,
            new DadosDoAvisoV1("rui@solo.com", "Rui", "sub-1", PlanosV1.Pro)))).StatusCode);
        Assert.Equal(PlanosV1.Pro, (await admin.GetFromJsonAsync<UsuarioDoPlanoV1[]>("/api/planos"))!.Single(u => u.Login == "rui@solo.com").Plano);
        var eventosAntes = Eventos();

        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync("/api/planos/precos",
            new AlteracaoDePrecosV1([new PrecoNovoV1(PlanosV1.Pro, PlanosV1.Anual, 1090m)]))).StatusCode);
        Assert.Equal(eventosAntes, Eventos());
        // O reenvio do mesmo aviso continua inofensivo depois do reajuste.
        Assert.Equal(HttpStatusCode.OK, (await AvisarAsync(new AvisoDoGatewayV1("evt-1", TiposDeAviso.PagamentoAprovado,
            new DadosDoAvisoV1("rui@solo.com", "Rui", "sub-1", PlanosV1.Pro)))).StatusCode);
        Assert.Equal(eventosAntes, Eventos());

        // A compra nova (e a próxima renovação, que passa pelo checkout do gateway) cobra o preço novo; o mensal ficou.
        var depois = (await (await anonimo.PostAsJsonAsync("/api/pagamentos/checkout", new CheckoutV1("lia@solo.com", "Lia", PlanosV1.Pro, PlanosV1.Anual)))
            .Content.ReadFromJsonAsync<CheckoutCriadoV1>())!;
        Assert.Equal(1090m, depois.Valor);
        Assert.Equal(new[] { 99.90m, 1090m }, (await anonimo.GetFromJsonAsync<PrecosDosPlanosV1>("/api/planos/precos"))!.Precos.Select(p => p.Valor));
    }

    /// <summary>
    /// A recompra pelo gateway nunca rebaixa quem o admin passou ao Pro: o aviso com o valor antigo do site (individual-*), o aviso
    /// sem plano e o aviso "basico" deixam o Pro; só o admin rebaixa. O Básico que compra o Pro sobe, com a auditoria "pagamento".
    /// </summary>
    [Fact]
    public async Task O_aviso_de_pagamento_nao_rebaixa_quem_o_admin_passou_ao_pro()
    {
        var admin = await _api.AdminAsync();
        Assert.Equal(HttpStatusCode.OK, (await AvisarAsync(new AvisoDoGatewayV1("evt-a", TiposDeAviso.PagamentoAprovado,
            new DadosDoAvisoV1("rui@solo.com", "Rui", "sub-1", "individual-mensal")))).StatusCode);
        UsuarioDoPlanoV1 Rui(UsuarioDoPlanoV1[] lista) => lista.Single(u => u.Login == "rui@solo.com");
        var rui = Rui((await admin.GetFromJsonAsync<UsuarioDoPlanoV1[]>("/api/planos"))!);
        Assert.Equal(PlanosV1.Basico, rui.Plano);

        Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, rui.Id, PlanosV1.Pro)).StatusCode);
        var n = 0;
        foreach (var plano in new string?[] { "individual-mensal", "individual-anual", null, PlanosV1.Basico })
        {
            Assert.Equal(HttpStatusCode.OK, (await AvisarAsync(new AvisoDoGatewayV1($"evt-renova-{n++}", TiposDeAviso.PagamentoAprovado,
                new DadosDoAvisoV1("rui@solo.com", "Rui", "sub-1", plano)))).StatusCode);
            var depois = Rui((await admin.GetFromJsonAsync<UsuarioDoPlanoV1[]>("/api/planos"))!);
            Assert.Equal((plano, PlanosV1.Pro, "admin"), (plano, depois.Plano, depois.AlteradoPor));
        }

        // O admin rebaixa; a recompra do Pro sobe de novo, com a auditoria do pagamento.
        Assert.Equal(HttpStatusCode.OK, (await PlanoAsync(admin, rui.Id, PlanosV1.Basico)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await AvisarAsync(new AvisoDoGatewayV1("evt-pro", TiposDeAviso.PagamentoAprovado,
            new DadosDoAvisoV1("rui@solo.com", "Rui", "sub-1", PlanosV1.Pro)))).StatusCode);
        var comprado = Rui((await admin.GetFromJsonAsync<UsuarioDoPlanoV1[]>("/api/planos"))!);
        Assert.Equal((PlanosV1.Pro, "pagamento"), (comprado.Plano, comprado.AlteradoPor));
    }

    private (int Eventos, int Empresas, string? Assinatura) Eventos()
    {
        using var escopo = _api.Services.CreateScope();
        var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
        return (db.EventosDePagamento.Count(), db.Empresas.Count(e => e.Individual), db.Empresas.Where(e => e.Individual).Select(e => e.AssinaturaExterna).FirstOrDefault());
    }

    private async Task<HttpResponseMessage> AvisarAsync(AvisoDoGatewayV1 aviso)
    {
        var corpo = JsonSerializer.Serialize(aviso, Web);
        using var pedido = new HttpRequestMessage(HttpMethod.Post, "/api/pagamentos/webhook") { Content = new StringContent(corpo, Encoding.UTF8, "application/json") };
        pedido.Headers.Add(RegrasDoGateway.Cabecalho, RegrasDoGateway.Assinar(ApiDeTeste.SegredoDoWebhook, corpo, DateTimeOffset.UtcNow));
        return await _api.CreateClient().SendAsync(pedido);
    }
}
