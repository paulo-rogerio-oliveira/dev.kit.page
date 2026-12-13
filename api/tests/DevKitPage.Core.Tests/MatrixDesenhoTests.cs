using System.Text.Json;
using DevKit.Matrix;
using DevKitPage.Core;
using Xunit;

namespace DevKitPage.Core.Tests;

/// <summary>
/// (projeto matrix-desenho · item 1) As regras do componente cadastrável espelhadas do git.kit, com os mesmos cenários: o cadastro
/// (descrição, autor, papel, referência visual e rótulo) é opcional e some do JSON quando vazio; documentos v1, v2 e o mapa devkit r14
/// abrem iguais; a comparação de eixos olha só Id, Nome e Orientação; a forma sem cadastro e a preservação do que o cliente antigo
/// omitiu; o documento de desenho conferido contra a matriz; prontidão igual com e sem cadastro.
/// </summary>
public sealed class MatrixDesenhoTests
{
    private static readonly DateTimeOffset Agora = DateTimeOffset.Parse("2026-12-09T12:00:00Z");
    private static readonly AutorDoEixoMatrix Agente = new(CadastroDosEixosMatrix.Agente, "claude:opus", Agora);

    private const string MatrizV1 = """
        {"contrato":1,"aplicacao":"app","tipo":"matriz","id":"demanda","projeto":"","matriz":{"revisaoDoMapa":1,
        "componentes":[{"id":"chat","nome":"Chat","orientacao":"Conservar continuidade"},{"id":"tasks","nome":"Tasks","orientacao":""}],
        "layers":[{"id":"web","nome":"Web","orientacao":""},{"id":"cli","nome":"CLI","orientacao":""}],
        "celulas":[{"id":"c1","componente":"chat","layer":"web","obrigacao":"verificar","aplicavel":true,"justificativa":"Superfície compartilhada",
          "origem":"rule:28","responsaveis":[{"id":"task-1","item":null}],"criterio":"Contexto preservado","evidenciaEsperada":"log do cenário"}]}}
        """;

    private static DocumentoMatrix Mapa() => new() { Aplicacao = "app", Id = "app",
        Mapa = new("Aplicação", ["repo-a"], [new("chat", "Chat", "Conservar continuidade"), new("tasks", "Tasks")], [new("web", "Web"), new("cli", "CLI")],
            [new("chat-tasks", "chat", "tasks", ["web", "cli"], "alterar chat", "continuidade", "propagar contexto", "testar ida e volta")]) };
    private static CelulaMatrix Celula(string id = "c1", string layer = "web", string responsavel = "task-1")
        => new(id, "chat", layer, "verificar", true, "Superfície compartilhada", "rule:28", [new(responsavel)], "Contexto preservado", "log do cenário");
    private static DocumentoMatrix Matriz() => new()
    {
        Aplicacao = "app", Id = "demanda", Tipo = "matriz",
        Matriz = new(1, Mapa().Mapa!.Componentes, Mapa().Mapa!.Layers, [Celula().ComoV2(), Celula("c2", "cli", "task-2").ComoV2()])
    };
    private static RevisaoMatrix Rev(int versao, DocumentoMatrix d) => new(versao, "dev", Agora, d);
    private static RegistroMatrix Reg(string celula, string responsavel)
        => new(celula, 1, responsavel, "implementacao", "atendido", "Conferido", ["evidencia-do-cenario"], new() { ["repo-a"] = new('a', 40) });

    private static EixoMatrix ComCadastro(EixoMatrix e, string papel, string? rotulo = null) => e with
    {
        Descricao = "Descrição de " + e.Id, Autor = Agente, Papel = papel, ReferenciaVisual = new("git-kit", "chat-da-task", 3), Rotulo = rotulo
    };
    private static DocumentoMatrix Cadastrada(DocumentoMatrix d, string rotulo = "recebe work item como recurso") => d with
    {
        Matriz = d.Matriz! with
        {
            Componentes = d.Matriz.Componentes.Select(c => ComCadastro(c, CadastroDosEixosMatrix.Componente, rotulo)).ToArray(),
            Layers = d.Matriz.Layers.Select(l => ComCadastro(l, CadastroDosEixosMatrix.Layer)).ToArray()
        }
    };

    [Fact]
    public void Mapa_devkit_r14_e_os_documentos_v1_e_v2_abrem_iguais_sem_migracao()
    {
        var texto = File.ReadAllText(Path.Combine(Fixtures.Pasta("matrix"), "mapa-devkit-r14.json")).Replace("\r\n", "\n").TrimEnd();
        var r14 = JsonSerializer.Deserialize<RevisaoMatrix>(texto, RegrasMatrix.Json)!;
        var mapa = r14.Documento.Mapa!;
        Assert.Equal((14, 30, 5, 36), (r14.Versao, mapa.Componentes.Length, mapa.Layers.Length, mapa.Relacoes.Length));
        RegrasMatrix.Validar(r14.Documento);
        Assert.False(r14.Documento.TemCadastro());
        Assert.Same(r14.Documento, r14.Documento.SemCadastro());
        Assert.Equal(texto, JsonSerializer.Serialize(r14, RegrasMatrix.Json).Replace("\r\n", "\n"));
        var v1 = JsonSerializer.Deserialize<DocumentoMatrix>(MatrizV1, RegrasMatrix.Json)!;
        var v2 = (v1 with { Contrato = VersoesDaMatrix.V2 }).Normalizar();
        Assert.False(v1.TemCadastro() || v2.TemCadastro());
        Assert.Empty(RegrasMatrix.Comparar(v1, v2).Celulas);
        Assert.DoesNotContain("descricao", JsonSerializer.Serialize(v2, RegrasMatrix.Json));
        RegrasMatrix.Validar(v1);
        RegrasMatrix.Validar(v2);
    }

    private sealed record EixoAnterior(string Id, string Nome, string Orientacao);

    [Fact]
    public void Cadastro_e_opcional_some_do_json_quando_vazio_e_o_cliente_antigo_recusaria()
    {
        var vazio = new EixoMatrix("chat", "Chat") { Descricao = "  ", Papel = "", Rotulo = "" };
        Assert.False(vazio.TemCadastro());
        Assert.Equal("""{"id":"chat","nome":"Chat","orientacao":""}""", JsonSerializer.Serialize(vazio, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
        var cheio = ComCadastro(new EixoMatrix("chat", "Chat", "Conservar"), CadastroDosEixosMatrix.Componente, "recebe work item como recurso");
        var json = JsonSerializer.Serialize(cheio, RegrasMatrix.Json);
        foreach (var campo in new[] { "\"descricao\"", "\"autor\"", "\"tipo\": \"agente\"", "\"papel\": \"componente\"", "\"referenciaVisual\"", "\"rotulo\"" })
            Assert.Contains(campo, json);
        Assert.Equal(cheio, JsonSerializer.Deserialize<EixoMatrix>(json, RegrasMatrix.Json));
        Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<EixoAnterior>(json, RegrasMatrix.Json));
        Assert.Equal(new EixoAnterior("chat", "Chat", "Conservar"), JsonSerializer.Deserialize<EixoAnterior>(
            JsonSerializer.Serialize(cheio.SemCadastro(), RegrasMatrix.Json), RegrasMatrix.Json));
        Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<DocumentoMatrix>(
            """{"contrato":2,"aplicacao":"app","tipo":"mapa","id":"app","projeto":"","desenho":{}}""", RegrasMatrix.Json));
        Assert.Equal(VersoesDaMatrix.V2, new DocumentoMatrix().Contrato);
    }

    /// <summary>O teste que falharia antes da mudança: pela igualdade de record, o cadastro derrubaria as células do eixo.</summary>
    [Fact]
    public void Editar_cadastro_ou_rotulo_conserva_os_resultados_e_nome_ou_orientacao_derrubam()
    {
        var historico = new List<RevisaoMatrix> { Rev(1, Matriz().Normalizar()) };
        var (c1, c2) = (Reg("c1", "task-1"), Reg("c2", "task-2"));
        historico.Add(Rev(2, Cadastrada(historico[0].Documento)));
        Assert.Empty(RegrasMatrix.Comparar(historico[0].Documento, historico[1].Documento).Celulas);
        var r2 = historico[1].Documento;
        historico.Add(Rev(3, r2 with { Matriz = r2.Matriz! with
        {
            Componentes = r2.Matriz.Componentes.Select(c => c with { Rotulo = "ganha novo recurso", Descricao = "Outra", Papel = null,
                Autor = new(CadastroDosEixosMatrix.Usuario, "dev", Agora), ReferenciaVisual = new("git-kit", "chat-da-task", 4) }).ToArray()
        } }));
        for (var i = 1; i < historico.Count; i++)
        {
            Assert.Empty(RegrasMatrix.Comparar(historico[i - 1].Documento, historico[i].Documento).Celulas);
            Assert.Empty(RegrasMatrix.ObrigacoesAlteradas(historico[i - 1].Documento, historico[i].Documento));
        }
        Assert.Empty(RegrasAvaliacaoMatrix.MotivoDaObsolescencia(c1, historico));
        Assert.Empty(RegrasAvaliacaoMatrix.MotivoDaObsolescencia(c2, historico));
        Assert.True(RegrasMatrix.RegistroVigente(c1, historico[0], historico[^1]));
        var r3 = historico[^1].Documento;
        historico.Add(Rev(4, r3 with { Matriz = r3.Matriz! with { Componentes = r3.Matriz.Componentes.Select(c => c.Id == "chat" ? c with { Nome = "Chat da task" } : c).ToArray() } }));
        Assert.Equal(["c1", "c2"], RegrasMatrix.Comparar(historico[2].Documento, historico[3].Documento).Celulas.Order());
        Assert.Contains("revisão 4", RegrasAvaliacaoMatrix.MotivoDaObsolescencia(c1, historico));
        Assert.Contains("revisão 4", RegrasAvaliacaoMatrix.MotivoDaObsolescencia(c2, historico));
        var r4 = historico[^1].Documento;
        var r5 = r4 with { Matriz = r4.Matriz! with { Layers = r4.Matriz.Layers.Select(l => l.Id == "web" ? l with { Orientacao = "Só pela API" } : l).ToArray() } };
        Assert.Equal(["c1"], RegrasMatrix.Comparar(r4, r5).Celulas);
        Assert.Equal(new[] { ("c1", "c1.1") }, RegrasMatrix.ObrigacoesAlteradas(r4, r5));
    }

    [Fact]
    public void Cadastro_incoerente_e_recusado_e_o_rotulo_e_so_do_componente_da_matriz()
    {
        var matriz = Matriz();
        var m = matriz.Matriz!;
        RegrasMatrix.Validar(Cadastrada(matriz));
        void Recusa(string trecho, DocumentoMatrix d) => Assert.Contains(trecho, Assert.Throws<ArgumentException>(() => RegrasMatrix.Validar(d)).Message);
        DocumentoMatrix ComComponente(EixoMatrix e) => matriz with { Matriz = m with { Componentes = [e, .. m.Componentes.Skip(1)] } };
        var chat = m.Componentes[0];
        Recusa("Papel de chat", ComComponente(chat with { Papel = CadastroDosEixosMatrix.Layer }));
        Recusa("Papel de web", matriz with { Matriz = m with { Layers = [m.Layers[0] with { Papel = CadastroDosEixosMatrix.Componente }, m.Layers[1]] } });
        Recusa("Rótulo de web", matriz with { Matriz = m with { Layers = [m.Layers[0] with { Rotulo = "x" }, m.Layers[1]] } });
        Recusa("Autor de chat", ComComponente(chat with { Autor = new("robo", "x", Agora) }));
        Recusa("Autor de chat", ComComponente(chat with { Autor = new(CadastroDosEixosMatrix.Usuario, " ", Agora) }));
        Recusa("Autor de chat", ComComponente(chat with { Autor = new(CadastroDosEixosMatrix.Usuario, "dev", default) }));
        Recusa("Referência visual de chat", ComComponente(chat with { ReferenciaVisual = new("git-kit", "chat", 0) }));
        Recusa("Referência visual de chat", ComComponente(chat with { ReferenciaVisual = new("", "chat", 1) }));
        Recusa("Descrição de chat", ComComponente(chat with { Descricao = new string('x', 16001) }));
        Recusa("Rótulo de chat", ComComponente(chat with { Rotulo = new string('x', 501) }));
        var mapa = Mapa();
        Recusa("Rótulo de chat", mapa with { Mapa = mapa.Mapa! with { Componentes = [mapa.Mapa.Componentes[0] with { Rotulo = "x" }, mapa.Mapa.Componentes[1]] } });
    }

    [Fact]
    public void A_forma_sem_cadastro_e_a_preservacao_do_que_o_cliente_antigo_omitiu()
    {
        var anterior = Cadastrada(Matriz());
        var lido = anterior.SemCadastro();
        Assert.False(lido.TemCadastro());
        var devolvido = lido with { Matriz = lido.Matriz! with { Layers = [lido.Matriz.Layers[0] with { Nome = "Web e Board" }, new("desktop", "Desktop")],
            Celulas = [lido.Matriz.Celulas[0]] } };
        var preservado = devolvido.PreservarCadastro(anterior);
        var web = preservado.Matriz!.Layers[0];
        Assert.Equal(("Web e Board", "Descrição de web", CadastroDosEixosMatrix.Layer), (web.Nome, web.Descricao, web.Papel));
        Assert.False(preservado.Matriz.Layers[1].TemCadastro());
        Assert.DoesNotContain(preservado.Matriz.Layers, l => l.Id == "cli");
        Assert.Equal(anterior.Matriz!.Componentes, preservado.Matriz.Componentes);
        RegrasMatrix.Validar(preservado);
        var limpo = anterior with { Matriz = anterior.Matriz with { Componentes = [anterior.Matriz.Componentes[0] with { Descricao = null }, anterior.Matriz.Componentes[1]] } };
        Assert.Null(limpo.PreservarCadastro(anterior).Matriz!.Componentes[0].Descricao);
    }

    /// <summary>
    /// (D1 da avaliação 408) Espelho da regra que o host usa ao sincronizar: a revisão importada sem o cadastro é a mesma definição da
    /// origem completa; cadastro dos dois lados ou outra definição continuam divergência.
    /// </summary>
    [Fact]
    public void So_a_forma_sem_cadastro_da_origem_e_a_mesma_definicao()
    {
        var origem = Cadastrada(Matriz());
        var local = origem.SemCadastro();
        Assert.True(RegrasMatrix.SoFaltaCadastro(local, origem));
        Assert.False(RegrasMatrix.SoFaltaCadastro(local, local));
        Assert.False(RegrasMatrix.SoFaltaCadastro(origem, origem));
        Assert.False(RegrasMatrix.SoFaltaCadastro(origem, Cadastrada(Matriz(), "outro rótulo")));
        var m = local.Matriz!;
        // As células daqui já são v2: o critério que conta é o da obrigação (o da célula só espelha a ".1" e não é gravado).
        var c1 = m.Celulas[0];
        Assert.False(RegrasMatrix.SoFaltaCadastro(local with { Matriz = m with
            { Celulas = [c1 with { Obrigacoes = [c1.Obrigacoes![0] with { Criterio = "Outro critério" }] }, m.Celulas[1]] } }, origem));
        Assert.False(RegrasMatrix.SoFaltaCadastro(local with { Matriz = m with { Componentes = [m.Componentes[0] with { Nome = "Chat da task" }, m.Componentes[1]] } }, origem));
        // A célula ainda na forma v1 na origem e com as obrigações no journal: a comparação é na forma canônica.
        var v2 = JsonSerializer.Deserialize<DocumentoMatrix>(MatrizV1, RegrasMatrix.Json)! with { Contrato = VersoesDaMatrix.V2 };
        Assert.True(RegrasMatrix.SoFaltaCadastro(v2.Normalizar(), Cadastrada(v2)));
    }

    /// <summary>
    /// (Proposta B da avaliação 408) Espelho da regra que o host usa ao sincronizar: a projeção v1 da origem v2 — a que a API serve a
    /// quem não manda o cabeçalho da matrix-v2 —, sem ou com o cadastro, é a mesma definição, inclusive com a segunda obrigação que a v1
    /// não expressa; outra definição não é.
    /// </summary>
    [Fact]
    public void A_projecao_v1_da_origem_v2_e_a_mesma_definicao()
    {
        var normal = Cadastrada(Matriz()).Normalizar();
        var c1 = normal.Matriz!.Celulas[0];
        var origem = normal with { Matriz = normal.Matriz with { Celulas = [c1 with { Obrigacoes = [.. c1.Obrigacoes!,
            new("c1.2", "Conferir a ida e volta", "rule:28", "Contexto igual nos dois lados", "log da ida e volta")] }, normal.Matriz.Celulas[1]] } };
        var local = origem.ParaV1()!.SemCadastro();
        Assert.True(RegrasMatrix.SoProjecaoV1(local, origem));
        Assert.True(RegrasMatrix.SoProjecaoV1(origem.ParaV1()!, origem));
        Assert.True(RegrasMatrix.CopiaIncompleta(local, origem));
        Assert.False(RegrasMatrix.SoFaltaCadastro(local, origem));
        Assert.False(RegrasMatrix.SoProjecaoV1(origem, origem));
        Assert.False(RegrasMatrix.SoProjecaoV1(local, local));
        var lm = local.Matriz!;
        Assert.False(RegrasMatrix.SoProjecaoV1(local with { Matriz = lm with { Celulas = [lm.Celulas[0] with { Justificativa = "Outra obrigação" }, lm.Celulas[1]] } }, origem));
        var mapa = Mapa();
        Assert.True(RegrasMatrix.CopiaIncompleta(mapa.ParaV1()!, mapa));
    }

    [Fact]
    public void O_desenho_e_conferido_contra_a_revisao_atual_da_matriz()
    {
        var matriz = Matriz();
        RegrasDoDesenhoMatrix.ValidarContra(new("app", "demanda", [new("chat", 10, 20), new("tasks", -5, 0)]), matriz);
        RegrasDoDesenhoMatrix.ValidarContra(new("app", "demanda", []), matriz);
        void Recusa(string trecho, DesenhoMatrix d) => Assert.Contains(trecho, Assert.Throws<ArgumentException>(() => RegrasDoDesenhoMatrix.ValidarContra(d, matriz)).Message);
        Recusa("fora não é componente", new("app", "demanda", [new("fora", 0, 0)]));
        Recusa("um cartão por componente", new("app", "demanda", [new("chat", 0, 0), new("chat", 1, 1)]));
        Recusa("posição finita", new("app", "demanda", [new("chat", double.PositiveInfinity, 0)]));
        Recusa("posição finita", new("app", "demanda", [new("chat", 0, 2_000_000)]));
        Recusa("a matriz não existe", new("app", "outra", []));
        Assert.Contains("aplicação e matriz", Assert.Throws<ArgumentException>(() => RegrasDoDesenhoMatrix.Validar(new("", "demanda", []))).Message);
        Assert.Contains("não existe", Assert.Throws<ArgumentException>(() => RegrasDoDesenhoMatrix.ValidarContra(new("app", "demanda", []), null)).Message);
    }

    [Fact]
    public void A_prontidao_e_a_mesma_com_e_sem_cadastro()
    {
        var matriz = Matriz().Normalizar();
        var semCadastro = Assert.Throws<ArgumentException>(() => RegrasProntidaoMatrix.Validar(matriz.Matriz!, Mapa().Mapa!)).Message;
        Assert.Equal(semCadastro, Assert.Throws<ArgumentException>(() => RegrasProntidaoMatrix.Validar(Cadastrada(matriz).Matriz!, Mapa().Mapa!)).Message);
        Assert.Contains("tasks × web", semCadastro);
        var completa = matriz.Matriz! with { Componentes = [matriz.Matriz.Componentes[0]] };
        var mapaSemRelacao = Mapa().Mapa! with { Relacoes = [] };
        RegrasProntidaoMatrix.Validar(completa, mapaSemRelacao);
        RegrasProntidaoMatrix.Validar(Cadastrada(matriz with { Matriz = completa }).Matriz!, mapaSemRelacao);
    }
}
