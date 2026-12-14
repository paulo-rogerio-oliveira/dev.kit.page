using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DevKit.Matrix;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api.Tests;

/// <summary>
/// (projeto matrix-desenho · item 1) A API no recurso matrix-desenho-v1: anuncia o recurso no heartbeat; para quem não manda o cabeçalho
/// do desenho, serve os eixos sem o cadastro e preserva, ao gravar, o que esse cliente omitiu; e tem a rota própria do desenho — fora
/// da listagem e da rota genérica, com versão esperada própria e o ACL da matriz —, que o cliente sem o cabeçalho não recebe.
/// </summary>
public sealed class MatrixDesenhoApiTests : IDisposable
{
    private readonly ApiDeTeste _api = new();
    public void Dispose() => _api.Dispose();

    private const string Desenho = VersoesDaMatrix.CabecalhoDeDesenho;
    private const string RotaDoDesenho = "/api/matrix/app/matriz/demanda/desenho";
    private static readonly AutorDoEixoMatrix Agente = new(CadastroDosEixosMatrix.Agente, "claude:opus", DateTimeOffset.Parse("2026-12-09T12:00:00Z"));
    private static string Rota(DocumentoMatrix d) => $"/api/matrix/{d.Aplicacao}/{d.Tipo}/{d.Id}";
    private static DocumentoMatrix Mapa() => new() { Aplicacao = "app", Id = "app",
        Mapa = new("Aplicação", ["repo-a"], [new("chat", "Chat"), new("tasks", "Tasks")], [new("web", "Web")], []) };
    private static DocumentoMatrix Matriz(string projeto = "") => new() { Aplicacao = "app", Id = "demanda", Tipo = "matriz", Projeto = projeto,
        Matriz = new(1, [new("chat", "Chat"), new("tasks", "Tasks")], [new("web", "Web")],
            [new("c1", "chat", "web", "verificar", true, "Compartilhado", "rule:28", [new("task-1")], "Contexto", "log")]) };
    private static DocumentoMatrix Cadastrada(DocumentoMatrix d) => d with { Matriz = d.Matriz! with
    {
        Componentes = d.Matriz.Componentes.Select(c => c with { Descricao = "Descrição de " + c.Id, Autor = Agente, Papel = CadastroDosEixosMatrix.Componente,
            Rotulo = "recebe work item como recurso" }).ToArray(),
        Layers = d.Matriz.Layers.Select(l => l with { Descricao = "Layer " + l.Id, Papel = CadastroDosEixosMatrix.Layer }).ToArray()
    } };
    private static Task<HttpResponseMessage> Gravar(HttpClient c, DocumentoMatrix d, int versao = 0, bool aplicar = true)
        => c.PutAsJsonAsync(Rota(d) + "?aplicar=" + aplicar.ToString().ToLowerInvariant(), new EdicaoMatrix(versao, d));
    private static Task<HttpResponseMessage> Posicionar(HttpClient c, int versao, bool aplicar, params (string Componente, double X, double Y)[] cartoes)
        => c.PutAsJsonAsync(RotaDoDesenho + "?aplicar=" + aplicar.ToString().ToLowerInvariant(), new EdicaoDoDesenhoMatrix(versao,
            new("app", "demanda", cartoes.Select(x => new CartaoDoDesenhoMatrix(x.Componente, x.X, x.Y)).ToArray())));

    private async Task<(HttpClient Dev, HttpClient Bia)> Preparar(string projeto = "")
    {
        var admin = await _api.AdminAsync();
        var empresa = await ApiDeTeste.EmpresaAsync(admin, projeto.Length > 0 ? "Matrix desenho " + projeto : "Matrix desenho");
        var (dev, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, $"ana{projeto}@matrix-desenho.com");
        var (bia, _) = await _api.DevPorAdesaoAsync(empresa.CodigoDeAdesao, $"bia{projeto}@matrix-desenho.com");
        dev.DefaultRequestHeaders.Add(VersoesDaMatrix.CabecalhoDeObrigacoes, "1");
        dev.DefaultRequestHeaders.Add(Desenho, "1");
        if (projeto.Length > 0)
        {
            var envio = new EnvioDeProjetoV1(projeto, "Projeto", "empresa", "", ["repo-a"], "feature/" + projeto, false, "", [], false, 1, "main", "rascunho", null, []);
            var criado = (await (await dev.PutAsJsonAsync("/api/projetos", envio)).Content.ReadFromJsonAsync<ProjetoV1>())!;
            await dev.PostAsJsonAsync($"/api/projetos/{criado.Id}/acessos", new ConcessaoDeAcessoV1($"bia{projeto}@matrix-desenho.com", "leitor"));
        }
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, Mapa() with { Projeto = projeto })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, Cadastrada(Matriz(projeto)))).StatusCode);
        return (dev, bia);
    }

    [Fact]
    public async Task Heartbeat_anuncia_o_recurso_e_cliente_sem_o_cabecalho_le_sem_cadastro_e_o_cadastro_sobrevive_a_gravacao()
    {
        var (dev, _) = await Preparar();
        var heartbeat = await dev.PostAsJsonAsync("/api/remoto/heartbeat",
            new HeartbeatV1(RemotoV1.Contrato, "maquina-desenho", "Demonstração", "407", RemotoV1.OrigemServico, true, RemotoV1.AgenteAtivo, true));
        Assert.Contains(VersoesDaMatrix.RecursoDesenho, (await heartbeat.Content.ReadFromJsonAsync<HeartbeatRecebidoV1>())!.Recursos!);
        // Com o cabeçalho: o cadastro inteiro.
        var completo = Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))!).Documento;
        Assert.Equal(("Descrição de chat", "claude:opus", "recebe work item como recurso"),
            (completo.Matriz!.Componentes[0].Descricao!, completo.Matriz.Componentes[0].Autor!.Nome, completo.Matriz.Componentes[0].Rotulo!));
        // Sem o cabeçalho do desenho (o Board e o host atuais): os eixos só com id, nome e orientação — inclusive na projeção v1.
        dev.DefaultRequestHeaders.Remove(Desenho);
        foreach (var obrigacoes in new[] { true, false })
        {
            if (!obrigacoes) dev.DefaultRequestHeaders.Remove(VersoesDaMatrix.CabecalhoDeObrigacoes);
            var bruto = await dev.GetStringAsync(Rota(Matriz()));
            // "autor" também é campo da revisão (quem gravou): a conferência do cadastro é nos eixos, componentes e layers.
            foreach (var campo in new[] { "\"descricao\"", "\"papel\"", "\"referenciaVisual\"", "\"rotulo\"" }) Assert.DoesNotContain(campo, bruto);
            using var json = JsonDocument.Parse(bruto);
            var matriz = json.RootElement[0].GetProperty("documento").GetProperty("matriz");
            foreach (var eixo in matriz.GetProperty("componentes").EnumerateArray().Concat(matriz.GetProperty("layers").EnumerateArray()))
                Assert.Equal(["id", "nome", "orientacao"], eixo.EnumerateObject().Select(p => p.Name));
        }
        dev.DefaultRequestHeaders.Add(VersoesDaMatrix.CabecalhoDeObrigacoes, "1");
        // O cliente sem o cabeçalho devolve o que leu, renomeando a tasks: o nome é dele, e o cadastro que ele não viu sobrevive.
        var lido = Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))!).Documento;
        Assert.False(lido.TemCadastro());
        var devolvido = lido with { Matriz = lido.Matriz! with { Componentes = lido.Matriz.Componentes.Select(c => c.Id == "tasks" ? c with { Nome = "Tasks do agente" } : c).ToArray() } };
        var resposta = await Gravar(dev, devolvido, 1);
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        var resultado = (await resposta.Content.ReadFromJsonAsync<ResultadoMatrix>())!;
        Assert.False(resultado.Revisao.Documento.TemCadastro());
        // A tasks não tem célula: renomeá-la muda a definição do eixo, mas não o recorte de ninguém.
        Assert.Empty(resultado.Mudancas.Celulas);
        dev.DefaultRequestHeaders.Add(Desenho, "1");
        var gravado = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))![^1].Documento.Matriz!;
        Assert.Equal(("Tasks do agente", "Descrição de tasks", "recebe work item como recurso"),
            (gravado.Componentes[1].Nome, gravado.Componentes[1].Descricao!, gravado.Componentes[1].Rotulo!));
        Assert.Equal(("Descrição de chat", "Layer web"), (gravado.Componentes[0].Descricao!, gravado.Layers[0].Descricao!));
        // Quem manda o cabeçalho conhece o cadastro: limpar a descrição é a decisão dele, e a API não a completa.
        var atual = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))![^1].Documento;
        var limpo = atual with { Matriz = atual.Matriz! with { Componentes = [atual.Matriz.Componentes[0] with { Descricao = null }, atual.Matriz.Componentes[1]] } };
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, limpo, 2)).StatusCode);
        Assert.Null((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))![^1].Documento.Matriz!.Componentes[0].Descricao);
        // O mapa segue a mesma regra.
        var mapa = Mapa() with { Mapa = Mapa().Mapa! with { Componentes = [Mapa().Mapa!.Componentes[0] with { Descricao = "Chat da task", Autor = Agente }, Mapa().Mapa!.Componentes[1]] } };
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, mapa, 1)).StatusCode);
        dev.DefaultRequestHeaders.Remove(Desenho);
        var mapaLido = (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))![^1].Documento;
        Assert.False(mapaLido.TemCadastro());
        Assert.Equal(HttpStatusCode.OK, (await Gravar(dev, mapaLido, 2)).StatusCode);
        dev.DefaultRequestHeaders.Add(Desenho, "1");
        Assert.Equal("Chat da task", (await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Mapa())))![^1].Documento.Mapa!.Componentes[0].Descricao);
    }

    [Fact]
    public async Task O_desenho_tem_rota_e_versao_proprias_e_nao_vai_a_quem_nao_manda_o_cabecalho()
    {
        var (dev, bia) = await Preparar();
        Assert.Empty((await dev.GetFromJsonAsync<RevisaoDoDesenhoMatrix[]>(RotaDoDesenho))!);
        // Simular não grava; aplicar grava a versão 1; a versão vencida é 409; cartão fora da matriz é 400.
        var simulado = await Posicionar(dev, 0, false, ("chat", 40, 80));
        Assert.Equal(HttpStatusCode.OK, simulado.StatusCode);
        Assert.False((await simulado.Content.ReadFromJsonAsync<ResultadoDoDesenhoMatrix>())!.Aplicado);
        Assert.Empty((await dev.GetFromJsonAsync<RevisaoDoDesenhoMatrix[]>(RotaDoDesenho))!);
        var aplicado = await Posicionar(dev, 0, true, ("chat", 40, 80), ("tasks", 360, 80));
        Assert.Equal(HttpStatusCode.OK, aplicado.StatusCode);
        Assert.Equal(1, (await aplicado.Content.ReadFromJsonAsync<ResultadoDoDesenhoMatrix>())!.Revisao.Versao);
        Assert.Equal(HttpStatusCode.Conflict, (await Posicionar(dev, 0, true, ("chat", 1, 1))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Posicionar(dev, 1, true, ("fora", 1, 1))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await dev.PutAsJsonAsync("/api/matrix/app/matriz/outra/desenho?aplicar=true",
            new EdicaoDoDesenhoMatrix(0, new("app", "demanda", [])))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Posicionar(dev, 1, true, ("chat", 50, 80), ("tasks", 360, 80))).StatusCode);
        var desenho = (await dev.GetFromJsonAsync<RevisaoDoDesenhoMatrix[]>(RotaDoDesenho))!;
        Assert.Equal([1, 2], desenho.Select(r => r.Versao));
        Assert.Equal(50, desenho[^1].Desenho.Cartoes[0].X);
        // A matriz não ganhou revisão; a listagem só mostra o stream do desenho a quem manda o cabeçalho, e a rota genérica não o serve.
        Assert.Single((await dev.GetFromJsonAsync<RevisaoMatrix[]>(Rota(Matriz())))!);
        var catalogo = (await dev.GetFromJsonAsync<CabecalhoMatrix[]>("/api/matrix"))!;
        Assert.Equal(2, Assert.Single(catalogo, c => c.Tipo == RegrasDoDesenhoMatrix.Tipo).Versao);
        Assert.Equal(HttpStatusCode.NotFound, (await dev.GetAsync("/api/matrix/app/desenho/demanda")).StatusCode);
        dev.DefaultRequestHeaders.Remove(Desenho);
        Assert.DoesNotContain((await dev.GetFromJsonAsync<CabecalhoMatrix[]>("/api/matrix"))!, c => c.Tipo == RegrasDoDesenhoMatrix.Tipo);
        Assert.Equal(HttpStatusCode.NotFound, (await dev.GetAsync(RotaDoDesenho)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Posicionar(dev, 2, true, ("chat", 0, 0))).StatusCode);
        // Quem não tem acesso à matriz não vê nem move os cartões.
        bia.DefaultRequestHeaders.Add(Desenho, "1");
        Assert.Equal(HttpStatusCode.NotFound, (await bia.GetAsync(RotaDoDesenho)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Posicionar(bia, 2, true, ("chat", 0, 0))).StatusCode);
        dev.DefaultRequestHeaders.Add(Desenho, "1");
        Assert.Equal(2, (await dev.GetFromJsonAsync<RevisaoDoDesenhoMatrix[]>(RotaDoDesenho))!.Length);
    }

    [Fact]
    public async Task No_projeto_o_leitor_ve_o_desenho_e_so_o_editor_move_os_cartoes()
    {
        var (dev, bia) = await Preparar("desenho");
        bia.DefaultRequestHeaders.Add(Desenho, "1");
        Assert.Equal(HttpStatusCode.OK, (await Posicionar(dev, 0, true, ("chat", 10, 10))).StatusCode);
        var lido = (await bia.GetFromJsonAsync<RevisaoDoDesenhoMatrix[]>(RotaDoDesenho))!;
        Assert.Equal(10, Assert.Single(lido).Desenho.Cartoes[0].Y);
        Assert.Equal(HttpStatusCode.Forbidden, (await Posicionar(bia, 1, true, ("chat", 99, 99))).StatusCode);
        Assert.Single((await dev.GetFromJsonAsync<RevisaoDoDesenhoMatrix[]>(RotaDoDesenho))!);
        Assert.Equal("desenho", Assert.Single((await bia.GetFromJsonAsync<CabecalhoMatrix[]>("/api/matrix"))!, c => c.Tipo == RegrasDoDesenhoMatrix.Tipo).Projeto);
    }
}
