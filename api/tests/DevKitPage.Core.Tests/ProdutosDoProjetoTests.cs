using DevKitPage.Contracts.V1;

namespace DevKitPage.Core.Tests;

/// <summary>
/// (new-direction, item 10) Os PRODUTOS do projeto: o catálogo da máquina, o Novo projeto pelo site e o envio do projeto
/// passam o nome pela lista branca do Produto da Rule (Rule 27), com teto de quantidade; nulo preserva e vazio remove.
/// </summary>
public sealed class ProdutosDoProjetoTests
{
    private const string Fiscal = "UAU 2.0 — Fiscal e NFS-e Nacional (Reforma Tributária)";
    private static readonly string Longo = new('a', RegrasDosCatalogos.TamanhoMaximoDoProduto + 1);
    private static readonly string[] Muitos = Enumerable.Range(1, 21).Select(i => $"Produto {i}").ToArray();

    private static CatalogoRemotoV1 Catalogo(params ProdutoNoCatalogoV1[] produtos)
        => new(RemotoV1.Contrato, "3f2b9c0e5d7a", new DateTimeOffset(2026, 12, 20, 22, 0, 0, TimeSpan.Zero), null,
            [], [new RepositorioNoCatalogoV1("github.com/empresa/git.kit")], [], [], [], Produtos: produtos);

    private static EnvioDeProjetoV1 Envio(IReadOnlyList<string>? produtos)
        => new("produtos", "Produtos", "usuario", "", ["github.com/empresa/git.kit"], "feature/produtos", false, "", [], true, 1,
            "main", "rascunho", null, [], Produtos: produtos);

    [Fact]
    public void A_criacao_remota_aceita_produtos_validos_e_sem_produtos()
    {
        Assert.Empty(RegrasDaCriacaoRemota.Validar(new NovoProjetoRemotoV1("Novo", ["github.com/org/app"], Produtos: [Fiscal, "dev.kit"])));
        Assert.Empty(RegrasDaCriacaoRemota.Validar(new NovoProjetoRemotoV1("Novo", ["github.com/org/app"])));
        Assert.Empty(RegrasDaCriacaoRemota.Validar(new NovoProjetoRemotoV1("Novo", ["github.com/org/app"], Produtos: [])));
        Assert.Empty(RegrasDaCriacaoRemota.Validar(ConversaV1.ComandoProjeto,
            """{"nome":"Novo","repositorios":["github.com/org/app"],"produtos":["dev.kit","UAU 2.0 — Financeiro e Contas a Pagar"]}"""));
    }

    [Fact]
    public void A_criacao_remota_recusa_produto_fora_da_lista_branca_longo_vazio_ou_demais()
    {
        foreach (var produtos in new[] { new[] { "<script>" }, [Longo], [" "], ["dev.kit", "a;b"], Muitos })
        {
            var erro = RegrasDaCriacaoRemota.Validar(new NovoProjetoRemotoV1("Novo", ["github.com/org/app"], Produtos: produtos));
            Assert.NotEmpty(erro);
        }
        Assert.Contains(RegrasDosCatalogos.ProdutoInvalido,
            RegrasDaCriacaoRemota.Validar(new NovoProjetoRemotoV1("Novo", ["github.com/org/app"], Produtos: ["<script>"])), StringComparison.Ordinal);
        Assert.Contains("até 20 produtos", RegrasDaCriacaoRemota.Validar(new NovoProjetoRemotoV1("Novo", ["github.com/org/app"], Produtos: Muitos)),
            StringComparison.Ordinal);
        Assert.Contains("produtos[0]", RegrasDaCriacaoRemota.Validar(ConversaV1.ComandoProjeto,
            """{"nome":"Novo","repositorios":["github.com/org/app"],"produtos":["<script>alert(1)</script>"]}"""), StringComparison.Ordinal);
    }

    [Fact]
    public void O_catalogo_aceita_produto_valido_e_recusa_o_invalido_e_a_contagem_negativa()
    {
        Assert.Empty(RegrasDoCatalogo.Validar(Catalogo(new ProdutoNoCatalogoV1(Fiscal, 3), new ProdutoNoCatalogoV1("dev.kit", 4))));
        Assert.Empty(RegrasDoCatalogo.Validar(Catalogo() with { Produtos = null }));

        Assert.Contains("produtos[0]", RegrasDoCatalogo.Validar(Catalogo(new ProdutoNoCatalogoV1("<script>", 1))), StringComparison.Ordinal);
        Assert.Contains("produtos[1]", RegrasDoCatalogo.Validar(Catalogo(new ProdutoNoCatalogoV1("dev.kit", 1), new ProdutoNoCatalogoV1(Longo, 1))),
            StringComparison.Ordinal);
        Assert.Contains("produtos[0]", RegrasDoCatalogo.Validar(Catalogo(new ProdutoNoCatalogoV1("", 0))), StringComparison.Ordinal);
        Assert.Contains("não é negativa", RegrasDoCatalogo.Validar(Catalogo(new ProdutoNoCatalogoV1("dev.kit", -1))), StringComparison.Ordinal);
        var cheio = Enumerable.Range(1, RemotoV1.MaximoNoCatalogo + 1).Select(i => new ProdutoNoCatalogoV1($"Produto {i}", 1)).ToArray();
        Assert.Contains("produtos:", RegrasDoCatalogo.Validar(Catalogo(cheio)), StringComparison.Ordinal);
    }

    [Fact]
    public void O_envio_do_projeto_valida_os_produtos_e_nulo_ou_vazio_valem()
    {
        Assert.Empty(RegrasDosProjetos.Validar(Envio(null)));
        Assert.Empty(RegrasDosProjetos.Validar(Envio([])));
        Assert.Empty(RegrasDosProjetos.Validar(Envio([Fiscal, "dev.kit"])));
        Assert.Contains(RegrasDosCatalogos.ProdutoInvalido, RegrasDosProjetos.Validar(Envio(["<script>"])), StringComparison.Ordinal);
        Assert.Contains("produtos[0]", RegrasDosProjetos.Validar(Envio([Longo])), StringComparison.Ordinal);
        Assert.Contains("até 20 produtos", RegrasDosProjetos.Validar(Envio(Muitos)), StringComparison.Ordinal);
    }

    [Fact]
    public void A_preservacao_mantem_o_gravado_com_nulo_e_remove_com_lista_vazia()
    {
        var anterior = new ProjetoV1(1, "produtos", "Produtos", "usuario", "", [], "feature/produtos", false, "", [], true, 1, "main",
            "rascunho", 1, "ana", DateTimeOffset.UnixEpoch, [], true, Produtos: ["dev.kit"]);
        Assert.Equal(["dev.kit"], EscolhasDosProjetos.Preservar(Envio(null), anterior).Produtos);
        Assert.Empty(EscolhasDosProjetos.Preservar(Envio([]), anterior).Produtos!);
        Assert.Equal([Fiscal], EscolhasDosProjetos.Preservar(Envio([Fiscal]), anterior).Produtos);
        Assert.Null(EscolhasDosProjetos.Preservar(Envio(null), null).Produtos);
    }
}
