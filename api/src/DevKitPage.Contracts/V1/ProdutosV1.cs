namespace DevKitPage.Contracts.V1;

/// <summary>
/// Os PRODUTOS do usuário (projeto login-sinc, item 1): o produto das Rules do dev.kit (o <c>Produto</c> da Rule) com as Rules
/// de produto dele, sincronizados entre as máquinas do MESMO usuário — ninguém mais os lê. Só no Pro
/// (<see cref="PlanosV1.RecursoProdutos"/>), em <c>/api/produtos</c>.
/// </summary>
public static class ProdutosV1
{
    /// <summary>Quantas Rules um produto leva.</summary>
    public const int MaximoDeRules = 200;
}

/// <summary>Uma Rule de produto: o arquivo dela, como o dev.kit o grava.</summary>
/// <param name="Conteudo">O JSON da Rule (o <c>TechPlanJson</c> do git.kit): volta na leitura exatamente como foi enviado.</param>
/// <param name="Chave">A chave da Rule, lida do conteúdo. Só na leitura: no envio é ignorada.</param>
/// <param name="Hash">O hash da Rule pela regra do catálogo, para comparar com a da máquina. Só na leitura: no envio é ignorado.</param>
public sealed record RuleDoProdutoV1(string Conteudo, string? Chave = null, string? Hash = null);

/// <summary>Um produto do usuário na leitura (<c>GET /api/produtos</c>).</summary>
/// <param name="Versao">A versão gravada: o próximo envio a repete.</param>
/// <param name="AtualizadoEm">A última gravação — o <c>?desde=</c> da sincronização compara com ela.</param>
/// <param name="Removido">
/// O produto foi removido em outra máquina: vem sem Rules, e só na leitura com <c>desde</c>, para a máquina que o tem apagá-lo.
/// </param>
public sealed record ProdutoV1(
    long Id, string Nome, IReadOnlyList<RuleDoProdutoV1> Rules, int Versao, DateTimeOffset AtualizadoEm, bool Removido = false);

/// <summary>O envio de um produto (<c>PUT /api/produtos</c>): o produto inteiro, que substitui o gravado.</summary>
/// <param name="Nome">A identidade do produto no usuário (sem diferenciar maiúsculas), na lista branca do Produto da Rule.</param>
/// <param name="Rules">Todas as Rules do produto; a que não vier sai. Obrigatória, salvo na remoção.</param>
/// <param name="Versao">A versão lida; nula cria. Outra versão é conflito (409, com o gravado em <c>atual</c>).</param>
/// <param name="Removido">Remove o produto e as Rules dele; as outras máquinas o recebem como removido.</param>
public sealed record EnvioDeProdutoV1(string? Nome, IReadOnlyList<RuleDoProdutoV1>? Rules, int? Versao = null, bool Removido = false);
