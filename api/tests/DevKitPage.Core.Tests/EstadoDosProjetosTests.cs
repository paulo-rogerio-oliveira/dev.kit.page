using DevKitPage.Contracts.V1;

namespace DevKitPage.Core.Tests;

/// <summary>As regras do projeto em outra máquina (new-sync, item 8): o que o estado aceita, o que não sai da máquina e o limite da descrição.</summary>
public sealed class EstadoDosProjetosTests
{
    private const string Repo = "https://github.com/acme/portal";
    private static readonly string Sha = new('a', 40);

    private static EnvioDoEstadoV1 Envio(string resumo = "Rotas prontas; falta o teste.", string branch = "feature/dev/projeto-x-item-1")
        => new(0, [new(Repo, "main", Sha)], true, "abrindo-prs", [new(Repo, 7, "https://github.com/acme/portal/pull/7", EstadoDoProjetoContratoV1.PrCriada, "main", Sha)],
            [new(1, branch, [new(Repo, Sha, null)], 92, resumo, false)]);

    [Fact]
    public void O_estado_completo_e_o_vazio_valem()
    {
        Assert.Empty(RegrasDoEstadoDoProjeto.Validar(Envio()));
        Assert.Empty(RegrasDoEstadoDoProjeto.Validar(new EnvioDoEstadoV1(null)));
        Assert.Empty(RegrasDoEstadoDoProjeto.Validar(new EnvioDoEstadoV1(3, Fase: "")));
    }

    [Theory]
    [InlineData(@"Veja C:\Projetos\t_403\saida.txt")]
    [InlineData("Veja c:/Projetos/t_403")]
    [InlineData(@"Está em \\servidor\pasta\x")]
    [InlineData("file:///tmp/x")]
    [InlineData("Está em /home/dev/projeto")]
    [InlineData("Está em ~/projeto")]
    [InlineData("Está em /c/ProjetosGIT/t_403/dev.kit.page")]
    [InlineData("Pasta:/d/projetos")]
    [InlineData("cd '/C/Projetos' e rode")]
    [InlineData("Está em /cygdrive/c/Projetos")]
    [InlineData("Está em /mnt/c/Projetos")]
    [InlineData(@"Está em %LOCALAPPDATA%\devkit")]
    public void Caminho_de_disco_e_recusado_dizendo_o_campo_sem_repetir_o_texto(string resumo)
    {
        var erro = RegrasDoEstadoDoProjeto.Validar(Envio(resumo));
        Assert.StartsWith("item 1, resumo: tem caminho de disco", erro);
        Assert.DoesNotContain(resumo, erro);
    }

    [Theory]
    [InlineData("Nota 92/100 na rota /api/projetos/1/estado, ver https://github.com/acme/portal/pull/7")]
    [InlineData("Alterou src/var/Rotas.cs e docs/etc/leia.md")]
    [InlineData("Opção a: manter; opção b: trocar")]
    [InlineData("GET /api/v1/c/itens, /api/produtos/{id} e /v1/x/y; ver https://exemplo.com/c/canal")]
    [InlineData("Alterou src/c/Rotas.cs, ./c/leia.md e/ou s/n")]
    public void Texto_com_barra_que_nao_e_caminho_de_disco_passa(string resumo) => Assert.Empty(RegrasDoEstadoDoProjeto.Validar(Envio(resumo)));

    [Fact]
    public void Sessao_e_credencial_sao_recusadas_em_qualquer_texto()
    {
        const string Sessao = "2656ba0475b1482b8a02c50c8f41592b";
        Assert.Contains("resumo: tem id de sessão", RegrasDoEstadoDoProjeto.Validar(Envio($"Sessão {Sessao}")));
        Assert.Contains("branch: tem id de sessão", RegrasDoEstadoDoProjeto.Validar(Envio(branch: Guid.Parse(Sessao).ToString())));
        Assert.Contains("fase: tem id de sessão", RegrasDoEstadoDoProjeto.Validar(new EnvioDoEstadoV1(0, Fase: Sessao)));
        Assert.Contains("tem senha, token ou chave", RegrasDoEstadoDoProjeto.Validar(Envio("use o token ghp_abcdefghijklmnopqrstuvwxyz0123456789")));
        Assert.Contains("bases[0].repositorio", RegrasDoEstadoDoProjeto.Validar(new EnvioDoEstadoV1(0, [new("https://eu:senha@github.com/acme/portal", "main", Sha)])));
        Assert.Contains("apelido: tem caminho", RegrasDoEstadoDoProjeto.Validar(new PedidoDeExecucaoV1("m-1", @"C:\PC", 0)));
    }

    [Fact]
    public void Os_limites_dizem_o_campo_e_o_tamanho()
    {
        Assert.Equal("item 1, resumo: tem 1001 caracteres; o limite é 1000.", RegrasDoEstadoDoProjeto.Validar(Envio(new string('x', 1001))));
        Assert.Contains("item 1, nota", RegrasDoEstadoDoProjeto.Validar(new EnvioDoEstadoV1(0, Itens: [new(1, Nota: 101)])));
        Assert.Contains("bases[0].sha", RegrasDoEstadoDoProjeto.Validar(new EnvioDoEstadoV1(0, [new(Repo, "main", "abc")])));
        Assert.Contains("pullRequests[0].situacao", RegrasDoEstadoDoProjeto.Validar(new EnvioDoEstadoV1(0, PullRequests: [new(Repo, 1, "https://x.com/1", "outra")])));
        Assert.Contains("pullRequests[0].url", RegrasDoEstadoDoProjeto.Validar(new EnvioDoEstadoV1(0, PullRequests: [new(Repo, 1, "http://x.com/1", "criada")])));
        Assert.Contains("cada item aparece uma vez", RegrasDoEstadoDoProjeto.Validar(new EnvioDoEstadoV1(0, Itens: [new(1), new(1)])));
        Assert.Contains("apelido: tem 81", RegrasDoEstadoDoProjeto.Validar(new PedidoDeExecucaoV1("m-1", new string('a', 81), 0)));
        Assert.Contains("maquinaId", RegrasDoEstadoDoProjeto.Validar(new PedidoDeExecucaoV1("PC DA ANA", "Ana", 0)));
    }

    [Fact]
    public void O_campo_nulo_e_o_item_ausente_preservam_e_a_lista_vazia_remove()
    {
        var gravado = RegrasDoEstadoDoProjeto.Mesclar(null, Envio());
        var depois = RegrasDoEstadoDoProjeto.Mesclar(gravado, new EnvioDoEstadoV1(1, PullRequests: [], Itens: [new(2, "b2"), new(1, TrabalhoNaoEnviado: true)]));

        Assert.Equal((true, "abrindo-prs"), (depois.Priorizado, depois.Fase));
        Assert.Equal(Sha, Assert.Single(depois.Bases!).Sha);
        Assert.Empty(depois.PullRequests!);
        Assert.Equal([1, 2], depois.Itens!.Select(i => i.Numero));
        Assert.Equal((92, "Rotas prontas; falta o teste.", true), (depois.Itens![0].Nota, depois.Itens[0].Resumo, depois.Itens[0].TrabalhoNaoEnviado));
        Assert.Equal(Sha, Assert.Single(depois.Itens[0].Commits!).ShaEnviado);
    }

    /// <summary>O plano antigo e o novo como "número:título:work item"; o esperado, como "número=nota".</summary>
    [Theory]
    [InlineData("1:Rotas:0,2:Testes:0", "1:Rotas:0,2:Testes:0", "1=91,2=92")]
    [InlineData("1:Rotas:0", "1:Telas:0,2:rotas :0", "2=91")] // o item novo entrou antes
    [InlineData("1:Rotas:0,2:Testes:0", "1:Testes:0,2:Rotas:0", "1=92,2=91")] // trocaram de lugar
    [InlineData("1:Rotas:0,2:Testes:0", "1:Telas:0,2:Testes:0", "2=92")] // o número foi reaproveitado
    [InlineData("1:Rotas:0", "1:Rotas:50", "1=91")] // o work item foi criado depois
    [InlineData("1:Rotas:50", "3:Rotas da API:50", "3=91")] // renomeado e renumerado, com work item
    [InlineData("1:Rotas:50", "1:Telas:50,2:Rotas:50", "2=91")] // o plano repetiu o work item no número reaproveitado
    [InlineData("1:Rotas:50", "1:Rotas:60", "")] // outro work item é outro item
    [InlineData("1:Rotas:0,2:Testes:60", "1:Rotas:60", "1=92")] // o work item vale mais que o título
    [InlineData("1:Testes:0,2:Testes:0", "1:Testes:0,2:Testes:0,3:Telas:0", "1=91,2=92")] // título repetido, números iguais
    [InlineData("1:Testes:0,2:Testes:0", "1:Telas:0,2:Testes:0,3:Testes:0", "")] // título repetido, números mudaram
    public void O_andamento_acompanha_o_item_do_plano_e_nunca_passa_para_outro(string antes, string agora, string esperado)
    {
        static IdentidadeDoItem[] Plano(string texto) => texto.Split(',').Select(i => i.Split(':'))
            .Select(p => new IdentidadeDoItem(int.Parse(p[0]), p[1], int.Parse(p[2]))).ToArray();
        var plano = Plano(antes);
        var gravado = new EstadoGravado(new EnvioDoEstadoV1(null, Fase: "fase", Itens: plano.Select(i => new EstadoDoItemV1(i.Numero, Nota: 90 + i.Numero)).ToArray()), plano);

        var atual = RegrasDoEstadoDoProjeto.NoPlanoAtual(gravado, Plano(agora));

        Assert.Equal(esperado, string.Join(',', atual.Itens!.Select(i => $"{i.Numero}={i.Nota}")));
        Assert.Equal("fase", atual.Fase);
    }

    [Fact]
    public void O_tamanho_do_item_do_plano_diz_o_item_o_campo_e_o_limite()
    {
        static ItemDoProjetoV1 Item(string descricao = "", string fluxo = "1", string branch = "", string titulo = "Item 3")
            => new(3, titulo, descricao, fluxo, [], [], [], 1, 0, ProjetosV1.ItemPlanejado, Branch: branch);

        Assert.Empty(RegrasDosProjetos.ValidarItens([Item(new string('d', 20000))]));
        Assert.Equal("Item 3, descricao: tem 20001 caracteres; o limite é 20000.", RegrasDosProjetos.ValidarItens([Item(new string('d', 20001))]));
        Assert.Equal("Item 3, fluxo: tem 201 caracteres; o limite é 200.", RegrasDosProjetos.ValidarItens([Item(fluxo: new string('f', 201))]));
        Assert.Equal("Item 3, branch: tem 251 caracteres; o limite é 250.", RegrasDosProjetos.ValidarItens([Item(branch: new string('b', 251))]));
        Assert.Equal("Item 3, titulo: tem 201 caracteres; o limite é 200.", RegrasDosProjetos.ValidarItens([Item(titulo: new string('t', 201))]));
    }

    [Fact]
    public void O_produto_e_a_rule_sao_conferidos_e_o_campo_nulo_da_rule_preserva()
    {
        Assert.Empty(RegrasDosProdutos.Validar(new EnvioDoProdutoV1("UAU 2.0 — Fiscal"), novo: true));
        Assert.Contains("nome", RegrasDosProdutos.Validar(new EnvioDoProdutoV1(" "), novo: true));
        Assert.Contains("nome", RegrasDosProdutos.Validar(new EnvioDoProdutoV1("<b>"), novo: true));
        Assert.Contains("versao", RegrasDosProdutos.Validar(new EnvioDoProdutoV1("Portal"), novo: false));
        Assert.Contains("descricao: tem 501", RegrasDosProdutos.Validar(new EnvioDoProdutoV1("Portal", new string('d', 501)), novo: true));
        Assert.Contains("conteudo", RegrasDosProdutos.Validar(new EnvioDaRuleDoProdutoV1("Regra", null), nova: true));
        Assert.Contains("conteudo: tem senha", RegrasDosProdutos.Validar(new EnvioDaRuleDoProdutoV1("Regra", "token ghp_abcdefghijklmnopqrstuvwxyz0123456789"), nova: true));
        Assert.Empty(RegrasDosProdutos.Validar(new EnvioDaRuleDoProdutoV1(null, null, 1, Obrigatoria: true), nova: false));

        var rule = new RuleDoProduto();
        RegrasDosProdutos.Aplicar(rule, new EnvioDaRuleDoProdutoV1("Nomes das rotas", "Use\r\nminúsculas.", Stack: "CSharp"));
        var chave = rule.Chave;
        Assert.NotEmpty(chave);
        Assert.Equal("Use\nminúsculas.", rule.Conteudo);
        RegrasDosProdutos.Aplicar(rule, new EnvioDaRuleDoProdutoV1(null, null, 1, Chave: "outra", Obrigatoria: true));
        Assert.Equal((chave, "Nomes das rotas", "Use\nminúsculas.", true), (rule.Chave, rule.Descricao, rule.Conteudo, rule.Obrigatoria));
    }
}
