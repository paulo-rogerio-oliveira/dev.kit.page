using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using DevKitPage.Contracts.V1;
using DevKitPage.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Api.Tests;

public sealed partial class ArtefatosApiTests
{
    [Theory]
    [InlineData("agente-pendente", "fila", "skill pacote-x: pendente da etapa com agente")]
    [InlineData("falhou", "preparacao", "Não foi possível consultar o repositório")]
    public async Task Motivo_pendente_ou_falho_persiste_sem_link_e_preparacao_pode_resolver_origem(string estado, string etapa, string motivo)
    {
        var (ana, bia, _, projeto) = await CenarioAsync();
        var id = Guid.NewGuid().ToString("N");
        var a = new ResultadoDoPedidoDeArtefatosV1(101, projeto, "pacote", "https://github.com/acme/app-desktop",
            etapa == "preparacao" ? "" : Sha, "gerando", "", null, "", 0, "", motivo, DateTimeOffset.UtcNow,
            Ciclo: new(estado, etapa, "", 0, "feature/dev/projeto-controle-v4", "pacote", id));
        var pedido = new PedidoDeArtefatosV1(id, projeto, DateTimeOffset.UtcNow, [a]);
        var rota = $"https://localhost/api/projetos/{projeto}/artefatos/pedidos/{id}";
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, pedido)).StatusCode);
        var lido = (await bia.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!;
        Assert.Equal((estado, motivo, ""), (lido.Resultados[0].Estado, lido.Resultados[0].Detalhe, lido.Resultados[0].Link));
        using var escopo = _api.Services.CreateScope();
        var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
        var persistido = System.Text.Json.JsonSerializer.Deserialize<PedidoDeArtefatosV1>((await db.PedidosDeArtefatos.SingleAsync()).Conteudo)!;
        Assert.Equal(motivo, persistido.Resultados[0].Detalhe);
        var semMotivo = pedido with { Resultados = [a with { Detalhe = "" }] };
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PutAsJsonAsync(rota, semMotivo)).StatusCode);
        if (etapa == "preparacao")
        {
            var resolvido = pedido with { Resultados = [a with { Sha = Sha, Ciclo = a.Ciclo! with { Estado = "enfileirado", Etapa = "fila", ComandoId = 1 } }] };
            Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, resolvido)).StatusCode);
            Assert.Equal(Sha, (await ana.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!.Resultados[0].Sha);
        }
    }

    [Theory]
    [InlineData("pacote", "envio-pendente")]
    [InlineData("preview", "registro-pendente")]
    public async Task Pedido_preserva_publicacao_concluida_contra_snapshot_atrasado_do_mesmo_comando(string tipo, string pendencia)
    {
        var (ana, _, _, projeto) = await CenarioAsync();
        var envio = tipo == "pacote"
            ? await ana.PostAsync($"/api/projetos/{projeto}/artefatos", Pacote(Zip()))
            : await ana.PostAsJsonAsync($"/api/projetos/{projeto}/artefatos", new PreviewDoProjetoV1(
                "https://github.com/acme/portal-web", Sha, "https://portal.azurestaticapps.net", "controle-v4"));
        Assert.Equal(HttpStatusCode.Created, envio.StatusCode);
        var publicacao = (await envio.Content.ReadFromJsonAsync<ArtefatoV1>())!;
        var id = Guid.NewGuid().ToString("N");
        var rota = $"https://localhost/api/projetos/{projeto}/artefatos/pedidos/{id}";
        var pendente = new ResultadoDoPedidoDeArtefatosV1(101, projeto, tipo, publicacao.Repositorio, Sha,
            "pronto", "", null, "", 0, publicacao.Ambiente, "Aguardando registro", DateTimeOffset.UtcNow,
            Ciclo: new(pendencia, "envio", "recibo-10", 10, "feature/dev/projeto-controle-v4", tipo, id));
        var pedido = new PedidoDeArtefatosV1(id, projeto, pendente.CriadoEm, [pendente]);
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, pedido)).StatusCode);
        var inicial = (await ana.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!;
        Assert.Equal("publicacao-pendente", inicial.Estado);
        Assert.Equal(0, Assert.Single(inicial.Resultados).IdRemoto);
        Assert.Empty(inicial.Resultados[0].Link);

        var concluido = pendente with { IdRemoto = publicacao.Id, Hash = publicacao.Hash, Tamanho = publicacao.Tamanho,
            ValidoAte = publicacao.ExpiraEm, TerminadoEm = DateTimeOffset.UtcNow, Detalhe = "Publicação concluída",
            Ciclo = pendente.Ciclo! with { Estado = "publicado", Etapa = "concluido" } };
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, pedido with { Resultados = [concluido] })).StatusCode);
        await ConferirPublicadoAsync(concluido);

        // Outro executor pode ter lido o pedido completo antes de a publicação terminar.
        foreach (var estado in new[] { pendencia, "enfileirando", "enfileirado", "gerando", "local-pronto", "falhou" })
        {
            var atrasado = pendente with { Ciclo = pendente.Ciclo! with { Estado = estado } };
            Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, pedido with { Resultados = [atrasado] })).StatusCode);
            await ConferirPublicadoAsync(concluido);
        }

        // Uma tentativa posterior continua podendo avançar; snapshots da tentativa anterior não a desfazem.
        var posterior = pendente with { Ciclo = pendente.Ciclo! with { ComandoId = 11, Recibo = "recibo-11" } };
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, pedido with { Resultados = [posterior] })).StatusCode);
        Assert.Equal("publicacao-pendente", (await ana.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!.Estado);
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, pedido with { Resultados = [concluido] })).StatusCode);
        var atual = Assert.Single((await ana.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!.Resultados);
        Assert.Equal((pendencia, 11L, "recibo-11"), (atual.Estado, atual.Ciclo!.ComandoId, atual.Ciclo.Recibo));
        var final = concluido with { Ciclo = concluido.Ciclo! with { ComandoId = 11, Recibo = "recibo-11" } };
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, pedido with { Resultados = [final] })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, pedido with { Resultados = [posterior] })).StatusCode);
        await ConferirPublicadoAsync(final);

        using var escopo = _api.Services.CreateScope();
        var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
        var persistido = System.Text.Json.JsonSerializer.Deserialize<PedidoDeArtefatosV1>((await db.PedidosDeArtefatos.SingleAsync()).Conteudo)!;
        Assert.Equal(final, Assert.Single(persistido.Resultados));
        Assert.Single(await db.ArtefatosDosProjetos.ToArrayAsync());

        async Task ConferirPublicadoAsync(ResultadoDoPedidoDeArtefatosV1 esperado)
        {
            var lido = (await ana.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!;
            Assert.Equal("publicado", lido.Estado);
            var a = Assert.Single(lido.Resultados);
            Assert.Equal((esperado.Id, esperado.IdRemoto, esperado.Hash, esperado.Tamanho, esperado.TerminadoEm, esperado.Detalhe, esperado.Ciclo),
                (a.Id, a.IdRemoto, a.Hash, a.Tamanho, a.TerminadoEm, a.Detalhe, a.Ciclo));
            Assert.StartsWith("https://", a.Link);
            if (tipo == "pacote")
                Assert.Equal(publicacao.Hash, Convert.ToHexStringLower(SHA256.HashData(await _api.CreateClient().GetByteArrayAsync(a.Link))));
            else
                Assert.Equal(publicacao.Link, a.Link);
        }
    }

    [Fact]
    public async Task Pedido_agrupa_resultados_conserva_download_ACL_ids_e_retry_apos_falha_parcial()
    {
        var (ana, bia, caio, projeto) = await CenarioAsync();
        var upload = (await (await ana.PostAsync($"/api/projetos/{projeto}/artefatos", Pacote(Zip()))).Content.ReadFromJsonAsync<ArtefatoV1>())!;
        var id = Guid.NewGuid().ToString("N");
        var resultado = new ResultadoDoPedidoDeArtefatosV1(101, projeto, "pacote", upload.Repositorio, Sha, "pronto",
            @"C:\local\nao-publicar.zip", upload.ExpiraEm, upload.Hash, upload.Tamanho, "", "Pacote publicado", DateTimeOffset.UtcNow,
            IdRemoto: upload.Id, Ciclo: new("publicado", "concluido", "recibo-1", 1, "feature/dev/projeto-controle-v4", "pacote", id));
        var falha = resultado with { Id = 102, Tipo = "preview", Repositorio = "https://github.com/acme/portal-web", Sha = new string('a', 40),
            Situacao = "falhou", IdRemoto = 0, ValidoAte = null, Detalhe = "Build interrompido", Ciclo = new("falhou", "compilacao", "recibo-2", 2) };
        var semProdutor = falha with { Id = 103, Repositorio = "https://github.com/acme/lib", Tipo = "", Sha = new string('b', 40),
            Situacao = "nao-aplicavel", Detalhe = "Biblioteca sem produtor suportado.", Ciclo = new("nao-aplicavel", "deteccao") };
        var pedido = new PedidoDeArtefatosV1(id, projeto, DateTimeOffset.UtcNow, [resultado, falha, semProdutor]);
        // TestServer não usa rede/TLS; a URI HTTPS exercita o esquema público recebido pela API.
        var rota = $"https://localhost/api/projetos/{projeto}/artefatos/pedidos/{id}";

        Assert.Equal(HttpStatusCode.Forbidden, (await bia.PutAsJsonAsync(rota, pedido)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await caio.PutAsJsonAsync(rota, pedido)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, pedido)).StatusCode);
        var lido = (await bia.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!;
        Assert.Equal("parcial", lido.Estado);
        Assert.Equal(pedido.Resultados.Select(a => (a.Id, a.Sha, a.Repositorio, a.Tipo)), lido.Resultados.Select(a => (a.Id, a.Sha, a.Repositorio, a.Tipo)));
        Assert.Equal("nao-aplicavel", lido.Resultados[2].Estado);
        Assert.Equal(semProdutor.Detalhe, lido.Resultados[2].Detalhe);
        Assert.StartsWith("https://", lido.Resultados[0].Link);
        Assert.Empty(lido.Resultados[1].Link);
        Assert.Empty(lido.Resultados[2].Link);
        Assert.Equal(upload.Hash, Convert.ToHexStringLower(SHA256.HashData(await _api.CreateClient().GetByteArrayAsync(lido.Resultados[0].Link))));
        Assert.Equal(HttpStatusCode.NotFound, (await caio.GetAsync(rota)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.CreateClient().GetAsync(rota)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, pedido)).StatusCode);

        var retomado = pedido with { Resultados = [resultado, falha with { Situacao = "gerando", Ciclo = falha.Ciclo! with { Estado = "enfileirado", ComandoId = 3 } }, semProdutor] };
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, retomado)).StatusCode);
        var estado = (await ana.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!;
        Assert.Equal("em-andamento", estado.Estado);
        Assert.Equal(upload.Id, estado.Resultados[0].IdRemoto);
        // Snapshot antigo não desfaz a retomada (comando 3) nem duplica o pacote publicado.
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, pedido)).StatusCode);
        Assert.Equal("enfileirado", (await ana.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!.Resultados[1].Estado);
        using var escopo = _api.Services.CreateScope();
        var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
        Assert.Single(await db.PedidosDeArtefatos.ToArrayAsync());
        Assert.Single(await db.ArtefatosDosProjetos.ToArrayAsync());
        Assert.DoesNotContain("C:\\local", (await db.PedidosDeArtefatos.SingleAsync()).Conteudo, StringComparison.Ordinal);

        var mutacao = pedido with { Resultados = [resultado with { Sha = new string('f', 40) }, falha, semProdutor] };
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PutAsJsonAsync(rota, mutacao)).StatusCode);
        Assert.Equal(Sha, (await ana.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!.Resultados[0].Sha);
        var outroBranch = pedido with { Resultados = [resultado with { Ciclo = resultado.Ciclo! with { Branch = "outro-branch" } }, falha, semProdutor] };
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PutAsJsonAsync(rota, outroBranch)).StatusCode);
    }

    /// <summary>
    /// (projeto visual, item 7) A API e o front do MESMO repositório geram o pacote e a prévia no mesmo pedido: a API aceita os
    /// dois resultados (a origem é o repositório e o tipo), guarda a prévia local sem link nenhum — nem o endereço 127.0.0.1 nem o
    /// caminho local que um cliente mande — e continua recusando o mesmo tipo repetido no mesmo repositório.
    /// </summary>
    [Fact]
    public async Task Pedido_aceita_o_pacote_e_a_previa_do_mesmo_repositorio_sem_link_local_e_recusa_o_tipo_repetido()
    {
        var (ana, bia, _, projeto) = await CenarioAsync();
        var id = Guid.NewGuid().ToString("N");
        var rota = $"https://localhost/api/projetos/{projeto}/artefatos/pedidos/{id}";
        var pacote = new ResultadoDoPedidoDeArtefatosV1(201, projeto, "pacote", "https://github.com/acme/dev.kit.page", Sha, "gerando", "", null, "",
            0, "", "Na fila do executor delegado.", DateTimeOffset.UtcNow,
            Ciclo: new("enfileirado", "fila", "recibo-201", 1, "feature/dev/projeto-controle-v4", "pacote", id));
        var previa = pacote with { Id = 202, Tipo = "preview", Situacao = "pronto", Link = "http://127.0.0.1:51234/",
            Detalhe = "O app serve web/dist numa porta local e abre no navegador · sem URL da API de teste, abre com o aviso “API não configurada”",
            Ciclo = new("local-pronto", "local-pronto", "recibo-202", 2, "feature/dev/projeto-controle-v4", "preview", id),
            Produtor = new ProdutorDoArtefatoV1("Vite", "previa", "nativo") };
        var pedido = new PedidoDeArtefatosV1(id, projeto, DateTimeOffset.UtcNow, [pacote, previa]);

        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota, pedido)).StatusCode);

        var lido = (await bia.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!;
        Assert.Equal(new[] { ("pacote", "enfileirado"), ("preview", "local-pronto") }, lido.Resultados.Select(a => (a.Tipo, a.Estado)));
        Assert.All(lido.Resultados, a => Assert.Equal("https://github.com/acme/dev.kit.page", a.Repositorio));
        Assert.Empty(lido.Resultados[1].Link);
        Assert.Equal(("Vite", "previa"), (lido.Resultados[1].Produtor!.Nome, lido.Resultados[1].Produtor!.Tipo));
        using (var escopo = _api.Services.CreateScope())
        {
            var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
            Assert.DoesNotContain("127.0.0.1", (await db.PedidosDeArtefatos.SingleAsync()).Conteudo, StringComparison.Ordinal);
        }

        var repetido = new PedidoDeArtefatosV1(Guid.NewGuid().ToString("N"), projeto, DateTimeOffset.UtcNow,
            [pacote with { Id = 301 }, pacote with { Id = 302, Repositorio = "https://github.com/ACME/dev.kit.page" }]);
        var recusa = await ana.PutAsJsonAsync($"https://localhost/api/projetos/{projeto}/artefatos/pedidos/{repetido.Id}", repetido);
        Assert.Equal(HttpStatusCode.BadRequest, recusa.StatusCode);
        Assert.Contains("o repositório e o tipo", (await recusa.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("detail").GetString(),
            StringComparison.Ordinal);
    }

    [Fact]
    public async Task Pedido_antigo_individual_mantem_download_e_retencao_na_leitura_agrupada()
    {
        var (ana, _, _, projeto) = await CenarioAsync();
        var upload = (await (await ana.PostAsync($"/api/projetos/{projeto}/artefatos", Pacote(Zip()))).Content.ReadFromJsonAsync<ArtefatoV1>())!;
        var rota = $"/api/projetos/{projeto}/artefatos/pedidos/{upload.Id}";
        var singleton = (await ana.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!;
        Assert.Equal("publicado", singleton.Estado);
        Assert.Equal(upload.Id, Assert.Single(singleton.Resultados).IdRemoto);
        Assert.NotEmpty(await _api.CreateClient().GetByteArrayAsync(singleton.Resultados[0].Link));
        using (var escopo = _api.Services.CreateScope())
        {
            var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
            (await db.ArtefatosDosProjetos.SingleAsync()).RetidoAteUtc = DateTime.UtcNow.AddDays(-1);
            await db.SaveChangesAsync();
        }
        var expirado = (await ana.GetFromJsonAsync<PedidoDeArtefatosV1>(rota))!;
        Assert.Equal("expirado", expirado.Estado);
        Assert.Empty(Assert.Single(expirado.Resultados).Link);
        Assert.Empty((await ana.GetFromJsonAsync<ArtefatoV1[]>($"/api/projetos/{projeto}/artefatos"))!);
    }
}
