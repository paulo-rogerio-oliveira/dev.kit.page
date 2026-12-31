namespace DevKitPage.Contracts.V1;

/// <summary>Um item da novidade: o que muda, em texto simples, e o tipo (um de <see cref="NovidadesV1.Tipos"/>).</summary>
public sealed record ItemDaNovidadeV1(string? Tipo, string? Texto);

/// <summary>
/// O que uma versão do dev.kit traz, para o admin (termos, item 4). A <see cref="Situacao"/> (um de <see cref="NovidadesV1.Situacoes"/>)
/// vem da publicação da versão, e nunca do cadastro.
/// </summary>
/// <param name="Versao">A versão do produto, normalizada: <c>9</c> ou <c>9.1</c>.</param>
/// <param name="SaiuEm">Quando a versão saiu; nulo enquanto ninguém a viu publicada. Gravada, não volta atrás.</param>
/// <param name="Revisao">A revisão do cadastro, que a alteração e a exclusão devolvem: a que ficou velha recebe 409.</param>
public sealed record NovidadeV1(
    int Id, string Versao, string Titulo, string? Previsao, IReadOnlyList<ItemDaNovidadeV1> Itens, bool NoSite, string Situacao,
    DateTimeOffset? SaiuEm, int Revisao, DateTimeOffset AlteradaEm, string AlteradaPor);

/// <summary>A novidade como o site a mostra: só as marcadas para o site, sem o autor. A previsão só vai na que ainda vai sair.</summary>
public sealed record NovidadePublicaV1(
    string Versao, string Titulo, string? Previsao, IReadOnlyList<ItemDaNovidadeV1> Itens, string Situacao, DateTimeOffset? SaiuEm);

/// <summary>A criação (sem revisão) ou a alteração (com a revisão lida) de uma novidade: o envio traz o cadastro inteiro.</summary>
public sealed record EnvioDaNovidadeV1(
    string? Versao, string? Titulo, string? Previsao = null, IReadOnlyList<ItemDaNovidadeV1?>? Itens = null, bool NoSite = false, int? Revisao = null);

/// <summary>Os nomes e os limites do contrato das novidades.</summary>
public static class NovidadesV1
{
    /// <summary>O recurso que responde 503 enquanto o banco não tiver a tabela.</summary>
    public const string Recurso = "novidades-v1";

    public const string Novo = "novo";
    public const string Melhoria = "melhoria";
    public const string Correcao = "correcao";

    /// <summary>Os tipos de item, na ordem da tela.</summary>
    public static IReadOnlyList<string> Tipos { get; } = [Novo, Melhoria, Correcao];

    /// <summary>A versão ainda não tem release estável.</summary>
    public const string VaiSair = "vai-sair";

    /// <summary>A mais nova que saiu.</summary>
    public const string EmProducao = "em-producao";

    /// <summary>Saiu, e outra mais nova saiu depois.</summary>
    public const string JaSaiu = "ja-saiu";

    public static IReadOnlyList<string> Situacoes { get; } = [VaiSair, EmProducao, JaSaiu];

    public const int TamanhoMaximoDaVersao = 11;
    public const int TamanhoMaximoDoTitulo = 120;
    public const int TamanhoMaximoDaPrevisao = 60;
    public const int TamanhoMaximoDoItem = 300;
    public const int MaximoDeItens = 50;
}
