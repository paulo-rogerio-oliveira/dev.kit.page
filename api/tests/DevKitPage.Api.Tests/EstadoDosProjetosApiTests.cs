using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using DevKitPage.Infrastructure;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace DevKitPage.Api.Tests;

/// <summary>
/// O estado do projeto e a execução por uma máquina (new-sync, item 8), pelas rotas reais: o contrato do dev.kit instalado, o acesso de
/// cada papel, a disputa entre duas máquinas, o que não sai da máquina e a API publicada antes do script do banco.
/// </summary>
public sealed class EstadoDosProjetosApiTests : IDisposable
{
    private const string Repo = "https://github.com/acme/portal";
    private static readonly string Sha = new('a', 40);
    private readonly ApiDeTeste _api = new();
    public void Dispose() => _api.Dispose();

    /// <summary>O envio do dev.kit instalado hoje, em texto: nenhum campo novo.</summary>
    private static string EnvioAntigo(string descricao, int? versao = null, string slug = "portal") => $$"""
        {"slug":"{{slug}}","nome":"Portal","nivel":"usuario","time":"","repositorios":["{{Repo}}"],"branch":"feature/dev/projeto-portal",
         "semanaConvertida":false,"definicao":"O que fazer","anexos":[],"autonomia":true,"paralelismo":2,"destinoDaPr":"main",
         "situacao":"aprovado","versao":{{(versao is null ? "null" : versao.ToString())}},
         "itens":[{"numero":1,"titulo":"Item 1","descricao":{{JsonSerializer.Serialize(descricao)}},"fluxo":"6","repositorios":["{{Repo}}"],"componentes":["Core"],"dependencias":[],"onda":1,"workItemId":0,"situacao":"rodando"},
                  {"numero":2,"titulo":"Item 2","descricao":"Curta","fluxo":"6","repositorios":["{{Repo}}"],"componentes":["Core"],"dependencias":[1],"onda":2,"workItemId":0,"situacao":"planejado"}]}
        """;

    private static StringContent Json(string texto) => new(texto, Encoding.UTF8, "application/json");

    private static async Task<ProjetoV1> ProjetoAsync(HttpClient dono, string descricao = "Descrição", string slug = "portal")
    {
        var resposta = await dono.PutAsync("/api/projetos", Json(EnvioAntigo(descricao, slug: slug)));
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        return (await resposta.Content.ReadFromJsonAsync<ProjetoV1>())!;
    }

    private static EnvioDoEstadoV1 Estado(int? versao = 0) => new(versao, [new(Repo, "main", Sha)], true, "abrindo-prs",
        [new(Repo, 7, "https://github.com/acme/portal/pull/7", EstadoDoProjetoContratoV1.PrEmConflito, "main", Sha)],
        [new(1, "feature/dev/projeto-portal-item-1", [new(Repo, Sha, null)], 92, "Rotas prontas.", true)]);

    private static async Task<string> DetalheAsync(HttpResponseMessage resposta)
        => JsonNode.Parse(await resposta.Content.ReadAsStringAsync())!["detail"]!.GetValue<string>();

    private static async Task<T> AtualAsync<T>(HttpResponseMessage resposta)
        => JsonNode.Parse(await resposta.Content.ReadAsStringAsync())!["atual"].Deserialize<T>(new JsonSerializerOptions(JsonSerializerDefaults.Web))!;

    [Fact]
    public async Task O_dev_kit_instalado_envia_e_baixa_igual_e_nao_apaga_o_estado()
    {
        var admin = await _api.AdminAsync();
        var projeto = await ProjetoAsync(admin);
        var rota = $"/api/projetos/{projeto.Id}";

        // Sem estado gravado a leitura já responde, na versão 0.
        var vazio = (await admin.GetFromJsonAsync<EstadoDoProjetoV1>(rota + "/estado"))!;
        Assert.Equal((0, false, "", 0, ""), (vazio.Versao, vazio.Priorizado, vazio.Fase, vazio.Execucao.Versao, vazio.Execucao.MaquinaId));

        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync(rota + "/estado", Estado())).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync(rota + "/execucao", new PedidoDeExecucaoV1("m-casa", "Casa", 0))).StatusCode);

        // O estado não disputa a versão do plano: o envio antigo segue com a versão que leu, e não apaga o estado nem a execução.
        var regravado = await admin.PutAsync(rota, Json(EnvioAntigo("Descrição nova", projeto.Versao)));
        Assert.Equal(HttpStatusCode.OK, regravado.StatusCode);
        var estado = (await admin.GetFromJsonAsync<EstadoDoProjetoV1>(rota + "/estado"))!;
        Assert.Equal((1, true, "abrindo-prs", "m-casa", "Casa"), (estado.Versao, estado.Priorizado, estado.Fase, estado.Execucao.MaquinaId, estado.Execucao.Apelido));
        Assert.Equal(EstadoDoProjetoContratoV1.PrEmConflito, Assert.Single(estado.PullRequests).Situacao);
        var item = Assert.Single(estado.Itens);
        Assert.Equal((1, 92, "Rotas prontas.", true, Sha), (item.Numero, item.Nota, item.Resumo, item.TrabalhoNaoEnviado, Assert.Single(item.Commits!).ShaEnviado));

        // As leituras do plano não ganharam campo nenhum: são exatamente as que o cliente instalado conhece.
        var lido = JsonNode.Parse(await admin.GetStringAsync(rota))!.AsObject();
        Assert.Equal(["id", "slug", "nome", "nivel", "time", "repositorios", "branch", "semanaConvertida", "definicao", "anexos", "autonomia", "paralelismo",
            "destinoDaPr", "situacao", "versao", "autor", "atualizadoEm", "itens", "podeApagar", "featureId", "epicId", "iteracao", "board", "branchesDasTasks",
            "alteradoEm", "papel", "baseDoBranch", "fluxoPadrao", "agente", "modelo", "modelos", "politicaDeFinalizacao", "skillDoPacote", "skillsDoPacote",
            "configuracaoDoPacote", "nivelNoBoard", "estadosNoBoard", "disparadoEm", "produtos"], lido.Select(p => p.Key));
        Assert.Equal("Descrição nova", lido["itens"]![0]!["descricao"]!.GetValue<string>());
    }

    [Fact]
    public async Task O_plano_com_descricoes_longas_sobe_e_volta_igual_e_o_excesso_diz_o_item_o_campo_e_o_limite()
    {
        var admin = await _api.AdminAsync();
        var longa = string.Concat(Enumerable.Range(1, 400).Select(i => $"{i}. Ação \"ç\" <b>\n"))[..4999] + ".";
        Assert.Equal(5000, longa.Length);
        var projeto = await ProjetoAsync(admin, longa);
        Assert.Equal(longa, projeto.Itens[0].Descricao);
        Assert.Equal(longa, (await admin.GetFromJsonAsync<ProjetoV1>($"/api/projetos/{projeto.Id}"))!.Itens[0].Descricao);
        Assert.Equal(longa, Assert.Single((await admin.GetFromJsonAsync<ProjetoV1[]>("/api/projetos"))!).Itens[0].Descricao);

        var noLimite = await admin.PutAsync($"/api/projetos/{projeto.Id}", Json(EnvioAntigo(new string('d', 20000), projeto.Versao)));
        Assert.Equal(HttpStatusCode.OK, noLimite.StatusCode);
        var atual = (await noLimite.Content.ReadFromJsonAsync<ProjetoV1>())!;
        var acima = await admin.PutAsync($"/api/projetos/{projeto.Id}", Json(EnvioAntigo(new string('d', 20001), atual.Versao)));
        Assert.Equal(HttpStatusCode.BadRequest, acima.StatusCode);
        Assert.Equal("Item 1, descricao: tem 20001 caracteres; o limite é 20000.", await DetalheAsync(acima));
    }

    [Fact]
    public async Task Duas_maquinas_pedem_ao_mesmo_tempo_uma_ganha_e_a_outra_recebe_quem_esta_com_ela()
    {
        var admin = await _api.AdminAsync();
        for (var rodada = 0; rodada < 5; rodada++)
        {
            var projeto = await ProjetoAsync(admin, slug: $"disputa-{rodada}");
            var rota = $"/api/projetos/{projeto.Id}/execucao";
            // A primeira disputa cria a linha; a segunda parte da linha liberada: os dois caminhos da troca atômica.
            foreach (var versao in new[] { 0, 2 })
            {
                var respostas = await Task.WhenAll(new[] { "casa", "trabalho", "notebook" }.Select(m
                    => admin.PutAsJsonAsync(rota, new PedidoDeExecucaoV1($"m-{m}", m, versao))));
                var ganhou = (await Assert.Single(respostas, r => r.StatusCode == HttpStatusCode.OK).Content.ReadFromJsonAsync<ExecucaoDoProjetoV1>())!;
                Assert.Equal(versao + 1, ganhou.Versao);
                foreach (var perdeu in respostas.Where(r => r.StatusCode != HttpStatusCode.OK))
                {
                    Assert.Equal(HttpStatusCode.Conflict, perdeu.StatusCode);
                    var atual = await AtualAsync<ExecucaoDoProjetoV1>(perdeu);
                    Assert.Equal((ganhou.MaquinaId, ganhou.Apelido, ganhou.Versao), (atual.MaquinaId, atual.Apelido, atual.Versao));
                }
                Assert.Equal(ganhou, (await admin.GetFromJsonAsync<EstadoDoProjetoV1>($"/api/projetos/{projeto.Id}/estado"))!.Execucao);
                if (versao == 0)
                    Assert.Equal(HttpStatusCode.OK, (await admin.DeleteAsync(rota + "?versao=1")).StatusCode);
            }
        }
    }

    [Fact]
    public async Task A_execucao_repete_sem_conflito_troca_com_a_versao_lida_e_libera()
    {
        var admin = await _api.AdminAsync();
        var projeto = await ProjetoAsync(admin);
        var rota = $"/api/projetos/{projeto.Id}/execucao";
        async Task<ExecucaoDoProjetoV1> OkAsync(Task<HttpResponseMessage> chamada)
        {
            var resposta = await chamada;
            Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
            return (await resposta.Content.ReadFromJsonAsync<ExecucaoDoProjetoV1>())!;
        }

        var primeira = await OkAsync(admin.PutAsJsonAsync(rota, new PedidoDeExecucaoV1("m-casa", "Casa", 0)));
        Assert.Equal((1, "m-casa"), (primeira.Versao, primeira.MaquinaId));
        Assert.NotNull(primeira.DesdeEm);
        // A resposta perdida: a mesma máquina repete o pedido com a versão velha e recebe o que está gravado.
        Assert.Equal(primeira, await OkAsync(admin.PutAsJsonAsync(rota, new PedidoDeExecucaoV1("m-casa", "Casa", 0))));

        // Quem leu a versão atual traz a execução para a outra máquina; a primeira descobre no conflito.
        Assert.Equal((2, "m-trabalho"), await OkAsync(admin.PutAsJsonAsync(rota, new PedidoDeExecucaoV1("m-trabalho", "Trabalho", 1))) is var t ? (t.Versao, t.MaquinaId) : default);
        var perdida = await admin.PutAsJsonAsync(rota, new PedidoDeExecucaoV1("m-casa", "Casa", 1));
        Assert.Equal(HttpStatusCode.Conflict, perdida.StatusCode);
        Assert.Contains("Trabalho", await DetalheAsync(perdida));

        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync(rota + "?versao=1")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.DeleteAsync(rota)).StatusCode);
        var livre = await OkAsync(admin.DeleteAsync(rota + "?versao=2"));
        Assert.Equal((3, "", (DateTimeOffset?)null), (livre.Versao, livre.MaquinaId, livre.DesdeEm));
        Assert.Equal(4, (await OkAsync(admin.PutAsJsonAsync(rota, new PedidoDeExecucaoV1("m-casa", "Casa", 3)))).Versao);
    }

    [Fact]
    public async Task O_estado_exige_a_versao_lida_preserva_o_que_nao_veio_e_so_aceita_item_do_plano()
    {
        var admin = await _api.AdminAsync();
        var projeto = await ProjetoAsync(admin);
        var rota = $"/api/projetos/{projeto.Id}/estado";
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync(rota, Estado())).StatusCode);

        var velho = await admin.PutAsJsonAsync(rota, Estado());
        Assert.Equal(HttpStatusCode.Conflict, velho.StatusCode);
        Assert.Equal(1, (await AtualAsync<EstadoDoProjetoV1>(velho)).Versao);

        var parcial = await admin.PutAsync(rota, Json("""{"versao":1,"itens":[{"numero":2,"branch":"feature/dev/projeto-portal-item-2"}]}"""));
        Assert.Equal(HttpStatusCode.OK, parcial.StatusCode);
        var estado = (await parcial.Content.ReadFromJsonAsync<EstadoDoProjetoV1>())!;
        Assert.Equal((2, true, "abrindo-prs", 1, 1), (estado.Versao, estado.Priorizado, estado.Fase, estado.Bases.Count, estado.PullRequests.Count));
        Assert.Equal([(1, (int?)92), (2, null)], estado.Itens.Select(i => (i.Numero, i.Nota)));

        var fora = await admin.PutAsJsonAsync(rota, new EnvioDoEstadoV1(2, Itens: [new(9, "x")]));
        Assert.Equal(HttpStatusCode.BadRequest, fora.StatusCode);
        Assert.Contains("item 9", await DetalheAsync(fora));

        // Dois envios ao mesmo tempo com a mesma versão: um grava, o outro relê.
        var juntos = await Task.WhenAll(Enumerable.Range(0, 4).Select(i => admin.PutAsJsonAsync(rota, new EnvioDoEstadoV1(2, Fase: $"fase-{i}"))));
        Assert.Single(juntos, r => r.StatusCode == HttpStatusCode.OK);
        Assert.Equal(3, juntos.Count(r => r.StatusCode == HttpStatusCode.Conflict));
    }

    [Fact]
    public async Task No_plano_renumerado_o_andamento_segue_o_item_e_o_numero_reaproveitado_comeca_sem_nota()
    {
        var admin = await _api.AdminAsync();
        var projeto = await ProjetoAsync(admin);
        var rota = $"/api/projetos/{projeto.Id}";
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync(rota + "/estado", Estado())).StatusCode);

        // O replanejamento pôs "Telas" no número 1 e levou o "Item 1", avaliado com 92, para o 2.
        var replanejado = EnvioAntigo("Descrição", projeto.Versao).Replace("\"Item 1\"", "\"Telas\"").Replace("\"Item 2\"", "\"Item 1\"");
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync(rota, Json(replanejado))).StatusCode);
        var lido = (await admin.GetFromJsonAsync<EstadoDoProjetoV1>(rota + "/estado"))!;
        var movido = Assert.Single(lido.Itens);
        Assert.Equal((2, 92, "Rotas prontas.", "feature/dev/projeto-portal-item-1", Sha),
            (movido.Numero, movido.Nota, movido.Resumo, movido.Branch, Assert.Single(movido.Commits!).ShaEnviado));

        // O item novo grava o andamento dele sem herdar nada, e o campo nulo segue preservando o do item que mudou de número.
        var gravado = await admin.PutAsJsonAsync(rota + "/estado", new EnvioDoEstadoV1(lido.Versao, Itens: [new(1, "feature/dev/telas"), new(2, Resumo: "Integrado.")]));
        Assert.Equal(HttpStatusCode.OK, gravado.StatusCode);
        Assert.Equal([(1, "feature/dev/telas", (int?)null, null), (2, "feature/dev/projeto-portal-item-1", 92, "Integrado.")],
            (await admin.GetFromJsonAsync<EstadoDoProjetoV1>(rota + "/estado"))!.Itens.Select(i => (i.Numero, i.Branch, i.Nota, i.Resumo)));
    }

    [Theory]
    [InlineData("""{"versao":0,"sessao":"abc"}""", "sessao")]
    [InlineData("""{"versao":0,"itens":[{"numero":1,"log":"saída do build"}]}""", "log")]
    [InlineData("""{"versao":0,"itens":[{"numero":1,"conversa":["oi"]}]}""", "conversa")]
    [InlineData("""{"versao":0,"bases":[{"repositorio":"r","branch":"main","sha":"x","pasta":"d"}]}""", "pasta")]
    [InlineData("""{"versao":0,"itens":[{"numero":1,"resumo":"Está em C:\\Projetos\\t_403"}]}""", "caminho de disco")]
    [InlineData("""{"versao":0,"itens":[{"numero":1,"branch":"/home/dev/portal"}]}""", "caminho de disco")]
    [InlineData("""{"versao":0,"itens":[{"numero":1,"resumo":"Está em /c/ProjetosGIT/t_403"}]}""", "caminho de disco")]
    [InlineData("""{"versao":0,"itens":[{"numero":1,"resumo":"Sessão 2656ba0475b1482b8a02c50c8f41592b"}]}""", "id de sessão")]
    [InlineData("""{"versao":0,"itens":[{"numero":1,"resumo":"token ghp_abcdefghijklmnopqrstuvwxyz0123456789"}]}""", "senha, token ou chave")]
    public async Task O_que_e_so_da_maquina_e_recusado_e_nada_e_gravado(string corpo, string motivo)
    {
        var admin = await _api.AdminAsync();
        var projeto = await ProjetoAsync(admin);
        var rota = $"/api/projetos/{projeto.Id}";
        var recusa = await admin.PutAsync(rota + "/estado", Json(corpo));
        Assert.Equal(HttpStatusCode.BadRequest, recusa.StatusCode);
        var detalhe = await DetalheAsync(recusa);
        Assert.Contains(motivo, detalhe);
        Assert.DoesNotContain("ghp_", detalhe);

        var execucao = await admin.PutAsync(rota + "/execucao", Json("""{"maquinaId":"m-casa","apelido":"C:\\PC","versao":0}"""));
        Assert.Equal(HttpStatusCode.BadRequest, execucao.StatusCode);
        Assert.Contains("apelido", await DetalheAsync(execucao));
        var estado = (await admin.GetFromJsonAsync<EstadoDoProjetoV1>(rota + "/estado"))!;
        Assert.Equal((0, 0), (estado.Versao, estado.Execucao.Versao));
    }

    [Fact]
    public async Task O_resumo_acima_do_limite_e_o_corpo_grande_sao_recusados()
    {
        var admin = await _api.AdminAsync();
        var rota = $"/api/projetos/{(await ProjetoAsync(admin)).Id}/estado";
        var longo = await admin.PutAsJsonAsync(rota, new EnvioDoEstadoV1(0, Itens: [new(1, Resumo: new string('r', 1001))]));
        Assert.Equal((HttpStatusCode.BadRequest, "item 1, resumo: tem 1001 caracteres; o limite é 1000."), (longo.StatusCode, await DetalheAsync(longo)));
        var grande = await admin.PutAsync(rota, Json($$"""{"versao":0,"fase":"{{new string('f', EstadoDoProjetoContratoV1.TamanhoMaximoDoCorpo)}}"}"""));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, grande.StatusCode);
    }

    /// <summary>Visitante, teste, individual no Básico, assinante, usuário de empresa (leitor e editor), gestor e admin.</summary>
    [Fact]
    public async Task Cada_papel_pelas_rotas_reais_so_dono_e_editor_gravam()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Acme");
        var (ana, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@acme.com");
        var (bia, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "bia@acme.com");
        var (caio, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "caio@acme.com");
        var (assinante, _) = await _api.UsuarioAsync(admin, "rui.assinante", Papeis.Dev);
        var (individual, _) = await _api.UsuarioAsync(admin, "eva.basico", Papeis.Dev);
        await _api.DefinirPlanoAsync("eva.basico", PlanosV1.Basico);
        var teste = await _api.ContaDeTesteAsync("teste@solo.com");
        var gestor = await _api.GestorAsync(admin, empresa.Id, "gestor@acme.com");

        var projeto = await ProjetoAsync(ana);
        var rota = $"/api/projetos/{projeto.Id}";
        async Task<(HttpStatusCode Ler, HttpStatusCode Gravar, HttpStatusCode Assumir, HttpStatusCode Liberar)> TentarAsync(HttpClient quem)
            => ((await quem.GetAsync(rota + "/estado")).StatusCode, (await quem.PutAsJsonAsync(rota + "/estado", Estado())).StatusCode,
                (await quem.PutAsJsonAsync(rota + "/execucao", new PedidoDeExecucaoV1("m-outra", "Outra", 0))).StatusCode, (await quem.DeleteAsync(rota + "/execucao?versao=0")).StatusCode);
        const HttpStatusCode N = HttpStatusCode.NotFound, F = HttpStatusCode.Forbidden, U = HttpStatusCode.Unauthorized, O = HttpStatusCode.OK;

        Assert.Equal((U, U, U, U), await TentarAsync(_api.CreateClient()));
        Assert.Equal((F, F, F, F), await TentarAsync(individual)); // o Básico: a recusa de hoje dos projetos
        Assert.Equal((await teste.GetAsync(rota)).StatusCode, (await TentarAsync(teste)).Ler); // a mesma resposta do próprio projeto
        Assert.Contains((await TentarAsync(teste)).Gravar, new[] { N, F });
        foreach (var semAcesso in new[] { bia, assinante, gestor, admin })
            Assert.Equal((N, N, N, N), await TentarAsync(semAcesso));

        foreach (var (email, papel) in new[] { ("bia@acme.com", "leitor"), ("caio@acme.com", "editor") })
            Assert.Equal(HttpStatusCode.OK, (await ana.PostAsJsonAsync(rota + "/acessos", new ConcessaoDeAcessoV1(email, papel))).StatusCode);
        Assert.Equal((O, F, F, F), await TentarAsync(bia));
        var vazio = (await ana.GetFromJsonAsync<EstadoDoProjetoV1>(rota + "/estado"))!;
        Assert.Equal((0, 0), (vazio.Versao, vazio.Execucao.Versao)); // nenhuma recusa gravou

        Assert.Equal(HttpStatusCode.OK, (await caio.PutAsJsonAsync(rota + "/estado", Estado())).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await caio.PutAsJsonAsync(rota + "/execucao", new PedidoDeExecucaoV1("m-caio", "Caio", 0))).StatusCode);
        var doLeitor = (await bia.GetFromJsonAsync<EstadoDoProjetoV1>(rota + "/estado"))!;
        Assert.Equal((1, "m-caio", "Nome de caio@acme.com"), (doLeitor.Versao, doLeitor.Execucao.MaquinaId, doLeitor.Execucao.Usuario));
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsJsonAsync(rota + "/estado", Estado(1))).StatusCode);

        // O assinante sem empresa no projeto dele.
        var dele = await ProjetoAsync(assinante, slug: "do-rui");
        Assert.Equal(HttpStatusCode.OK, (await assinante.PutAsJsonAsync($"/api/projetos/{dele.Id}/estado", Estado())).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await assinante.PutAsJsonAsync($"/api/projetos/{dele.Id}/execucao", new PedidoDeExecucaoV1("m-rui", "Rui", 0))).StatusCode);
    }

    /// <summary>A API nova no ar antes do script do banco: o que já existia segue igual, e só os recursos novos ficam fora.</summary>
    [Fact]
    public async Task Sem_as_tabelas_novas_as_rotas_antigas_seguem_e_as_novas_dizem_o_que_falta()
    {
        var admin = await _api.AdminAsync();
        var (ana, _) = await _api.UsuarioAsync(admin, "ana.dev", Papeis.Dev);
        var projeto = await ProjetoAsync(ana);
        var heartbeat = new HeartbeatV1(RemotoV1.Contrato, "m-ana", "PC", "75", RemotoV1.OrigemServico, false, null, false);
        async Task<IReadOnlyList<string>> RecursosAsync()
            => (await (await ana.PostAsJsonAsync("/api/remoto/heartbeat", heartbeat)).Content.ReadFromJsonAsync<HeartbeatRecebidoV1>())!.Recursos!;
        var completos = await RecursosAsync();
        Assert.Contains(EstadoDoProjetoContratoV1.Recurso, completos);
        Assert.Contains(ProdutosV1.Recurso, completos);

        await using (var escopo = _api.Services.CreateAsyncScope())
        {
            var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
            await db.Database.ExecuteSqlRawAsync("DROP TABLE RulesDosProdutos; DROP TABLE ProdutosDosUsuarios; DROP TABLE ExecucoesDosProjetos; DROP TABLE EstadosDosProjetos;");
            SqliteConnection.ClearPool((SqliteConnection)db.Database.GetDbConnection());
            await escopo.ServiceProvider.GetRequiredService<EsquemaDoBanco>().VerificarAsync(db, NullLogger.Instance);
        }

        Assert.Equal(HttpStatusCode.OK, (await ana.GetAsync("/api/projetos")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.GetAsync("/api/projetos/resumos")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ana.PutAsync($"/api/projetos/{projeto.Id}", Json(EnvioAntigo("Outra", projeto.Versao)))).StatusCode);
        Assert.Equal(completos.Except([EstadoDoProjetoContratoV1.Recurso, ProdutosV1.Recurso]), await RecursosAsync());

        foreach (var nova in new[] { $"/api/projetos/{projeto.Id}/estado", "/api/produtos" })
        {
            var doDev = await ana.GetAsync(nova);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, doDev.StatusCode);
            Assert.DoesNotContain("DosProjetos", await DetalheAsync(doDev));
            var doAdmin = await admin.GetAsync(nova);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, doAdmin.StatusCode);
            Assert.Contains("a tabela ", await DetalheAsync(doAdmin));
        }
        Assert.Equal(HttpStatusCode.OK, (await ana.DeleteAsync($"/api/projetos/{projeto.Id}")).StatusCode);
    }
}
