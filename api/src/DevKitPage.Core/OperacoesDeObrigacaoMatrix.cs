using DevKit.Matrix;

namespace DevKitPage.Core;

/// <summary>
/// As operações de obrigação e de aceite, iguais no devcli e na API: cada uma parte da revisão atual da matriz (ou do stream de
/// registros) e devolve a EdicaoMatrix que o executor simula ou aplica pelo caminho comum. Nada aqui concede portão; o aceite é
/// decisão do desenvolvedor, em nome dele, e os agentes só o executam por ordem explícita (o devcli cobra essa ordem).
/// </summary>
public static class OperacoesDeObrigacaoMatrix
{
    public static (string Celula, string Numero) Separar(string obrigacao)
    {
        var ponto = obrigacao.LastIndexOf('.');
        RegrasMatrix.Exigir(ponto > 0 && ponto < obrigacao.Length - 1 && RegrasMatrix.Identificador(obrigacao), "Informe a obrigação como <célula>.N.");
        return (obrigacao[..ponto], obrigacao[(ponto + 1)..]);
    }

    public static (CelulaMatrix Celula, ObrigacaoDaCelulaMatrix Obrigacao) Localizar(RevisaoMatrix atual, string obrigacao)
    {
        var (celulaId, _) = Separar(obrigacao);
        var celula = atual.Documento.Matriz?.Celulas.FirstOrDefault(c => c.Id == celulaId)
            ?? throw new ArgumentException($"Célula {celulaId} não existe na revisão {atual.Versao}.");
        var obrigatoria = celula.ObrigacoesEfetivas().FirstOrDefault(x => x.Id == obrigacao)
            ?? throw new ArgumentException($"Obrigação {obrigacao} não existe na célula {celulaId} (ids: {string.Join(", ", celula.ObrigacoesEfetivas().Select(x => x.Id))}).");
        return (celula, obrigatoria);
    }

    /// <summary>O próximo id livre da célula: o maior número já usado (ativo ou desativado) mais um; id nunca é reusado.</summary>
    public static string ProximoId(CelulaMatrix celula)
    {
        var maior = celula.ObrigacoesEfetivas().Select(o => int.Parse(o.Id[(o.Id.LastIndexOf('.') + 1)..], System.Globalization.CultureInfo.InvariantCulture)).DefaultIfEmpty(0).Max();
        return celula.Id + "." + (maior + 1).ToString(System.Globalization.CultureInfo.InvariantCulture);
    }

    private static EdicaoMatrix Com(RevisaoMatrix atual, CelulaMatrix celula, int versaoEsperada)
    {
        RegrasMatrix.Exigir(atual.Versao == versaoEsperada, $"A matriz mudou: a revisão atual é {atual.Versao}, não {versaoEsperada}; releia antes de editar.");
        var d = (atual.Documento with { Contrato = VersoesDaMatrix.V2 }).Normalizar();
        var matriz = d.Matriz!;
        return new(versaoEsperada, d with { Matriz = matriz with { Celulas = matriz.Celulas.Select(c => c.Id == celula.Id ? celula : c).ToArray() } });
    }

    private static CelulaMatrix ComObrigacao(CelulaMatrix celula, string id, ObrigacaoDaCelulaMatrix obrigacao)
        => celula.ComoV2() with { Obrigacoes = celula.ObrigacoesEfetivas().Select(x => x.Id == id ? obrigacao : x).ToArray() };

    /// <summary>A obrigação nova da célula, com o próximo id livre; sem origem, a data.</summary>
    public static ObrigacaoDaCelulaMatrix Nova(CelulaMatrix celula, string texto, string criterio, string evidenciaEsperada, string? origem, DateTimeOffset em)
        => new(ProximoId(celula), texto ?? "", origem ?? $"acrescentada em {em:yyyy-MM-dd}", criterio ?? "", evidenciaEsperada ?? "");

    public static EdicaoMatrix Acrescentar(RevisaoMatrix atual, string celulaId, string texto, string criterio, string evidenciaEsperada,
        string? origem, int versaoEsperada, DateTimeOffset em)
    {
        var celula = atual.Documento.Matriz?.Celulas.FirstOrDefault(c => c.Id == celulaId)
            ?? throw new ArgumentException($"Célula {celulaId} não existe na revisão {atual.Versao}.");
        return Com(atual, celula.ComoV2() with { Obrigacoes = [.. celula.ObrigacoesEfetivas(), Nova(celula, texto, criterio, evidenciaEsperada, origem, em)] }, versaoEsperada);
    }

    public static EdicaoMatrix Editar(RevisaoMatrix atual, string obrigacao, string? texto, string? criterio, string? evidenciaEsperada, string? origem, int versaoEsperada)
    {
        RegrasMatrix.Exigir(texto is not null || criterio is not null || evidenciaEsperada is not null || origem is not null, "Informe ao menos um campo da obrigação.");
        var (celula, atualDaObrigacao) = Localizar(atual, obrigacao);
        return Com(atual, ComObrigacao(celula, obrigacao, atualDaObrigacao with
        { Texto = texto ?? atualDaObrigacao.Texto, Criterio = criterio ?? atualDaObrigacao.Criterio,
          EvidenciaEsperada = evidenciaEsperada ?? atualDaObrigacao.EvidenciaEsperada, Origem = origem ?? atualDaObrigacao.Origem }), versaoEsperada);
    }

    public static EdicaoMatrix Desativar(RevisaoMatrix atual, string obrigacao, string motivo, string? origem, int versaoEsperada, DateTimeOffset em)
    {
        RegrasMatrix.Exigir(!string.IsNullOrWhiteSpace(motivo), "Desativar obrigação exige motivo.");
        var (celula, atualDaObrigacao) = Localizar(atual, obrigacao);
        RegrasMatrix.Exigir(atualDaObrigacao.Desativacao is null, $"A obrigação {obrigacao} já está desativada.");
        return Com(atual, ComObrigacao(celula, obrigacao, atualDaObrigacao with
        { Desativacao = new(motivo.Trim(), origem ?? "desativada em " + em.ToString("yyyy-MM-dd"), em) }), versaoEsperada);
    }

    /// <summary>
    /// O aceite parte do último resultado parcial ou não atendido da obrigação e conserva as evidências e os SHAs dele. A revisão
    /// esperada é a do stream de registros; <paramref name="ordemDoDev"/> é a ordem explícita do desenvolvedor, quando um agente executa.
    /// </summary>
    public static EdicaoMatrix Aceitar(RevisaoMatrix atualDaMatriz, IReadOnlyList<RevisaoMatrix> registros, string obrigacao, string motivo,
        string? ordemDoDev, string autor, DateTimeOffset em)
    {
        RegrasMatrix.Exigir(!string.IsNullOrWhiteSpace(motivo), "Aceitar obrigação exige motivo.");
        RegrasMatrix.Exigir(!string.IsNullOrWhiteSpace(autor), "Aceite exige o autor: o desenvolvedor conectado.");
        var (celula, atualDaObrigacao) = Localizar(atualDaMatriz, obrigacao);
        RegrasMatrix.Exigir(atualDaObrigacao.Desativacao is null, "Obrigação desativada não recebe aceite.");
        var ultimo = RegrasMatrix.UltimoResultadoDaObrigacao(registros, celula.Id, obrigacao) is { } encontrado && RegrasMatrix.Aceitavel(encontrado)
            ? encontrado : throw new ArgumentException($"A obrigação {obrigacao} não tem resultado parcial ou não atendido para aceitar; avalie antes.");
        var texto = motivo.Trim();
        var aceite = new RegistroMatrix(celula.Id, atualDaMatriz.Versao, ultimo.Responsavel, VersoesDaMatrix.Aceite, VersoesDaMatrix.Aceito,
            texto + (string.IsNullOrWhiteSpace(ordemDoDev) ? "" : $" · ordem do desenvolvedor: {ordemDoDev.Trim()}"), ultimo.Evidencias, ultimo.Shas)
            { Obrigacao = obrigacao, Motivo = texto, Autor = autor.Trim(), Em = em };
        return new(registros.LastOrDefault()?.Versao ?? 0, new DocumentoMatrix
        {
            Aplicacao = atualDaMatriz.Documento.Aplicacao, Tipo = "registro", Id = atualDaMatriz.Documento.Id,
            Projeto = atualDaMatriz.Documento.Projeto, Registro = aceite
        });
    }
}
