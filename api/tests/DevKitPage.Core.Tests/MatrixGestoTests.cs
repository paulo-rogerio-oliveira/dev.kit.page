using System.Text.Json;
using DevKit.Matrix;
using DevKitPage.Core;
using Xunit;

namespace DevKitPage.Core.Tests;

/// <summary>
/// (projeto visual · item 9) Os GESTOS do desenho portados para a API (<see cref="GestosDoDesenhoMatrix"/>, as mesmas regras do desktop e do
/// devcli, que as rotas de gestos servem ao Board): ligar uma layer num cartão novo é a célula mínima — dono e frase, com critério e evidência
/// do pedido — e o que falta no mapa nasce no mesmo gesto; a decisão única decide só o que está sem decisão e não esconde pendência; traçar
/// seta leva a relação ao mapa e a cobertura à matriz. Os contratos do gesto composto e do gesto são fechados (campo desconhecido é recusado).
/// </summary>
public sealed class MatrixGestoTests
{
    private static readonly DateTimeOffset Agora = DateTimeOffset.Parse("2026-12-14T12:00:00Z");
    private static readonly AutorDoEixoMatrix Dev = new(CadastroDosEixosMatrix.Usuario, "dev", Agora);
    private const string Origem = "desenho do projeto no Page em 2026-12-14";

    private static DocumentoMatrix Mapa() => new() { Aplicacao = "app", Id = "app",
        Mapa = new("Aplicação", ["repo-a"], [new("chat", "Chat", "Conservar continuidade"), new("tasks", "Tasks")], [new("web", "Web"), new("cli", "CLI")],
            [new("chat-tasks", "chat", "tasks", ["web", "cli"], "alterar chat", "continuidade", "propagar contexto", "testar ida e volta")]) };
    private static DocumentoMatrix Matriz() => new() { Aplicacao = "app", Id = "demanda", Tipo = "matriz",
        Matriz = new(1, [new("chat", "Chat"), new("tasks", "Tasks")], [new("web", "Web"), new("cli", "CLI")],
            [new("c1", "chat", "web", "verificar", true, "Compartilhado", "rule:28", [new("task-1")], "Contexto", "log"),
             new("c2", "chat", "cli", "verificar", true, "Compartilhado", "rule:28", [new("task-2")], "Contexto", "log")]) };
    private static GestosDoDesenhoMatrix.Dupla Rascunho() => new(Mapa(), Matriz());
    private static GestosDoDesenhoMatrix.Dupla Ligar(GestosDoDesenhoMatrix.Dupla d, string componente, string layer, string? nome = null, string? frase = null)
        => GestosDoDesenhoMatrix.LigarLayer(d, [], componente, layer, nome, frase, new("task-3"), Origem, Dev, Agora);

    [Fact]
    public void Ligar_a_layer_num_cartao_novo_e_a_celula_minima_dono_e_frase_com_criterio_e_evidencia_do_pedido()
    {
        var d = Ligar(Rascunho(), "tasks", "design", "Design", "guarda a proposta do item");
        // O que falta no mapa nasce no mesmo gesto: a layer Design, que só existia no gesto, entra no mapa, cadastrada pelo usuário.
        Assert.Contains(d.DoMapa.Layers, l => l.Id == "design" && l.Nome == "Design" && l.Autor == Dev);
        var celula = d.DaMatriz.Celulas.Single(c => c.Id == "tasks-design");
        Assert.Equal((true, "alterar", "guarda a proposta do item", Origem, "task-3"),
            (celula.Aplicavel, celula.Obrigacao, celula.Justificativa, celula.Origem, celula.Responsaveis.Single().Id));
        Assert.Equal((OperacoesDeComponenteMatrix.CriterioDoPedido + ".", OperacoesDeComponenteMatrix.EvidenciaDoPedido + "."),
            (celula.Criterio, celula.EvidenciaEsperada));
        Assert.Equal("guarda a proposta do item", celula.ObrigacoesEfetivas()[0].Texto);
        // Com critério e evidência informados, valem os do dev; sem origem, a da célula mínima.
        Assert.Equal("Confere a proposta", OperacoesDeComponenteMatrix.CriterioDaCelula("Confere a proposta", new("t", 2)));
        Assert.Equal(OperacoesDeComponenteMatrix.EvidenciaDoPedido + " 2.", OperacoesDeComponenteMatrix.EvidenciaDaCelula(" ", new("t", 2)));
        Assert.Equal(OperacoesDeComponenteMatrix.OrigemDaCelulaMinima,
            GestosDoDesenhoMatrix.LigarLayer(Rascunho(), [], "tasks", "web", null, "a web consome", new("task-3"), null, Dev, Agora).DaMatriz.Celulas.Single(c => c.Id == "tasks-web").Origem);

        // Sem nome, a layer que não está no mapa é recusada: a recusa de sempre.
        Assert.Contains("não é layer do mapa", Assert.Throws<ArgumentException>(() => Ligar(Rascunho(), "tasks", "mobile")).Message);
        Assert.True(GestosDoDesenhoMatrix.PedeCelulaMinima(Rascunho().DaMatriz, "tasks"));
        Assert.False(GestosDoDesenhoMatrix.PedeCelulaMinima(Rascunho().DaMatriz, "chat"));
    }

    [Fact]
    public void A_decisao_unica_decide_so_o_que_esta_sem_decisao_e_nao_esconde_pendencia()
    {
        var d = GestosDoDesenhoMatrix.CriarCartao(Rascunho(), "board", "Board do projeto", "Mostra o pacote", null, "expõe o pacote", Dev);
        // O componente que não estava no mapa nasce nele no mesmo gesto, com o rótulo só na cópia da matriz.
        var noMapa = d.DoMapa.Componentes.Single(c => c.Id == "board");
        Assert.Equal(("Board do projeto", Dev, CadastroDosEixosMatrix.Componente), (noMapa.Nome, noMapa.Autor, noMapa.Papel!));
        Assert.Null(noMapa.Rotulo);
        Assert.Equal("expõe o pacote", d.DaMatriz.Componentes.Single(c => c.Id == "board").Rotulo);
        Assert.True(GestosDoDesenhoMatrix.PedeCelulaMinima(d.DaMatriz, "board"));

        d = Ligar(d, "board", "web", frase: "publica o pacote gerado");
        var ligada = d.DaMatriz.Celulas.Single(c => c.Id == "board-web");
        Assert.Equal(("publica o pacote gerado", OperacoesDeComponenteMatrix.CriterioDoPedido + "."), (ligada.Justificativa, ligada.Criterio));

        // A decisão única: as layers sem decisão do cartão ficam não se aplica, com o mesmo motivo e o dono; a ligada não muda.
        var (decidido, decididas) = GestosDoDesenhoMatrix.DecidirAsDemais(d, [], "board", "o Board não tem CLI nem avaliação própria", new("task-3"), Origem, Dev);
        Assert.Equal(["CLI"], decididas);
        var naoSeAplica = decidido.DaMatriz.Celulas.Single(c => c.Id == "board-cli");
        Assert.Equal((false, "o Board não tem CLI nem avaliação própria", "task-3"), (naoSeAplica.Aplicavel, naoSeAplica.Justificativa, naoSeAplica.Responsaveis.Single().Id));
        Assert.Equal(ligada, decidido.DaMatriz.Celulas.Single(c => c.Id == "board-web"));
        // O que falta nos outros cartões (a coordenada tasks × web e tasks × CLI) continua cobrado pela prontidão: a decisão única não esconde pendência.
        var mapaSemRelacao = d.DoMapa with { Relacoes = [] };
        var pendencias = Assert.Throws<ArgumentException>(() => RegrasProntidaoMatrix.Validar(decidido.DaMatriz, mapaSemRelacao)).Message;
        Assert.Contains("tasks", pendencias);
        Assert.DoesNotContain("board", pendencias);
        // Sem motivo, a decisão única é recusada.
        Assert.Contains("exige o motivo", Assert.Throws<ArgumentException>(
            () => GestosDoDesenhoMatrix.DecidirAsDemais(d, [], "board", " ", new("task-3"), Origem, Dev)).Message);
    }

    [Fact]
    public void Tracar_seta_leva_a_relacao_ao_mapa_e_a_cobertura_a_matriz()
    {
        // Sem layer ligada na origem, a seta é recusada: a recusa de sempre.
        Assert.Contains("Ligue uma layer em Tasks", Assert.Throws<ArgumentException>(
            () => GestosDoDesenhoMatrix.TracarSeta(Rascunho(), "tasks", "chat", "a task abre o chat")).Message);

        var d = Ligar(Rascunho(), "tasks", "web");
        var (comSeta, relacao) = GestosDoDesenhoMatrix.TracarSeta(d, "tasks", "chat", "a task abre o chat");
        Assert.Equal("tasks-chat", relacao);
        var nova = comSeta.DoMapa.Relacoes.Single(r => r.Id == "tasks-chat");
        Assert.Equal(["web"], nova.Layers);
        Assert.Equal(("alteração em Tasks", "a task abre o chat", "a task abre o chat", "Conferir Chat quando Tasks muda."),
            (nova.Gatilho, nova.Motivo, nova.Propagacao, nova.Verificacao));
        Assert.Equal(new CoberturaRelacaoMatrix("tasks-chat", "c1"), Assert.Single(comSeta.DaMatriz.Coberturas!));
        // A relação que o mapa já tem entre os dois é a mesma: não é reescrita, e a cobertura entra.
        var (mesma, id) = GestosDoDesenhoMatrix.TracarSeta(new(d.Mapa, d.Matriz), "chat", "tasks", "de novo");
        Assert.Equal("chat-tasks", id);
        Assert.Contains(mesma.DaMatriz.Coberturas!, c => c.Relacao == "chat-tasks" && c.Celula == "tasks-web");
    }

    [Fact]
    public void Os_contratos_do_gesto_sao_fechados_e_as_recusas_do_criar_cartao_sao_as_de_sempre()
    {
        Assert.Contains("exige --nome", Assert.Throws<ArgumentException>(
            () => GestosDoDesenhoMatrix.CriarCartao(Rascunho(), "novo", null, null, null, null, Dev)).Message);
        Assert.Contains("já tem cartão", Assert.Throws<ArgumentException>(
            () => GestosDoDesenhoMatrix.CriarCartao(Rascunho(), "chat", null, null, null, null, Dev)).Message);
        var juncao = JsonSerializer.Deserialize<EdicaoCompostaMatrix>(
            JsonSerializer.Serialize(new EdicaoCompostaMatrix(1, null, 1, Rascunho().Matriz), RegrasMatrix.Json), RegrasMatrix.Json)!;
        Assert.Null(juncao.Mapa);
        Assert.Equal((1, 1), (juncao.VersaoEsperadaDoMapa, juncao.VersaoEsperadaDaMatriz));
        var gesto = JsonSerializer.Deserialize<GestoDoDesenhoV1>("""{"tipo":"ligar-layer","mapa":{},"matriz":{},"componente":"tasks","layer":"web","dono":{"id":"task-3"}}""", RegrasMatrix.Json)!;
        Assert.Equal(("ligar-layer", "tasks", "web", "task-3"), (gesto.Tipo, gesto.Componente, gesto.Layer, gesto.Dono!.Id));
        // Campo desconhecido é recusado, em vez de substituir a definição em silêncio.
        Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<EdicaoCompostaMatrix>("""{"versaoEsperadaDoMapa":1,"matriz":{},"desenho":{}}""", RegrasMatrix.Json));
        Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<GestoDoDesenhoV1>("""{"tipo":"ligar-layer","mapa":{},"matriz":{},"responsavel":{"id":"task-3"}}""", RegrasMatrix.Json));
    }
}
