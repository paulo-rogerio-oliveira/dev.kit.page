using System.Net;
using System.Net.Http.Json;
using DevKit.Matrix;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api.Tests;

/// <summary>
/// (projeto visual · item 9) A API no recurso matrix-gesto-v1: anuncia o recurso no heartbeat; o gesto composto grava o mapa e a matriz numa
/// operação, com as duas versões esperadas — as duas entram juntas ou nenhuma entra —; e as rotas dos gestos do desenho aplicam, sobre os dois
/// documentos em edição, as mesmas regras do desktop e do devcli, sem gravar: o Board não duplica as regras em TS.
/// </summary>
public sealed class MatrixGestoApiTests : IDisposable
{
    private readonly ApiDeTeste _api = new();
    public void Dispose() => _api.Dispose();

    private const string Desenho = VersoesDaMatrix.CabecalhoDeDesenho;
    private const string Composto = "/api/matrix/app/matriz/demanda/mapa-e-matriz";
    private const string Gestos = "/api/matrix/app/matriz/demanda/gestos";
    private static DocumentoMatrix Mapa() => new() { Aplicacao = "app", Id = "app",
        Mapa = new("Aplicação", ["repo-a"], [new("chat", "Chat"), new("tasks", "Tasks")], [new("web", "Web")], []) };
    private static DocumentoMatrix Matriz() => new() { Aplicacao = "app", Id = "demanda", Tipo = "matriz",
        Matriz = new(1, [new("chat", "Chat"), new("tasks", "Tasks")], [new("web", "Web")],
            [new("c1", "chat", "web", "verificar", true, "Compartilhado", "rule:28", [new("task-1")], "Contexto", "log")]) };
    private static string Rota(DocumentoMatrix d) => $"/api/matrix/{d.Aplicacao}/{d.Tipo}/{d.Id}";
    private static Task<HttpResponseMessage> Gravar(HttpClient c, DocumentoMatrix d, int versao = 0)
        => c.PutAsJsonAsync(Rota(d) + "?aplicar=true", new EdicaoMatrix(versao, d));
    private static Task<HttpResponseMessage> Juntos(HttpClient c, EdicaoCompostaMatrix gesto, bool aplicar = true)
        => c.PutAsJsonAsync(Composto + "?aplicar=" + aplicar.ToString().ToLowerInvariant(), gesto);
    private static Task<HttpResponseMessage> Gesto(HttpClient c, string tipo, DocumentoMatrix mapa, DocumentoMatrix matriz, string? componente = null,
        string? layer = null, string? nome = null, string? descricao = null, string? rotulo = null, string? frase = null, string? motivo = null, string? destino = null)
        => c.PostAsJsonAsync(Gestos, new GestoDoDesenhoV1(tipo, mapa, matriz, componente, layer, nome, descricao, null, rotulo, frase, new("task-3"), motivo, null, destino));

    private async Task<(HttpClient Dev, HttpClient Bia)> Preparar()
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, "Matrix gesto");
        var (dev, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "ana@matrix-gesto.com");
        var (bia, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, "bia@matrix-gesto.com");
        dev.DefaultRequestHeaders.Add(VersoesDaMatrix.CabecalhoDeObrigacoes, "1");
        dev.DefaultRequestHeaders.Add(Desenho, "1");
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, Mapa())).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, Matriz())).StatusCode);
        return (dev, bia);
    }

    /// <summary>A rota dos gestos liga a layer Board (que só existe no gesto) à tasks com a célula mínima; devolve os dois documentos do rascunho.</summary>
    private static async Task<ResultadoDoGestoV1> Rascunho(HttpClient dev)
    {
        var mapa = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))![^1].Documento;
        var matriz = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))![^1].Documento;
        var resposta = await Gesto(dev, "ligar-layer", mapa, matriz, "tasks", "board", nome: "Board", frase: "guarda a proposta do item");
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        return (await resposta.Content.ReadFromJsonAsync<ResultadoDoGestoV1>())!;
    }

    [Fact]
    public async Task Heartbeat_anuncia_o_recurso_e_o_gesto_composto_simula_sem_gravar_e_grava_as_duas_revisoes_numa_operacao()
    {
        var (dev, _) = await Preparar();
        var heartbeat = await dev.PostAsJsonAsync("/api/remoto/heartbeat",
            new HeartbeatV1(RemotoV1.Contrato, "maquina-gesto", "Demonstração", "407", RemotoV1.OrigemServico, true, RemotoV1.AgenteAtivo, true));
        Assert.Contains(VersoesDaMatrix.RecursoGesto, (await heartbeat.Content.ReadFromJsonAsync<HeartbeatRecebidoV1>())!.Recursos!);

        var r = await Rascunho(dev);
        // O que falta no mapa nasce no mesmo gesto (a layer Board, cadastrada pelo usuário do token), e a célula é a mínima: dono e frase,
        // com o critério e a evidência do pedido e a origem da célula mínima.
        Assert.Contains(r.Mapa.Mapa!.Layers, l => l.Id == "board" && l.Autor!.Tipo == CadastroDosEixosMatrix.Usuario && l.Autor.Nome.Length > 0);
        var celula = r.Matriz.Matriz!.Celulas.Single(c => c.Id == "tasks-board");
        Assert.Equal((true, "guarda a proposta do item", OperacoesDeComponenteMatrix.OrigemDaCelulaMinima, "task-3"),
            (celula.Aplicavel, celula.Justificativa, celula.Origem, celula.Responsaveis.Single().Id));
        Assert.Equal(OperacoesDeComponenteMatrix.CriterioDoPedido + ".", celula.Criterio);
        // O gesto não grava nada.
        Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))!);
        Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))!);

        // Simular não grava; aplicar grava as duas revisões, e a matriz passa a fixar o mapa novo (a layer board só existe nele).
        var composto = new EdicaoCompostaMatrix(1, r.Mapa, 1, r.Matriz);
        var simulado = (await (await Juntos(dev, composto, aplicar: false)).Content.ReadFromJsonAsync<ResultadoCompostoMatrix>())!;
        Assert.False(simulado.Aplicado);
        Assert.Equal((2, 2), (simulado.Mapa!.Versao, simulado.Matriz.Versao));
        Assert.Equal(["tasks-board"], simulado.Mudancas.Celulas);
        Assert.Equal(["task-3"], simulado.Mudancas.Responsaveis);
        Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))!);

        var gravado = (await (await Juntos(dev, composto)).Content.ReadFromJsonAsync<ResultadoCompostoMatrix>())!;
        Assert.True(gravado.Aplicado);
        var mapas = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))!;
        var matrizes = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))!;
        Assert.Equal((2, 2), (mapas.Length, matrizes.Length));
        Assert.Equal((mapas[^1].Versao, matrizes[^1].Versao), (gravado.Mapa!.Versao, gravado.Matriz.Versao));
        Assert.Equal(2, matrizes[^1].Documento.Matriz!.RevisaoDoMapa);
        Assert.Contains(mapas[^1].Documento.Mapa!.Layers, l => l.Id == "board");

        // O gesto que só muda a matriz não leva o mapa: grava só a matriz.
        var atual = matrizes[^1].Documento;
        var rotulo = atual with { Matriz = atual.Matriz! with
            { Componentes = atual.Matriz!.Componentes.Select(c => c.Id == "tasks" ? c with { Rotulo = "expõe o trabalho" } : c).ToArray() } };
        var soMatriz = (await (await Juntos(dev, new EdicaoCompostaMatrix(1, null, 2, rotulo))).Content.ReadFromJsonAsync<ResultadoCompostoMatrix>())!;
        Assert.True(soMatriz.Aplicado);
        Assert.Null(soMatriz.Mapa);
        Assert.Equal((2, 3), ((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))!.Length, (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))!.Length));
    }

    [Fact]
    public async Task A_versao_vencida_de_um_dos_documentos_nao_grava_nada_e_a_rota_confere_o_alvo_e_o_cabecalho()
    {
        var (dev, bia) = await Preparar();
        var r = await Rascunho(dev);
        var matriz = r.Matriz;
        // Outra tela grava a matriz depois desta ler: o gesto todo é recusado — o mapa novo também não entra.
        var atual = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))![^1].Documento;
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, atual with { Matriz = atual.Matriz! with
            { Componentes = atual.Matriz!.Componentes.Select(c => c.Id == "chat" ? c with { Rotulo = "transporta o anexo" } : c).ToArray() } }, 1)).StatusCode);
        var recusado = await Juntos(dev, new EdicaoCompostaMatrix(1, r.Mapa, 1, matriz));
        Assert.Equal(HttpStatusCode.Conflict, recusado.StatusCode);
        Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))!);
        Assert.Equal(2, (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))!.Length);
        // O mapa com a versão vencida: idem, com a matriz na versão certa.
        Assert.Equal(HttpStatusCode.Conflict, (await Juntos(dev, new EdicaoCompostaMatrix(0, r.Mapa, 2, matriz))).StatusCode);
        Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))!);
        // O alvo difere da rota, ou o mapa é de outra aplicação: 400 antes de qualquer conferência.
        Assert.Equal(HttpStatusCode.BadRequest, (await Juntos(dev, new EdicaoCompostaMatrix(1, r.Mapa, 2, matriz with { Id = "outra" }))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Juntos(dev, new EdicaoCompostaMatrix(1, r.Mapa with { Aplicacao = "outra", Id = "outra" }, 2, matriz))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Juntos(dev, new EdicaoCompostaMatrix(1, r.Mapa, 2, matriz with { Matriz = null }))).StatusCode);
        // Quem não manda o cabeçalho do desenho não tem as rotas: nada é gravado pela metade por um cliente que não conhece o cadastro.
        dev.DefaultRequestHeaders.Remove(Desenho);
        Assert.Equal(HttpStatusCode.BadRequest, (await Juntos(dev, new EdicaoCompostaMatrix(1, r.Mapa, 2, matriz))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Gesto(dev, "ligar-layer", r.Mapa, matriz, "tasks", "board", nome: "Board", frase: "x")).StatusCode);
        dev.DefaultRequestHeaders.Add(Desenho, "1");
        Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))!);
        Assert.Equal(2, (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))!.Length);
        // Quem não tem acesso à matriz não aplica gestos nela.
        bia.DefaultRequestHeaders.Add(Desenho, "1");
        Assert.Equal(HttpStatusCode.NotFound, (await Gesto(bia, "ligar-layer", r.Mapa, matriz, "tasks", "board", nome: "Board", frase: "x")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Juntos(bia, new EdicaoCompostaMatrix(1, r.Mapa, 2, matriz))).StatusCode);
    }

    [Fact]
    public async Task Os_gestos_do_desenho_pela_api_criam_o_cartao_decidem_as_demais_e_tracam_a_seta_com_as_regras_do_desktop()
    {
        var (dev, _) = await Preparar();
        var mapa = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))![^1].Documento;
        var matriz = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))![^1].Documento;

        // Criar cartão: o componente que não está no mapa nasce nele no mesmo gesto, com o usuário do token como autor; o rótulo fica só na matriz.
        var criar = await Gesto(dev, "criar-cartao", mapa, matriz, "board", nome: "Board do projeto", descricao: "Mostra o pacote", rotulo: "expõe o pacote");
        Assert.Equal(HttpStatusCode.OK, criar.StatusCode);
        var d = (await criar.Content.ReadFromJsonAsync<ResultadoDoGestoV1>())!;
        var noMapa = d.Mapa.Mapa!.Componentes.Single(c => c.Id == "board");
        Assert.Equal(("Board do projeto", CadastroDosEixosMatrix.Usuario, "Mostra o pacote"), (noMapa.Nome, noMapa.Autor!.Tipo, noMapa.Descricao));
        Assert.Equal("expõe o pacote", d.Matriz.Matriz!.Componentes.Single(c => c.Id == "board").Rotulo);
        // As recusas de sempre: o cartão que já existe não se repete, e o gesto desconhecido não existe.
        var repetido = await Gesto(dev, "criar-cartao", d.Mapa, d.Matriz, "chat", nome: "Chat");
        Assert.Equal(HttpStatusCode.BadRequest, repetido.StatusCode);
        Assert.Contains("já tem cartão", await repetido.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.BadRequest, (await dev.PostAsJsonAsync(Gestos, new { tipo = "apagar-cartao", mapa, matriz })).StatusCode);

        // Traçar seta sem layer ligada na origem é recusado; a decisão única marca as demais do cartão novo, com o motivo e o dono.
        var semLayer = await Gesto(dev, "tracar-seta", d.Mapa, d.Matriz, "board", destino: "chat", motivo: "o Board abre o chat");
        Assert.Contains("Ligue uma layer em Board do projeto", await semLayer.Content.ReadAsStringAsync());
        var decidir = await Gesto(dev, "decidir-as-demais", d.Mapa, d.Matriz, "board", motivo: "o Board não tem avaliação de código própria");
        Assert.Equal(HttpStatusCode.OK, decidir.StatusCode);
        d = (await decidir.Content.ReadFromJsonAsync<ResultadoDoGestoV1>())!;
        Assert.Equal(["Web"], d.Decididas);
        var naoSeAplica = d.Matriz.Matriz!.Celulas.Single(c => c.Id == "board-web");
        Assert.Equal((false, "o Board não tem avaliação de código própria"), (naoSeAplica.Aplicavel, naoSeAplica.Justificativa));

        // Ligar a layer volta a célula a aplicável, com a frase; a seta leva a relação ao mapa e a cobertura à matriz (a célula da task no destino).
        var ligar = await Gesto(dev, "ligar-layer", d.Mapa, d.Matriz, "board", "web", frase: "publica o pacote gerado");
        Assert.Equal(HttpStatusCode.OK, ligar.StatusCode);
        d = (await ligar.Content.ReadFromJsonAsync<ResultadoDoGestoV1>())!;
        var ligada = d.Matriz.Matriz!.Celulas.Single(c => c.Id == "board-web");
        Assert.Equal((true, "publica o pacote gerado"), (ligada.Aplicavel, ligada.Justificativa));
        // Marcar não se aplica exige o motivo.
        Assert.Equal(HttpStatusCode.BadRequest, (await Gesto(dev, "nao-se-aplica", d.Mapa, d.Matriz, "board", "web", motivo: " ")).StatusCode);
        var seta = await Gesto(dev, "tracar-seta", d.Mapa, d.Matriz, "board", destino: "chat", motivo: "o Board abre o chat");
        Assert.Equal(HttpStatusCode.OK, seta.StatusCode);
        d = (await seta.Content.ReadFromJsonAsync<ResultadoDoGestoV1>())!;
        Assert.Equal("board-chat", d.Relacao);
        Assert.Equal(["web"], d.Mapa.Mapa!.Relacoes.Single(x => x.Id == "board-chat").Layers);
        Assert.Contains(d.Matriz.Matriz!.Coberturas!, c => c.Relacao == "board-chat" && c.Celula == "c1");

        // Salvar mapa e matriz: as duas revisões, e a matriz fixando o mapa novo (o componente board só existe nele).
        var gravado = (await (await Juntos(dev, new EdicaoCompostaMatrix(1, d.Mapa, 1, d.Matriz))).Content.ReadFromJsonAsync<ResultadoCompostoMatrix>())!;
        Assert.True(gravado.Aplicado);
        var matrizes = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))!;
        Assert.Equal((2, 2), ((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))!.Length, matrizes.Length));
        Assert.Equal(2, matrizes[^1].Documento.Matriz!.RevisaoDoMapa);
        Assert.Contains(matrizes[^1].Documento.Matriz!.Coberturas!, c => c.Relacao == "board-chat" && c.Celula == "c1");
    }

    [Fact]
    public async Task O_eixo_da_matriz_que_nao_esta_em_revisao_nenhuma_do_mapa_e_recusado()
    {
        var (dev, _) = await Preparar();
        var mapa = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))![^1].Documento;
        var matriz = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))![^1].Documento;
        var fantasma = matriz with { Matriz = matriz.Matriz! with { Componentes = [.. matriz.Matriz.Componentes, new("fantasma", "Fantasma")] } };
        var recusado = await Juntos(dev, new EdicaoCompostaMatrix(1, mapa, 1, fantasma));
        Assert.Equal(HttpStatusCode.BadRequest, recusado.StatusCode);
        Assert.Contains("Eixo da matriz ausente na revisão do mapa: fantasma", await recusado.Content.ReadAsStringAsync());
        Assert.Equal((1, 1), ((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))!.Length, (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))!.Length));
    }
}
