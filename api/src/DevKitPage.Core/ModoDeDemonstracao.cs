using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// O MODO DEMONSTRAÇÃO da API (seção <c>Demo</c>, projeto previa-completa, item 1): a API real do commit, num SQLite
/// temporário, com a semente de demonstração e só as integrações externas simuladas — a prévia local do dev.kit a sobe pelo
/// manifesto <c>.devkit/previa.json</c>. Nunca em Production nem fora do SQLite: a subida recusa (ver
/// <see cref="RegrasDoModoDeDemonstracao.MotivoDaRecusa"/>). Não confundir com <see cref="OpcoesDeDemonstracao"/>, o
/// formulário público de pedido de demonstração.
/// </summary>
public sealed class OpcoesDoModoDeDemonstracao
{
    public const string Secao = "Demo";

    /// <summary>A variável de ambiente que liga o modo (<c>Demo__Ativo=true</c>).</summary>
    public const string Variavel = "Demo__Ativo";

    /// <summary>Liga o modo demonstração. Desligado (o padrão), nada desta seção muda a API.</summary>
    public bool Ativo { get; set; }
}

/// <summary>As regras puras do modo demonstração: a recusa na subida e as contas fixas da semente.</summary>
public static class RegrasDoModoDeDemonstracao
{
    /// <summary>O ambiente em que o modo nunca sobe.</summary>
    public const string Producao = "Production";

    /// <summary>
    /// Por que a API NÃO sobe com o modo ligado; vazio quando pode subir (ou quando o modo está desligado). O ambiente
    /// <c>Production</c> recusa sempre — a semente traz senhas conhecidas —, e um banco que não é o SQLite também: a semente
    /// é de uma base descartável, nunca da base de alguém.
    /// </summary>
    public static string MotivoDaRecusa(bool ativo, string? ambiente, string? provider)
    {
        if (!ativo)
            return string.Empty;
        if (string.Equals(ambiente?.Trim(), Producao, StringComparison.OrdinalIgnoreCase))
            return "Modo demonstração (Demo:Ativo) recusado: ASPNETCORE_ENVIRONMENT é Production. A semente traz contas com senhas conhecidas e só sobe na máquina do dev.";
        if (!string.Equals(provider?.Trim(), OpcoesDoBanco.Sqlite, StringComparison.OrdinalIgnoreCase))
            return $"Modo demonstração (Demo:Ativo) recusado: o banco é '{provider}', e o modo só sobe no SQLite (Banco:Provider=Sqlite) de uma pasta temporária.";
        return string.Empty;
    }

    /// <summary>O nome da empresa de demonstração (a do gestor e do dev).</summary>
    public const string Empresa = "Empresa de demonstração";

    /// <summary>A marca da assinatura simulada do Pro (a empresa individual dele).</summary>
    public const string AssinaturaDoPro = "demo-assinatura-pro";

    /// <summary>O slug do projeto em ondas de exemplo do Pro.</summary>
    public const string ProjetoDoPro = "demo-portal";

    /// <summary>O repositório (fictício) do projeto e do design de exemplo do Pro.</summary>
    public const string RepositorioDoPro = "https://github.com/demo/portal";

    /// <summary>A tela do design de exemplo do Pro.</summary>
    public const string TelaDoPro = "painel-inicial";

    /// <summary>
    /// (projeto sync) Os preços da semente, em reais, para o checkout simulado e a aba Planos do admin: um por plano e
    /// periodicidade (<see cref="PlanosV1.Todos"/> × <see cref="PlanosV1.Periodicidades"/>).
    /// </summary>
    public static readonly IReadOnlyList<(string Plano, string Periodicidade, decimal Valor)> Precos =
    [
        (PlanosV1.Basico, PlanosV1.Mensal, 39m),
        (PlanosV1.Basico, PlanosV1.Anual, 390m),
        (PlanosV1.Pro, PlanosV1.Mensal, 79m),
        (PlanosV1.Pro, PlanosV1.Anual, 790m),
    ];

    /// <summary>
    /// As contas da semente, versionadas: o manifesto <c>.devkit/previa.json</c>, o docs e o aviso do login mostram estas
    /// mesmas. A rota inicial é o início do perfil no site (<c>web/src/navegacao.ts</c>): o painel de Uso para o admin e o
    /// gestor; o Board para o usuário (papel dev).
    /// </summary>
    public static readonly IReadOnlyList<ContaDeDemonstracaoV1> Contas =
    [
        new("admin", "demo-admin-2026", "Admin", Papeis.Admin, "/dashboard", "Administra o dev.kit: empresas, usuários, catálogo e relatos."),
        new("gestora.demo", "demo-gestor-2026", "Gestor", Papeis.Gestor, "/dashboard", $"Gestora da {Empresa}: uso, usuários e catálogo da empresa."),
        new("dev.demo", "demo-dev-2026", "Usuário da empresa", Papeis.Dev, "/board", $"Dev da {Empresa}."),
        new("pro.demo", "demo-pro-2026", "Usuário Pro", Papeis.Dev, "/board", "Assinante individual (checkout simulado), com projeto em ondas e design de exemplo."),
        new("gratis.demo", "demo-gratis-2026", "Usuário gratuito", Papeis.Dev, "/board", "Sem assinatura nem empresa: o que o plano gratuito vê."),
    ];
}
