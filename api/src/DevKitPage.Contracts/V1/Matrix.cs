using System.Text.Json;
using System.Text.Json.Serialization;

namespace DevKit.Matrix;

public sealed record CabecalhoMatrix(string Aplicacao, string Tipo, string Id, string Projeto, int Versao);

// Contrato matrix-v1 e matrix-v2, espelhado em DevKitPage.Contracts. Não depende da UI ou do transporte.
// v2: a célula ganha obrigacoes[] com id estável "<id da célula>.N"; a obrigação original de cada célula vira a ".1".
// Documento v1 é lido como v2 com uma obrigação por célula (ObrigacoesEfetivas); os registros sem obrigação valem para a ".1".
public sealed record EixoMatrix(string Id, string Nome, string Orientacao = "");
public sealed record RelacaoMatrix(string Id, string Origem, string Destino, string[] Layers,
    string Gatilho, string Motivo, string Propagacao, string Verificacao);
public sealed record MapaMatrix(string Nome, string[] Repositorios, EixoMatrix[] Componentes,
    EixoMatrix[] Layers, RelacaoMatrix[] Relacoes);
public sealed record ResponsavelMatrix(string Id, int? Item = null);

/// <summary>
/// Uma obrigação da célula, com id estável formado pelo id da célula e um número (célula.N). Ninguém a apaga: desativar exige
/// motivo, origem e data, e os registros anteriores continuam no histórico.
/// </summary>
public sealed record ObrigacaoDaCelulaMatrix(string Id, string Texto, string Origem, string Criterio, string EvidenciaEsperada)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public DesativacaoDaObrigacaoMatrix? Desativacao { get; init; }
    [JsonIgnore]
    public bool Ativa => Desativacao is null;
}

/// <summary>Desativação com motivo, origem e data; nunca exclusão.</summary>
public sealed record DesativacaoDaObrigacaoMatrix(string Motivo, string Origem, DateTimeOffset Em);

/// <summary>
/// Célula componente × layer. Em matrix-v1 a obrigação única são os campos Obrigacao/Justificativa/Origem/Criterio/EvidenciaEsperada;
/// em matrix-v2 eles são contexto da célula e as obrigações estão em <see cref="Obrigacoes"/> (o conversor grava uma forma ou outra).
/// </summary>
[JsonConverter(typeof(ConversorDeCelulaMatrix))]
public sealed record CelulaMatrix(string Id, string Componente, string Layer, string Obrigacao,
    bool Aplicavel, string Justificativa, string Origem, ResponsavelMatrix[] Responsaveis,
    string Criterio, string EvidenciaEsperada)
{
    /// <summary>Nulo no documento v1: a obrigação única é a ".1" derivada dos campos da célula.</summary>
    public ObrigacaoDaCelulaMatrix[]? Obrigacoes { get; init; }
}

/// <summary>Grava e lê a célula nas duas formas; em v2, Criterio/EvidenciaEsperada da célula espelham a obrigação ".1".</summary>
public sealed class ConversorDeCelulaMatrix : JsonConverter<CelulaMatrix>
{
    /// <summary>A célula como vai ao JSON: a forma que não é a da célula some (v1 sem "obrigacoes", v2 sem "criterio"/"evidenciaEsperada").</summary>
    private sealed record Bruta
    {
        public string Id { get; init; } = "";
        public string Componente { get; init; } = "";
        public string Layer { get; init; } = "";
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? Obrigacao { get; init; }
        public bool Aplicavel { get; init; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? Justificativa { get; init; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? Origem { get; init; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public ResponsavelMatrix[]? Responsaveis { get; init; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? Criterio { get; init; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? EvidenciaEsperada { get; init; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public ObrigacaoDaCelulaMatrix[]? Obrigacoes { get; init; }
    }

    public override CelulaMatrix Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        var bruta = JsonSerializer.Deserialize<Bruta>(ref reader, options) ?? throw new JsonException("Célula da matriz ausente.");
        var primeira = bruta.Obrigacoes?.FirstOrDefault();
        return new CelulaMatrix(bruta.Id, bruta.Componente, bruta.Layer, bruta.Obrigacao ?? "", bruta.Aplicavel,
            bruta.Justificativa ?? "", bruta.Origem ?? "", bruta.Responsaveis ?? [],
            bruta.Obrigacoes is null ? bruta.Criterio ?? "" : primeira?.Criterio ?? "",
            bruta.Obrigacoes is null ? bruta.EvidenciaEsperada ?? "" : primeira?.EvidenciaEsperada ?? "")
        { Obrigacoes = bruta.Obrigacoes };
    }

    public override void Write(Utf8JsonWriter writer, CelulaMatrix value, JsonSerializerOptions options)
        => JsonSerializer.Serialize(writer, new Bruta
        {
            Id = value.Id, Componente = value.Componente, Layer = value.Layer, Obrigacao = value.Obrigacao, Aplicavel = value.Aplicavel,
            Justificativa = value.Justificativa, Origem = value.Origem, Responsaveis = value.Responsaveis,
            Criterio = value.Obrigacoes is null ? value.Criterio : null, EvidenciaEsperada = value.Obrigacoes is null ? value.EvidenciaEsperada : null,
            Obrigacoes = value.Obrigacoes
        }, options);
}

public sealed record MatrizMatrix(int RevisaoDoMapa, EixoMatrix[] Componentes, EixoMatrix[] Layers,
    CelulaMatrix[] Celulas)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public CoberturaRelacaoMatrix[]? Coberturas { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public TransferenciaDeValidacaoMatrix[]? Transferencias { get; init; }
}

/// <summary>Retrato da definição do item transferido; datas de atualização não mudam a sua identidade.</summary>
public sealed record ItemDaTransferenciaMatrix(int Numero, string Titulo, string Descricao, string Fluxo,
    string[] Repositorios, string[] Componentes, int[] Dependencias, int Onda, int WorkItemId, string Situacao,
    string Branch, string Agente, string Modelo, string Tipo, int Prioridade, double Horas, string Design);

public sealed record RevogacaoDaTransferenciaMatrix(string Motivo, string Origem, DateTimeOffset Em);

/// <summary>Troca formal de responsabilidade. Não integra o item nem declara a obrigação atendida.</summary>
public sealed record TransferenciaDeValidacaoMatrix(string Id, int Item, int RevisaoDeOrigem,
    string ResponsavelDaFinalizacao, string Motivo, string Origem, string SnapshotDoItem, DateTimeOffset Em,
    CelulaMatrix[] CelulasDeOrigem)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public RevogacaoDaTransferenciaMatrix? Revogacao { get; init; }
}
/// <summary>A obrigação de conferir uma relação tem célula e responsáveis explícitos.</summary>
public sealed record CoberturaRelacaoMatrix(string Relacao, string Celula);

/// <summary>
/// Um resultado ou um aceite. Em matrix-v2 liga-se à obrigação (<see cref="Obrigacao"/>); registro sem obrigação vale para a
/// obrigação ".1" da célula. O aceite (<c>Resultado == "aceito"</c>) é decisão do desenvolvedor: exige motivo, autor e data,
/// conserva as evidências e os SHAs do último resultado e fica no histórico da revisão.
/// </summary>
public sealed record RegistroMatrix(string Celula, int RevisaoDaDefinicao, string Responsavel,
    string Tipo, string Resultado, string Justificativa, string[] Evidencias, Dictionary<string, string> Shas)
{
    /// <summary>Vínculo emitido pelo host; ausente nos registros anteriores, preservados como histórico.</summary>
    public string Evento { get; init; } = "";
    public string SessaoAvaliada { get; init; } = "";
    public long Avaliador { get; init; }
    public int RevisaoEfetiva { get; init; }
    public int RevisaoDoContexto { get; init; }
    public string RevisaoDaEntrega { get; init; } = "";
    /// <summary>Id estável da obrigação (célula.N); nulo no registro v1 e no registro da ".1".</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Obrigacao { get; init; }
    /// <summary>Do aceite: o motivo, quem aceitou (o dev conectado) e quando.</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Motivo { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Autor { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public DateTimeOffset? Em { get; init; }
    [JsonIgnore]
    public string ObrigacaoEfetiva => Obrigacao is { Length: > 0 } o ? o : Celula + ".1";
}
/// <summary>Recibo imutável do recorte fornecido automaticamente pelo host, um por evento e matriz.</summary>
public sealed record EventoMatrix(string Evento, string Matriz, string Maquina, string SessaoAvaliada,
    long Avaliador, int Revisao, int RevisaoEfetiva, int RevisaoDoContexto,
    string[] Responsaveis, string[] Celulas, Dictionary<string, string> Shas, string RevisaoDaEntrega)
{
    public string[] Dependencias { get; init; } = [];
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public DevKitPage.Contracts.V1.ReciboDaFinalizacaoV1? Finalizacao { get; init; }
}
public sealed record VinculoMatrix(string Responsavel, string Sessao, int? Item = null, string Maquina = "");

/// <summary>Um documento por stream. Projeto é slug; vazio é demanda avulsa, cuja identidade é Id.</summary>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record DocumentoMatrix
{
    /// <summary>matrix-v1 ou matrix-v2 (<see cref="VersoesDaMatrix"/>); documento novo nasce em v2.</summary>
    public int Contrato { get; init; } = VersoesDaMatrix.V2;
    public string Aplicacao { get; init; } = "";
    public string Tipo { get; init; } = "mapa";
    public string Id { get; init; } = "";
    public string Projeto { get; init; } = "";
    public MapaMatrix? Mapa { get; init; }
    public MatrizMatrix? Matriz { get; init; }
    public RegistroMatrix? Registro { get; init; }
    public VinculoMatrix? Vinculo { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public EventoMatrix? Evento { get; init; }
}

/// <summary>As versões do contrato matrix e as passagens entre elas, iguais nas duas cópias.</summary>
public static class VersoesDaMatrix
{
    public const int V1 = 1;
    public const int V2 = 2;
    /// <summary>O sinal de suporte que a API anuncia no heartbeat e o cabeçalho que o cliente manda para receber e gravar v2.</summary>
    public const string RecursoObrigacoes = "matrix-v2";
    public const string CabecalhoDeObrigacoes = "X-DevKit-Matrix-Obrigacoes";
    public const string Aceite = "aceite";
    public const string Aceito = "aceito";

    /// <summary>A célula na forma v2: sem <see cref="CelulaMatrix.Obrigacoes"/>, a obrigação única vira a ".1".</summary>
    public static CelulaMatrix ComoV2(this CelulaMatrix c) => c.Obrigacoes is not null ? c
        : c with { Obrigacoes = [new(c.Id + ".1", c.Justificativa, c.Origem, c.Criterio, c.EvidenciaEsperada)] };

    /// <summary>As obrigações que a célula tem, lidas iguais do documento v1 e do v2.</summary>
    public static ObrigacaoDaCelulaMatrix[] ObrigacoesEfetivas(this CelulaMatrix c) => c.ComoV2().Obrigacoes!;

    /// <summary>Todo documento em v2 com <c>obrigacoes</c> em cada célula (inclusive nas células de origem das transferências).</summary>
    public static DocumentoMatrix Normalizar(this DocumentoMatrix d)
    {
        if (d.Contrato < V2 || d.Matriz is not { } m) return d;
        return d with { Matriz = m with
        {
            Celulas = m.Celulas.Select(c => c.Obrigacoes is null ? c.ComoV2() : c).ToArray(),
            Transferencias = m.Transferencias?.Select(t => t.CelulasDeOrigem.All(c => c.Obrigacoes is not null) ? t
                : t with { CelulasDeOrigem = t.CelulasDeOrigem.Select(c => c.ComoV2()).ToArray() }).ToArray()
        } };
    }

    /// <summary>
    /// True quando o documento cabe no v1 sem perder nada: uma obrigação ativa por célula, registro ligado à ".1" e nenhum aceite.
    /// </summary>
    public static bool CabeNoV1(this DocumentoMatrix d)
    {
        if (d.Contrato < V2) return true;
        if (d.Registro is { } r && (r.Resultado == Aceito || r.Obrigacao is { Length: > 0 } && r.Obrigacao != r.Celula + ".1")) return false;
        if (d.Matriz is not { } m) return true;
        static bool Cabe(CelulaMatrix c) => c.Obrigacoes is null || c.Obrigacoes is [{ Desativacao: null }];
        return m.Celulas.All(Cabe) && (m.Transferencias ?? []).All(t => t.CelulasDeOrigem.All(Cabe));
    }

    /// <summary>
    /// A projeção v1: a primeira obrigação vai aos campos da célula (no v1 a justificativa É a obrigação concreta), o registro perde os
    /// campos do v2 e o contrato volta a 1. Com <paramref name="estrito"/>, devolve nulo quando algo se perderia (<see cref="CabeNoV1"/>).
    /// </summary>
    public static DocumentoMatrix? ParaV1(this DocumentoMatrix d, bool estrito = false)
    {
        if (d.Contrato < V2) return d;
        if (estrito && !d.CabeNoV1()) return null;
        var matriz = d.Matriz is null ? null : d.Matriz with
        {
            Celulas = d.Matriz.Celulas.Select(c => c.ParaV1()).ToArray(),
            Transferencias = d.Matriz.Transferencias?.Select(t => t with { CelulasDeOrigem = t.CelulasDeOrigem.Select(c => c.ParaV1()).ToArray() }).ToArray()
        };
        var registro = d.Registro is null ? null : d.Registro with { Obrigacao = null, Motivo = null, Autor = null, Em = null };
        return d with { Contrato = V1, Matriz = matriz, Registro = registro };
    }

    /// <summary>A célula na projeção v1: a primeira obrigação vai aos campos da célula (no v1 a justificativa É a obrigação concreta).</summary>
    public static CelulaMatrix ParaV1(this CelulaMatrix c)
    {
        if (c.Obrigacoes is not { } obrigacoes) return c;
        if (obrigacoes.FirstOrDefault() is not { } primeira) return c with { Obrigacoes = null };
        return new CelulaMatrix(c.Id, c.Componente, c.Layer, c.Obrigacao, c.Aplicavel, primeira.Texto, c.Origem, c.Responsaveis,
            primeira.Criterio, primeira.EvidenciaEsperada);
    }

    /// <summary>
    /// Um documento v1 gravado sobre uma definição que já está em v2 — o editor sem o cabeçalho novo devolve a projeção que leu.
    /// Os campos da célula e a obrigação ".1" são os do documento (no v1 a justificativa é a obrigação); as demais obrigações, que ele
    /// não vê, e as transferências que só projetou voltam a ser as da revisão anterior: nada do que ele não conhece se perde.
    /// </summary>
    public static DocumentoMatrix ElevarParaV2(this DocumentoMatrix d, DocumentoMatrix anterior)
    {
        if (d.Contrato >= V2 || d.Matriz is not { } m || anterior.Matriz is not { } a) return d;
        var antigas = a.Celulas.ToDictionary(c => c.Id);
        var transferencias = m.Transferencias;
        if (transferencias is not null && a.Transferencias is { } guardadas)
            transferencias = transferencias.Select(t => guardadas.FirstOrDefault(g => g.Id == t.Id) is { } g && t.SoProjecaoDe(g) ? g : t).ToArray();
        return d with { Contrato = V2, Matriz = m with
        {
            Celulas = m.Celulas.Select(c => antigas.TryGetValue(c.Id, out var antiga) ? c.Sobre(antiga) : c.ComoV2()).ToArray(),
            Transferencias = transferencias
        } };
    }

    /// <summary>O editor v1 devolveu esta transferência como a leu (células de origem projetadas), sem mudar nada?</summary>
    private static bool SoProjecaoDe(this TransferenciaDeValidacaoMatrix t, TransferenciaDeValidacaoMatrix guardada)
    {
        var projecao = guardada with { CelulasDeOrigem = guardada.CelulasDeOrigem.Select(c => c.ParaV1()).ToArray() };
        static bool Mesma(CelulaMatrix c, CelulaMatrix p) => c.Obrigacoes is null && p.Obrigacoes is null && c.Responsaveis.SequenceEqual(p.Responsaveis)
            && (c.Id, c.Componente, c.Layer, c.Obrigacao, c.Aplicavel, c.Justificativa, c.Origem, c.Criterio, c.EvidenciaEsperada)
                == (p.Id, p.Componente, p.Layer, p.Obrigacao, p.Aplicavel, p.Justificativa, p.Origem, p.Criterio, p.EvidenciaEsperada);
        var nenhuma = Array.Empty<CelulaMatrix>();
        return t with { CelulasDeOrigem = nenhuma } == projecao with { CelulasDeOrigem = nenhuma }
            && t.CelulasDeOrigem.Length == projecao.CelulasDeOrigem.Length && t.CelulasDeOrigem.Zip(projecao.CelulasDeOrigem).All(p => Mesma(p.First, p.Second));
    }

    /// <summary>A célula v1 do editor sobre a célula v2 da revisão anterior: os campos e a ".1" são dele; as demais obrigações ficam.</summary>
    private static CelulaMatrix Sobre(this CelulaMatrix c, CelulaMatrix antiga)
    {
        var obrigacoes = antiga.ComoV2().Obrigacoes!;
        // A origem da ".1" só acompanha a da célula quando o editor a mudou: editada pela própria obrigação (v2), não pode voltar.
        var origem = c.Origem == antiga.Origem ? obrigacoes[0].Origem : c.Origem;
        return c.ComoV2() with { Obrigacoes = [obrigacoes[0] with
            { Texto = c.Justificativa, Origem = origem, Criterio = c.Criterio, EvidenciaEsperada = c.EvidenciaEsperada }, .. obrigacoes.Skip(1)] };
    }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record EdicaoMatrix(int VersaoEsperada, DocumentoMatrix Documento);
public sealed record RevisaoMatrix(int Versao, string Autor, DateTimeOffset Em, DocumentoMatrix Documento);
public sealed record MudancaMatrix(string[] Celulas, string[] Responsaveis);
public sealed record ResultadoMatrix(bool Aplicado, RevisaoMatrix Revisao, MudancaMatrix Mudancas);

/// <summary>Journal imutável; inserir exige versão exata inclusive na primeira gravação (zero).</summary>
public interface IArmazemMatrix
{
    IReadOnlyList<RevisaoMatrix> HistoricoMatrix(string aplicacao, string tipo, string id);
    RevisaoMatrix AcrescentarMatrix(EdicaoMatrix edicao, string autor, DateTimeOffset em);
}
