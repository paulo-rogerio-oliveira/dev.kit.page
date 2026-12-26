using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Core.Tests;

/// <summary>As regras puras do CI dos repositórios (funcionamento-workflow, item 3): a forma, o que é sensível e qual CI vale.</summary>
public sealed class RegrasDoCiTests
{
    private static readonly DateTimeOffset Agora = new(2026, 12, 25, 12, 0, 0, TimeSpan.Zero);

    private static EnvioDaLeituraDoCiV1 Leitura(string origem = CiDosRepositoriosV1.Automatico, params string[] workflows)
        => new("https://github.com/Acme/App.git", origem, workflows.Length == 0 && origem == CiDosRepositoriosV1.Automatico ? ["ci-completo"] : workflows, Agora);

    private static EnvioDoAjusteDoCiV1 Ajuste(string modo = CiDosRepositoriosV1.ModoWorkflows, params string[] workflows)
        => new("https://github.com/acme/app", modo, workflows);

    [Theory]
    [InlineData("https://github.com/Acme/App.git", true)]
    [InlineData("git@github.com:acme/app.git", true)]
    [InlineData("ssh://git@github.com/acme/app", true)]
    [InlineData("https://dev.azure.com/org/Meu%20Projeto/_git/app", true)]
    [InlineData("", false)]
    [InlineData("   ", false)]
    [InlineData(@"C:\ProjetosGIT\app", false)]
    [InlineData("C:/ProjetosGIT/app", false)]
    [InlineData(@"\\servidor.local\fontes\app", false)]
    [InlineData("/home/ana/app", false)]
    [InlineData("projetos/app", false)]
    [InlineData("github.com", false)]
    [InlineData("https://ana:senha@github.com/acme/app", false)]
    [InlineData("https://ghp_abcdefghijklmnopqrstuvwxyz0123456789@github.com/acme/app", false)]
    [InlineData("https://github.com/acme/app\nname: ci", false)]
    public void O_repositorio_e_uma_url_remota_sem_pasta_nem_credencial(string repositorio, bool vale)
    {
        Assert.Equal(vale, RegrasDoCi.Validar(Leitura() with { Repositorio = repositorio }).Length == 0);
        Assert.Equal(vale, RegrasDoCi.Validar(Ajuste(workflows: "ci") with { Repositorio = repositorio }).Length == 0);
    }

    [Fact]
    public void A_leitura_tem_origem_hora_e_nomes_curtos_numa_linha()
    {
        Assert.Empty(RegrasDoCi.Validar(Leitura()));
        Assert.Empty(RegrasDoCi.Validar(Leitura(CiDosRepositoriosV1.SemCi)));
        Assert.Empty(RegrasDoCi.Validar(Leitura(CiDosRepositoriosV1.Arquivo)));
        Assert.Empty(RegrasDoCi.Validar(Leitura() with
        {
            RegressaoCompleta = "Regressão completa",
            Mudancas = [new(CiDosRepositoriosV1.MudancaRenomeado, "ci-completo", "ci"), new(CiDosRepositoriosV1.MudancaNovo, "lint"), new(CiDosRepositoriosV1.MudancaRemovido, "velho")],
        }));

        Assert.Contains("Envie", RegrasDoCi.Validar((EnvioDaLeituraDoCiV1?)null));
        // O ajuste não é uma leitura, e a leitura que falhou não apaga a última boa.
        Assert.Contains("origem", RegrasDoCi.Validar(Leitura(CiDosRepositoriosV1.Ajuste, "ci")));
        Assert.Contains("origem", RegrasDoCi.Validar(Leitura(CiDosRepositoriosV1.SemLeitura)));
        Assert.Contains("origem", RegrasDoCi.Validar(Leitura() with { Origem = null! }));
        Assert.Contains("lidaEm", RegrasDoCi.Validar(Leitura() with { LidaEm = default }));
        Assert.Contains("ao menos um workflow", RegrasDoCi.Validar(Leitura() with { Workflows = null }));
        Assert.Contains("não leva workflows", RegrasDoCi.Validar(Leitura(CiDosRepositoriosV1.SemCi, "ci")));
    }

    [Theory]
    [InlineData("")]
    [InlineData("  ")]
    [InlineData("name: ci\non: push")]
    [InlineData("ci\u2028jobs")]
    [InlineData(@"C:\ProjetosGIT\app\.github\workflows\ci.yml")]
    [InlineData("/home/ana/app/ci.yml")]
    public void Conteudo_de_workflow_e_caminho_de_disco_nao_sao_nome(string nome)
    {
        Assert.Contains("workflows[0]", RegrasDoCi.Validar(Leitura(workflows: nome)));
        Assert.Contains("workflows[0]", RegrasDoCi.Validar(Ajuste(workflows: nome)));
        Assert.Contains("regressaoCompleta", RegrasDoCi.Validar(Leitura() with { RegressaoCompleta = nome }));
        Assert.Contains("mudancas[0]", RegrasDoCi.Validar(Leitura() with { Mudancas = [new(CiDosRepositoriosV1.MudancaNovo, nome)] }));
        Assert.Contains("mudancas[0]", RegrasDoCi.Validar(Leitura() with { Mudancas = [new(CiDosRepositoriosV1.MudancaRenomeado, "ci", nome)] }));
    }

    [Fact]
    public void Os_tetos_valem_no_limite_e_recusam_acima_dele()
    {
        var limite = new string('a', CiDosRepositoriosV1.TamanhoMaximoDoNome);
        Assert.Empty(RegrasDoCi.Validar(Leitura(workflows: limite)));
        Assert.NotEmpty(RegrasDoCi.Validar(Leitura(workflows: limite + "a")));

        string[] Nomes(int n) => Enumerable.Range(1, n).Select(i => $"ci-{i}").ToArray();
        Assert.Empty(RegrasDoCi.Validar(Leitura(workflows: Nomes(CiDosRepositoriosV1.MaximoDeWorkflows))));
        Assert.NotEmpty(RegrasDoCi.Validar(Leitura(workflows: Nomes(CiDosRepositoriosV1.MaximoDeWorkflows + 1))));

        MudancaDoCiV1[] Mudancas(int n) => Nomes(n).Select(m => new MudancaDoCiV1(CiDosRepositoriosV1.MudancaNovo, m)).ToArray();
        Assert.Empty(RegrasDoCi.Validar(Leitura() with { Mudancas = Mudancas(CiDosRepositoriosV1.MaximoDeMudancas) }));
        Assert.NotEmpty(RegrasDoCi.Validar(Leitura() with { Mudancas = Mudancas(CiDosRepositoriosV1.MaximoDeMudancas + 1) }));
    }

    [Fact]
    public void A_mudanca_so_tem_o_nome_anterior_no_renomeado()
    {
        Assert.Contains("renomeado", RegrasDoCi.Validar(Leitura() with { Mudancas = [new(CiDosRepositoriosV1.MudancaRenomeado, "ci")] }));
        Assert.Contains("renomeado", RegrasDoCi.Validar(Leitura() with { Mudancas = [new(CiDosRepositoriosV1.MudancaNovo, "ci", "antes")] }));
        Assert.Contains("o tipo é um de", RegrasDoCi.Validar(Leitura() with { Mudancas = [new("trocado", "ci")] }));
        Assert.Contains("o tipo é um de", RegrasDoCi.Validar(Leitura() with { Mudancas = [null!] }));
    }

    [Fact]
    public void O_ajuste_escolhe_workflows_ou_diz_sem_ci_ou_volta_ao_automatico()
    {
        Assert.Empty(RegrasDoCi.Validar(Ajuste(workflows: "ci") with { RegressaoCompleta = "tudo", VersaoEsperada = 3 }));
        Assert.Empty(RegrasDoCi.Validar(Ajuste(CiDosRepositoriosV1.ModoSemCi)));
        Assert.Empty(RegrasDoCi.Validar(Ajuste(CiDosRepositoriosV1.ModoAutomatico)));

        Assert.Contains("Envie", RegrasDoCi.Validar((EnvioDoAjusteDoCiV1?)null));
        Assert.Contains("ao menos um workflow", RegrasDoCi.Validar(Ajuste()));
        Assert.Contains("não leva workflows", RegrasDoCi.Validar(Ajuste(CiDosRepositoriosV1.ModoSemCi, "ci")));
        Assert.Contains("não leva workflows", RegrasDoCi.Validar(Ajuste(CiDosRepositoriosV1.ModoAutomatico) with { RegressaoCompleta = "tudo" }));
        Assert.Contains("modo", RegrasDoCi.Validar(Ajuste("arquivo", "ci")));
        Assert.Contains("negativa", RegrasDoCi.Validar(Ajuste(workflows: "ci") with { VersaoEsperada = -1 }));
    }

    [Fact]
    public void O_dado_sensivel_e_apontado_pelo_campo()
    {
        const string Token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";
        Assert.Empty(RegrasDoCi.CamposSensiveis(Leitura(workflows: "ci-completo")));
        Assert.Equal([new CampoSensivelV1("workflows[1]", RemotoV1.SensivelSegredo)], RegrasDoCi.CamposSensiveis(Leitura(workflows: ["ci", Token])));
        Assert.Equal([new CampoSensivelV1("regressaoCompleta", RemotoV1.SensivelSegredo)], RegrasDoCi.CamposSensiveis(Ajuste(workflows: "ci") with { RegressaoCompleta = Token }));
        Assert.Equal([new CampoSensivelV1("mudancas[0].anterior", RemotoV1.SensivelEmail)],
            RegrasDoCi.CamposSensiveis(Leitura() with { Mudancas = [new(CiDosRepositoriosV1.MudancaRenomeado, "ci", "ana@acme.com")] }));
    }

    private static LeituraDoCiV1 Lida(string origem, params string[] workflows) => new(origem, workflows, null, Agora, [], "Ana", Agora);
    private static AjusteDoCiV1 Ajustado(string modo, params string[] workflows) => new(modo, workflows, null, 2, "Bia", Agora);

    [Fact]
    public void Vale_o_arquivo_depois_o_ajuste_depois_o_automatico_e_sem_leitura_nao_e_sem_ci()
    {
        var ajuste = Ajustado(CiDosRepositoriosV1.ModoWorkflows, "do-time");
        (string, string) Vale(LeituraDoCiV1? l, AjusteDoCiV1? a)
        {
            var ci = RegrasDoCi.Compor("github.com/acme/app", l, a);
            Assert.Equal((l, a), (ci.Leitura, ci.Ajuste)); // as duas fontes voltam sempre, também a que não vale
            return (ci.Origem, string.Join(",", ci.Workflows));
        }

        Assert.Equal((CiDosRepositoriosV1.Arquivo, "do-arquivo"), Vale(Lida(CiDosRepositoriosV1.Arquivo, "do-arquivo"), ajuste));
        Assert.Equal((CiDosRepositoriosV1.Ajuste, "do-time"), Vale(Lida(CiDosRepositoriosV1.Automatico, "achado"), ajuste));
        Assert.Equal((CiDosRepositoriosV1.Ajuste, "do-time"), Vale(Lida(CiDosRepositoriosV1.SemCi), ajuste));
        Assert.Equal((CiDosRepositoriosV1.Ajuste, "do-time"), Vale(null, ajuste));
        Assert.Equal((CiDosRepositoriosV1.Ajuste, ""), Vale(Lida(CiDosRepositoriosV1.Automatico, "achado"), Ajustado(CiDosRepositoriosV1.ModoSemCi)));
        Assert.Equal((CiDosRepositoriosV1.Automatico, "achado"), Vale(Lida(CiDosRepositoriosV1.Automatico, "achado"), Ajustado(CiDosRepositoriosV1.ModoAutomatico)));
        Assert.Equal((CiDosRepositoriosV1.Automatico, "achado"), Vale(Lida(CiDosRepositoriosV1.Automatico, "achado"), null));
        Assert.Equal((CiDosRepositoriosV1.SemCi, ""), Vale(Lida(CiDosRepositoriosV1.SemCi), null));
        Assert.Equal((CiDosRepositoriosV1.SemLeitura, ""), Vale(null, null));
        Assert.Equal((CiDosRepositoriosV1.SemLeitura, ""), Vale(null, Ajustado(CiDosRepositoriosV1.ModoAutomatico)));
    }

    private static EnvioDeProjetoV1 Projeto(IReadOnlyList<CiNoProjetoV1>? cis, params string[] repositorios)
        => new("ci", "CI", "empresa", "", repositorios.Length > 0 ? repositorios : ["https://github.com/acme/app"], "feature/ci", false, "Definição", [], true, 1,
            "main", "rascunho", null, [new(1, "Item", "", "", [], [], [], 1, 0, "planejado")], CiDosRepositorios: cis);

    private static CiNoProjetoV1 NoProjeto(string repositorio = "git@github.com:Acme/App.git")
        => new(repositorio, CiDosRepositoriosV1.Automatico, ["ci-completo"], Agora);

    [Fact]
    public void O_ci_do_projeto_e_opcional_e_so_dos_repositorios_dele()
    {
        Assert.Empty(RegrasDosProjetos.Validar(Projeto(null)));
        Assert.Empty(RegrasDosProjetos.Validar(Projeto([])));
        // As cinco origens valem, e a URL do CI casa com a do projeto em qualquer forma.
        Assert.Empty(RegrasDosProjetos.Validar(Projeto([NoProjeto()])));
        Assert.Empty(RegrasDosProjetos.Validar(Projeto([NoProjeto() with { Origem = CiDosRepositoriosV1.Arquivo }])));
        Assert.Empty(RegrasDosProjetos.Validar(Projeto([NoProjeto() with { Origem = CiDosRepositoriosV1.Ajuste, LidaEm = null }])));
        Assert.Empty(RegrasDosProjetos.Validar(Projeto([NoProjeto() with { Origem = CiDosRepositoriosV1.SemCi, Workflows = null }])));
        Assert.Empty(RegrasDosProjetos.Validar(Projeto([NoProjeto() with { Origem = CiDosRepositoriosV1.SemLeitura, Workflows = null, LidaEm = null }])));

        Assert.Contains("não é do projeto", RegrasDosProjetos.Validar(Projeto([NoProjeto("https://github.com/acme/outro")])));
        Assert.Contains("se repete", RegrasDosProjetos.Validar(Projeto([NoProjeto(), NoProjeto("https://github.com/acme/app")])));
        Assert.Contains("origem", RegrasDosProjetos.Validar(Projeto([NoProjeto() with { Origem = "manual" }])));
        Assert.Contains("lidaEm", RegrasDosProjetos.Validar(Projeto([NoProjeto() with { LidaEm = null }])));
        Assert.Contains("não leva workflows", RegrasDosProjetos.Validar(Projeto([NoProjeto() with { Origem = CiDosRepositoriosV1.SemLeitura }])));
        Assert.Contains("não pode ser gravado", RegrasDosProjetos.Validar(Projeto([NoProjeto() with { Workflows = ["ghp_abcdefghijklmnopqrstuvwxyz0123456789"] }])));
        Assert.Contains("ciDosRepositorios[0]", RegrasDosProjetos.Validar(Projeto([null!])));
        Assert.Contains("até 20", RegrasDosProjetos.Validar(Projeto(Enumerable.Repeat(NoProjeto(), ProjetosV1.MaximoDeRepositorios + 1).ToArray())));
    }

    [Fact]
    public void Sem_o_campo_o_gravado_fica_e_o_do_repositorio_retirado_sai()
    {
        CiNoProjetoV1[] gravados = [NoProjeto("https://github.com/acme/app"), NoProjeto("https://github.com/acme/api")];
        var anterior = new ProjetoV1(1, "ci", "CI", "empresa", "", ["https://github.com/acme/app", "https://github.com/acme/api"], "feature/ci", false,
            "Definição", [], true, 1, "main", "rascunho", 1, "Ana", Agora, [], true, CiDosRepositorios: gravados);

        Assert.Equal(gravados, RegrasDoCi.Preservar(Projeto(null, "https://github.com/acme/app", "https://github.com/acme/api"), anterior));
        Assert.Equal([gravados[1]], RegrasDoCi.Preservar(Projeto(null, "git@github.com:acme/api.git"), anterior));
        Assert.Empty(RegrasDoCi.Preservar(Projeto([]), anterior)!);
        Assert.Null(RegrasDoCi.Preservar(Projeto(null), null));
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData("claude", true)]
    [InlineData("claude:opus[1m]", true)]
    [InlineData("codex:gpt-5.1", true)]
    [InlineData("", false)]
    [InlineData(" claude", false)]
    [InlineData("claude:", false)]
    [InlineData(":opus", false)]
    [InlineData("claude:opus:x", false)]
    [InlineData("claude opus", false)]
    [InlineData("claude:opus\n", false)]
    [InlineData("claude:opus;rm", false)]
    [InlineData("Claude:opus", false)]
    public void O_modelo_do_novo_projeto_e_cli_ou_cli_modelo(string? modelo, bool vale)
    {
        var problema = RegrasDaCriacaoRemota.Validar(new NovoProjetoRemotoV1("Novo", ["github.com/org/app"], Modelo: modelo));
        Assert.Equal(vale, problema.Length == 0);
        if (!vale)
            Assert.Contains("cli:modelo", problema);
    }

    [Fact]
    public void O_modelo_do_novo_projeto_tem_teto()
    {
        string De(int tamanho) => "claude:" + new string('a', tamanho - "claude:".Length);
        Assert.Empty(RegrasDaCriacaoRemota.Validar(new NovoProjetoRemotoV1("Novo", ["github.com/org/app"], Modelo: De(RemotoV1.TamanhoMaximoDoNome))));
        Assert.NotEmpty(RegrasDaCriacaoRemota.Validar(new NovoProjetoRemotoV1("Novo", ["github.com/org/app"], Modelo: De(RemotoV1.TamanhoMaximoDoNome + 1))));
    }

    [Fact]
    public void O_basico_recebe_o_recurso_do_cadastro_e_nao_os_do_projeto()
    {
        var basico = RemotoV1.RecursosDoHeartbeat(PlanosV1.Basico, admin: false);
        Assert.Contains(CiDosRepositoriosV1.Recurso, basico);
        Assert.DoesNotContain(CiDosRepositoriosV1.RecursoNoProjeto, basico);
        Assert.DoesNotContain(CriacaoRemotaV1.RecursoModelo, basico);
        Assert.Superset(new HashSet<string> { CiDosRepositoriosV1.Recurso, CiDosRepositoriosV1.RecursoNoProjeto, CriacaoRemotaV1.RecursoModelo },
            RemotoV1.RecursosDoHeartbeat(PlanosV1.Pro, admin: false).ToHashSet());
    }
}
