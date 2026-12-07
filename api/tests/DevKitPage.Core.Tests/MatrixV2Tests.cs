using System.Text.Json;
using DevKit.Matrix;
using DevKitPage.Core;
using Xunit;

namespace DevKitPage.Core.Tests;

/// <summary>
/// (projeto matrix-obrigações · item 1) As regras matrix-v2 espelhadas do git.kit, com os mesmos cenários: obrigação por linha com id
/// estável, resultado por obrigação, obsolescência só da obrigação editada, aceite do desenvolvedor (motivo, autor, data, evidências e
/// SHAs do último resultado) e o documento v1 abrindo igual (a obrigação original vira a ".1").
/// </summary>
public sealed class MatrixV2Tests
{
    private static readonly DateTimeOffset Agora = DateTimeOffset.Parse("2026-12-07T12:00:00Z");

    /// <summary>Um documento como o código anterior gravava: contrato 1, uma obrigação por célula nos campos dela.</summary>
    private const string MatrizV1 = """
        {"contrato":1,"aplicacao":"app","tipo":"matriz","id":"demanda","projeto":"","matriz":{"revisaoDoMapa":1,
        "componentes":[{"id":"chat","nome":"Chat","orientacao":""}],"layers":[{"id":"web","nome":"Web","orientacao":""},{"id":"cli","nome":"CLI","orientacao":""}],
        "celulas":[{"id":"c1","componente":"chat","layer":"web","obrigacao":"verificar","aplicavel":true,"justificativa":"Superfície compartilhada",
          "origem":"rule:28","responsaveis":[{"id":"task-1","item":null}],"criterio":"Contexto preservado","evidenciaEsperada":"log do cenário"},
         {"id":"c2","componente":"chat","layer":"cli","obrigacao":"verificar","aplicavel":true,"justificativa":"CLI compartilhada","origem":"rule:28",
          "responsaveis":[{"id":"task-2","item":null}],"criterio":"Contexto preservado","evidenciaEsperada":"log do cenário"}]}}
        """;

    private static DocumentoMatrix Mapa() => new() { Aplicacao = "app", Id = "app",
        Mapa = new("Aplicação", ["repo-a"], [new("chat", "Chat")], [new("web", "Web"), new("cli", "CLI")], []) };
    private static ObrigacaoDaCelulaMatrix Obr(string id, string texto) => new(id, texto, "rule:28", "Contexto preservado", "log do cenário");
    private static CelulaMatrix Celula(string id = "c1", string layer = "web", string responsavel = "task-1")
        => new(id, "chat", layer, "verificar", true, "Superfície compartilhada", "rule:28", [new(responsavel)], "Contexto preservado", "log do cenário");
    private static DocumentoMatrix MatrizV2() => new()
    {
        Aplicacao = "app", Id = "demanda", Tipo = "matriz",
        Matriz = new(1, Mapa().Mapa!.Componentes, Mapa().Mapa!.Layers,
        [Celula().ComoV2() with { Obrigacoes = [Obr("c1.1", "Superfície compartilhada"), Obr("c1.2", "Documentar o cenário")] }, Celula("c2", "cli", "task-2").ComoV2()])
    };
    private static DocumentoMatrix Reg(string celula, string? obrigacao, string tipo, string resultado, int revisao = 1) => new()
    {
        Aplicacao = "app", Tipo = "registro", Id = "demanda",
        Registro = new(celula, revisao, "task-1", tipo, resultado, "Conferido", ["evidencia-do-cenario"], new() { ["repo-a"] = new('a', 40) })
            { Obrigacao = obrigacao }
    };
    private static RevisaoMatrix Rev(int versao, DocumentoMatrix d) => new(versao, "dev", Agora, d);
    private static DocumentoMatrix Aceite(string celula, string obrigacao, int revisao = 1)
    {
        var r = Reg(celula, obrigacao, VersoesDaMatrix.Aceite, VersoesDaMatrix.Aceito, revisao);
        return r with { Registro = r.Registro! with { Motivo = "Conferido no cenário", Autor = "dev", Em = Agora } };
    }

    [Fact]
    public void Documento_v1_abre_igual_como_v2_e_a_passagem_nao_derruba_resultado()
    {
        var v1 = JsonSerializer.Deserialize<DocumentoMatrix>(MatrizV1, RegrasMatrix.Json)!;
        Assert.Equal(VersoesDaMatrix.V1, v1.Contrato);
        var obr = Assert.Single(v1.Matriz!.Celulas[0].ObrigacoesEfetivas());
        Assert.Equal(("c1.1", "Superfície compartilhada", "Contexto preservado", "log do cenário"), (obr.Id, obr.Texto, obr.Criterio, obr.EvidenciaEsperada));
        var v2 = (v1 with { Contrato = VersoesDaMatrix.V2 }).Normalizar();
        Assert.All(v2.Matriz!.Celulas, c => Assert.NotNull(c.Obrigacoes));
        Assert.Empty(RegrasMatrix.Comparar(v1, v2).Celulas);
        Assert.Empty(RegrasMatrix.ObrigacoesAlteradas(v1, v2));
        Assert.True(v2.CabeNoV1());
        // O journal antigo: registro sem obrigação vale para a ".1"; o JSON do registro v1 não ganha o campo.
        var registro = Reg("c1", null, "avaliacao", "atendido").Registro!;
        Assert.Equal("c1.1", registro.ObrigacaoEfetiva);
        Assert.DoesNotContain("\"obrigacao\"", JsonSerializer.Serialize(registro, RegrasMatrix.Json));
        RegrasMatrix.Validar(v1);
        RegrasMatrix.Validar(v2);
        RegrasProntidaoMatrix.Validar(v2.Matriz!, Mapa().Mapa!);
    }

    [Fact]
    public void Editar_a_obrigacao_2_conserva_o_resultado_da_1_e_a_atribuicao_da_celula_derruba_todas()
    {
        var historico = new List<RevisaoMatrix> { Rev(1, MatrizV2()) };
        var primeira = Reg("c1", "c1.1", "implementacao", "atendido").Registro!;
        var segunda = Reg("c1", "c1.2", "implementacao", "atendido").Registro!;
        historico.Add(Rev(2, OperacoesDeObrigacaoMatrix.Editar(historico[0], "c1.2", "Documentar o cenário e o rollback", null, null, null, 1).Documento));
        Assert.Equal(new[] { "c1" }, RegrasMatrix.Comparar(historico[0].Documento, historico[1].Documento).Celulas);
        Assert.Empty(RegrasAvaliacaoMatrix.MotivoDaObsolescencia(primeira, historico));
        Assert.Equal("Obrigação c1.2 ou atribuição da célula alterada na revisão 2.", RegrasAvaliacaoMatrix.MotivoDaObsolescencia(segunda, historico));
        Assert.True(RegrasMatrix.RegistroVigente(primeira, historico[0], historico[1]));
        Assert.False(RegrasMatrix.RegistroVigente(segunda, historico[0], historico[1]));
        // Justificativa da célula é contexto: nada derruba; responsáveis são atribuição: derruba todas as obrigações da célula.
        var c1 = historico[1].Documento.Matriz!.Celulas[0];
        historico.Add(Rev(3, historico[1].Documento with { Matriz = historico[1].Documento.Matriz! with
        { Celulas = [c1 with { Justificativa = "Outro contexto" }, historico[1].Documento.Matriz!.Celulas[1]] } }));
        Assert.Empty(RegrasAvaliacaoMatrix.MotivoDaObsolescencia(primeira, historico));
        historico.Add(Rev(4, historico[2].Documento with { Matriz = historico[2].Documento.Matriz! with
        { Celulas = [c1 with { Responsaveis = [new("task-3")] }, historico[2].Documento.Matriz!.Celulas[1]] } }));
        Assert.Contains("revisão 4", RegrasAvaliacaoMatrix.MotivoDaObsolescencia(primeira, historico));
        // A leitura de um recorte que engloba a célula fica obsoleta com qualquer mudança dela (a revisão efetiva do avaliador).
        var evento = new EventoMatrix("gatilho:1", "demanda", "maquina", "sessao", 7, 1, 1, 1, ["task-1"], ["c1"], new() { ["repo-a"] = new('a', 40) }, "");
        Assert.Throws<ArgumentException>(() => RegrasAvaliacaoMatrix.ConferirLeitura(evento, historico.Take(3).ToArray()));
    }

    [Fact]
    public void Acrescentar_nao_derruba_nem_renumera_e_desativar_torna_obsoleto_so_o_resultado_dela()
    {
        var historico = new List<RevisaoMatrix> { Rev(1, MatrizV2()) };
        var primeira = Reg("c1", "c1.1", "implementacao", "atendido").Registro!;
        historico.Add(Rev(2, OperacoesDeObrigacaoMatrix.Acrescentar(historico[0], "c1", "Cobrir o rollback", "Rollback testado", "log do rollback", null, 1, Agora).Documento));
        var celula = historico[1].Documento.Matriz!.Celulas[0];
        Assert.Equal(["c1.1", "c1.2", "c1.3"], celula.Obrigacoes!.Select(o => o.Id));
        Assert.Empty(RegrasAvaliacaoMatrix.MotivoDaObsolescencia(primeira, historico));
        var terceira = Reg("c1", "c1.3", "implementacao", "atendido", 2).Registro!;
        historico.Add(Rev(3, OperacoesDeObrigacaoMatrix.Desativar(historico[1], "c1.3", "Fora do escopo", "decisão do dev", 2, Agora).Documento));
        Assert.Contains("revisão 3", RegrasAvaliacaoMatrix.MotivoDaObsolescencia(terceira, historico));
        Assert.Empty(RegrasAvaliacaoMatrix.MotivoDaObsolescencia(primeira, historico));
        Assert.Equal(("Fora do escopo", "decisão do dev"), (historico[2].Documento.Matriz!.Celulas[0].Obrigacoes![2].Desativacao!.Motivo, historico[2].Documento.Matriz!.Celulas[0].Obrigacoes![2].Desativacao!.Origem));
        RegrasMatrix.ValidarEstabilidade(historico.Take(3), historico[2].Documento);
        // Apagar ou renumerar obrigação não é edição: o journal recusa.
        var atual = historico[2].Documento.Matriz!.Celulas[0];
        var ex = Assert.Throws<ArgumentException>(() => RegrasMatrix.ValidarEstabilidade(historico, historico[2].Documento with { Matriz = historico[2].Documento.Matriz! with
        { Celulas = [atual with { Obrigacoes = atual.Obrigacoes!.Take(2).ToArray() }, historico[2].Documento.Matriz!.Celulas[1]] } }));
        Assert.Contains("não pode ser apagada nem renumerada", ex.Message);
        Assert.Throws<ArgumentException>(() => OperacoesDeObrigacaoMatrix.Desativar(historico[2], "c1.3", "de novo", null, 3, Agora));
        Assert.Throws<ArgumentException>(() => OperacoesDeObrigacaoMatrix.Editar(historico[2], "c1.9", "x", null, null, null, 3));
        Assert.Throws<ArgumentException>(() => OperacoesDeObrigacaoMatrix.Editar(historico[2], "c1.1", null, null, null, null, 3));
        Assert.Throws<ArgumentException>(() => OperacoesDeObrigacaoMatrix.Editar(historico[2], "c1.1", "x", null, null, null, 2));
    }

    [Fact]
    public void Aceite_exige_motivo_autor_data_e_resultado_parcial_vigente_e_conserva_as_evidencias()
    {
        var historico = new List<RevisaoMatrix> { Rev(1, MatrizV2()) };
        var registros = new List<RevisaoMatrix>();
        // Sem resultado parcial ou não atendido, não há o que aceitar; motivo vazio é recusado.
        Assert.Contains("não tem resultado parcial", Assert.Throws<ArgumentException>(() => OperacoesDeObrigacaoMatrix.Aceitar(historico[0], registros, "c1.1", "m", null, "dev", Agora)).Message);
        Assert.Contains("exige motivo", Assert.Throws<ArgumentException>(() => OperacoesDeObrigacaoMatrix.Aceitar(historico[0], registros, "c1.1", " ", null, "dev", Agora)).Message);
        Assert.Contains("exige o autor", Assert.Throws<ArgumentException>(() => OperacoesDeObrigacaoMatrix.Aceitar(historico[0], registros, "c1.1", "m", null, "", Agora)).Message);
        registros.Add(Rev(1, Reg("c1", "c1.1", "implementacao", "parcial")));
        var aceite = OperacoesDeObrigacaoMatrix.Aceitar(historico[0], registros, "c1.1", "Conferido no cenário", "dev pediu no chat", "dev.conectado", Agora);
        Assert.Equal(1, aceite.VersaoEsperada);
        var r = aceite.Documento.Registro!;
        Assert.Equal((VersoesDaMatrix.Aceite, VersoesDaMatrix.Aceito, "c1.1", "dev.conectado", "task-1", 1), (r.Tipo, r.Resultado, r.Obrigacao, r.Autor, r.Responsavel, r.RevisaoDaDefinicao));
        Assert.Equal(("Conferido no cenário", "Conferido no cenário · ordem do desenvolvedor: dev pediu no chat", Agora), (r.Motivo, r.Justificativa, r.Em));
        Assert.Equal(registros[0].Documento.Registro!.Evidencias, r.Evidencias);
        Assert.Equal(registros[0].Documento.Registro!.Shas, r.Shas);
        RegrasMatrix.Validar(aceite.Documento);
        RegrasMatrix.ExigirAceite(aceite.Documento, registros, historico);
        registros.Add(Rev(2, aceite.Documento));
        Assert.NotNull(RegrasAvaliacaoMatrix.AceiteVigente("c1", "c1.1", registros, historico));
        Assert.Null(RegrasAvaliacaoMatrix.AceiteVigente("c1", "c1.2", registros, historico));
        // Obrigação cujo último resultado é atendido (depois de um parcial) não tem o que aceitar.
        registros.Add(Rev(3, Reg("c1", "c1.2", "implementacao", "parcial")));
        registros.Add(Rev(4, Reg("c1", "c1.2", "implementacao", "atendido")));
        Assert.Contains("não tem resultado parcial", Assert.Throws<ArgumentException>(() => OperacoesDeObrigacaoMatrix.Aceitar(historico[0], registros, "c1.2", "m", null, "dev", Agora)).Message);
        // O aceite que não conserva as evidências do último resultado, ou parte de resultado obsoleto, é recusado.
        var outraEvidencia = aceite.Documento with { Registro = r with { Evidencias = ["outra"] } };
        Assert.Contains("conserva as evidências", Assert.Throws<ArgumentException>(() => RegrasMatrix.ExigirAceite(outraEvidencia, registros.Take(1).ToList(), historico)).Message);
        var semMotivo = Aceite("c1", "c1.1");
        Assert.Contains("motivo do aceite", Assert.Throws<ArgumentException>(() => RegrasMatrix.Validar(semMotivo with { Registro = semMotivo.Registro! with { Motivo = " " } })).Message);
        Assert.Contains("autor e data", Assert.Throws<ArgumentException>(() => RegrasMatrix.Validar(semMotivo with { Registro = semMotivo.Registro! with { Autor = null } })).Message);
        Assert.Contains("Só o aceite tem resultado aceito", Assert.Throws<ArgumentException>(() => RegrasMatrix.Validar(Reg("c1", "c1.1", "avaliacao", VersoesDaMatrix.Aceito))).Message);
        Assert.Contains("Aceite exige o contrato matrix-v2", Assert.Throws<ArgumentException>(() =>
            RegrasMatrix.Validar(semMotivo with { Contrato = 1, Registro = semMotivo.Registro! with { Obrigacao = null } })).Message);
        Assert.Contains("só existem no aceite", Assert.Throws<ArgumentException>(() =>
            RegrasMatrix.Validar(Reg("c1", "c1.1", "avaliacao", "atendido") with { Registro = Reg("c1", "c1.1", "avaliacao", "atendido").Registro! with { Autor = "dev" } })).Message);
        // Editar a obrigação aceita torna o aceite obsoleto.
        historico.Add(Rev(2, OperacoesDeObrigacaoMatrix.Editar(historico[0], "c1.1", "Outra coisa", null, null, null, 1).Documento));
        Assert.Null(RegrasAvaliacaoMatrix.AceiteVigente("c1", "c1.1", registros, historico));
        Assert.Contains("obsoleto", Assert.Throws<ArgumentException>(() => RegrasMatrix.ExigirAceite(aceite.Documento with { Registro = r with { RevisaoDaDefinicao = 2 } }, registros.Take(1).ToList(), historico)).Message);
    }

    [Fact]
    public void Estado_da_celula_e_o_pior_das_obrigacoes_e_obrigacao_sem_dono_trava_a_prontidao()
    {
        var historico = new List<RevisaoMatrix> { Rev(1, MatrizV2()) };
        var celula = historico[0].Documento.Matriz!.Celulas[0];
        var registros = new List<RevisaoMatrix> { Rev(1, Reg("c1", "c1.1", "implementacao", "parcial")) };
        Assert.Equal("A avaliar", RegrasAvaliacaoMatrix.EstadoDaObrigacao(celula, "c1.1", registros, historico));
        registros.Add(Rev(2, Aceite("c1", "c1.1")));
        Assert.Equal("Aceito", RegrasAvaliacaoMatrix.EstadoDaObrigacao(celula, "c1.1", registros, historico));
        Assert.Equal("", RegrasAvaliacaoMatrix.EstadoDaObrigacao(celula, "c1.2", registros, historico));
        // A célula é o pior estado das obrigações ativas: com a ".2" sem nada, é "a implementar" (vazio na regra); só a ".1", "Aceito".
        Assert.Equal("", RegrasAvaliacaoMatrix.EstadoDaCelula(celula, registros, historico));
        Assert.Equal("Aceito", RegrasAvaliacaoMatrix.EstadoDaCelula(celula with { Obrigacoes = [celula.Obrigacoes![0]] }, registros, historico));
        // O aceite do desenvolvedor decide a obrigação para todos os donos da célula: um dono a mais não a reabre.
        Assert.Equal("Aceito", RegrasAvaliacaoMatrix.EstadoDaCelula(celula with { Obrigacoes = [celula.Obrigacoes![0]], Responsaveis = [new("task-1"), new("task-9")] }, registros, historico));
        Assert.Equal("A avaliar", RegrasAvaliacaoMatrix.EstadoDaCelula(celula with { Aplicavel = false }, registros, historico));
        var mapa = Mapa().Mapa!;
        RegrasProntidaoMatrix.Validar(MatrizV2().Matriz!, mapa);
        Assert.Contains("Célula sem responsável", Assert.Throws<ArgumentException>(() => RegrasProntidaoMatrix.Validar(MatrizV2().Matriz! with
        { Celulas = [celula with { Responsaveis = [] }, MatrizV2().Matriz!.Celulas[1]] }, mapa)).Message);
        Assert.Contains("sem obrigação ativa", Assert.Throws<ArgumentException>(() => RegrasProntidaoMatrix.Validar(MatrizV2().Matriz! with
        { Celulas = [celula with { Obrigacoes = [celula.Obrigacoes![0] with { Desativacao = new("m", "o", Agora) }, celula.Obrigacoes![1] with { Desativacao = new("m", "o", Agora) }] }, MatrizV2().Matriz!.Celulas[1]] }, mapa)).Message);
        Assert.Contains("c1.1", Assert.Throws<ArgumentException>(() => RegrasProntidaoMatrix.Validar(MatrizV2().Matriz! with
        { Celulas = [celula with { Obrigacoes = [Obr("c1.2", "x")] }, MatrizV2().Matriz!.Celulas[1]] }, mapa)).Message);
    }

    [Fact]
    public void Projecao_v1_e_ida_e_volta_do_v2()
    {
        var duas = MatrizV2();
        Assert.False(duas.CabeNoV1());
        Assert.Null(duas.ParaV1(estrito: true));
        var projecao = duas.ParaV1()!;
        Assert.Equal(VersoesDaMatrix.V1, projecao.Contrato);
        Assert.All(projecao.Matriz!.Celulas, c => Assert.Null(c.Obrigacoes));
        Assert.Equal(("Superfície compartilhada", "Contexto preservado", "log do cenário"),
            (projecao.Matriz.Celulas[0].Justificativa, projecao.Matriz.Celulas[0].Criterio, projecao.Matriz.Celulas[0].EvidenciaEsperada));
        var simples = duas with { Matriz = duas.Matriz! with { Celulas = [duas.Matriz.Celulas[0] with { Obrigacoes = [Obr("c1.1", "a")] }, duas.Matriz.Celulas[1]] } };
        Assert.True(simples.CabeNoV1());
        var simplesV1 = simples.ParaV1(estrito: true)!.Matriz!.Celulas[0];
        Assert.Equal(("a", "Contexto preservado"), (simplesV1.Justificativa, simplesV1.Criterio));
        Assert.False(Aceite("c1", "c1.1").CabeNoV1());
        Assert.Equal(VersoesDaMatrix.V1, Aceite("c1", "c1.1").ParaV1()!.Contrato);
        var comDesativacao = duas.Matriz!.Celulas[0] with { Obrigacoes = [duas.Matriz.Celulas[0].Obrigacoes![0], duas.Matriz.Celulas[0].Obrigacoes![1] with { Desativacao = new("motivo", "origem", Agora) }] };
        Assert.False((duas with { Matriz = duas.Matriz with { Celulas = [comDesativacao, duas.Matriz.Celulas[1]] } }).CabeNoV1());
        // Ida e volta: o JSON do v2 (obrigações, desativação e aceite) é o mesmo depois de reler.
        foreach (var d in new[] { duas with { Matriz = duas.Matriz with { Celulas = [comDesativacao, duas.Matriz.Celulas[1]] } }, Aceite("c1", "c1.1") })
        {
            var json = JsonSerializer.Serialize(d, RegrasMatrix.Json);
            Assert.Equal(json, JsonSerializer.Serialize(JsonSerializer.Deserialize<DocumentoMatrix>(json, RegrasMatrix.Json), RegrasMatrix.Json));
            // O JSON da obrigação leva só os campos do contrato: Ativa é derivado e não vai ao fio.
            Assert.DoesNotContain("\"ativa\"", json);
            Assert.DoesNotContain("obrigacoes\": null", json);
            Assert.DoesNotContain("\"criterio\": null", json);
        }
        Assert.Contains("\"obrigacoes\"", JsonSerializer.Serialize(duas, RegrasMatrix.Json));
        Assert.DoesNotContain("\"obrigacoes\"", JsonSerializer.Serialize(JsonSerializer.Deserialize<DocumentoMatrix>(MatrizV1, RegrasMatrix.Json), RegrasMatrix.Json));
    }

    [Fact]
    public void Registro_aponta_obrigacao_existente_e_ativa_da_revisao_e_ids_seguem_a_forma_celula_N()
    {
        var matriz = MatrizV2();
        RevisaoMatrix? Ler(string tipo, string id, int versao) => tipo == "matriz" ? Rev(versao == 0 ? 1 : versao, matriz) : tipo == "mapa" ? Rev(1, Mapa()) : null;
        RegrasMatrix.ValidarReferencia(Reg("c1", "c1.2", "avaliacao", "atendido"), Ler);
        Assert.Contains("Obrigação não pertence à célula", Assert.Throws<ArgumentException>(() => RegrasMatrix.ValidarReferencia(Reg("c1", "c1.9", "avaliacao", "atendido"), Ler)).Message);
        Assert.Contains("revisão atual", Assert.Throws<ArgumentException>(() => RegrasMatrix.ValidarReferencia(Aceite("c1", "c1.1", 2), Ler)).Message);
        var desativada = matriz.Matriz!.Celulas[0] with { Obrigacoes = [matriz.Matriz.Celulas[0].Obrigacoes![0], matriz.Matriz.Celulas[0].Obrigacoes![1] with { Desativacao = new("m", "o", Agora) }] };
        matriz = matriz with { Matriz = matriz.Matriz with { Celulas = [desativada, matriz.Matriz.Celulas[1]] } };
        Assert.Contains("desativada", Assert.Throws<ArgumentException>(() => RegrasMatrix.ValidarReferencia(Reg("c1", "c1.2", "avaliacao", "atendido"), Ler)).Message);
        DocumentoMatrix Com(Func<CelulaMatrix, CelulaMatrix> mudar)
        {
            var m = MatrizV2().Matriz!;
            return MatrizV2() with { Matriz = m with { Celulas = [mudar(m.Celulas[0]), m.Celulas[1]] } };
        }
        Assert.Contains("texto da obrigação", Assert.Throws<ArgumentException>(() => RegrasMatrix.Validar(Com(c => c with { Obrigacoes = [Obr("c1.1", "")] }))).Message);
        Assert.Contains("Id da obrigação", Assert.Throws<ArgumentException>(() => RegrasMatrix.Validar(Com(c => c with { Obrigacoes = [Obr("outra.1", "x")] }))).Message);
        Assert.Contains("IDs inválidos ou duplicados", Assert.Throws<ArgumentException>(() => RegrasMatrix.Validar(Com(c => c with { Obrigacoes = [Obr("c1.1", "x"), Obr("c1.1", "y")] }))).Message);
        Assert.Contains("conservar a obrigação", Assert.Throws<ArgumentException>(() => RegrasMatrix.Validar(Com(c => c with { Obrigacoes = [Obr("c1.2", "x")] }))).Message);
        Assert.Contains("Desativação exige motivo", Assert.Throws<ArgumentException>(() => RegrasMatrix.Validar(Com(c => c with
        { Obrigacoes = [Obr("c1.1", "x"), Obr("c1.2", "y") with { Desativacao = new("", "o", Agora) }] }))).Message);
        Assert.Contains("Obrigações múltiplas exigem o contrato matrix-v2", Assert.Throws<ArgumentException>(() => RegrasMatrix.Validar(MatrizV2() with { Contrato = 1 })).Message);
        Assert.Contains("Contrato matrix desconhecido", Assert.Throws<ArgumentException>(() => RegrasMatrix.Validar(MatrizV2() with { Contrato = 3 })).Message);
        Assert.Contains("Obrigação do registro", Assert.Throws<ArgumentException>(() => RegrasMatrix.Validar(Reg("c1", "c1.1", "avaliacao", "atendido") with { Contrato = 1 })).Message);
        Assert.Equal(("c1", "2"), OperacoesDeObrigacaoMatrix.Separar("c1.2"));
        Assert.Equal("c1.3", OperacoesDeObrigacaoMatrix.ProximoId(MatrizV2().Matriz!.Celulas[0]));
        Assert.Equal("c1.3", OperacoesDeObrigacaoMatrix.ProximoId(desativada));
    }
}
