using System.Text.Json;
using DevKit.Matrix;

namespace DevKitPage.Core;

/// <summary>Validação compartilhada pelos leitores/editores locais. Nenhuma edição concede portões.</summary>
public static class RegrasMatrix
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        UnmappedMemberHandling = System.Text.Json.Serialization.JsonUnmappedMemberHandling.Disallow
    };

    public static void Exigir([System.Diagnostics.CodeAnalysis.DoesNotReturnIf(false)] bool condicao, string mensagem)
    {
        if (!condicao) throw new ArgumentException(mensagem);
    }

    public static bool Identificador(string? id) => id is { Length: > 0 and <= 100 }
        && id.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_' or '.');

    public static void Validar(DocumentoMatrix d)
    {
        ArgumentNullException.ThrowIfNull(d);
        Exigir(d.Contrato is VersoesDaMatrix.V1 or VersoesDaMatrix.V2, "Contrato matrix desconhecido; atualize o cliente sem sobrescrever a definição.");
        Exigir(Identificador(d.Aplicacao) && Identificador(d.Id), "Aplicação e id devem ser estáveis (até 100 caracteres).");
        Exigir(d.Projeto is not null && (d.Projeto.Length == 0 || Identificador(d.Projeto)), "Projeto inválido.");
        Exigir(new object?[] { d.Mapa, d.Matriz, d.Registro, d.Vinculo, d.Evento }.Count(x => x is not null) == 1,
            "Informe exatamente um documento do tipo solicitado.");
        switch (d.Tipo)
        {
            case "mapa" when d.Mapa is { } m:
                Exigir(d.Id == d.Aplicacao, "O id do mapa é o da aplicação.");
                Texto(m.Nome, "nome");
                Exigir(m.Repositorios is { Length: > 0 } && m.Repositorios.All(r => !string.IsNullOrWhiteSpace(r))
                    && m.Repositorios.Distinct(StringComparer.OrdinalIgnoreCase).Count() == m.Repositorios.Length, "Informe repositórios distintos.");
                Eixos(m.Componentes, CadastroDosEixosMatrix.Componente, rotulo: false); Eixos(m.Layers, CadastroDosEixosMatrix.Layer, rotulo: false);
                Exigir(m.Relacoes is not null && m.Relacoes.All(r => r is not null), "Informe relações válidas (lista vazia quando não houver).");
                Unicos(m.Relacoes!.Select(r => r.Id));
                foreach (var r in m.Relacoes)
                {
                    Exigir(m.Componentes.Any(c => c.Id == r.Origem) && m.Componentes.Any(c => c.Id == r.Destino), "Relação aponta componente inexistente.");
                    Exigir(r.Layers is { Length: > 0 } && r.Layers.All(l => m.Layers.Any(e => e.Id == l)), "Relação aponta layer inexistente.");
                    Texto(r.Gatilho, "gatilho"); Texto(r.Motivo, "motivo"); Texto(r.Propagacao, "propagação"); Texto(r.Verificacao, "verificação");
                }
                break;
            case "matriz" when d.Matriz is { } m:
                Exigir(m.RevisaoDoMapa > 0, "Fixe uma revisão existente do mapa.");
                Eixos(m.Componentes, CadastroDosEixosMatrix.Componente, rotulo: true); Eixos(m.Layers, CadastroDosEixosMatrix.Layer, rotulo: false);
                Exigir(m.Celulas is not null && m.Celulas.All(c => c is not null), "Informe células válidas.");
                Unicos(m.Celulas!.Select(c => c.Id));
                Exigir(m.Celulas.Select(c => (c.Componente, c.Layer)).Distinct().Count() == m.Celulas.Length, "Componente × layer duplicado.");
                foreach (var c in m.Celulas)
                {
                    Exigir(m.Componentes.Any(e => e.Id == c.Componente) && m.Layers.Any(e => e.Id == c.Layer), "Célula aponta eixo inexistente.");
                    Exigir(c.Obrigacao is "alterar" or "preservar" or "verificar", "Obrigação: alterar, preservar ou verificar.");
                    Texto(c.Justificativa, "justificativa"); Texto(c.Origem, "origem");
                    Exigir(c.Responsaveis is not null && c.Responsaveis.All(r => r is not null) && (!c.Aplicavel || c.Responsaveis.Length > 0), "Célula aplicável precisa de responsável válido.");
                    Unicos(c.Responsaveis!.Select(r => r.Id));
                    Exigir(c.Responsaveis.All(r => r.Item is null or > 0), "Item deve ser positivo.");
                    if (c.Obrigacoes is null)
                    {
                        Texto(c.Criterio, "critério"); Texto(c.EvidenciaEsperada, "evidência esperada");
                    }
                    else ValidarObrigacoes(d, c);
                }
                Exigir(m.Coberturas is null || m.Coberturas.All(c => c is not null && Identificador(c.Relacao)
                    && m.Celulas.Any(x => x.Id == c.Celula && x.Responsaveis.Length > 0)), "Relação exige obrigação e dono explícitos.");
                break;
            case "registro" when d.Registro is { } r:
                Exigir(r.Evento is not null && r.SessaoAvaliada is not null && r.RevisaoDaEntrega is not null, "Metadados do resultado inválidos.");
                Exigir(Identificador(r.Celula) && Identificador(r.Responsavel) && r.RevisaoDaDefinicao > 0, "Identifique célula, responsável e revisão.");
                Exigir(r.Tipo is "implementacao" or "avaliacao" or RegrasVerificacaoFinalMatrix.Tipo or VersoesDaMatrix.Aceite, "Registro: implementação, avaliação, verificação final ou aceite.");
                Exigir(r.Tipo != RegrasVerificacaoFinalMatrix.Tipo || r.Evento.Length > 0 && r.Shas is { Count: > 0 },
                    "Verificação final exige evento e SHAs emitidos pelo host.");
                Exigir(r.Resultado is "atendido" or "parcial" or "nao-atendido" or "nao-aplicavel" or VersoesDaMatrix.Aceito, "Resultado inválido.");
                Exigir((r.Tipo == VersoesDaMatrix.Aceite) == (r.Resultado == VersoesDaMatrix.Aceito), "Só o aceite tem resultado aceito, e o aceite não tem outro resultado.");
                Exigir(r.Obrigacao is null || d.Contrato == VersoesDaMatrix.V2 && Identificador(r.Obrigacao), "Obrigação do registro: id estável (matrix-v2) ou omitida.");
                if (r.Tipo == VersoesDaMatrix.Aceite)
                {
                    Exigir(d.Contrato == VersoesDaMatrix.V2, "Aceite exige o contrato matrix-v2.");
                    Texto(r.Motivo, "motivo do aceite");
                    Exigir(!string.IsNullOrWhiteSpace(r.Autor) && r.Em is not null, "Aceite exige autor e data.");
                }
                else
                {
                    Texto(r.Justificativa, "justificativa");
                    Exigir(r.Motivo is null && r.Autor is null && r.Em is null, "Motivo, autor e data só existem no aceite.");
                }
                Exigir(r.Evidencias is not null && r.Evidencias.All(e => !string.IsNullOrWhiteSpace(e)), "Evidências inválidas.");
                Exigir(r.Shas is not null && r.Shas.All(s => !string.IsNullOrWhiteSpace(s.Key) && s.Value is { Length: 40 or 64 } && s.Value.All(char.IsAsciiHexDigit)), "SHAs completos por repositório.");
                Exigir(r.Resultado == "nao-aplicavel" || r.Resultado == "nao-atendido" || r.Evidencias!.Length > 0, "Resultado precisa de evidência.");
                Exigir(r.Tipo != "avaliacao" || r.Shas!.Count > 0, "Avaliação precisa dos SHAs avaliados.");
                break;
            case "evento" when d.Evento is { } evento:
                RegrasAvaliacaoMatrix.ValidarEvento(d, evento);
                break;
            case "vinculo" when d.Vinculo is { } v:
                Exigir(Identificador(v.Responsavel) && Identificador(v.Sessao) && v.Item is null or > 0, "Vínculo inválido.");
                break;
            default: throw new ArgumentException("Tipo e conteúdo do documento incompatíveis.");
        }
        RegrasDaTransferenciaMatrix.Validar(d);
        Exigir(JsonSerializer.SerializeToUtf8Bytes(d, Json).Length <= 512 * 1024, "Documento passa de 512 KB.");
    }

    /// <summary>matrix-v2: ids estáveis célula.N, a ".1" sempre presente, texto/critério/evidência em cada uma e desativação com motivo.</summary>
    private static void ValidarObrigacoes(DocumentoMatrix d, CelulaMatrix c)
    {
        Exigir(d.Contrato == VersoesDaMatrix.V2, "Obrigações múltiplas exigem o contrato matrix-v2.");
        Exigir(c.Obrigacoes is { Length: > 0 } && c.Obrigacoes.All(o => o is not null), "Informe as obrigações da célula, ao menos a .1.");
        foreach (var o in c.Obrigacoes!)
        {
            var numero = o.Id.Length > c.Id.Length + 1 && o.Id.StartsWith(c.Id + ".", StringComparison.Ordinal) ? o.Id[(c.Id.Length + 1)..] : "";
            Exigir(int.TryParse(numero, out var n) && n > 0 && n.ToString() == numero, $"Id da obrigação: {c.Id}.N (N ≥ 1).");
        }
        Unicos(c.Obrigacoes.Select(o => o.Id));
        Exigir(c.Obrigacoes.Any(o => o.Id == c.Id + ".1"), $"A célula precisa conservar a obrigação {c.Id}.1.");
        foreach (var o in c.Obrigacoes)
        {
            Texto(o.Texto, "texto da obrigação"); Texto(o.Origem, "origem da obrigação");
            Texto(o.Criterio, "critério"); Texto(o.EvidenciaEsperada, "evidência esperada");
            if (o.Desativacao is { } desativacao)
                Exigir(!string.IsNullOrWhiteSpace(desativacao.Motivo) && !string.IsNullOrWhiteSpace(desativacao.Origem) && desativacao.Em != default,
                    "Desativação exige motivo, origem e data; a obrigação não é apagada.");
        }
        Exigir(!c.Aplicavel || c.Obrigacoes.Any(o => o.Desativacao is null), $"Célula aplicável {c.Id} sem obrigação ativa: desative a célula com justificativa.");
    }

    /// <summary>
    /// Células cuja definição mudou entre duas revisões, na forma v2 (a passagem v1 → v2 sem mudança de conteúdo não conta).
    /// Alimenta o destaque das tasks afetadas e a revisão efetiva do recorte; a obsolescência de cada resultado é por obrigação
    /// (<see cref="ObrigacoesAlteradas"/>).
    /// </summary>
    public static MudancaMatrix Comparar(DocumentoMatrix? antes, DocumentoMatrix depois)
    {
        var a = antes?.Matriz?.Celulas ?? [];
        var b = depois.Matriz?.Celulas ?? [];
        var ids = CelulasAlteradas(a, b, EixosDiferentes(antes?.Matriz?.Componentes ?? [], depois.Matriz?.Componentes ?? []),
            EixosDiferentes(antes?.Matriz?.Layers ?? [], depois.Matriz?.Layers ?? []),
            (antes?.Matriz?.Coberturas ?? []).Except(depois.Matriz?.Coberturas ?? [])
                .Concat((depois.Matriz?.Coberturas ?? []).Except(antes?.Matriz?.Coberturas ?? [])).Select(c => c.Celula).ToHashSet());
        // A revisão do mapa identifica a origem; as obrigações efetivas são os snapshots de células/eixos.
        // Um eixo sem células ou uma reordenação não muda o recorte de nenhuma task.
        return new(ids, a.Concat(b).Where(c => ids.Contains(c.Id)).SelectMany(c => c.Responsaveis).Select(r => r.Id).Distinct().ToArray());
    }

    private static string[] CelulasAlteradas(CelulaMatrix[] a, CelulaMatrix[] b, HashSet<string> componentes, HashSet<string> layers, HashSet<string> relacoes)
        => a.Select(c => c.Id).Union(b.Select(c => c.Id)).Where(id => relacoes.Contains(id)
            || JsonDe(a.FirstOrDefault(c => c.Id == id)) != JsonDe(b.FirstOrDefault(c => c.Id == id))
            || a.Concat(b).Any(c => c.Id == id && (componentes.Contains(c.Componente) || layers.Contains(c.Layer)))).ToArray();

    private static string JsonDe(CelulaMatrix? c) => c is null ? "null" : JsonSerializer.Serialize(c.ComoV2(), Json);

    /// <summary>
    /// Obrigações (célula, id) cujo resultado fica obsoleto entre duas revisões: a própria obrigação mudou (texto, origem, critério,
    /// evidência, desativação) ou a atribuição da célula mudou (aplicabilidade, verbo, responsáveis, eixos, cobertura, célula removida).
    /// A justificativa e a origem da célula são contexto: não derrubam resultado. As demais obrigações da célula seguem vigentes.
    /// </summary>
    public static IReadOnlySet<(string Celula, string Obrigacao)> ObrigacoesAlteradas(DocumentoMatrix? antes, DocumentoMatrix depois)
    {
        var a = antes?.Matriz?.Celulas ?? [];
        var b = depois.Matriz?.Celulas ?? [];
        var componentes = EixosDiferentes(antes?.Matriz?.Componentes ?? [], depois.Matriz?.Componentes ?? []);
        var layers = EixosDiferentes(antes?.Matriz?.Layers ?? [], depois.Matriz?.Layers ?? []);
        var relacoes = (antes?.Matriz?.Coberturas ?? []).Except(depois.Matriz?.Coberturas ?? [])
            .Concat((depois.Matriz?.Coberturas ?? []).Except(antes?.Matriz?.Coberturas ?? [])).Select(c => c.Celula).ToHashSet();
        var alteradas = new HashSet<(string, string)>();
        foreach (var id in a.Select(c => c.Id).Union(b.Select(c => c.Id)))
        {
            var ca = a.FirstOrDefault(c => c.Id == id)?.ComoV2();
            var cb = b.FirstOrDefault(c => c.Id == id)?.ComoV2();
            var atribuicao = ca is null || cb is null || relacoes.Contains(id) || ca.Aplicavel != cb.Aplicavel || ca.Obrigacao != cb.Obrigacao
                || componentes.Contains(ca.Componente) || layers.Contains(ca.Layer) || !ca.Responsaveis.SequenceEqual(cb.Responsaveis);
            var oa = ca?.Obrigacoes ?? []; var ob = cb?.Obrigacoes ?? [];
            foreach (var obrigacao in oa.Concat(ob).Select(o => o.Id).Distinct())
                if (atribuicao || JsonDa(oa.FirstOrDefault(o => o.Id == obrigacao)) != JsonDa(ob.FirstOrDefault(o => o.Id == obrigacao)))
                    alteradas.Add((id, obrigacao));
        }
        return alteradas;
    }

    private static string JsonDa(ObrigacaoDaCelulaMatrix? o) => o is null ? "" : JsonSerializer.Serialize(o, Json);

    /// <summary>
    /// matrix-desenho-v1: a revisão <paramref name="local"/> é a forma sem cadastro de <paramref name="origem"/> — o local não tem cadastro
    /// nenhum, a origem tem, e, tirado o cadastro da origem, os dois são o mesmo documento (na forma canônica v2). É o que guarda o cliente
    /// que leu sem o cabeçalho do desenho a revisão que a origem tem completa: a mesma definição, e não uma divergência. Qualquer outra
    /// diferença (de definição, ou de cadastro dos dois lados) não é.
    /// </summary>
    public static bool SoFaltaCadastro(DocumentoMatrix local, DocumentoMatrix origem)
        => !local.TemCadastro() && origem.TemCadastro()
            && JsonSerializer.Serialize(local.Normalizar(), Json) == JsonSerializer.Serialize(origem.Normalizar().SemCadastro(), Json);

    /// <summary>
    /// matrix-v2: a revisão <paramref name="local"/> é a projeção v1 de <paramref name="origem"/> (contrato 2) — a que a API serve a quem
    /// não manda o cabeçalho da matrix-v2 (<c>ParaV1</c>: contrato 1, a primeira obrigação nos campos da célula, o registro sem os campos
    /// do v2) —, sem ou com o cadastro dos eixos (o host anterior à matrix-v2 também não manda o cabeçalho do desenho). É o que esse host
    /// guardou de uma revisão gravada em v2: a mesma definição, que a origem tem completa. Qualquer outra diferença não é.
    /// </summary>
    public static bool SoProjecaoV1(DocumentoMatrix local, DocumentoMatrix origem)
    {
        if (local.Contrato >= VersoesDaMatrix.V2 || origem.Contrato < VersoesDaMatrix.V2) return false;
        var lido = JsonSerializer.Serialize(local, Json);
        var v1 = origem.Normalizar().ParaV1()!;
        return lido == JsonSerializer.Serialize(v1.SemCadastro(), Json) || lido == JsonSerializer.Serialize(v1, Json);
    }

    /// <summary>
    /// A cópia <paramref name="local"/> é a mesma revisão de <paramref name="origem"/>, incompleta: o que a API serviu a um cliente anterior
    /// (<see cref="SoFaltaCadastro"/> ou <see cref="SoProjecaoV1"/>). A sincronização a completa com a origem, sem pendência.
    /// </summary>
    public static bool CopiaIncompleta(DocumentoMatrix local, DocumentoMatrix origem)
        => SoFaltaCadastro(local, origem) || SoProjecaoV1(local, origem);

    /// <summary>
    /// Eixos cuja definição (Id, Nome e Orientação) mudou. O cadastro (descrição, autor, papel, referência visual e rótulo) não entra:
    /// editá-lo não torna resultado obsoleto nem muda o recorte (matrix-desenho-v1).
    /// </summary>
    private static HashSet<string> EixosDiferentes(EixoMatrix[] antes, EixoMatrix[] depois)
    {
        var a = antes.Select(e => e.Definicao()).ToHashSet();
        var b = depois.Select(e => e.Definicao()).ToHashSet();
        return a.Except(b).Concat(b.Except(a)).Select(e => e.Id).ToHashSet(StringComparer.Ordinal);
    }

    public static void ValidarReferencia(DocumentoMatrix d, Func<string, string, int, RevisaoMatrix?> ler)
    {
        if (d.Matriz is { } m)
        {
            var mapa = ler("mapa", d.Aplicacao, m.RevisaoDoMapa)?.Documento.Mapa;
            Exigir(mapa is not null, "Revisão do mapa não encontrada nesta aplicação.");
            Exigir((m.Coberturas ?? []).All(c => mapa!.Relacoes.Any(r => r.Id == c.Relacao)), "Cobertura aponta relação inexistente no mapa.");
        }
        if (d.Registro is { } r)
        {
            var celula = ler("matriz", d.Id, r.RevisaoDaDefinicao)?.Documento.Matriz?.Celulas.FirstOrDefault(c => c.Id == r.Celula);
            Exigir(celula is not null && celula.Responsaveis.Any(a => a.Id == r.Responsavel), "Célula/responsável não pertence à revisão informada.");
            if (r.Obrigacao is { Length: > 0 })
            {
                var obrigacao = celula!.ObrigacoesEfetivas().FirstOrDefault(o => o.Id == r.Obrigacao);
                Exigir(obrigacao is not null, "Obrigação não pertence à célula nesta revisão.");
                Exigir(obrigacao!.Desativacao is null, "Obrigação desativada não recebe resultado nem aceite.");
            }
            if (r.Tipo == VersoesDaMatrix.Aceite)
                Exigir(ler("matriz", d.Id, 0)?.Versao == r.RevisaoDaDefinicao, "Aceite exige a revisão atual da definição.");
        }
        if (d.Vinculo is { } v)
        {
            var matriz = ler("matriz", d.Id, 0)?.Documento.Matriz;
            Exigir(matriz is not null && matriz.Celulas.Any(c => c.Responsaveis.Any(r => r.Id == v.Responsavel && r.Item == v.Item)), "Responsável/item não pertence à matriz.");
        }
        if (d.Evento is { } evento)
        {
            var matriz = ler("matriz", evento.Matriz, evento.Revisao)?.Documento;
            Exigir(matriz?.Matriz is not null && matriz.Projeto == d.Projeto, "Evento exige a matriz/revisão do mesmo escopo.");
            Exigir(evento.Celulas.Order().SequenceEqual(matriz!.Matriz!.Celulas
                .Where(c => c.Responsaveis.Any(r => evento.Responsaveis.Contains(r.Id))).Select(c => c.Id).Order()),
                "Recibo difere do recorte atribuído na revisão.");
            if (evento.Finalizacao is not null)
                Exigir(evento.Responsaveis.All(dono => matriz.Matriz.Celulas.Any(c => c.Responsaveis.Any(r => r.Id == dono && r.Item is null)))
                    && matriz.Matriz.Celulas.Where(c => evento.Celulas.Contains(c.Id)).All(c => c.Responsaveis
                        .Where(r => evento.Responsaveis.Contains(r.Id)).All(r => r.Item is null)),
                    "Verificação final exige responsabilidade formal fora do grafo de itens.");
        }
        if (d.Registro is { Evento.Length: > 0 } registro)
        {
            var recibo = ler("evento", RegrasAvaliacaoMatrix.IdDoEvento(registro.Evento, d.Id, registro.SessaoAvaliada), 0)?.Documento.Evento;
            RegrasAvaliacaoMatrix.ConferirVinculo(registro, recibo);
        }
    }

    /// <summary>
    /// O último registro (não aceite) da obrigação, na ordem do stream, qualquer que seja o desfecho: um atendido posterior a um
    /// parcial não deixa o que aceitar.
    /// </summary>
    public static RegistroMatrix? UltimoResultadoDaObrigacao(IReadOnlyList<RevisaoMatrix> registros, string celula, string obrigacao)
        => registros.Where(x => x.Documento.Registro is { Tipo: var tipo } r && tipo != VersoesDaMatrix.Aceite
                && r.Celula == celula && r.ObrigacaoEfetiva == obrigacao)
            .OrderBy(x => x.Versao).LastOrDefault()?.Documento.Registro;

    /// <summary>Só resultado parcial ou não atendido deixa a obrigação a aceitar.</summary>
    public static bool Aceitavel(RegistroMatrix? r) => r is { Resultado: "parcial" or "nao-atendido" };

    /// <summary>
    /// O aceite parte do último resultado parcial ou não atendido, vigente, da obrigação na revisão atual da definição, e conserva
    /// as evidências e os SHAs dele. É a decisão do desenvolvedor; os agentes só a executam por ordem explícita (no devcli).
    /// </summary>
    public static void ExigirAceite(DocumentoMatrix d, IReadOnlyList<RevisaoMatrix> registros, IReadOnlyList<RevisaoMatrix> historicoDaMatriz)
    {
        if (d.Registro is not { Tipo: VersoesDaMatrix.Aceite } aceite) return;
        var ultimo = UltimoResultadoDaObrigacao(registros, aceite.Celula, aceite.ObrigacaoEfetiva);
        Exigir(Aceitavel(ultimo), "Aceite é para obrigação com resultado parcial ou não atendido; avalie antes.");
        Exigir(RegrasAvaliacaoMatrix.MotivoDaObsolescencia(ultimo!, historicoDaMatriz).Length == 0, "O último resultado da obrigação está obsoleto: avalie de novo antes de aceitar.");
        Exigir(ultimo!.Evidencias.All(e => aceite.Evidencias.Contains(e)) && RegrasAvaliacaoMatrix.MesmosShas(aceite.Shas, ultimo.Shas),
            "Aceite conserva as evidências e os SHAs do último resultado.");
        Exigir(historicoDaMatriz.LastOrDefault()?.Versao == aceite.RevisaoDaDefinicao, "Aceite exige a revisão atual da definição.");
    }

    public static bool RegistroVigente(RegistroMatrix registro, RevisaoMatrix origem, RevisaoMatrix atual)
        => registro.RevisaoDaDefinicao == origem.Versao && origem.Documento.Aplicacao == atual.Documento.Aplicacao
            && origem.Documento.Id == atual.Documento.Id
            && !ObrigacoesAlteradas(origem.Documento, atual.Documento).Contains((registro.Celula, registro.ObrigacaoEfetiva));

    public static void ValidarEstabilidade(IEnumerable<RevisaoMatrix> historico, DocumentoMatrix d)
    {
        var revisoes = historico.OrderBy(r => r.Versao).ToArray();
        RegrasDaTransferenciaMatrix.ConferirRevisao(revisoes.LastOrDefault(), d);
        if (d.Matriz is not { } matriz) return;
        var obrigacoesAntigas = revisoes.SelectMany(r => r.Documento.Matriz?.Celulas ?? []).GroupBy(c => c.Id)
            .ToDictionary(g => g.Key, g => g.SelectMany(c => c.ObrigacoesEfetivas().Select(o => o.Id)).ToHashSet());
        foreach (var antiga in revisoes.SelectMany(r => r.Documento.Matriz?.Celulas ?? []))
            foreach (var nova in matriz.Celulas)
            {
                Exigir(antiga.Id != nova.Id || (antiga.Componente == nova.Componente && antiga.Layer == nova.Layer), "ID estável não pode mudar de componente/layer.");
                Exigir(antiga.Componente != nova.Componente || antiga.Layer != nova.Layer || antiga.Id == nova.Id, "Preserve o ID da célula ao editar/reintroduzir o mesmo componente/layer.");
            }
        foreach (var nova in matriz.Celulas)
        {
            if (!obrigacoesAntigas.TryGetValue(nova.Id, out var antigas)) continue;
            var atuais = nova.ObrigacoesEfetivas().Select(o => o.Id).ToHashSet();
            Exigir(antigas.All(atuais.Contains), $"Obrigação de {nova.Id} não pode ser apagada nem renumerada: desative-a com motivo.");
        }
    }

    private static void Texto(string? t, string campo) => Exigir(!string.IsNullOrWhiteSpace(t) && t.Length <= 16000, $"Informe {campo} (até 16000 caracteres).");
    private static void Eixos(EixoMatrix[]? e, string papel, bool rotulo)
    {
        Exigir(e is { Length: > 0 } && e.All(x => x is not null), "Informe componentes e layers configuráveis válidos.");
        Unicos(e!.Select(x => x.Id));
        foreach (var x in e)
        {
            Texto(x.Nome, "nome do eixo"); Exigir(x.Orientacao is not null, "Orientação inválida.");
            Cadastro(x, papel, rotulo);
        }
    }

    /// <summary>
    /// matrix-desenho-v1: o cadastro é opcional e, quando vem, coerente — papel da lista em que o eixo está, autor agente ou usuário com
    /// nome e data, referência visual a projeto/tela/versão do Design e rótulo só no componente da matriz (a intenção do impacto).
    /// </summary>
    private static void Cadastro(EixoMatrix x, string papel, bool rotulo)
    {
        Exigir(x.Descricao is null || x.Descricao.Length <= 16000, $"Descrição de {x.Id}: até 16000 caracteres.");
        Exigir(x.Papel is null || x.Papel == papel, $"Papel de {x.Id}: {papel}, o da lista em que o eixo está.");
        if (x.Autor is { } autor)
            Exigir(autor.Tipo is CadastroDosEixosMatrix.Agente or CadastroDosEixosMatrix.Usuario && !string.IsNullOrWhiteSpace(autor.Nome)
                && autor.Nome.Length <= 200 && autor.Em != default, $"Autor de {x.Id}: agente ou usuario, com nome e data.");
        if (x.ReferenciaVisual is { } referencia)
            Exigir(DoDesign(referencia.Projeto) && DoDesign(referencia.Tela) && referencia.Versao > 0,
                $"Referência visual de {x.Id}: projeto, tela e versão (a partir de 1) do Design.");
        Exigir(rotulo || x.Rotulo is null, $"Rótulo de {x.Id}: só o componente da matriz tem a intenção do impacto.");
        Exigir(x.Rotulo is null || x.Rotulo.Length <= 500, $"Rótulo de {x.Id}: até 500 caracteres.");
    }

    private static bool DoDesign(string? id) => id is { Length: > 0 and <= 200 } && id.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_' or '.');
    private static void Unicos(IEnumerable<string> valores)
    {
        var ids = valores.ToArray();
        Exigir(ids.All(Identificador) && ids.Distinct().Count() == ids.Length, "IDs inválidos ou duplicados.");
    }
}
