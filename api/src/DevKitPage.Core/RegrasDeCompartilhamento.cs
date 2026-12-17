using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>Identidade comum de Projetos e Design, inclusive para contas sem empresa.</summary>
public static class RegrasDeCompartilhamento
{
    /// <summary>
    /// O nível em que o envio grava. Sem empresa, sempre o <c>usuario</c>. Com empresa, o nível PEDIDO (<c>empresa</c>, <c>time</c>
    /// ou <c>usuario</c>); sem nível pedido (projeto sync, item 1), o <c>usuario</c> — o projeto e o design sincronizados são do
    /// usuário autenticado, com acesso só dele: um colega da mesma empresa não vê nem baixa, e o dono baixa em outra máquina.
    /// Antes do projeto sync, o envio sem nível ia para o nível empresa.
    /// </summary>
    public static string NivelEfetivo(EscopoDoDesign escopo, string? pedido)
    {
        if (escopo.EmpresaId is null) return NiveisDeConvencao.Usuario;
        var nivel = (pedido ?? "").Trim().ToLowerInvariant();
        return nivel.Length == 0 ? NiveisDeConvencao.Usuario : nivel;
    }

    public static string EspacoDe(EscopoDoDesign escopo)
        => escopo.EmpresaId is { } empresa ? $"empresa:{empresa}" : $"usuario:{escopo.UsuarioId}";
}
