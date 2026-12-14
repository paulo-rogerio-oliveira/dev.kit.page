using DevKit.Matrix;

namespace DevKitPage.Core;

/// <summary>
/// (projeto visual · item 9) As operações do componente cadastrável (matrix-desenho-v1), AS MESMAS do <c>devcli matrix</c> e do desktop
/// (git.kit), portadas para a API: criar e editar componente ou layer no mapa (a layer também é um componente), relacionar componentes,
/// rotular o impacto na matriz e ligar a layer ou marcá-la "não se aplica" com motivo. Cada uma parte da revisão atual, confere a versão
/// esperada e devolve a EdicaoMatrix que o executor simula ou aplica pelo caminho comum. Nada aqui grava, concede portão nem renomeia id.
/// </summary>
public static class OperacoesDeComponenteMatrix
{
    public const string NaoSeAplicaCriterio = "Não se aplica nesta demanda.";
    public const string NaoSeAplicaEvidencia = "Motivo registrado na célula.";

    /// <summary>
    /// (projeto visual · item 9) A CÉLULA MÍNIMA: dono e uma frase bastam para ligar uma layer. Sem critério e sem evidência
    /// informados, valem os do pedido do item — é o pedido dele, com o plano de validação, que diz como conferir o impacto e o que
    /// entregar —; sem verbo, <see cref="VerboPadrao"/>; sem origem, <see cref="OrigemDaCelulaMinima"/>. A prontidão do disparo
    /// aceita a célula: tem dono, obrigação ativa, critério e evidência.
    /// </summary>
    public const string CriterioDoPedido = "Os critérios de verificação do pedido do item";
    public const string EvidenciaDoPedido = "As evidências esperadas do pedido do item";
    public const string OrigemDaCelulaMinima = "célula mínima do planejamento pelo desenho";
    public const string VerboPadrao = "alterar";

    /// <summary>O critério da célula: o informado ou, na célula mínima, os critérios de verificação do pedido do item do dono.</summary>
    public static string CriterioDaCelula(string? criterio, ResponsavelMatrix? dono)
        => !string.IsNullOrWhiteSpace(criterio) ? criterio.Trim() : DoPedido(CriterioDoPedido, dono);

    /// <summary>A evidência esperada da célula: a informada ou, na célula mínima, as evidências esperadas do pedido do item do dono.</summary>
    public static string EvidenciaDaCelula(string? evidencia, ResponsavelMatrix? dono)
        => !string.IsNullOrWhiteSpace(evidencia) ? evidencia.Trim() : DoPedido(EvidenciaDoPedido, dono);

    private static string DoPedido(string texto, ResponsavelMatrix? dono) => dono?.Item is { } item ? $"{texto} {item}." : $"{texto}.";

    private static void Versao(RevisaoMatrix atual, int versaoEsperada, string documento)
        => RegrasMatrix.Exigir(atual.Versao == versaoEsperada,
            $"{documento} mudou: a revisão atual é {atual.Versao}, não {versaoEsperada}; releia antes de editar.");

    private static MapaMatrix MapaDe(DocumentoMatrix documento)
        => documento.Mapa ?? throw new ArgumentException("Componente e layer se cadastram no mapa (--tipo mapa).");

    private static MatrizMatrix MatrizDe(DocumentoMatrix documento)
        => documento.Matriz ?? throw new ArgumentException("Ligar layer e não se aplica são da matriz (--tipo matriz).");

    /// <summary>
    /// Cria (com nome) ou edita o componente no mapa — ou a layer, com papel <c>layer</c>. Na criação, o autor é quem executa (o agente
    /// numa task de agente, o usuário no terminal do dev) e o papel é o da lista. Na edição só muda o que foi informado (descrição vazia
    /// limpa), qualquer um edita o que o agente criou, o autor continua o de quem cadastrou e o id não muda de lista.
    /// </summary>
    public static EdicaoMatrix SalvarEixo(RevisaoMatrix mapaAtual, int versaoEsperada, string id, string? papel, string? nome,
        string? descricao, string? orientacao, ReferenciaVisualMatrix? referenciaVisual, bool limparReferencia, AutorDoEixoMatrix autor)
    {
        MapaDe(mapaAtual.Documento);
        Versao(mapaAtual, versaoEsperada, "O mapa");
        return new(versaoEsperada, ComEixo(mapaAtual.Documento, id, papel, nome, descricao, orientacao, referenciaVisual, limparReferencia, autor));
    }

    /// <summary>
    /// O mapa com o componente ou a layer criado ou editado, sem a conferência da versão: a forma de <see cref="SalvarEixo"/> que os
    /// gestos sobre os dois documentos usam (<see cref="GestosDoDesenhoMatrix"/>), em que a versão é conferida uma vez, ao gravar.
    /// </summary>
    public static DocumentoMatrix ComEixo(DocumentoMatrix documentoDoMapa, string id, string? papel, string? nome, string? descricao,
        string? orientacao, ReferenciaVisualMatrix? referenciaVisual, bool limparReferencia, AutorDoEixoMatrix autor)
    {
        var mapa = MapaDe(documentoDoMapa);
        RegrasMatrix.Exigir(RegrasMatrix.Identificador(id), "Informe o id estável do componente (letras, números, '-', '_' ou '.', até 100).");
        RegrasMatrix.Exigir(papel is null or CadastroDosEixosMatrix.Componente or CadastroDosEixosMatrix.Layer, "Papel: componente ou layer.");
        var comoComponente = mapa.Componentes.FirstOrDefault(e => e.Id == id);
        var comoLayer = mapa.Layers.FirstOrDefault(e => e.Id == id);
        string lista;
        EixoMatrix? existente;
        if (papel == CadastroDosEixosMatrix.Layer)
        {
            RegrasMatrix.Exigir(comoComponente is null, $"{id} já é componente no mapa: o id é estável e não muda de papel.");
            (lista, existente) = (CadastroDosEixosMatrix.Layer, comoLayer);
        }
        else if (papel == CadastroDosEixosMatrix.Componente)
        {
            RegrasMatrix.Exigir(comoLayer is null, $"{id} já é layer no mapa: o id é estável e não muda de papel.");
            (lista, existente) = (CadastroDosEixosMatrix.Componente, comoComponente);
        }
        else
        {
            RegrasMatrix.Exigir(comoComponente is null || comoLayer is null, $"{id} é componente e layer no mapa: informe --papel.");
            (lista, existente) = comoLayer is not null ? (CadastroDosEixosMatrix.Layer, comoLayer) : (CadastroDosEixosMatrix.Componente, comoComponente);
        }

        EixoMatrix eixo;
        if (existente is null)
        {
            RegrasMatrix.Exigir(!string.IsNullOrWhiteSpace(nome), $"{(lista == CadastroDosEixosMatrix.Layer ? "Layer nova" : "Componente novo")} exige --nome.");
            eixo = new EixoMatrix(id, nome!.Trim(), orientacao?.Trim() ?? "")
            {
                Descricao = descricao, Autor = autor, Papel = lista, ReferenciaVisual = limparReferencia ? null : referenciaVisual
            };
        }
        else
        {
            RegrasMatrix.Exigir(nome is not null || descricao is not null || orientacao is not null || referenciaVisual is not null || limparReferencia,
                "Informe ao menos um campo: --nome, --descricao, --orientacao ou --referencia-visual.");
            eixo = existente with
            {
                Nome = nome?.Trim() ?? existente.Nome,
                Orientacao = orientacao?.Trim() ?? existente.Orientacao,
                Descricao = descricao ?? existente.Descricao,
                ReferenciaVisual = limparReferencia ? null : referenciaVisual ?? existente.ReferenciaVisual
            };
            // O eixo antigo (anterior ao cadastro) só ganha o papel quando ganha cadastro: renomear não o torna dependente do recurso novo.
            if (eixo.Papel is null && eixo.TemCadastro()) eixo = eixo with { Papel = lista };
        }

        static EixoMatrix[] Com(EixoMatrix[] eixos, EixoMatrix eixo)
            => eixos.Any(e => e.Id == eixo.Id) ? eixos.Select(e => e.Id == eixo.Id ? eixo : e).ToArray() : [.. eixos, eixo];
        var novo = lista == CadastroDosEixosMatrix.Layer ? mapa with { Layers = Com(mapa.Layers, eixo) } : mapa with { Componentes = Com(mapa.Componentes, eixo) };
        return documentoDoMapa with { Mapa = novo };
    }

    /// <summary>
    /// Relaciona dois componentes do mapa — o impacto de um sobre o outro, a seta do desenho. Cria a relação (id padrão
    /// <c>origem-destino</c>) com layers, gatilho, motivo, propagação e verificação, ou edita a de mesmo id: origem e destino não mudam.
    /// </summary>
    public static EdicaoMatrix Relacionar(RevisaoMatrix mapaAtual, int versaoEsperada, string origem, string? destino, string? id,
        string[]? layers, string? gatilho, string? motivo, string? propagacao, string? verificacao)
    {
        MapaDe(mapaAtual.Documento);
        Versao(mapaAtual, versaoEsperada, "O mapa");
        return new(versaoEsperada, ComRelacao(mapaAtual.Documento, origem, destino, id, layers, gatilho, motivo, propagacao, verificacao));
    }

    /// <summary>O mapa com a relação criada ou editada, sem a conferência da versão (a forma dos gestos sobre os dois documentos).</summary>
    public static DocumentoMatrix ComRelacao(DocumentoMatrix documentoDoMapa, string origem, string? destino, string? id,
        string[]? layers, string? gatilho, string? motivo, string? propagacao, string? verificacao)
    {
        var mapa = MapaDe(documentoDoMapa);
        RegrasMatrix.Exigir(!string.IsNullOrWhiteSpace(destino), "Relacionar exige --destino.");
        RegrasMatrix.Exigir(mapa.Componentes.Any(c => c.Id == origem) && mapa.Componentes.Any(c => c.Id == destino),
            "Relacione componentes do mapa: a origem e o --destino precisam existir.");
        RegrasMatrix.Exigir(origem != destino, "A relação liga dois componentes diferentes.");
        var relacaoId = string.IsNullOrWhiteSpace(id) ? $"{origem}-{destino}" : id.Trim();
        RegrasMatrix.Exigir(RegrasMatrix.Identificador(relacaoId), "Id da relação inválido (--relacao).");
        var existente = mapa.Relacoes.FirstOrDefault(r => r.Id == relacaoId);
        RelacaoMatrix relacao;
        if (existente is null)
        {
            RegrasMatrix.Exigir(layers is { Length: > 0 } && new[] { gatilho, motivo, propagacao, verificacao }.All(t => !string.IsNullOrWhiteSpace(t)),
                "Relação nova exige --layers, --gatilho, --motivo, --propagacao e --verificacao.");
            relacao = new(relacaoId, origem, destino!, layers!, gatilho!.Trim(), motivo!.Trim(), propagacao!.Trim(), verificacao!.Trim());
        }
        else
        {
            RegrasMatrix.Exigir(existente.Origem == origem && existente.Destino == destino,
                $"A relação {relacaoId} liga {existente.Origem} → {existente.Destino}: o id é estável; informe outro --relacao.");
            RegrasMatrix.Exigir(layers is not null || new[] { gatilho, motivo, propagacao, verificacao }.Any(t => t is not null),
                "Informe ao menos um campo da relação: --layers, --gatilho, --motivo, --propagacao ou --verificacao.");
            relacao = existente with
            {
                Layers = layers ?? existente.Layers, Gatilho = gatilho?.Trim() ?? existente.Gatilho, Motivo = motivo?.Trim() ?? existente.Motivo,
                Propagacao = propagacao?.Trim() ?? existente.Propagacao, Verificacao = verificacao?.Trim() ?? existente.Verificacao
            };
        }
        RelacaoMatrix[] relacoes = existente is null ? [.. mapa.Relacoes, relacao] : mapa.Relacoes.Select(r => r.Id == relacaoId ? relacao : r).ToArray();
        return documentoDoMapa with { Mapa = mapa with { Relacoes = relacoes } };
    }

    /// <summary>O rótulo do impacto do componente na matriz: a intenção da mudança. Vazio limpa; não derruba resultado nenhum.</summary>
    public static EdicaoMatrix Rotular(RevisaoMatrix matrizAtual, int versaoEsperada, string componente, string? rotulo)
    {
        MatrizDe(matrizAtual.Documento);
        Versao(matrizAtual, versaoEsperada, "A matriz");
        return new(versaoEsperada, ComRotulo(matrizAtual.Documento, componente, rotulo));
    }

    /// <summary>A matriz com o rótulo do impacto posto ou limpo, sem a conferência da versão (a forma dos gestos sobre os dois documentos).</summary>
    public static DocumentoMatrix ComRotulo(DocumentoMatrix documentoDaMatriz, string componente, string? rotulo)
    {
        var matriz = MatrizDe(documentoDaMatriz);
        RegrasMatrix.Exigir(rotulo is not null, "Informe --rotulo (vazio limpa o rótulo).");
        RegrasMatrix.Exigir(matriz.Componentes.Any(c => c.Id == componente), $"{componente} não é componente da matriz.");
        return documentoDaMatriz with
        {
            Matriz = matriz with { Componentes = matriz.Componentes.Select(c => c.Id == componente ? c with { Rotulo = rotulo!.Trim() } : c).ToArray() }
        };
    }

    /// <summary>
    /// Liga a layer ao componente (a porta de cima do cartão): a célula fica aplicável. Sem célula, cria-a: a célula mínima pede só o
    /// dono e a frase (<see cref="CriterioDoPedido"/>, <see cref="EvidenciaDoPedido"/>, <see cref="VerboPadrao"/> e
    /// <see cref="OrigemDaCelulaMinima"/> completam o que não vier; o texto próprio da obrigação, quando difere da frase, leva a matriz ao
    /// contrato 2); com a célula "não se aplica", reativa-a com a justificativa nova. O id da célula é o que a coordenada já teve.
    /// </summary>
    public static EdicaoMatrix Ligar(RevisaoMatrix matrizAtual, IReadOnlyList<RevisaoMatrix> historico, int versaoEsperada, string componente,
        string? layer, string? celula, string? verbo, string? justificativa, string? origem, ResponsavelMatrix? responsavel,
        string? texto, string? criterio, string? evidencia)
    {
        MatrizDe(matrizAtual.Documento);
        Versao(matrizAtual, versaoEsperada, "A matriz");
        return new(versaoEsperada, ComLigar(matrizAtual.Documento, historico, componente, layer, celula, verbo, justificativa, origem, responsavel, texto, criterio, evidencia));
    }

    /// <summary>A matriz com a layer ligada, sem a conferência da versão (a forma dos gestos sobre os dois documentos).</summary>
    public static DocumentoMatrix ComLigar(DocumentoMatrix documentoDaMatriz, IReadOnlyList<RevisaoMatrix> historico, string componente,
        string? layer, string? celula, string? verbo, string? justificativa, string? origem, ResponsavelMatrix? responsavel,
        string? texto, string? criterio, string? evidencia)
    {
        var (matriz, existente) = Coordenada(documentoDaMatriz, componente, layer);
        RegrasMatrix.Exigir(verbo is null or "alterar" or "preservar" or "verificar", "Verbo da célula: alterar, preservar ou verificar.");
        if (existente is not null)
        {
            RegrasMatrix.Exigir(!existente.Aplicavel, $"A layer {layer} já está ligada a {componente} (célula {existente.Id}).");
            RegrasMatrix.Exigir(celula is null || celula == existente.Id, $"A coordenada {componente} × {layer} é a célula {existente.Id}: o id é estável.");
            RegrasMatrix.Exigir(!string.IsNullOrWhiteSpace(justificativa), "Ligar a layer exige --justificativa: por que ela é impactada.");
            var responsaveis = Responsaveis(existente.Responsaveis, responsavel);
            RegrasMatrix.Exigir(responsaveis.Length > 0, "Layer ligada precisa de dono: informe --responsavel.");
            return ComCelula(documentoDaMatriz, existente with
            {
                Aplicavel = true, Obrigacao = verbo ?? existente.Obrigacao, Justificativa = justificativa!.Trim(), Responsaveis = responsaveis
            }, contrato2: false);
        }
        RegrasMatrix.Exigir(responsavel is not null && !string.IsNullOrWhiteSpace(justificativa),
            "Ligar a layer cria a célula: informe a frase (--justificativa) e o dono (--responsavel); verbo, origem, critério e evidência são opcionais.");
        var dono = responsavel!;
        var id = IdDaCelula(historico, matriz, componente, layer!, celula);
        var nova = new CelulaMatrix(id, componente, layer!, verbo ?? VerboPadrao, true, justificativa!.Trim(),
            string.IsNullOrWhiteSpace(origem) ? OrigemDaCelulaMinima : origem.Trim(), [dono],
            CriterioDaCelula(criterio, dono), EvidenciaDaCelula(evidencia, dono));
        // No contrato 1 a justificativa É a obrigação; um texto próprio para a obrigação só cabe no contrato 2 (obrigacoes[]).
        var textoProprio = !string.IsNullOrWhiteSpace(texto) && texto.Trim() != nova.Justificativa;
        if (textoProprio)
            nova = nova.ComoV2() with { Obrigacoes = [new(id + ".1", texto!.Trim(), nova.Origem, nova.Criterio, nova.EvidenciaEsperada)] };
        return ComCelula(documentoDaMatriz, nova, contrato2: textoProprio);
    }

    /// <summary>
    /// Marca a layer como "não se aplica" ao componente, com o motivo (a célula fica aplicavel=false, com a justificativa). Sem célula,
    /// cria a decisão com o dono da não aplicação, que a prontidão exige (a origem, quando não vem, é a da célula mínima). O id da
    /// célula é estável.
    /// </summary>
    public static EdicaoMatrix NaoSeAplica(RevisaoMatrix matrizAtual, IReadOnlyList<RevisaoMatrix> historico, int versaoEsperada, string componente,
        string? layer, string? celula, string? motivo, string? origem, ResponsavelMatrix? responsavel, string? verbo, string? criterio, string? evidencia)
    {
        MatrizDe(matrizAtual.Documento);
        Versao(matrizAtual, versaoEsperada, "A matriz");
        return new(versaoEsperada, ComNaoSeAplica(matrizAtual.Documento, historico, componente, layer, celula, motivo, origem, responsavel, verbo, criterio, evidencia));
    }

    /// <summary>A matriz com a layer marcada não se aplica, sem a conferência da versão (a forma dos gestos sobre os dois documentos).</summary>
    public static DocumentoMatrix ComNaoSeAplica(DocumentoMatrix documentoDaMatriz, IReadOnlyList<RevisaoMatrix> historico, string componente,
        string? layer, string? celula, string? motivo, string? origem, ResponsavelMatrix? responsavel, string? verbo, string? criterio, string? evidencia)
    {
        RegrasMatrix.Exigir(!string.IsNullOrWhiteSpace(motivo), "Marcar a layer como não se aplica exige --motivo.");
        var (matriz, existente) = Coordenada(documentoDaMatriz, componente, layer);
        RegrasMatrix.Exigir(verbo is null or "alterar" or "preservar" or "verificar", "Verbo da célula: alterar, preservar ou verificar.");
        if (existente is not null)
        {
            RegrasMatrix.Exigir(existente.Aplicavel, $"A layer {layer} já está marcada não se aplica a {componente} (célula {existente.Id}).");
            RegrasMatrix.Exigir(celula is null || celula == existente.Id, $"A coordenada {componente} × {layer} é a célula {existente.Id}: o id é estável.");
            return ComCelula(documentoDaMatriz, existente with
            {
                Aplicavel = false, Justificativa = motivo!.Trim(), Responsaveis = Responsaveis(existente.Responsaveis, responsavel)
            }, contrato2: false);
        }
        RegrasMatrix.Exigir(responsavel is not null, "Sem célula, a não aplicação nasce como decisão: informe o dono da não aplicação (--responsavel).");
        var dono = responsavel!;
        var id = IdDaCelula(historico, matriz, componente, layer!, celula);
        return ComCelula(documentoDaMatriz, new CelulaMatrix(id, componente, layer!, verbo ?? "verificar", false, motivo!.Trim(),
            string.IsNullOrWhiteSpace(origem) ? OrigemDaCelulaMinima : origem.Trim(), [dono],
            string.IsNullOrWhiteSpace(criterio) ? NaoSeAplicaCriterio : criterio.Trim(),
            string.IsNullOrWhiteSpace(evidencia) ? NaoSeAplicaEvidencia : evidencia.Trim()), contrato2: false);
    }

    private static (MatrizMatrix Matriz, CelulaMatrix? Existente) Coordenada(DocumentoMatrix documentoDaMatriz, string componente, string? layer)
    {
        var matriz = MatrizDe(documentoDaMatriz);
        RegrasMatrix.Exigir(!string.IsNullOrWhiteSpace(layer), "Informe a --layer.");
        RegrasMatrix.Exigir(matriz.Componentes.Any(c => c.Id == componente), $"{componente} não é componente da matriz.");
        RegrasMatrix.Exigir(matriz.Layers.Any(l => l.Id == layer), $"{layer} não é layer da matriz.");
        return (matriz, matriz.Celulas.FirstOrDefault(c => c.Componente == componente && c.Layer == layer));
    }

    private static ResponsavelMatrix[] Responsaveis(ResponsavelMatrix[] atuais, ResponsavelMatrix? novo)
        => novo is null || atuais.Any(r => r.Id == novo.Id) ? atuais : [.. atuais, novo];

    /// <summary>O id da célula da coordenada: o que ela já teve em alguma revisão (estável), o informado ou <c>componente-layer</c>.</summary>
    private static string IdDaCelula(IReadOnlyList<RevisaoMatrix> historico, MatrizMatrix matriz, string componente, string layer, string? informado)
    {
        var antigas = historico.SelectMany(r => r.Documento.Matriz?.Celulas ?? []).Concat(matriz.Celulas).ToArray();
        if (antigas.FirstOrDefault(c => c.Componente == componente && c.Layer == layer)?.Id is { } daCoordenada)
        {
            RegrasMatrix.Exigir(informado is null || informado == daCoordenada, $"A coordenada {componente} × {layer} já foi a célula {daCoordenada}: o id é estável.");
            return daCoordenada;
        }
        var id = string.IsNullOrWhiteSpace(informado) ? $"{componente}-{layer}" : informado.Trim();
        RegrasMatrix.Exigir(RegrasMatrix.Identificador(id), "Id da célula inválido (--celula).");
        RegrasMatrix.Exigir(!antigas.Any(c => c.Id == id), $"O id {id} já é de outra célula da matriz: informe --celula.");
        return id;
    }

    private static DocumentoMatrix ComCelula(DocumentoMatrix atual, CelulaMatrix celula, bool contrato2)
    {
        var d = contrato2 ? (atual with { Contrato = VersoesDaMatrix.V2 }).Normalizar() : atual;
        var m = d.Matriz!;
        CelulaMatrix[] celulas = m.Celulas.Any(c => c.Id == celula.Id) ? m.Celulas.Select(c => c.Id == celula.Id ? celula : c).ToArray() : [.. m.Celulas, celula];
        return d with { Matriz = m with { Celulas = celulas } };
    }
}
