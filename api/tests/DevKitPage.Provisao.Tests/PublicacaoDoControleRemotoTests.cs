using System.Text.RegularExpressions;
using DevKitPage.Infrastructure;

namespace DevKitPage.Provisao.Tests;

/// <summary>
/// A publicação do remote-control-v3 (item 7): a pré-checagem das app settings (<c>api/scripts/azure/conferir-app-settings.sh</c>)
/// segura o deploy quando falta o que a API ou o WebJob recusam na subida em Production, sem mostrar valor nenhum; o workflow
/// da <c>main</c> só aplica o SQL e publica com ela verde; e os scripts SQL do controle remoto vão na MESMA ordem no workflow e
/// em <c>docs/publicacao-azure.md</c>, com as tabelas novas do projeto dentro deles.
/// </summary>
public sealed class PublicacaoDoControleRemotoTests : IDisposable
{
    private const string Script = "api/scripts/azure/conferir-app-settings.sh";
    private const string SegredoFicticio = "segredo-ficticio-do-jwt-com-mais-de-32-caracteres";

    private readonly string _pasta = Directory.CreateTempSubdirectory("conferir-app-settings-").FullName;

    /// <summary>A configuração que a API e o WebJob aceitam em Production, no formato do az (nome, TAB, valor).</summary>
    private static readonly Dictionary<string, string> Completas = new(StringComparer.Ordinal)
    {
        ["Jwt__Segredo"] = SegredoFicticio,
        ["Banco__Provider"] = "SqlServer",
        ["ConnectionStrings__DevKitPage"] = "Server=tcp:ficticio.database.windows.net;Database=ficticia",
        ["Cors__Origens__0"] = "https://site.example",
        ["ProtecaoDeDados__Pasta"] = "/home/data/keyring",
        ["Provisao__AssinaturaId"] = "00000000-0000-0000-0000-000000000000",
        ["Provisao__Grupo"] = "devkit-clients",
    };

    public void Dispose() => Directory.Delete(_pasta, recursive: true);

    private async Task<(int Saida, string Texto)> ConferirAsync(Dictionary<string, string> settings, params string[] conexoes)
    {
        var arquivo = Path.Combine(_pasta, "settings.tsv");
        await File.WriteAllLinesAsync(arquivo, settings.Select(s => $"{s.Key}\t{s.Value}"));
        var argumentos = new List<string> { "--settings", arquivo.Replace('\\', '/') };
        if (conexoes.Length > 0)
        {
            var lista = Path.Combine(_pasta, "conexoes.txt");
            await File.WriteAllLinesAsync(lista, conexoes);
            argumentos.AddRange(["--conexoes", lista.Replace('\\', '/')]);
        }
        return await ScriptsDoRepositorio.RodarAsync(Script, [.. argumentos]);
    }

    private static Dictionary<string, string> Com(Action<Dictionary<string, string>> mudar)
    {
        var settings = new Dictionary<string, string>(Completas, StringComparer.Ordinal);
        mudar(settings);
        return settings;
    }

    private static string[] Faltas(string texto)
        => texto.Split('\n', StringSplitOptions.TrimEntries).Where(l => l.StartsWith("FALTA", StringComparison.Ordinal)).ToArray();

    [Fact]
    public async Task A_configuracao_completa_deixa_o_deploy_seguir_sem_mostrar_valor_nenhum()
    {
        var (saida, texto) = await ConferirAsync(Completas);

        Assert.True(saida == 0, texto);
        Assert.Empty(Faltas(texto));
        Assert.Contains("o deploy segue", texto, StringComparison.Ordinal);
        Assert.All(Completas.Values, valor => Assert.DoesNotContain(valor, texto, StringComparison.Ordinal));
    }

    [Fact]
    public async Task Sem_o_key_ring_e_com_a_fila_simulada_o_deploy_nao_segue_e_diz_o_que_gravar()
    {
        var (saida, texto) = await ConferirAsync(Com(s =>
        {
            s.Remove("ProtecaoDeDados__Pasta");
            s["Remoto__Fila"] = "simulado";
        }));
        var faltas = Faltas(texto);

        Assert.Equal(1, saida);
        Assert.Equal(2, faltas.Length);
        Assert.Contains(faltas, l => l.StartsWith("FALTA  ProtecaoDeDados__Blob | ProtecaoDeDados__Pasta:", StringComparison.Ordinal));
        Assert.Contains(faltas, l => l.StartsWith("FALTA  Remoto__Fila:", StringComparison.Ordinal));
        Assert.Contains("o deploy NÃO segue", texto, StringComparison.Ordinal);
        Assert.DoesNotContain(SegredoFicticio, texto, StringComparison.Ordinal);
    }

    [Fact]
    public async Task O_segredo_curto_o_provider_ausente_e_a_origem_com_barra_seguram_o_deploy()
    {
        var (saida, texto) = await ConferirAsync(Com(s =>
        {
            s["Jwt__Segredo"] = "curto-demais";
            s.Remove("Banco__Provider");
            s["Cors__Origens__0"] = "https://site.example/";
        }));
        var faltas = Faltas(texto);

        Assert.Equal(1, saida);
        Assert.Equal(["Jwt__Segredo", "Banco__Provider", "Cors__Origens__0"], faltas.Select(l => l[7..l.IndexOf(':')]));
        Assert.DoesNotContain("curto-demais", texto, StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_referencia_ao_Key_Vault_vale_como_segredo_e_a_connection_string_do_painel_vale_como_conexao()
    {
        var (saida, texto) = await ConferirAsync(Com(s =>
        {
            s["Jwt__Segredo"] = "@Microsoft.KeyVault(SecretUri=https://cofre.vault.azure.net/secrets/jwt-segredo/)";
            s.Remove("ConnectionStrings__DevKitPage");
        }), "DevKitPage");

        Assert.True(saida == 0, texto);
        Assert.Contains("ok     ConnectionStrings__DevKitPage", texto, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Sem_a_conexao_o_deploy_nao_segue()
    {
        var (saida, texto) = await ConferirAsync(Com(s => s.Remove("ConnectionStrings__DevKitPage")), "OutraBase");

        Assert.Equal(1, saida);
        Assert.Contains(Faltas(texto), l => l.StartsWith("FALTA  ConnectionStrings__DevKitPage:", StringComparison.Ordinal));
    }

    [Fact]
    public async Task O_worker_sem_assinatura_e_grupo_ou_simulado_segura_o_deploy()
    {
        var (semGrupo, textoSemGrupo) = await ConferirAsync(Com(s =>
        {
            s.Remove("Provisao__AssinaturaId");
            s.Remove("Provisao__Grupo");
        }));
        var (simulado, textoSimulado) = await ConferirAsync(Com(s => s["Provisao__Provedor"] = "Simulado"));

        Assert.Equal(1, semGrupo);
        Assert.Equal(["Provisao__AssinaturaId", "Provisao__Grupo"], Faltas(textoSemGrupo).Select(l => l[7..l.IndexOf(':')]));
        Assert.Equal(1, simulado);
        Assert.Contains(Faltas(textoSimulado), l => l.StartsWith("FALTA  Provisao__Provedor:", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("ClienteDaMaquina__ValidadeDoTokenMinutos", "61")]
    [InlineData("ClienteDaMaquina__ValidadeMaximaDaAssercaoSegundos", "29")]
    [InlineData("ClienteDaMaquina__ToleranciaDoRelogioSegundos", "-1")]
    [InlineData("ClienteDaMaquina__ToleranciaDoRelogioSegundos", "sessenta")]
    [InlineData("ClienteDaMaquina__Habilitado", "sim")]
    public async Task O_client_credentials_da_maquina_fora_da_faixa_segura_o_deploy(string nome, string valor)
    {
        var (saida, texto) = await ConferirAsync(Com(s => s[nome] = valor));

        Assert.Equal(1, saida);
        Assert.Equal([nome], Faltas(texto).Select(l => l[7..l.IndexOf(':')]));
    }

    [Fact]
    public async Task O_client_credentials_da_maquina_dentro_da_faixa_passa()
    {
        var (saida, texto) = await ConferirAsync(Com(s =>
        {
            s["ClienteDaMaquina__Habilitado"] = "False";
            s["ClienteDaMaquina__ValidadeDoTokenMinutos"] = "60";
            s["ClienteDaMaquina__ValidadeMaximaDaAssercaoSegundos"] = "30";
            s["ClienteDaMaquina__ToleranciaDoRelogioSegundos"] = "0";
        }));

        Assert.True(saida == 0, texto);
    }

    [Theory]
    [InlineData("Design__Armazem", null, "Artefatos__ConexaoDoBlob | Design__ConexaoDoBlob")]
    [InlineData("Design__Armazem", "BlobEndpoint=https://ficticia.blob.core.windows.net;SharedAccessSignature=sv=ficticia", "Design__ConexaoDoBlob")]
    [InlineData("Artefatos__Armazem", "DefaultEndpointsProtocol=https;AccountName=ficticia;EndpointSuffix=core.windows.net", "Design__ConexaoDoBlob")]
    public async Task O_armazem_blob_dos_artefatos_sem_conexao_ou_sem_a_chave_da_conta_segura_o_deploy(string armazem, string? conexao, string falta)
    {
        var (saida, texto) = await ConferirAsync(Com(s =>
        {
            s[armazem] = "Blob";
            if (conexao is not null)
                s["Design__ConexaoDoBlob"] = conexao;
        }));

        Assert.Equal(1, saida);
        Assert.Equal([falta], Faltas(texto).Select(l => l[7..l.IndexOf(':')]));
        if (conexao is not null)
            Assert.DoesNotContain(conexao, texto, StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_conexao_propria_dos_artefatos_com_a_chave_da_conta_passa_sem_aviso_dos_artefatos()
    {
        const string conexao = "DefaultEndpointsProtocol=https;AccountName=ficticia;AccountKey=Y2hhdmUtZmljdGljaWE=;EndpointSuffix=core.windows.net";
        var (saida, texto) = await ConferirAsync(Com(s =>
        {
            s["Design__Armazem"] = "blob";
            s["Design__ConexaoDoBlob"] = "@Microsoft.KeyVault(SecretUri=https://cofre.vault.azure.net/secrets/design-blob/)";
            s["Artefatos__ConexaoDoBlob"] = conexao;
            s["Artefatos__TamanhoMaximoMb"] = "25";
        }));

        Assert.True(saida == 0, texto);
        Assert.Contains("ok     Artefatos__ConexaoDoBlob (a dos artefatos)", texto, StringComparison.Ordinal);
        Assert.Contains("ok     Artefatos__TamanhoMaximoMb", texto, StringComparison.Ordinal);
        Assert.DoesNotContain("aviso  Artefatos__", texto, StringComparison.Ordinal);
        Assert.DoesNotContain(conexao, texto, StringComparison.Ordinal);
    }

    [Fact]
    public async Task O_armazem_desconhecido_dos_artefatos_segura_o_deploy_e_o_disco_em_wwwroot_so_avisa()
    {
        var (desconhecido, textoDesconhecido) = await ConferirAsync(Com(s => s["Artefatos__Armazem"] = "azure"));
        var (padrao, textoPadrao) = await ConferirAsync(Completas);
        var (emHome, textoEmHome) = await ConferirAsync(Com(s =>
        {
            s["Artefatos__Armazem"] = "disco";
            s["Artefatos__Pasta"] = "/home/dados/artefatos";
        }));

        Assert.Equal(1, desconhecido);
        Assert.Equal(["Artefatos__Armazem"], Faltas(textoDesconhecido).Select(l => l[7..l.IndexOf(':')]));
        Assert.True(padrao == 0, textoPadrao);
        Assert.Contains("aviso  Design__Armazem: o zip do artefato vai para o disco da API, em wwwroot", textoPadrao, StringComparison.Ordinal);
        Assert.True(emHome == 0, textoEmHome);
        Assert.Contains("ok     Artefatos__Pasta (armazém em disco)", textoEmHome, StringComparison.Ordinal);
        Assert.DoesNotContain("aviso  Artefatos__", textoEmHome, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("Artefatos__TamanhoMaximoMb", "cem", 1)]
    [InlineData("Artefatos__RetencaoDias", "7.5", 1)]
    [InlineData("Artefatos__LinkHoras", "99999999999", 1)]
    [InlineData("Artefatos__MaximoPorProjeto", "0", 0)]
    [InlineData("Artefatos__RetencaoDias", "-3", 0)]
    public async Task Os_numeros_dos_artefatos_que_nao_sao_inteiros_seguram_o_deploy_e_abaixo_de_1_so_avisam(string nome, string valor, int esperada)
    {
        var (saida, texto) = await ConferirAsync(Com(s => s[nome] = valor));

        Assert.Equal(esperada, saida);
        if (esperada == 1)
            Assert.Equal([nome], Faltas(texto).Select(l => l[7..l.IndexOf(':')]));
        else
            Assert.Contains($"aviso  {nome}: abaixo de 1: a API usa 1", texto, StringComparison.Ordinal);
    }

    [Fact]
    public async Task O_que_so_degrada_um_recurso_e_aviso_e_nao_segura_o_deploy()
    {
        var (saida, texto) = await ConferirAsync(Completas);

        Assert.True(saida == 0, texto);
        foreach (var nome in new[] { "Licencas__ChavePrivada", "Push__ChavePublica", "REPO_KEY", "Provisao__IdentidadeClientId", "Email__Host", "Email__Remetente", "Email__Senha", "Conta__UrlDoSite" })
            Assert.Contains($"aviso  {nome}:", texto, StringComparison.Ordinal);
    }

    /// <summary>O e-mail (doc-user, item 3): cada setting que falta pelo nome, nenhuma com a configuração completa, e nunca um valor.</summary>
    [Theory]
    [InlineData("conta-ficticia", "senha-ficticia", "dev.kit <a@site.example>")]
    [InlineData("conta-ficticia", "", "a@site.example", "Email__Senha")]
    [InlineData("", "senha-ficticia", "a@site.example", "Email__Usuario")]
    [InlineData("", "", "", "Email__Remetente", "Email__Senha")]
    [InlineData("conta-ficticia", "senha-ficticia", "dev.kit <nao-responda@devkit.app>", "Email__Remetente")]
    public async Task O_email_incompleto_avisa_cada_setting_que_falta(string usuario, string senha, string remetente, params string[] faltam)
    {
        var (saida, texto) = await ConferirAsync(Com(s =>
        {
            s["Email__Host"] = "smtp.ficticio.example";
            s["Email__Usuario"] = usuario;
            s["Email__Senha"] = senha;
            s["Email__Remetente"] = remetente;
        }));

        Assert.True(saida == 0, texto);
        var avisos = texto.Split('\n').Where(l => l.StartsWith("aviso  Email__", StringComparison.Ordinal)).Select(l => l[7..l.IndexOf(':')]);
        Assert.Equal(faltam, avisos);
        foreach (var valor in new[] { "smtp.ficticio.example", "conta-ficticia", "senha-ficticia", "a@site.example" })
            Assert.DoesNotContain(valor, texto, StringComparison.Ordinal);
    }

    [Fact]
    public async Task O_workflow_da_main_so_aplica_o_sql_e_publica_com_a_configuracao_conferida()
    {
        var workflow = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo(".github/workflows/main_devkit.yml"));
        var configuracao = Job(workflow, "configuracao");
        var sql = Job(workflow, "sql");
        var deploy = Job(workflow, "deploy");

        Assert.Contains($"run: bash {Script} --app devkit", configuracao, StringComparison.Ordinal);
        Assert.Contains("uses: azure/login@v2", configuracao, StringComparison.Ordinal);
        Assert.Contains("needs: configuracao", sql, StringComparison.Ordinal);
        Assert.Matches(@"needs: \[[^\]]*\bconfiguracao\b[^\]]*\]", deploy);
        Assert.Contains("needs.configuracao.result == 'success'", deploy, StringComparison.Ordinal);
        Assert.Contains("app-name: 'devkit'", deploy, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Os_scripts_do_controle_remoto_vao_na_mesma_ordem_no_workflow_e_na_publicacao()
    {
        var workflow = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo(".github/workflows/main_devkit.yml"));
        var doc = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("docs/publicacao-azure.md"));
        var noWorkflow = ScriptsDoJobSql(workflow);
        var secao = doc[doc.IndexOf("### Scripts SQL do controle remoto, na ordem", StringComparison.Ordinal)..];
        secao = secao[..secao.IndexOf("\n### ", 5, StringComparison.Ordinal)];
        var noDoc = Regex.Matches(secao, @"^\d+\. `(\S+\.sql)`", RegexOptions.Multiline).Select(m => m.Groups[1].Value).ToArray();

        Assert.Equal(["Remoto.sql", "Provisao.sql", "Conversa.sql", "Decisoes.sql", "Push.sql", "CatalogoRemoto.sql", "ClienteDaMaquina.sql", "BoardRemoto.sql", "ArtefatosDosProjetos.sql", "ConversaDaTask.sql", "Matrix.sql", "CatalogoGit.sql", "DisparoDoProjeto.sql", "PlanosDoUsuario.sql", "ComprasDePagamento.sql", "EnviosDeEmail.sql", "LinksDeDownload.sql", "PeriodoPago.sql", "Assinaturas.sql", "Leads.sql", "TrocasDeForma.sql", "CiDosRepositorios.sql", "ProjetoEmOutraMaquina.sql", "VendaNoSite.sql", "Novidades.sql"], noWorkflow);
        Assert.Equal(noWorkflow, noDoc);
        Assert.All(noWorkflow, nome => ScriptsDoRepositorio.Arquivo($"api/scripts/sqlserver/{nome}"));
        // O disparo manual diz quais scripts roda: todos, pelo nome.
        var descricao = Regex.Match(workflow, @"aplicar_sql:[\s\S]*?description: '([^']*)'").Groups[1].Value;
        Assert.All(noWorkflow, nome => Assert.Contains(Path.GetFileNameWithoutExtension(nome), descricao, StringComparison.Ordinal));
    }

    /// <summary>
    /// Todo script da pasta <c>api/scripts/sqlserver</c> vai no job <c>sql</c> (sugestão #32), salvo os
    /// <see cref="AnterioresAoControleRemoto"/>: o script novo esquecido fora do job reprova aqui, antes do deploy.
    /// </summary>
    [Fact]
    public async Task Todo_script_da_pasta_vai_no_job_sql_salvo_os_anteriores_ao_controle_remoto()
    {
        var workflow = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo(".github/workflows/main_devkit.yml"));
        var doc = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("docs/publicacao-azure.md"));
        var pasta = Path.GetDirectoryName(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/Remoto.sql"))!;
        var naPasta = Directory.GetFiles(pasta, "*.sql").Select(arquivo => Path.GetFileName(arquivo)).ToArray();
        var noJob = ScriptsDoJobSql(workflow);

        var fora = ForaDoJobSql(naPasta, noJob);

        Assert.True(fora.Length == 0,
            $"Script(s) de api/scripts/sqlserver fora do job sql do main_devkit.yml: {string.Join(", ", fora)}. Ponha cada um no job sql e na lista de docs/publicacao-azure.md (\"Scripts SQL do controle remoto, na ordem\").");
        // A lista congelada não apodrece: cada anterior existe na pasta, fica fora do job e tem a seção dele na publicação.
        Assert.All(AnterioresAoControleRemoto, nome =>
        {
            Assert.Contains(nome, naPasta);
            Assert.DoesNotContain(nome, noJob);
            Assert.Contains($"api/scripts/sqlserver/{nome}", doc, StringComparison.Ordinal);
        });
    }

    [Fact]
    public void O_script_novo_fora_do_job_sql_reprova_a_conferencia()
    {
        string[] noJob = ["Remoto.sql", "Provisao.sql", "ArtefatosDosProjetos.sql"];

        Assert.Equal(["Novo.sql"], ForaDoJobSql(["Remoto.sql", "Us425.sql", "Novo.sql", "ArtefatosDosProjetos.sql", "Provisao.sql"], noJob));
        // O nome confere exato: um anterior com outra caixa é um script novo.
        Assert.Equal(["us425.sql"], ForaDoJobSql(["us425.sql", "Remoto.sql"], noJob));
        Assert.Empty(ForaDoJobSql([.. noJob, .. AnterioresAoControleRemoto], noJob));
    }

    [Theory]
    [InlineData("CatalogosRemotos", null)]
    [InlineData("ClientesDaMaquina", null)]
    [InlineData("AssercoesDoCliente", null)]
    [InlineData("PendenciasDispensadas", null)]
    [InlineData("ArtefatosDosProjetos", null)]
    [InlineData("RevisoesMatrix", null)]
    [InlineData("RecibosDoCatalogoGit", null)]
    [InlineData("CiDosRepositorios", null)]
    [InlineData("VendaNoSite", null)]
    [InlineData("Novidades", null)]
    [InlineData("ProjetosCompartilhados", "DisparadoEmUtc")]
    [InlineData("ComandosRemotos", "Contexto")]
    [InlineData("FalasRemotas", "Anexos")]
    [InlineData("RespostasDasDecisoes", "Dispositivo")]
    public async Task As_tabelas_e_colunas_novas_do_controle_remoto_vem_de_um_script_aplicado_pelo_workflow(string tabela, string? coluna)
    {
        var workflow = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo(".github/workflows/main_devkit.yml"));
        var scripts = EsquemaDoBanco.ScriptsQueTrazem(tabela, coluna);

        var script = Assert.Single(scripts);
        Assert.Contains(script, ScriptsDoJobSql(workflow));
    }

    /// <summary>
    /// Os scripts de <c>api/scripts/sqlserver</c> ANTERIORES ao controle remoto: cada um tem a seção da sua US em
    /// <c>docs/publicacao-azure.md</c> e foi aplicado uma vez, à mão, ficando FORA do job <c>sql</c> — o
    /// <c>AcessoAosProjetos.sql</c> retira a tabela que o <c>DesignAcesso.sql</c> cria, e reaplicar a sequência a cada deploy
    /// não é seguro. A lista é CONGELADA: script novo vai no job.
    /// </summary>
    private static readonly string[] AnterioresAoControleRemoto =
    [
        "AcessoAosProjetos.sql", "AvaliacoesDeEntrega.sql", "DesignAcesso.sql", "Empresas.sql", "GruposDeErro.sql",
        "PedidosDeDemonstracao.sql", "RoiDeWorkItem.sql", "UltimoLogin.sql", "Us425.sql", "Us461.sql", "Us491.sql", "Us550.sql",
        "Us602.sql", "Us663.sql", "Us669.sql", "Us687.sql", "Us693.sql", "Us747.sql", "Usuarios.sql", "us738-origem-catalogo.sql",
    ];

    [Fact]
    public async Task Matrix_e_catalogo_git_mantem_sql_optativo_e_falha_impede_publicacao()
    {
        var workflow = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo(".github/workflows/main_devkit.yml"));
        var entrada = workflow[..workflow.IndexOf("jobs:", StringComparison.Ordinal)];
        Assert.Matches(@"aplicar_sql:[\s\S]*?type: boolean\s+default: false", entrada);
        var sql = Job(workflow, "sql");
        Assert.Contains("github.event_name == 'workflow_dispatch' && inputs.aplicar_sql", sql);
        Assert.Equal(new[] { "Matrix.sql", "CatalogoGit.sql" }, ScriptsDoJobSql(workflow)[^15..^13]);
        Assert.Contains("needs.sql.result != 'failure'", Job(workflow, "deploy"));
        Assert.DoesNotContain("continue-on-error", sql);
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/Matrix.sql"));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|DELETE|UPDATE)\b", script);
        Assert.Contains("CREATE UNIQUE INDEX IX_RevisoesMatrix_Espaco_Aplicacao_Tipo_DocumentoId_Versao", script);
        Assert.Equal(2, Regex.Matches(script, "IF NOT EXISTS").Count);
    }

    /// <summary>
    /// A marca de disparo (boards-estados, item 5) vai no job sql optativo, depois dos anteriores, e o script é aditivo:
    /// confere a tabela do Us693.sql, só acrescenta a coluna nula quando falta e não apaga, não muda nem inventa marca.
    /// </summary>
    [Fact]
    public async Task Disparo_do_projeto_vai_no_sql_optativo_e_so_acrescenta_a_coluna_nula()
    {
        var workflow = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo(".github/workflows/main_devkit.yml"));
        Assert.Equal("DisparoDoProjeto.sql", ScriptsDoJobSql(workflow)[^13]);
        Assert.DoesNotContain("continue-on-error", Job(workflow, "sql"));
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/DisparoDoProjeto.sql"));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|DELETE|UPDATE|INSERT)\b", comandos);
        Assert.Contains("THROW 50001", comandos, StringComparison.Ordinal);
        Assert.Contains("IF COL_LENGTH(N'dbo.ProjetosCompartilhados', N'DisparadoEmUtc') IS NULL", comandos, StringComparison.Ordinal);
        Assert.Contains("ADD [DisparadoEmUtc] datetime2 NULL;", comandos, StringComparison.Ordinal);
    }

    /// <summary>
    /// Os planos do usuário (projeto sync, item 1) vão no job sql optativo, logo antes das compras do Asaas (pagamento-asaas, que
    /// cobram o preço gravado), e o script é aditivo: os usuários que já existem ficam no 'basico' (o padrão da coluna), a tabela
    /// dos preços nasce vazia e nada é apagado, mudado ou inventado.
    /// </summary>
    [Fact]
    public async Task Planos_do_usuario_vao_no_sql_optativo_e_os_existentes_ficam_no_basico()
    {
        var workflow = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo(".github/workflows/main_devkit.yml"));
        Assert.Equal("PlanosDoUsuario.sql", ScriptsDoJobSql(workflow)[^12]);
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/PlanosDoUsuario.sql"));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|DELETE|UPDATE|INSERT)\b", comandos);
        Assert.Contains("ADD [Plano] nvarchar(20) NOT NULL CONSTRAINT [DF_Usuarios_Plano] DEFAULT N'basico';", comandos, StringComparison.Ordinal);
        Assert.Contains("IF COL_LENGTH(N'[dbo].[Usuarios]', N'Plano') IS NULL", comandos, StringComparison.Ordinal);
        Assert.Contains("IF OBJECT_ID(N'[dbo].[PrecosDosPlanos]', N'U') IS NULL", comandos, StringComparison.Ordinal);
    }

    /// <summary>
    /// As compras pelo Asaas (pagamento-asaas, item 1) vão no job sql optativo, antes dos envios de e-mail, e o script só acrescenta a tabela
    /// <c>ComprasDePagamento</c>: nada existente é apagado ou mudado.
    /// </summary>
    [Fact]
    public async Task Compras_do_asaas_vao_no_sql_optativo_e_so_acrescentam()
    {
        var workflow = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo(".github/workflows/main_devkit.yml"));
        Assert.Equal("ComprasDePagamento.sql", ScriptsDoJobSql(workflow)[^11]);
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/ComprasDePagamento.sql"));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|DELETE|UPDATE|INSERT|ALTER)\b", comandos);
        Assert.Contains("IF OBJECT_ID(N'[dbo].[ComprasDePagamento]', N'U') IS NULL", comandos, StringComparison.Ordinal);
    }

    /// <summary>
    /// Os envios de e-mail (assinaturas-e-leads, item 1) e, em seguida, o link de baixar o teste (item 4) vão no job sql optativo dos
    /// DOIS workflows — a API nova, em qualquer um dos deploys, usa as duas tabelas no cadastro —, e cada script só acrescenta a dele.
    /// </summary>
    [Theory]
    [InlineData("main_devkit.yml", "EnviosDeEmail", 10)]
    [InlineData("develop_devkit.yml", "EnviosDeEmail", 10)]
    [InlineData("main_devkit.yml", "LinksDeDownload", 9)]
    [InlineData("develop_devkit.yml", "LinksDeDownload", 9)]
    public async Task Envios_de_email_e_links_de_download_vao_no_sql_optativo_dos_dois_workflows_e_so_acrescentam(string arquivo, string tabela, int doFim)
    {
        var workflow = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo($".github/workflows/{arquivo}"));
        Assert.Equal($"{tabela}.sql", ScriptsDoJobSql(workflow)[^doFim]);
        Assert.Contains("inputs.aplicar_sql", Job(workflow, "sql"), StringComparison.Ordinal);
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo($"api/scripts/sqlserver/{tabela}.sql"));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|UPDATE|INSERT|ALTER)\b|(?<!ON )\bDELETE\b", comandos);
        Assert.Contains($"IF OBJECT_ID(N'[dbo].[{tabela}]', N'U') IS NULL", comandos, StringComparison.Ordinal);
    }

    /// <summary>
    /// O período pago (assinaturas-e-leads, item 2) vai no job sql dos DOIS workflows, depois das tabelas que ele altera e antes do script da assinatura, e só acrescenta colunas nulas ou com padrão: a API anterior continua gravando, e nenhum acesso é preenchido.
    /// </summary>
    [Theory]
    [InlineData("main_devkit.yml")]
    [InlineData("develop_devkit.yml")]
    public async Task Periodo_pago_vai_nos_dois_workflows_depois_das_tabelas_que_altera(string arquivo)
    {
        var scripts = ScriptsDoJobSql(await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo($".github/workflows/{arquivo}")));
        Assert.Equal("PeriodoPago.sql", scripts[^8]);
        Assert.Contains("PlanosDoUsuario.sql", scripts);
        Assert.Contains("ComprasDePagamento.sql", scripts);
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/PeriodoPago.sql"));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|DELETE|UPDATE|INSERT)\b", comandos);
        Assert.Equal(Regex.Matches(comandos, "ALTER TABLE").Count, Regex.Matches(comandos, @"IF COL_LENGTH\(").Count);
    }

    /// <summary>
    /// A assinatura (assinaturas-e-leads, item 3) vai no job sql dos DOIS workflows, depois das tabelas que ela altera e antes do script dos leads, que a lê. Só
    /// acrescenta, e cada tabela, coluna e índice confere antes se já existe: rodar de novo não muda nada.
    /// </summary>
    [Theory]
    [InlineData("main_devkit.yml")]
    [InlineData("develop_devkit.yml")]
    public async Task Assinatura_vai_nos_dois_workflows_e_so_acrescenta(string arquivo)
    {
        var scripts = ScriptsDoJobSql(await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo($".github/workflows/{arquivo}")));
        Assert.Equal(["PeriodoPago.sql", "Assinaturas.sql"], scripts[^8..^6]);
        Assert.Contains("ComprasDePagamento.sql", scripts);
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/Assinaturas.sql"));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|UPDATE|INSERT)\b|(?<!ON )\bDELETE\b", comandos);
        Assert.Equal(4, Regex.Matches(comandos, @"IF OBJECT_ID\(").Count);
        Assert.Equal(4, Regex.Matches(comandos, "CREATE TABLE").Count);
        Assert.Equal(7, Regex.Matches(comandos, "ALTER TABLE").Count);
        Assert.Equal(7, Regex.Matches(comandos, @"IF COL_LENGTH\(").Count);
        Assert.Equal(2, Regex.Matches(comandos, @"IF INDEXPROPERTY\(").Count); // os índices das compras, fora do CREATE TABLE
    }

    /// <summary>
    /// A troca da forma de pagamento (assinaturas-e-leads, item 11) vai no job sql dos DOIS workflows, depois da assinatura, que
    /// ela altera. Só acrescenta, e cada tabela, coluna e índice confere antes se já existe: rodar de novo não muda nada.
    /// </summary>
    [Theory]
    [InlineData("main_devkit.yml")]
    [InlineData("develop_devkit.yml")]
    public async Task Troca_de_forma_vai_nos_dois_workflows_e_so_acrescenta(string arquivo)
    {
        var scripts = ScriptsDoJobSql(await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo($".github/workflows/{arquivo}")));
        Assert.Equal("TrocasDeForma.sql", scripts[^5]);
        Assert.Contains("Assinaturas.sql", scripts);
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/TrocasDeForma.sql"));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|UPDATE|INSERT)\b|(?<!ON )\bDELETE\b", comandos);
        Assert.Equal((1, 1), (Regex.Matches(comandos, @"IF OBJECT_ID\(").Count, Regex.Matches(comandos, "CREATE TABLE").Count));
        Assert.Equal((5, 5), (Regex.Matches(comandos, @"IF COL_LENGTH\(").Count, Regex.Matches(comandos, "ALTER TABLE").Count));
        Assert.Single(Regex.Matches(comandos, @"IF INDEXPROPERTY\(")); // o índice das compras, fora do CREATE TABLE
        Assert.DoesNotMatch(@"ADD \[\w+\] \w+(\(\d+\))? NOT NULL(?! CONSTRAINT \[\w+\] DEFAULT)", comandos); // a API anterior grava sem elas
    }

    /// <summary>
    /// O projeto em outra máquina (new-sync, item 8) vai no job sql dos DOIS workflows logo antes da Venda no site (bugs-v9, item 3). Cria
    /// quatro tabelas, aumenta a descrição do item e acrescenta a Rule inativa (item 11); cada comando confere antes o que já existe: rodar
    /// de novo não muda nada.
    /// </summary>
    [Theory]
    [InlineData("main_devkit.yml")]
    [InlineData("develop_devkit.yml")]
    public async Task Projeto_em_outra_maquina_vai_antes_da_venda_no_site_nos_dois_workflows_e_nao_apaga_nada(string arquivo)
    {
        var scripts = ScriptsDoJobSql(await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo($".github/workflows/{arquivo}")));
        Assert.Equal("ProjetoEmOutraMaquina.sql", scripts[^3]);
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/ProjetoEmOutraMaquina.sql"));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|UPDATE|INSERT|MERGE)\b|(?<!ON )\bDELETE\b", comandos);
        Assert.Equal(4, Regex.Matches(comandos, @"IF OBJECT_ID\([^)]*\) IS NULL\s+CREATE TABLE").Count);
        Assert.Equal(4, Regex.Matches(comandos, "CREATE TABLE").Count);
        Assert.Equal(2, Regex.Matches(comandos, "ALTER TABLE").Count);
        Assert.Matches(@"IF COL_LENGTH\([^)]*\) IS NULL\s+ALTER TABLE \[dbo\]\.\[RulesDosProdutos\] ADD \[Ativa\] bit NOT NULL CONSTRAINT \S+ DEFAULT CAST\(1 AS bit\);", comandos);
        Assert.Matches(@"IF COL_LENGTH\([^)]*\) <> -1\s+ALTER TABLE \[dbo\]\.\[ItensDeProjetoCompartilhado\] ALTER COLUMN \[Descricao\] nvarchar\(max\) NOT NULL;", comandos);
        Assert.Equal(2, Regex.Matches(comandos, @"IF INDEXPROPERTY\([^\r\n]*IS NULL\s+CREATE UNIQUE INDEX").Count);
    }

    /// <summary>
    /// Os leads (assinaturas-e-leads, item 5) vão no job sql dos DOIS workflows, depois das tabelas que a carga lê. O script só
    /// escreve em <c>Leads</c>, e só o e-mail que ainda não é um lead nem foi excluído: rodar de novo não muda nada.
    /// </summary>
    [Theory]
    [InlineData("main_devkit.yml")]
    [InlineData("develop_devkit.yml")]
    public async Task Leads_vao_nos_dois_workflows_depois_do_que_leem_e_so_escrevem_na_propria_tabela(string arquivo)
    {
        var scripts = ScriptsDoJobSql(await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo($".github/workflows/{arquivo}")));
        Assert.Equal("Leads.sql", scripts[^6]);
        Assert.All(["ComprasDePagamento.sql", "EnviosDeEmail.sql", "LinksDeDownload.sql", "Assinaturas.sql"], anterior => Assert.Contains(anterior, scripts));
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/Leads.sql"));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|UPDATE|DELETE|ALTER|MERGE)\b", comandos);
        Assert.Equal("INSERT INTO [dbo].[Leads] ", Assert.Single(Regex.Matches(comandos, @"INSERT INTO \S+ ")).Value);
        Assert.Contains("NOT EXISTS (SELECT 1 FROM [dbo].[Leads] x", comandos);
        Assert.Contains("NOT EXISTS (SELECT 1 FROM [dbo].[LeadsExcluidos] x", comandos);
        Assert.Equal(Regex.Matches(comandos, "CREATE TABLE").Count, Regex.Matches(comandos, @"IF OBJECT_ID\(").Count);
    }

    /// <summary>
    /// O CI dos repositórios (funcionamento-workflow, item 3) vai no job sql optativo dos DOIS workflows, antes do projeto em outra máquina
    /// e da Venda no site — o da main e o do develop —, e o script só acrescenta a tabela: rodar de novo não muda nada.
    /// </summary>
    [Theory]
    [InlineData(".github/workflows/main_devkit.yml")]
    [InlineData(".github/workflows/develop_devkit.yml")]
    public async Task Ci_dos_repositorios_vai_no_sql_dos_dois_workflows_e_so_acrescenta(string arquivo)
    {
        var workflow = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo(arquivo));
        Assert.Equal("CiDosRepositorios.sql", ScriptsDoJobSql(workflow)[^4]);
        Assert.DoesNotContain("continue-on-error", Job(workflow, "sql"));
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/CiDosRepositorios.sql"));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|UPDATE|INSERT|ALTER)\b|\bDELETE\s+FROM\b", comandos);
        Assert.Contains("IF OBJECT_ID(N'[dbo].[CiDosRepositorios]', N'U') IS NULL", comandos, StringComparison.Ordinal);
        Assert.Equal(4, Regex.Matches(comandos, "IF NOT EXISTS").Count); // um por índice
    }

    /// <summary>
    /// A Venda no site (bugs-v9, item 3) vai no job sql optativo dos DOIS workflows, antes das Novidades, e o script só acrescenta a tabela,
    /// VAZIA — sem linha, tudo continua à venda: nenhum plano ou forma sai da venda pelo script, e rodar de novo não muda nada.
    /// </summary>
    [Theory]
    [InlineData(".github/workflows/main_devkit.yml")]
    [InlineData(".github/workflows/develop_devkit.yml")]
    public async Task Venda_no_site_vai_no_sql_dos_dois_workflows_e_so_acrescenta_a_tabela_vazia(string arquivo)
    {
        var workflow = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo(arquivo));
        Assert.Equal("VendaNoSite.sql", ScriptsDoJobSql(workflow)[^2]);
        Assert.DoesNotContain("continue-on-error", Job(workflow, "sql"));
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/VendaNoSite.sql"));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|UPDATE|INSERT|ALTER|MERGE|DELETE)\b", comandos);
        Assert.Contains("IF OBJECT_ID(N'[dbo].[VendaNoSite]', N'U') IS NULL", comandos, StringComparison.Ordinal);
        Assert.Single(Regex.Matches(comandos, "IF NOT EXISTS")); // o índice único
    }

    /// <summary>
    /// As Novidades (termos, item 4) vão por último no job sql optativo dos DOIS workflows, e o script só acrescenta a tabela e o índice
    /// único da versão: rodar de novo não muda nada.
    /// </summary>
    [Theory]
    [InlineData(".github/workflows/main_devkit.yml")]
    [InlineData(".github/workflows/develop_devkit.yml")]
    public async Task Novidades_vao_por_ultimo_no_sql_dos_dois_workflows_e_so_acrescentam(string arquivo)
    {
        var workflow = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo(arquivo));
        Assert.Equal("Novidades.sql", ScriptsDoJobSql(workflow)[^1]);
        Assert.DoesNotContain("continue-on-error", Job(workflow, "sql"));
        var script = await File.ReadAllTextAsync(ScriptsDoRepositorio.Arquivo("api/scripts/sqlserver/Novidades.sql"));
        var comandos = string.Join('\n', script.Split('\n').Where(l => !l.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        Assert.DoesNotMatch(@"(?i)\b(DROP|TRUNCATE|UPDATE|INSERT|ALTER|MERGE|DELETE)\b", comandos);
        Assert.Contains("IF OBJECT_ID(N'[dbo].[Novidades]', N'U') IS NULL", comandos, StringComparison.Ordinal);
        Assert.Single(Regex.Matches(comandos, "IF NOT EXISTS")); // o índice único
    }

    /// <summary>Os scripts da pasta que nem o job <c>sql</c> aplica nem são <see cref="AnterioresAoControleRemoto"/>, em ordem.</summary>
    private static string[] ForaDoJobSql(IEnumerable<string> naPasta, IReadOnlyCollection<string> noJob)
        => naPasta.Where(nome => !noJob.Contains(nome, StringComparer.Ordinal) && !AnterioresAoControleRemoto.Contains(nome, StringComparer.Ordinal))
            .Order(StringComparer.Ordinal).ToArray();

    /// <summary>Os scripts do job <c>sql</c>, na ordem dos passos.</summary>
    private static string[] ScriptsDoJobSql(string workflow)
        => Regex.Matches(Job(workflow, "sql"), @"path: api/scripts/sqlserver/(\S+\.sql)").Select(m => m.Groups[1].Value).ToArray();

    /// <summary>O bloco de um job do workflow: da linha <c>  nome:</c> até o próximo job (dois espaços de recuo).</summary>
    private static string Job(string workflow, string nome)
    {
        var linhas = workflow.Replace("\r\n", "\n").Split('\n');
        var inicio = Array.FindIndex(linhas, l => l == $"  {nome}:");
        Assert.True(inicio >= 0, $"O job {nome} não está no workflow.");
        var fim = Array.FindIndex(linhas, inicio + 1, l => Regex.IsMatch(l, @"^  [A-Za-z_-]+:\s*$"));
        return string.Join('\n', linhas[inicio..(fim < 0 ? linhas.Length : fim)]);
    }
}
