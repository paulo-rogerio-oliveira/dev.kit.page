using DevKit.Matrix;

namespace DevKitPage.Core;

/// <summary>
/// (projeto visual · item 9) Os GESTOS do desenho sobre os DOIS documentos — o mapa da aplicação e a matriz —, iguais no desktop, no
/// devcli e na API (que os serve ao Board, para o TS não duplicar as regras): criar cartão, ligar layer, marcar não se aplica, a decisão
/// única das layers sem decisão de um cartão e traçar seta. Cada um parte dos documentos em edição e devolve os dois; o que falta no
/// mapa — o componente ou a layer que só existe no gesto — nasce nele no mesmo gesto. Nada aqui grava nem confere versão: os dois
/// documentos vão juntos ao gesto composto (<c>IMatrizes.EditarJuntasAsync</c>), que grava as duas revisões numa operação. As recusas
/// são as de <see cref="OperacoesDeComponenteMatrix"/>.
/// </summary>
public static class GestosDoDesenhoMatrix
{
    /// <summary>Os dois documentos em edição: o mapa da aplicação e a matriz.</summary>
    public sealed record Dupla(DocumentoMatrix Mapa, DocumentoMatrix Matriz)
    {
        /// <summary>O mapa em edição.</summary>
        public MapaMatrix DoMapa => Mapa.Mapa ?? throw new ArgumentException("Cadastre o mapa da aplicação antes de planejar pelo desenho.");
        /// <summary>A definição em edição.</summary>
        public MatrizMatrix DaMatriz => Matriz.Matriz ?? throw new ArgumentException("O desenho é de uma matriz.");
    }

    /// <summary>Uma avaliação do cartão: obrigação ativa de célula aplicável, pelo texto, critério e evidência.</summary>
    public sealed record Avaliacao(string Texto, string Criterio, string EvidenciaEsperada);

    /// <summary>As avaliações do componente, como o desenho as agrupa: obrigações ativas das células aplicáveis, por texto, critério e evidência.</summary>
    public static Avaliacao[] Avaliacoes(MatrizMatrix m, string componente)
        => m.Celulas.Where(c => c.Componente == componente && c.Aplicavel).SelectMany(c => c.ObrigacoesEfetivas().Where(o => o.Desativacao is null))
            .Select(o => new Avaliacao(o.Texto, o.Criterio, o.EvidenciaEsperada)).Distinct().ToArray();

    /// <summary>O dono de uma célula nova do componente: o mais frequente nas células dele; sem nenhuma, o mais frequente da matriz.</summary>
    public static ResponsavelMatrix? Dono(MatrizMatrix m, string componente)
    {
        static ResponsavelMatrix? MaisFrequente(IEnumerable<CelulaMatrix> celulas) => celulas.SelectMany(c => c.Responsaveis)
            .GroupBy(r => r).OrderByDescending(g => g.Count()).Select(g => g.Key).FirstOrDefault();
        return MaisFrequente(m.Celulas.Where(c => c.Componente == componente)) ?? MaisFrequente(m.Celulas);
    }

    /// <summary>
    /// O cartão que não tem de onde derivar a célula (nenhuma avaliação ativa e nenhuma célula com dono): ligar uma layer nele pede a
    /// decisão do dev — o dono e a frase da célula mínima — em vez de tomá-los de outro cartão.
    /// </summary>
    public static bool PedeCelulaMinima(MatrizMatrix m, string componente)
        => Avaliacoes(m, componente).Length == 0 && !m.Celulas.Any(c => c.Componente == componente && c.Responsaveis.Length > 0);

    /// <summary>
    /// Criar cartão: o componente entra na matriz como impacto, com o cadastro do mapa e o rótulo da intenção (só na cópia da matriz).
    /// O componente que não está no mapa nasce nele no mesmo gesto, cadastrado por <paramref name="autor"/> — para isso exige o nome.
    /// </summary>
    public static Dupla CriarCartao(Dupla d, string componente, string? nome, string? descricao, ReferenciaVisualMatrix? referencia,
        string? rotulo, AutorDoEixoMatrix autor)
    {
        var m = d.DaMatriz;
        RegrasMatrix.Exigir(RegrasMatrix.Identificador(componente), "Informe o id estável do componente (letras, números, '-', '_' ou '.', até 100).");
        RegrasMatrix.Exigir(!m.Componentes.Any(c => c.Id == componente), $"{m.Componentes.FirstOrDefault(c => c.Id == componente)?.Nome ?? nome ?? componente} já tem cartão no desenho: selecione-o.");
        if (!d.DoMapa.Componentes.Any(c => c.Id == componente))
            d = d with
            {
                Mapa = OperacoesDeComponenteMatrix.ComEixo(d.Mapa, componente, CadastroDosEixosMatrix.Componente, nome, descricao, null,
                    referencia, referencia is null, autor)
            };
        var eixo = d.DoMapa.Componentes.First(c => c.Id == componente);
        return d with { Matriz = d.Matriz with { Matriz = m with { Componentes = [.. m.Componentes, eixo with { Rotulo = rotulo }] } } };
    }

    /// <summary>
    /// Ligar a layer ao cartão (a porta de cima): a célula fica aplicável. A layer que não está na matriz entra com o cadastro do mapa; a
    /// que só existe no gesto nasce no mapa (<paramref name="nomeDaLayer"/>) no mesmo gesto. Sem célula, a célula é mínima — o dono
    /// (<paramref name="dono"/> ou o das células do cartão) e a frase (<paramref name="frase"/> ou a derivada do rótulo do cartão), com
    /// critério e evidência do pedido do item —, salvo quando o cartão tem avaliações e nenhuma frase veio: a primeira é a ".1" e as
    /// demais entram depois, como no desenho de sempre. A célula "não se aplica" volta aplicável com a frase.
    /// </summary>
    public static Dupla LigarLayer(Dupla d, IReadOnlyList<RevisaoMatrix> historico, string componente, string layer, string? nomeDaLayer,
        string? frase, ResponsavelMatrix? dono, string? origem, AutorDoEixoMatrix autor, DateTimeOffset agora)
    {
        d = ComLayer(d, layer, nomeDaLayer, autor);
        var m = d.DaMatriz;
        var existente = m.Celulas.FirstOrDefault(c => c.Componente == componente && c.Layer == layer);
        var responsavel = dono ?? Dono(m, componente)
            ?? throw new ArgumentException($"Sem dono para a layer {m.Layers.First(l => l.Id == layer).Nome}: atribua o responsável (a célula ligada precisa de dono).");
        var daFrase = string.IsNullOrWhiteSpace(frase) ? Frase(m, componente, layer) : frase.Trim();
        Avaliacao[] avaliacoes = existente is null && string.IsNullOrWhiteSpace(frase) ? Avaliacoes(m, componente) : [];
        if (avaliacoes.Length == 0)
            return d with
            {
                Matriz = OperacoesDeComponenteMatrix.ComLigar(d.Matriz, historico, componente, layer, null, null, daFrase, origem, responsavel, null, null, null)
            };
        var primeira = avaliacoes[0];
        var matriz = OperacoesDeComponenteMatrix.ComLigar(d.Matriz, historico, componente, layer, null, OperacoesDeComponenteMatrix.VerboPadrao,
            daFrase, origem, responsavel, primeira.Texto, primeira.Criterio, primeira.EvidenciaEsperada);
        foreach (var a in avaliacoes.Skip(1))
        {
            var celula = matriz.Matriz!.Celulas.First(c => c.Componente == componente && c.Layer == layer);
            if (celula.ObrigacoesEfetivas().All(o => o.Desativacao is not null || o.Texto != a.Texto))
                matriz = ComObrigacao(matriz, celula.Id, a, origem, agora);
        }
        return d with { Matriz = matriz };
    }

    /// <summary>
    /// Marcar a layer como não se aplica ao cartão, com o motivo. A decisão também tem dono — o da célula, o informado ou o das células
    /// do cartão —, como a prontidão do disparo exige; a layer que falta no mapa nasce nele no mesmo gesto.
    /// </summary>
    public static Dupla MarcarNaoSeAplica(Dupla d, IReadOnlyList<RevisaoMatrix> historico, string componente, string layer, string? nomeDaLayer,
        string motivo, ResponsavelMatrix? dono, string? origem, AutorDoEixoMatrix autor)
    {
        RegrasMatrix.Exigir(!string.IsNullOrWhiteSpace(motivo), "Marcar a layer como não se aplica exige o motivo.");
        d = ComLayer(d, layer, nomeDaLayer, autor);
        var m = d.DaMatriz;
        var existente = m.Celulas.FirstOrDefault(c => c.Componente == componente && c.Layer == layer);
        var responsavel = existente is { Responsaveis.Length: > 0 } ? null
            : dono ?? Dono(m, componente) ?? throw new ArgumentException($"Sem dono para a não aplicação: atribua o responsável (a decisão também precisa de dono).");
        return d with
        {
            Matriz = OperacoesDeComponenteMatrix.ComNaoSeAplica(d.Matriz, historico, componente, layer, null, motivo,
                existente is null ? origem : null, responsavel, null, null, null)
        };
    }

    /// <summary>
    /// A decisão única das layers sem decisão de um cartão novo: as que ainda não têm célula ficam "não se aplica", com o mesmo motivo
    /// e o dono. As que já têm decisão não mudam, e o que continuar faltando (a layer ligada sem avaliação, a célula sem dono) segue
    /// contado como pendência: a prontidão do disparo continua cobrando. Devolve os documentos e as layers decididas.
    /// </summary>
    public static (Dupla Documentos, string[] Decididas) DecidirAsDemais(Dupla d, IReadOnlyList<RevisaoMatrix> historico, string componente,
        string motivo, ResponsavelMatrix? dono, string? origem, AutorDoEixoMatrix autor)
    {
        RegrasMatrix.Exigir(!string.IsNullOrWhiteSpace(motivo), "A decisão única exige o motivo pelo qual as demais layers não se aplicam.");
        var m = d.DaMatriz;
        var sem = m.Layers.Where(l => !m.Celulas.Any(c => c.Componente == componente && c.Layer == l.Id)).Select(l => l.Id).ToArray();
        foreach (var layer in sem) d = MarcarNaoSeAplica(d, historico, componente, layer, null, motivo, dono, origem, autor);
        return (d, sem.Select(id => m.Layers.First(l => l.Id == id).Nome).ToArray());
    }

    /// <summary>
    /// Traçar a seta de um impacto a outro: a relação no mapa (as layers ligadas da origem, o gatilho pelo rótulo dela, a verificação
    /// pelo do destino) e a cobertura na matriz — quem confere o impacto. A relação que o mapa já tem entre os dois é a mesma: entra no
    /// desenho como está. Sem célula ligada com dono no destino, a relação fica sem cobertura e a prontidão a aponta, como hoje.
    /// </summary>
    public static (Dupla Documentos, string Relacao) TracarSeta(Dupla d, string origem, string destino, string motivo)
    {
        var m = d.DaMatriz;
        var mapa = d.DoMapa;
        RegrasMatrix.Exigir(!string.IsNullOrWhiteSpace(motivo), "Trace a seta com o motivo: o que muda no outro componente.");
        RegrasMatrix.Exigir(m.Componentes.Any(c => c.Id == origem) && m.Componentes.Any(c => c.Id == destino), "Trace a seta entre dois componentes da matriz.");
        string Nome(string id) => m.Componentes.FirstOrDefault(c => c.Id == id)?.Nome ?? id;
        string? Rotulo(string id) => m.Componentes.FirstOrDefault(c => c.Id == id)?.Rotulo;
        var layers = m.Celulas.Where(c => c.Componente == origem && c.Aplicavel).Select(c => c.Layer)
            .Where(l => mapa.Layers.Any(e => e.Id == l)).Distinct().ToArray();
        RegrasMatrix.Exigir(layers.Length > 0, $"Ligue uma layer em {Nome(origem)} antes de relacioná-lo: a relação vale nas layers ligadas da origem.");
        if (mapa.Relacoes.FirstOrDefault(r => r.Origem == origem && r.Destino == destino) is { } existente) return (Cobrir(d, existente.Id, destino), existente.Id);
        var baseDoId = $"{origem}-{destino}";
        if (baseDoId.Length > 96) baseDoId = baseDoId[..96].TrimEnd('-', '.');
        var id = baseDoId;
        for (var n = 2; mapa.Relacoes.Any(r => r.Id == id); n++) id = $"{baseDoId}-{n}";
        var relacao = OperacoesDeComponenteMatrix.ComRelacao(d.Mapa, origem, destino, id, layers,
            Rotulo(origem) is { Length: > 0 } r ? r : $"alteração em {Nome(origem)}", motivo.Trim(),
            Rotulo(destino) is { Length: > 0 } p ? p : motivo.Trim(), $"Conferir {Nome(destino)} quando {Nome(origem)} muda.");
        return (Cobrir(d with { Mapa = relacao }, id, destino), id);
    }

    /// <summary>A cobertura da relação (quem confere o impacto, que a prontidão exige): a primeira célula ligada do destino, com o dono dela.</summary>
    private static Dupla Cobrir(Dupla d, string relacao, string destino)
    {
        var m = d.DaMatriz;
        var celula = m.Layers.Select(l => m.Celulas.FirstOrDefault(c => c.Componente == destino && c.Layer == l.Id && c.Aplicavel && c.Responsaveis.Length > 0))
            .FirstOrDefault(c => c is not null);
        if (celula is null || (m.Coberturas ?? []).Any(c => c.Relacao == relacao)) return d;
        return d with { Matriz = d.Matriz with { Matriz = m with { Coberturas = [.. m.Coberturas ?? [], new CoberturaRelacaoMatrix(relacao, celula.Id)] } } };
    }

    /// <summary>A frase da célula: a layer impactada, pela intenção (o rótulo) do componente.</summary>
    private static string Frase(MatrizMatrix m, string componente, string layer)
    {
        var nome = m.Layers.First(l => l.Id == layer).Nome;
        var rotulo = m.Componentes.First(c => c.Id == componente).Rotulo;
        return rotulo is { Length: > 0 } ? $"{nome} impactada: “{rotulo}”." : $"{nome} impactada pela alteração do componente.";
    }

    /// <summary>A layer na matriz: a que já está fica; a do mapa entra com o cadastro inteiro; a que só existe no gesto nasce no mapa.</summary>
    private static Dupla ComLayer(Dupla d, string layer, string? nome, AutorDoEixoMatrix autor)
    {
        var m = d.DaMatriz;
        if (m.Layers.Any(l => l.Id == layer)) return d;
        if (!d.DoMapa.Layers.Any(l => l.Id == layer))
        {
            RegrasMatrix.Exigir(!string.IsNullOrWhiteSpace(nome), $"{layer} não é layer do mapa da aplicação: informe o nome para criá-la no mesmo gesto.");
            d = d with { Mapa = OperacoesDeComponenteMatrix.ComEixo(d.Mapa, layer, CadastroDosEixosMatrix.Layer, nome, null, null, null, false, autor) };
        }
        var eixo = d.DoMapa.Layers.First(l => l.Id == layer);
        return d with { Matriz = d.Matriz with { Matriz = m with { Layers = [.. m.Layers, eixo] } } };
    }

    private static DocumentoMatrix ComObrigacao(DocumentoMatrix documento, string celulaId, Avaliacao a, string? origem, DateTimeOffset agora)
    {
        var m = documento.Matriz!;
        var celula = m.Celulas.First(c => c.Id == celulaId);
        return documento with
        {
            Matriz = m with
            {
                Celulas = m.Celulas.Select(c => c.Id == celulaId
                    ? celula.ComoV2() with { Obrigacoes = [.. celula.ObrigacoesEfetivas(), OperacoesDeObrigacaoMatrix.Nova(celula, a.Texto, a.Criterio, a.EvidenciaEsperada, origem, agora)] }
                    : c).ToArray()
            }
        };
    }
}
