using DevKitPage.Contracts.V1;

namespace DevKitPage.Core.Tests;

/// <summary>
/// As regras puras do design compartilhado (US #669): a URL normalizada (a mesma do dev.kit), o nível de quem não tem
/// empresa, a visibilidade por escopo, quem apaga, o teto do usuário e a validação do envio.
/// </summary>
public sealed class RegrasDoDesignTests
{
    private static readonly EscopoDoDesign Dev = new(10, 1, EhGestor: false);
    private static readonly EscopoDoDesign Gestor = new(20, 1, EhGestor: true);
    private static readonly EscopoDoDesign Solo = new(30, null, EhGestor: false);

    [Theory]
    [InlineData("https://github.com/Acme/Portal.git", "github.com/acme/portal")]
    [InlineData("https://github.com/acme/portal/", "github.com/acme/portal")]
    [InlineData("  http://github.com/acme/portal  ", "github.com/acme/portal")]
    [InlineData("git@github.com:acme/portal.git", "github.com/acme/portal")]
    [InlineData("ssh://git@github.com/acme/portal", "github.com/acme/portal")]
    [InlineData("https://paulo@dev.azure.com/org/proj/_git/Repo", "dev.azure.com/org/proj/_git/repo")]
    [InlineData(@"D:\ProjetosGIT\t_645\git.kit", "d:/projetosgit/t_645/git.kit")]
    [InlineData("", "")]
    [InlineData(null, "")]
    public void A_url_do_repositorio_e_normalizada_em_https_ssh_git_e_maiusculas(string? url, string chave)
        => Assert.Equal(chave, DesignV1.ChaveDoRepositorio(url));

    /// <summary>
    /// (projeto visual · item 5) A identidade do cache é a pasta que o dev.kit criou para o projeto de design — a que as
    /// propostas fixadas nos planos guardam (os dois casos são as pastas reais do git.kit e do dev.kit.page).
    /// </summary>
    [Theory]
    [InlineData("github.com/paulo-rogerio-oliveira/git.kit", "github-com-paulo-rogerio-oliveira-git-kit-55a8ebea5417f232")]
    [InlineData("github.com/paulo-rogerio-oliveira/dev.kit.page", "github-com-paulo-rogerio-oliveira-dev-kit-page-1ac8edc17aa0853b")]
    public void A_identidade_do_cache_e_a_pasta_do_dev_kit(string chave, string identidade)
        => Assert.Equal(identidade, DesignV1.IdentidadeDoCache(chave));

    [Fact]
    public void A_identidade_sem_letra_vira_projeto_e_o_nome_para_em_48()
    {
        Assert.Matches("^projeto-[0-9a-f]{16}$", DesignV1.IdentidadeDoCache("///"));
        var longa = DesignV1.IdentidadeDoCache("github.com/" + new string('a', 80));
        Assert.Equal(48 + 1 + 16, longa.Length);
        Assert.StartsWith("github-com-aaa", longa);
    }

    [Fact]
    public void O_pedido_de_propostas_exige_referencias_na_forma_do_planejamento_e_tem_teto()
    {
        var valida = new ReferenciaDePropostaV1("github-com-acme-portal-0123456789abcdef", "checkout", 2, new string('a', 64));
        Assert.Equal(string.Empty, RegrasDoDesign.ValidarReferencias(new PedidoDePropostasV1([valida])));
        Assert.Contains("Envie as referências", RegrasDoDesign.ValidarReferencias(null));
        Assert.Contains("Envie as referências", RegrasDoDesign.ValidarReferencias(new PedidoDePropostasV1([])));
        Assert.Contains("Envie as referências", RegrasDoDesign.ValidarReferencias(new PedidoDePropostasV1(null)));
        Assert.Contains($"até {DesignV1.MaximoDeReferencias}",
            RegrasDoDesign.ValidarReferencias(new PedidoDePropostasV1(Enumerable.Repeat(valida, DesignV1.MaximoDeReferencias + 1).ToArray())));
        foreach (var torta in new[]
                 {
                     valida with { Projeto = "Maiusculas" }, valida with { Projeto = "" }, valida with { Tela = "../fora" },
                     valida with { Versao = 0 }, valida with { Hash = "curto" }, valida with { Hash = new string('a', 64) + "\n" },
                 })
            Assert.Equal("Referência de proposta inválida: informe projeto, tela, versão positiva e hash SHA-256.",
                RegrasDoDesign.ValidarReferencias(new PedidoDePropostasV1([valida, torta])));
    }

    [Fact]
    public void Sem_empresa_o_nivel_e_sempre_usuario_e_com_empresa_o_padrao_tambem_e_usuario()
    {
        Assert.Equal("usuario", RegrasDoDesign.NivelEfetivo(Solo, "empresa"));
        Assert.Equal("usuario", RegrasDoDesign.NivelEfetivo(Dev, null));
        Assert.Equal("usuario", RegrasDoDesign.NivelEfetivo(Dev, "  "));
        Assert.Equal("empresa", RegrasDoDesign.NivelEfetivo(Dev, "empresa"));
        Assert.Equal("time", RegrasDoDesign.NivelEfetivo(Dev, " Time "));
        Assert.Equal("usuario:30", RegrasDoDesign.EspacoDe(Solo));
        Assert.Equal("empresa:1", RegrasDoDesign.EspacoDe(Dev));
    }

    [Fact]
    public void O_escopo_das_claims_existe_sem_empresa_e_o_gestor_so_com_ela()
    {
        Assert.Equal(new EscopoDoDesign(5, null, false), EscopoDoDesign.DasClaims(Papeis.Dev, null, "5"));
        Assert.Equal(new EscopoDoDesign(5, 2, true), EscopoDoDesign.DasClaims(Papeis.Gestor, "2", "5"));
        Assert.Equal(new EscopoDoDesign(5, null, false), EscopoDoDesign.DasClaims(Papeis.Gestor, null, "5"));
        Assert.Null(EscopoDoDesign.DasClaims(Papeis.Dev, "2", null));
    }

    [Fact]
    public void A_visibilidade_e_a_do_contexto()
    {
        // O nível usuário: só o dono.
        Assert.True(RegrasDoDesign.Visivel(Dev, "usuario", 1, "", 10, null));
        Assert.False(RegrasDoDesign.Visivel(Gestor, "usuario", 1, "", 10, null));
        // A empresa: todos dela, ninguém de fora.
        Assert.True(RegrasDoDesign.Visivel(Gestor, "empresa", 1, "", 0, null));
        Assert.False(RegrasDoDesign.Visivel(new EscopoDoDesign(40, 2, false), "empresa", 1, "", 0, null));
        Assert.False(RegrasDoDesign.Visivel(Solo, "empresa", 1, "", 0, null));
        // O time: o declarado, ou qualquer um sem declarar (o site).
        Assert.True(RegrasDoDesign.Visivel(Dev, "time", 1, "vendas", 0, "Vendas"));
        Assert.False(RegrasDoDesign.Visivel(Dev, "time", 1, "vendas", 0, "suporte"));
        Assert.True(RegrasDoDesign.Visivel(Dev, "time", 1, "vendas", 0, null));
    }

    [Fact]
    public void Apaga_o_autor_ou_o_gestor_da_empresa_do_projeto()
    {
        Assert.True(RegrasDoDesign.PodeApagar(Dev, autor: 10, empresaDoProjeto: 1));
        Assert.False(RegrasDoDesign.PodeApagar(Dev, autor: 11, empresaDoProjeto: 1));
        Assert.True(RegrasDoDesign.PodeApagar(Gestor, autor: 11, empresaDoProjeto: 1));
        Assert.False(RegrasDoDesign.PodeApagar(Gestor, autor: 11, empresaDoProjeto: 2));
        Assert.True(RegrasDoDesign.PodeApagar(Solo, autor: 30, empresaDoProjeto: null));
    }

    [Fact]
    public void O_papel_no_projeto_e_o_dono_ou_o_concedido_na_mesma_empresa_e_so_o_dono_e_o_editor_enviam()
    {
        Assert.Equal("dono", RegrasDoDesign.PapelNoProjeto(Dev, dono: 10, empresaDoProjeto: 1, concedido: null));
        Assert.Equal("dono", RegrasDoDesign.PapelNoProjeto(Solo, dono: 30, empresaDoProjeto: null, concedido: null));
        Assert.Equal("editor", RegrasDoDesign.PapelNoProjeto(Dev, dono: 11, empresaDoProjeto: 1, concedido: "editor"));
        Assert.Equal("leitor", RegrasDoDesign.PapelNoProjeto(Dev, dono: 11, empresaDoProjeto: 1, concedido: "leitor"));
        // Sem acesso, nem o gestor vê; o acesso de outra empresa (ou de quem saiu dela) não vale; o projeto sem dono é de ninguém.
        Assert.Equal("", RegrasDoDesign.PapelNoProjeto(Gestor, dono: 11, empresaDoProjeto: 1, concedido: null));
        Assert.Equal("", RegrasDoDesign.PapelNoProjeto(Dev, dono: 11, empresaDoProjeto: 2, concedido: "editor"));
        Assert.Equal("", RegrasDoDesign.PapelNoProjeto(Solo, dono: 0, empresaDoProjeto: null, concedido: "editor"));
        Assert.Equal("", RegrasDoDesign.PapelNoProjeto(Dev, dono: 11, empresaDoProjeto: 1, concedido: "admin"));

        Assert.True(RegrasDoDesign.PodeEnviar("dono"));
        Assert.True(RegrasDoDesign.PodeEnviar("editor"));
        Assert.False(RegrasDoDesign.PodeEnviar("leitor"));
        Assert.False(RegrasDoDesign.PodeEnviar(""));
        Assert.Equal(("editor", "leitor", ""), (RegrasDoDesign.PapelDeAcesso(" Editor "), RegrasDoDesign.PapelDeAcesso("leitor"), RegrasDoDesign.PapelDeAcesso("dono")));
    }

    [Fact]
    public void A_recusa_do_envio_diz_o_usuario_o_projeto_o_papel_e_como_pedir_o_acesso()
    {
        var leitor = RegrasDoDesign.MotivoDaRecusaDoEnvio("bia", "https://github.com/acme/portal", "leitor", "Ana Souza");
        Assert.Contains("O usuário bia não pode enviar versões ao projeto de design https://github.com/acme/portal", leitor);
        Assert.Contains("exige o papel editor", leitor);
        Assert.Contains("tem o papel leitor", leitor);
        Assert.Contains("Peça ao dono (Ana Souza)", leitor);
        Assert.Contains("devcli design --conceder bia --papel editor --aplicar", leitor);
        Assert.Contains("não tem acesso ao projeto", RegrasDoDesign.MotivoDaRecusaDoEnvio("caio", "x", "", ""));
    }

    [Fact]
    public void O_teto_e_de_cada_usuario_e_a_recusa_pede_para_apagar_versoes_dele()
    {
        var padrao = new OpcoesDoDesign().TetoPorUsuario;
        Assert.Equal((500, 2048L), (padrao.Versoes, padrao.MegaBytes));

        var teto = new TetoDoDesign { Versoes = 2, MegaBytes = 1 };
        Assert.Empty(RegrasDoDesign.ConferirTeto(teto, 1, 0, 100));
        Assert.Empty(RegrasDoDesign.ConferirTeto(teto, 0, 1024 * 1024 - 1, 1));
        Assert.Equal("O teto de cada usuário é de 2 versões de design, e você já enviou 3: apague versões suas para enviar outra.",
            RegrasDoDesign.ConferirTeto(teto, 3, 0, 100));
        Assert.Equal("O teto de cada usuário é de 1 MB de imagens de design, e esta versão passa dele: apague versões suas para enviar outra.",
            RegrasDoDesign.ConferirTeto(teto, 0, 1024 * 1024, 1));
    }

    [Fact]
    public void A_validacao_confere_o_png_a_tela_o_tipo_a_base_e_os_tamanhos()
    {
        var png = Png(600, 400);
        var ok = new EnvioDeVersaoDeDesign("https://github.com/acme/portal", null, null, "checkout", "Checkout", "", 2, "proposta", 1,
            "light", "proposta", "a.html", "semana5", "abc", "", "agente", "claude", null);

        Assert.Empty(RegrasDoDesign.Validar(ok, png));
        Assert.Equal((600, 400), RegrasDoDesign.DimensoesDoPng(png));
        Assert.Contains("PNG", RegrasDoDesign.Validar(ok, [1, 2, 3, 4]));
        Assert.Contains("identificador", RegrasDoDesign.Validar(ok with { Tela = "../x" }, png));
        Assert.Contains("tipo", RegrasDoDesign.Validar(ok with { Tipo = "rascunho" }, png));
        Assert.Contains("base", RegrasDoDesign.Validar(ok with { Base = 2 }, png));
        Assert.Contains("nível", RegrasDoDesign.Validar(ok with { Nivel = "projeto" }, png));
        Assert.Contains("repositório", RegrasDoDesign.Validar(ok with { Repositorio = " " }, png));
        Assert.Contains("tamanho", RegrasDoDesign.Validar(ok with { Descricao = new string('a', DesignV1.TamanhoMaximoDaDescricao + 1) }, png));
        Assert.Equal("/api/design/7/checkout/v2", DesignV1.Link(7, "checkout", 2));
        Assert.Equal("/design/7/checkout/v2", DesignV1.Pagina(7, "checkout", 2));
    }

    private static byte[] Png(int largura, int altura)
    {
        var png = new List<byte> { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, (byte)'I', (byte)'H', (byte)'D', (byte)'R' };
        png.AddRange(BitConverter.GetBytes(largura).Reverse());
        png.AddRange(BitConverter.GetBytes(altura).Reverse());
        png.AddRange([8, 6, 0, 0, 0, 0, 0, 0, 0]);
        return png.ToArray();
    }
}
