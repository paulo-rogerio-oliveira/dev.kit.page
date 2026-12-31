using System.Globalization;
using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>O que uma versão do dev.kit traz, escrito pelo admin (termos, item 4). A situação não fica gravada: sai do que já se viu publicado.</summary>
public sealed class Novidade
{
    public int Id { get; set; }

    /// <summary>A versão normalizada (<see cref="NumeroDaVersao"/>): <c>9</c> ou <c>9.1</c>. Uma novidade por versão.</summary>
    public string Versao { get; set; } = string.Empty;

    public string Titulo { get; set; } = string.Empty;

    /// <summary>Quando deve sair, no texto do admin ("janeiro de 2027"); vazio sem previsão.</summary>
    public string Previsao { get; set; } = string.Empty;

    /// <summary>Os itens (<see cref="ItemDaNovidadeV1"/>) em JSON, na ordem da tela.</summary>
    public string Itens { get; set; } = "[]";

    /// <summary>Aparece no site; falso é o rascunho, que só o admin vê.</summary>
    public bool NoSite { get; set; }

    /// <summary>Quando a versão saiu, gravado na primeira vez em que ela é vista publicada. Não volta a nulo na mesma versão.</summary>
    public DateTime? SaiuEmUtc { get; set; }

    /// <summary>Uma versão mais nova já foi vista publicada, com ou sem novidade escrita: esta não está mais em produção.</summary>
    public bool Superada { get; set; }

    /// <summary>A revisão do cadastro, o token de concorrência. Ver a versão publicada não a muda.</summary>
    public int Revisao { get; set; }

    public DateTime AlteradaEmUtc { get; set; }

    /// <summary>O login do admin que gravou por último.</summary>
    public string AlteradaPor { get; set; } = string.Empty;
}

/// <summary>
/// O número de uma versão do produto, <c>9</c> ou <c>9.1</c>, comparado como NÚMERO: a 9.10 vem depois da 9.9. A <c>9.0</c> é a
/// própria <c>9</c>.
/// </summary>
public readonly partial record struct NumeroDaVersao(int Maior, int Menor) : IComparable<NumeroDaVersao>
{
    /// <summary>O que o admin escreveu; nulo quando não é uma versão. Zero à esquerda não vale: "9.01" deixaria dúvida com a 9.1.</summary>
    public static NumeroDaVersao? Ler(string? texto)
    {
        var lido = Formato().Match((texto ?? string.Empty).Trim());
        return lido.Success ? Criar(lido.Groups[1].Value, lido.Groups[2].Value) : null;
    }

    internal static NumeroDaVersao? Criar(string maior, string menor)
        => int.TryParse(maior, NumberStyles.None, CultureInfo.InvariantCulture, out var m) && m > 0
            ? new NumeroDaVersao(m, menor.Length == 0 ? 0 : int.Parse(menor, NumberStyles.None, CultureInfo.InvariantCulture))
            : null;

    public int CompareTo(NumeroDaVersao outra) => (Maior, Menor).CompareTo((outra.Maior, outra.Menor));

    public override string ToString() => Menor == 0 ? Maior.ToString(CultureInfo.InvariantCulture) : string.Create(CultureInfo.InvariantCulture, $"{Maior}.{Menor}");

    [GeneratedRegex(@"^([1-9][0-9]{0,4})(?:\.(0|[1-9][0-9]{0,4}))?$")]
    private static partial Regex Formato();
}

/// <summary>Uma versão do dev.kit que saiu: a release estável com o pacote, e quando foi publicada (nulo se o GitHub não disser).</summary>
public sealed record VersaoPublicada(NumeroDaVersao Numero, DateTimeOffset? PublicadaEm);

/// <summary>
/// As novidades por versão (termos, item 4). Os envios chegam JÁ validados (<see cref="RegrasDasNovidades.Validar"/>). Toda leitura
/// confere antes as versões publicadas e grava o que viu; sem o GitHub, vale o que já estava gravado.
/// </summary>
public interface INovidades
{
    /// <summary>Todas, com os rascunhos, da versão mais nova para a mais velha: a tela do admin.</summary>
    Task<IReadOnlyList<NovidadeV1>> ListarAsync(CancellationToken ct);

    /// <summary>Só as marcadas para o site, na mesma ordem.</summary>
    Task<IReadOnlyList<NovidadePublicaV1>> PublicasAsync(CancellationToken ct);

    Task<ResultadoVersionado<NovidadeV1>> CriarAsync(EnvioDaNovidadeV1 envio, string autor, CancellationToken ct);

    /// <summary>Altera com a revisão lida. A versão que já saiu não muda de número.</summary>
    Task<ResultadoVersionado<NovidadeV1>> AlterarAsync(int id, EnvioDaNovidadeV1 envio, string autor, CancellationToken ct);

    /// <summary>Exclui com a revisão lida e devolve a que saiu.</summary>
    Task<ResultadoVersionado<NovidadeV1>> ExcluirAsync(int id, int revisao, CancellationToken ct);
}

/// <summary>As regras puras das novidades: a validação do envio, o que a publicação ensina e a situação de cada versão.</summary>
public static partial class RegrasDasNovidades
{
    /// <summary>O problema do envio, ou vazio quando ele vale.</summary>
    public static string Validar(EnvioDaNovidadeV1? envio, bool nova)
    {
        if (envio is null)
            return "Envie a novidade.";
        if (nova ? envio.Revisao is not (null or 0) : envio.Revisao is not > 0)
            return nova ? "revisao: a criação vai sem revisão." : "revisao: informe a revisão lida.";
        if (NumeroDaVersao.Ler(envio.Versao) is null)
            return "versao: use só o número, como 9 ou 9.1.";
        if (string.IsNullOrWhiteSpace(envio.Titulo))
            return "titulo: informe o título da versão.";
        if (Texto("titulo", envio.Titulo, NovidadesV1.TamanhoMaximoDoTitulo) is { Length: > 0 } noTitulo)
            return noTitulo;
        if (Texto("previsao", envio.Previsao, NovidadesV1.TamanhoMaximoDaPrevisao) is { Length: > 0 } naPrevisao)
            return naPrevisao;

        var itens = envio.Itens ?? [];
        if (itens.Count > NovidadesV1.MaximoDeItens)
            return $"itens: a versão tem até {NovidadesV1.MaximoDeItens} itens.";
        for (var i = 0; i < itens.Count; i++)
        {
            var campo = $"itens[{i + 1}]";
            if (itens[i] is not { } item || !NovidadesV1.Tipos.Contains(item.Tipo))
                return $"{campo}: o tipo é {string.Join(", ", NovidadesV1.Tipos)}.";
            if (string.IsNullOrWhiteSpace(item.Texto))
                return $"{campo}: escreva o que muda.";
            if (Texto(campo, item.Texto, NovidadesV1.TamanhoMaximoDoItem) is { Length: > 0 } noItem)
                return noItem;
        }

        return envio.NoSite && itens.Count == 0 ? "itens: para mostrar no site, escreva ao menos um item." : string.Empty;
    }

    /// <summary>
    /// Leva à novidade o que as versões publicadas ensinam e diz se ela mudou. Só avança: a data gravada fica, e a versão que some da
    /// lista (a release retirada, ou fora das últimas lidas) continua tendo saído.
    /// </summary>
    public static bool Aprender(Novidade novidade, IReadOnlyCollection<VersaoPublicada> publicadas, DateTime agora)
    {
        if (NumeroDaVersao.Ler(novidade.Versao) is not { } numero)
            return false;
        var mudou = false;
        if (novidade.SaiuEmUtc is null && publicadas.FirstOrDefault(p => p.Numero == numero) is { } saiu)
        {
            novidade.SaiuEmUtc = saiu.PublicadaEm?.UtcDateTime ?? agora;
            mudou = true;
        }

        if (novidade.SaiuEmUtc is not null && !novidade.Superada && publicadas.Any(p => p.Numero.CompareTo(numero) > 0))
        {
            novidade.Superada = true;
            mudou = true;
        }

        return mudou;
    }

    /// <summary>As novidades da versão mais nova para a mais velha, cada uma com a situação dela. Só uma fica em produção.</summary>
    public static IReadOnlyList<(Novidade Novidade, string Situacao)> ComSituacao(IEnumerable<Novidade> novidades)
    {
        var ordenadas = novidades.OrderByDescending(n => NumeroDaVersao.Ler(n.Versao) ?? default).ToArray();
        var maisNova = ordenadas.FirstOrDefault(n => n.SaiuEmUtc is not null);
        return ordenadas.Select(n => (n, n.SaiuEmUtc is null ? NovidadesV1.VaiSair
            : n == maisNova && !n.Superada ? NovidadesV1.EmProducao : NovidadesV1.JaSaiu)).ToArray();
    }

    private static string Texto(string campo, string? texto, int limite)
    {
        var limpo = (texto ?? string.Empty).Trim();
        if (limpo.Length > limite)
            return $"{campo}: tem {limpo.Length} caracteres; o limite é {limite}.";
        if (limpo.Any(char.IsControl))
            return $"{campo}: é um texto de uma linha.";
        return Marcacao().IsMatch(limpo) ? $"{campo}: o texto vai sem HTML. Tire as marcas como <b>." : string.Empty;
    }

    /// <summary>O começo de uma marca de HTML, fechada ou não; "menos de &lt; 10" continua valendo.</summary>
    [GeneratedRegex(@"<(?:[/?]?[a-zA-Z]|!)")]
    private static partial Regex Marcacao();
}
