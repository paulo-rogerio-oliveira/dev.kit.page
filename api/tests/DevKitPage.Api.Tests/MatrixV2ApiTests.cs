using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DevKit.Matrix;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api.Tests;

/// <summary>
/// (projeto matrix-obrigações · item 1) A API do Board no contrato matrix-v2: aceita v1 e v2, serve projeção v1 a quem não manda o
/// cabeçalho novo, anuncia matrix-v2 no heartbeat e tem as operações de obrigação e de aceite equivalentes às do devcli — o aceite
/// em nome do login do token.
/// </summary>
public sealed class MatrixV2ApiTests : IDisposable
{
    private readonly ApiDeTeste _api = new();
    public void Dispose() => _api.Dispose();

    private const string Obrigacoes = VersoesDaMatrix.CabecalhoDeObrigacoes;
    private const string Operacoes = "/api/matrix/app/matriz/demanda/obrigacoes";
    private static string Rota(DocumentoMatrix d) => $"/api/matrix/{d.Aplicacao}/{d.Tipo}/{d.Id}";
    private static DocumentoMatrix Mapa() => new() { Aplicacao = "app", Id = "app",
        Mapa = new("Aplicação", ["repo-a"], [new("chat", "Chat")], [new("web", "Web"), new("cli", "CLI")], []) };
    private static CelulaMatrix Celula(string id = "c1", string layer = "web", string responsavel = "task-1")
        => new(id, "chat", layer, "verificar", true, "Superfície compartilhada", "rule:28", [new(responsavel)], "Contexto preservado", "log do cenário");
    private static ObrigacaoDaCelulaMatrix Obr(string id, string texto) => new(id, texto, "rule:28", "Contexto preservado", "log do cenário");
    /// <summary>Um documento como o editor anterior gravava: contrato 1, uma obrigação por célula nos campos dela.</summary>
    private static DocumentoMatrix MatrizV1() => new() { Aplicacao = "app", Id = "demanda", Tipo = "matriz", Contrato = VersoesDaMatrix.V1,
        Matriz = new(1, [new("chat", "Chat")], [new("web", "Web"), new("cli", "CLI")], [Celula(), Celula("c2", "cli", "task-2")]) };
    private static DocumentoMatrix MatrizV2() => MatrizV1() with { Contrato = VersoesDaMatrix.V2, Matriz = MatrizV1().Matriz! with
        { Celulas = [Celula().ComoV2() with { Obrigacoes = [Obr("c1.1", "Superfície compartilhada"), Obr("c1.2", "Documentar o cenário")] },
            Celula("c2", "cli", "task-2").ComoV2()] } };
    private static DocumentoMatrix Reg(string celula, string obrigacao, string resultado, int revisao) => new()
    {
        Aplicacao = "app", Tipo = "registro", Id = "demanda",
        Registro = new(celula, revisao, celula == "c1" ? "task-1" : "task-2", "implementacao", resultado, "Conferido", ["evidencia-do-cenario"],
            new() { ["repo-a"] = new('a', 40) }) { Obrigacao = obrigacao }
    };
    private static Task<HttpResponseMessage> Gravar(HttpClient c, DocumentoMatrix d, int versao = 0, bool aplicar = true)
        => c.PutAsJsonAsync(Rota(d) + "?aplicar=" + aplicar.ToString().ToLowerInvariant(), new EdicaoMatrix(versao, d));

    private async Task<(HttpClient Dev, string Login, HttpClient Bia)> Preparar()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Matrix v2");
        var (dev, login) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@matrix-v2.com");
        var (bia, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "bia@matrix-v2.com");
        dev.DefaultRequestHeaders.Add(Obrigacoes, "1");
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, Mapa())).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, MatrizV2())).StatusCode);
        return (dev, login.Login, bia);
    }

    [Fact]
    public async Task Api_aceita_v1_e_v2_guarda_o_v2_normalizado_e_anuncia_matrix_v2_no_heartbeat()
    {
        var (dev, _, _) = await Preparar();
        var heartbeat = await dev.PostAsJsonAsync("/api/remoto/heartbeat",
            new HeartbeatV1(RemotoV1.Contrato, "maquina-v2", "Demonstração", "151", RemotoV1.OrigemServico, true, RemotoV1.AgenteAtivo, true));
        Assert.Equal(HttpStatusCode.OK, heartbeat.StatusCode);
        var recursos = (await heartbeat.Content.ReadFromJsonAsync<HeartbeatRecebidoV1>())!.Recursos!;
        Assert.Contains("matrix-v1", recursos);
        Assert.Contains(VersoesDaMatrix.RecursoObrigacoes, recursos);
        var historico = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(MatrizV2())))!;
        var atual = Assert.Single(historico);
        Assert.Equal(VersoesDaMatrix.V2, atual.Documento.Contrato);
        Assert.Equal(new[] { "c1.1", "c1.2" }, atual.Documento.Matriz!.Celulas[0].Obrigacoes!.Select(o => o.Id));
        Assert.Equal(new[] { "c2.1" }, atual.Documento.Matriz.Celulas[1].Obrigacoes!.Select(o => o.Id));
        // Um editor v1 continua gravando v1 onde a definição ainda é v1 (outra demanda), e a API guarda como veio.
        var outra = MatrizV1() with { Id = "outra" };
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, outra)).StatusCode);
        var guardada = Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(outra)))!);
        Assert.Equal(VersoesDaMatrix.V1, guardada.Documento.Contrato);
        Assert.All(guardada.Documento.Matriz!.Celulas, c => Assert.Null(c.Obrigacoes));
        // A passagem para v2 pela rota comum: obrigação acrescentada muda só a célula dela.
        var v2 = guardada.Documento with { Contrato = VersoesDaMatrix.V2, Matriz = guardada.Documento.Matriz! with
            { Celulas = [guardada.Documento.Matriz.Celulas[0].ComoV2() with { Obrigacoes = [Obr("c1.1", "Superfície compartilhada"), Obr("c1.2", "Outra")] },
                guardada.Documento.Matriz.Celulas[1].ComoV2()] } };
        var resposta = await Gravar(dev, v2, 1);
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        var resultado = (await resposta.Content.ReadFromJsonAsync<ResultadoMatrix>())!;
        Assert.Equal(new[] { "c1" }, resultado.Mudancas.Celulas);
        Assert.Equal(VersoesDaMatrix.V2, resultado.Revisao.Documento.Contrato);
        // O editor sem o cabeçalho novo devolve a projeção que leu, com a mudança dele: a ".1" é dele e a ".2" que ele não vê fica.
        var projecao = resultado.Revisao.Documento.ParaV1()!;
        var devolvida = projecao with { Matriz = projecao.Matriz! with { Celulas = [projecao.Matriz.Celulas[0] with { Justificativa = "Outra coisa" }, projecao.Matriz.Celulas[1]] } };
        var elevada = await Gravar(dev, devolvida, 2);
        Assert.Equal(HttpStatusCode.OK, elevada.StatusCode);
        var terceira = Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(outra)))![2..]);
        Assert.Equal(VersoesDaMatrix.V2, terceira.Documento.Contrato);
        Assert.Equal(new[] { "c1.1", "c1.2" }, terceira.Documento.Matriz!.Celulas[0].Obrigacoes!.Select(o => o.Id));
        Assert.Equal(("Outra coisa", "Outra"), (terceira.Documento.Matriz.Celulas[0].Obrigacoes![0].Texto, terceira.Documento.Matriz.Celulas[0].Obrigacoes![1].Texto));
    }

    [Fact]
    public async Task Cliente_sem_o_cabecalho_v2_recebe_a_projecao_v1_e_com_ele_o_v2_inteiro()
    {
        var (dev, _, _) = await Preparar();
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, Reg("c1", "c1.1", "parcial", 1))).StatusCode);
        var aceite = await dev.PostAsJsonAsync(Operacoes + "/c1.1/aceite?aplicar=true", new AceiteDaObrigacaoV1("Conferido no cenário"));
        Assert.Equal(HttpStatusCode.OK, aceite.StatusCode);
        // Sem cabeçalho algum: a primeira obrigação nos campos da célula, nenhum aceite no stream, contrato 1.
        dev.DefaultRequestHeaders.Remove(Obrigacoes);
        using (var bruto = JsonDocument.Parse(await dev.GetStringAsync(Rota(MatrizV2()))))
        {
            var documento = bruto.RootElement[0].GetProperty("documento");
            Assert.Equal(VersoesDaMatrix.V1, documento.GetProperty("contrato").GetInt32());
            var c1 = documento.GetProperty("matriz").GetProperty("celulas")[0];
            Assert.False(c1.TryGetProperty("obrigacoes", out _));
            Assert.Equal("Superfície compartilhada", c1.GetProperty("justificativa").GetString());
            Assert.Equal("Contexto preservado", c1.GetProperty("criterio").GetString());
            Assert.Equal("log do cenário", c1.GetProperty("evidenciaEsperada").GetString());
        }
        using (var bruto = JsonDocument.Parse(await dev.GetStringAsync(Rota(Reg("c1", "c1.1", "parcial", 1)))))
        {
            Assert.Equal(1, bruto.RootElement.GetArrayLength());
            var registro = bruto.RootElement[0].GetProperty("documento").GetProperty("registro");
            foreach (var campo in new[] { "obrigacao", "motivo", "autor", "em" }) Assert.False(registro.TryGetProperty(campo, out _));
            Assert.Equal("parcial", registro.GetProperty("resultado").GetString());
        }
        // Só o cabeçalho da avaliação (cliente anterior a esta versão): segue recebendo o v1.
        dev.DefaultRequestHeaders.Add("X-DevKit-Matrix-Avaliacao", "1");
        var comAvaliacao = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Reg("c1", "c1.1", "parcial", 1))))!;
        Assert.Equal(VersoesDaMatrix.V1, Assert.Single(comAvaliacao).Documento.Contrato);
        dev.DefaultRequestHeaders.Remove("X-DevKit-Matrix-Avaliacao");
        // A operação pelo cliente antigo aplica o v2 e devolve a projeção; a definição gravada conserva as obrigações.
        var operacao = await dev.PostAsJsonAsync(Operacoes + "?aplicar=true", new ObrigacaoNovaV1(1, "c1", "Cobrir o rollback", "Rollback testado", "log do rollback"));
        Assert.Equal(HttpStatusCode.OK, operacao.StatusCode);
        var resultado = (await operacao.Content.ReadFromJsonAsync<ResultadoMatrix>())!;
        Assert.Equal(VersoesDaMatrix.V1, resultado.Revisao.Documento.Contrato);
        Assert.All(resultado.Revisao.Documento.Matriz!.Celulas, c => Assert.Null(c.Obrigacoes));
        dev.DefaultRequestHeaders.Add(Obrigacoes, "1");
        var inteiro = Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(MatrizV2())))![1..]);
        Assert.Equal(VersoesDaMatrix.V2, inteiro.Documento.Contrato);
        Assert.Equal(new[] { "c1.1", "c1.2", "c1.3" }, inteiro.Documento.Matriz!.Celulas[0].Obrigacoes!.Select(o => o.Id));
        var registros = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Reg("c1", "c1.1", "parcial", 1))))!;
        Assert.Equal(2, registros.Length);
        Assert.Equal(VersoesDaMatrix.Aceite, registros[1].Documento.Registro!.Tipo);
        Assert.Equal(VersoesDaMatrix.Aceito, registros[1].Documento.Registro!.Resultado);
    }

    [Fact]
    public async Task Operacoes_de_obrigacao_simulam_aplicam_em_versoes_sucessivas_e_o_aceite_e_em_nome_do_login()
    {
        var (dev, login, _) = await Preparar();
        var simulada = await dev.PostAsJsonAsync(Operacoes + "?aplicar=false", new ObrigacaoNovaV1(1, "c1", "Cobrir o rollback", "Rollback testado", "log do rollback"));
        Assert.Equal(HttpStatusCode.OK, simulada.StatusCode);
        var simulacao = (await simulada.Content.ReadFromJsonAsync<ResultadoMatrix>())!;
        Assert.False(simulacao.Aplicado);
        Assert.Equal(2, simulacao.Revisao.Versao);
        Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(MatrizV2())))!);

        var acrescentada = await dev.PostAsJsonAsync(Operacoes + "?aplicar=true", new ObrigacaoNovaV1(1, "c1", "Cobrir o rollback", "Rollback testado", "log do rollback"));
        Assert.Equal(HttpStatusCode.OK, acrescentada.StatusCode);
        var r1 = (await acrescentada.Content.ReadFromJsonAsync<ResultadoMatrix>())!;
        Assert.True(r1.Aplicado);
        Assert.Equal(new[] { "c1" }, r1.Mudancas.Celulas);
        var nova = r1.Revisao.Documento.Matriz!.Celulas[0].Obrigacoes![2];
        Assert.Equal(("c1.3", "Cobrir o rollback", "Rollback testado", "log do rollback"), (nova.Id, nova.Texto, nova.Criterio, nova.EvidenciaEsperada));

        var editada = await dev.PutAsJsonAsync(Operacoes + "/c1.2?aplicar=true", new ObrigacaoEditadaV1(2, Texto: "Documentar o cenário e o rollback"));
        Assert.Equal(HttpStatusCode.OK, editada.StatusCode);
        var r2 = (await editada.Content.ReadFromJsonAsync<ResultadoMatrix>())!;
        Assert.Equal(3, r2.Revisao.Versao);
        Assert.Equal("Documentar o cenário e o rollback", r2.Revisao.Documento.Matriz!.Celulas[0].Obrigacoes![1].Texto);

        var desativada = await dev.PostAsJsonAsync(Operacoes + "/c1.3/desativacao?aplicar=true", new DesativacaoDaObrigacaoV1(3, "Fora do escopo", "decisão do dev"));
        Assert.Equal(HttpStatusCode.OK, desativada.StatusCode);
        var r3 = (await desativada.Content.ReadFromJsonAsync<ResultadoMatrix>())!;
        Assert.Equal(4, r3.Revisao.Versao);
        Assert.Equal(("Fora do escopo", "decisão do dev"), (r3.Revisao.Documento.Matriz!.Celulas[0].Obrigacoes![2].Desativacao!.Motivo,
            r3.Revisao.Documento.Matriz.Celulas[0].Obrigacoes![2].Desativacao!.Origem));

        // Resulto parcial da obrigação 1 na revisão atual: é o único que o aceite aceita, e dele conserva evidências e SHAs.
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, Reg("c1", "c1.1", "parcial", 4))).StatusCode);
        var aceiteSimulado = await dev.PostAsJsonAsync(Operacoes + "/c1.1/aceite?aplicar=false", new AceiteDaObrigacaoV1("Conferido no cenário", "dev pediu no chat"));
        Assert.Equal(HttpStatusCode.OK, aceiteSimulado.StatusCode);
        Assert.False((await aceiteSimulado.Content.ReadFromJsonAsync<ResultadoMatrix>())!.Aplicado);
        Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Reg("c1", "c1.1", "parcial", 4))))!);

        var aceite = await dev.PostAsJsonAsync(Operacoes + "/c1.1/aceite?aplicar=true", new AceiteDaObrigacaoV1("Conferido no cenário", "dev pediu no chat"));
        Assert.Equal(HttpStatusCode.OK, aceite.StatusCode);
        var r4 = (await aceite.Content.ReadFromJsonAsync<ResultadoMatrix>())!;
        Assert.Equal(2, r4.Revisao.Versao);
        var registro = r4.Revisao.Documento.Registro!;
        Assert.Equal((VersoesDaMatrix.Aceite, VersoesDaMatrix.Aceito, "c1.1", 4, "task-1"), (registro.Tipo, registro.Resultado, registro.Obrigacao, registro.RevisaoDaDefinicao, registro.Responsavel));
        Assert.Equal((login, "Conferido no cenário"), (registro.Autor, registro.Motivo));
        Assert.Equal("Conferido no cenário · ordem do desenvolvedor: dev pediu no chat", registro.Justificativa);
        Assert.NotNull(registro.Em);
        Assert.Equal(new[] { "evidencia-do-cenario" }, registro.Evidencias);
        Assert.Equal(new string('a', 40), registro.Shas["repo-a"]);
        var historico = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Reg("c1", "c1.1", "parcial", 4))))!;
        Assert.NotNull(RegrasAvaliacaoMatrix.AceiteVigente("c1", "c1.1", historico, (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(MatrizV2())))!));
        // Obrigação cujo último resultado é atendido (depois de um parcial) não tem o que aceitar.
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, Reg("c1", "c1.2", "parcial", 4), 2)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, Reg("c1", "c1.2", "atendido", 4), 3)).StatusCode);
        var semParcial = await dev.PostAsJsonAsync(Operacoes + "/c1.2/aceite?aplicar=true", new AceiteDaObrigacaoV1("m"));
        Assert.Equal(HttpStatusCode.BadRequest, semParcial.StatusCode);
        Assert.Equal(4, (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Reg("c1", "c1.1", "parcial", 4))))!.Length);
    }

    [Fact]
    public async Task Operacoes_recusam_motivo_vazio_aceite_sem_resultado_parcial_versao_vencida_e_quem_nao_tem_acesso()
    {
        var (dev, _, bia) = await Preparar();
        foreach (var pedido in new Func<Task<HttpResponseMessage>>[]
        {
            () => dev.PostAsJsonAsync(Operacoes + "/c1.2/desativacao?aplicar=true", new DesativacaoDaObrigacaoV1(1, " ")),
            () => dev.PostAsJsonAsync(Operacoes + "/c1.1/aceite?aplicar=true", new AceiteDaObrigacaoV1(" ")),
            () => dev.PostAsJsonAsync(Operacoes + "/c1.1/aceite?aplicar=true", new AceiteDaObrigacaoV1("Conferido")),
            () => dev.PostAsJsonAsync(Operacoes + "?aplicar=true", new ObrigacaoNovaV1(1, "c9", "x", "y", "z")),
            () => dev.PostAsJsonAsync(Operacoes + "?aplicar=true", new ObrigacaoNovaV1(1, "c1", "", "y", "z")),
            () => dev.PostAsJsonAsync(Operacoes + "?aplicar=true", new ObrigacaoNovaV1(7, "c1", "x", "y", "z")),
            () => dev.PutAsJsonAsync(Operacoes + "/c1.9?aplicar=true", new ObrigacaoEditadaV1(1, Texto: "x")),
            () => dev.PutAsJsonAsync(Operacoes + "/c1.2?aplicar=true", new ObrigacaoEditadaV1(1)),
        })
        {
            var recusa = await pedido();
            Assert.Equal(HttpStatusCode.BadRequest, recusa.StatusCode);
        }
        Assert.Equal(HttpStatusCode.NotFound, (await bia.PostAsJsonAsync(Operacoes + "?aplicar=true", new ObrigacaoNovaV1(1, "c1", "x", "y", "z"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bia.PostAsJsonAsync(Operacoes + "/c1.1/aceite?aplicar=true", new AceiteDaObrigacaoV1("m"))).StatusCode);
        Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(MatrizV2())))!);
        Assert.Equal(HttpStatusCode.NotFound, (await dev.GetAsync(Rota(Reg("c1", "c1.1", "parcial", 1)))).StatusCode);
    }
}
