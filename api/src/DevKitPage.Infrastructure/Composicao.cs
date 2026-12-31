using System.Diagnostics;
using Azure.Core.Cryptography;
using Azure.Security.KeyVault.Keys.Cryptography;
using DevKitPage.Core;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DevKitPage.Infrastructure;

/// <summary>O registro da infraestrutura: o provider do banco sai da configuração, não do código.</summary>
public static class Composicao
{
    /// <summary>A connection string padrão: o arquivo SQLite ao lado da API.</summary>
    public const string ConexaoPadrao = "Data Source=dados/devkitpage.db";

    public static IServiceCollection AdicionarInfraestrutura(this IServiceCollection servicos, IConfiguration configuracao)
    {
        servicos.Configure<OpcoesDeAutenticacao>(configuracao.GetSection(OpcoesDeAutenticacao.Secao));
        servicos.Configure<OpcoesDeTelemetria>(configuracao.GetSection(OpcoesDeTelemetria.Secao));
        servicos.Configure<OpcoesDoBanco>(configuracao.GetSection(OpcoesDoBanco.Secao));
        servicos.Configure<OpcoesDaSemente>(configuracao.GetSection(OpcoesDaSemente.Secao));
        servicos.Configure<OpcoesDeDemonstracao>(configuracao.GetSection(OpcoesDeDemonstracao.Secao));
        // Os leads (assinaturas-e-leads, item 5): o registro abre o próprio escopo a cada etapa, e por isso é único.
        servicos.Configure<OpcoesDeLeads>(configuracao.GetSection(OpcoesDeLeads.Secao));
        servicos.AddSingleton<IRegistroDeLeads, RegistroDeLeads>();
        servicos.AddScoped<ILeads, Leads>();
        servicos.AddScoped<IExpurgoDeLeads, ExpurgoDeLeads>();
        // A US #425: a conta do dev, o e-mail, a licença assinada e o gateway de pagamento.
        servicos.Configure<OpcoesDaConta>(configuracao.GetSection(OpcoesDaConta.Secao));
        servicos.Configure<OpcoesDeEmail>(configuracao.GetSection(OpcoesDeEmail.Secao));
        servicos.Configure<OpcoesDeLicenca>(configuracao.GetSection(OpcoesDeLicenca.Secao));
        servicos.Configure<OpcoesDePagamento>(configuracao.GetSection(OpcoesDePagamento.Secao));

        // A atualização pelas GitHub Releases (US #405): o token vem SÓ da variável REPO_KEY, lida da
        // configuração FINAL (a do host, com as variáveis de ambiente) — e sobrescreve qualquer
        // Atualizacao:Token que alguém ponha num appsettings.
        servicos.AddOptions<OpcoesDeAtualizacao>()
            .Bind(configuracao.GetSection(OpcoesDeAtualizacao.Secao))
            .PostConfigure<IConfiguration>((opcoes, cfg) => opcoes.Token = (cfg[OpcoesDeAtualizacao.VariavelDoToken] ?? string.Empty).Trim());
        servicos.AddOptions<OpcoesDeLogin>()
            .Configure<IConfiguration>((opcoes, cfg) => opcoes.Obrigatorio = OpcoesDeLogin.Ler(cfg[OpcoesDeLogin.VariavelDeAmbiente]));

        // Lidos na criação do contexto, e não aqui: a configuração final (variáveis de ambiente, Key
        // Vault, a dos testes) só está completa depois do Build do host.
        servicos.AddDbContext<DevKitPageDb>((provedor, opcoes) =>
        {
            var cfg = provedor.GetRequiredService<IConfiguration>();
            var provider = provedor.GetRequiredService<IOptions<OpcoesDoBanco>>().Value.Provider;
            var conexao = cfg.GetConnectionString("DevKitPage") ?? ConexaoPadrao;
            if (string.Equals(provider, OpcoesDoBanco.SqlServer, StringComparison.OrdinalIgnoreCase))
                opcoes.UseSqlServer(conexao);
            else
                opcoes.UseSqlite(conexao);
        });

        servicos.TryAddSingleton(TimeProvider.System);
        servicos.AddSingleton<IPasswordHasher<Usuario>, PasswordHasher<Usuario>>();
        servicos.AddScoped<IUsuarios, Usuarios>();
        servicos.AddScoped<IGestaoDeUsuarios, GestaoDeUsuarios>();
        servicos.AddScoped<IPlanos, Planos>();
        servicos.AddScoped<IVendaNoSite, VendaNoSite>();
        servicos.AddScoped<INovidades, Novidades>();
        servicos.AddMemoryCache();
        // O HttpClient tipado das releases, com nome fixo: o teste troca o handler do GitHub por este nome.
        // Sem redirecionamento automático: o download segue o 302 do GitHub à mão, SEM o Authorization (o
        // token não vai para o armazenamento de outro host) — ver ReleasesDoDevKit.
        servicos.AddHttpClient<IReleasesDoDevKit, ReleasesDoDevKit>(ReleasesDoDevKit.NomeDoCliente, ReleasesDoDevKit.Configurar)
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false });
        servicos.AddScoped<IMaquinas, Maquinas>();
        servicos.AddScoped<IIngestaoDeTelemetria, IngestaoDeTelemetria>();
        servicos.AddScoped<IConsultasDoPainel, ConsultasDoPainel>();
        servicos.AddScoped<IExpurgoDeEventos, ExpurgoDeEventos>();
        servicos.AddScoped<IReacaoAErros, ReacaoAErros>();
        servicos.AddScoped<IExpurgoDeOcorrencias, ExpurgoDeOcorrencias>();
        servicos.AddScoped<IEmpresas, Empresas>();
        servicos.AddScoped<IAuditoriaDeAcesso, AuditoriaDeAcesso>();
        servicos.AddScoped<IExpurgoDeAcessos, ExpurgoDeAcessos>();
        servicos.AddScoped<IPedidosDeDemonstracao, PedidosDeDemonstracao>();
        servicos.AddScoped<IExpurgoDePedidos, ExpurgoDePedidos>();
        servicos.AddScoped<ICatalogoDaEmpresa, CatalogoDaEmpresa>();
        servicos.AddScoped<IConhecimentoDaEmpresa, ConhecimentoDaEmpresa>();
        servicos.AddScoped<IContextoDaEmpresa, ContextoDaEmpresa>();
        servicos.AddScoped<ICiDosRepositorios, CiDosRepositorios>();
        // Os relatos dos usuários do dev.kit (US #602).
        servicos.Configure<OpcoesDosRelatos>(configuracao.GetSection(OpcoesDosRelatos.Secao));
        servicos.AddScoped<IRelatos, Relatos>();
        // A documentação por tópico (new-direction, item 6): a cópia embutida, lida uma vez e só leitura.
        servicos.AddSingleton<IDocumentacao>(_ => new DocumentacaoEmbutida());
        // O design compartilhado (US #669): as imagens no Blob Storage em produção, numa pasta fora dela.
        servicos.Configure<OpcoesDoDesign>(configuracao.GetSection(OpcoesDoDesign.Secao));
        servicos.TryAddSingleton<IArmazemDeImagens>(sp =>
            string.Equals(sp.GetRequiredService<IOptions<OpcoesDoDesign>>().Value.Armazem, OpcoesDoDesign.Blob, StringComparison.OrdinalIgnoreCase)
                ? new ArmazemDeImagensNoBlob(sp.GetRequiredService<IOptions<OpcoesDoDesign>>())
                : new ArmazemDeImagensEmDisco(sp.GetRequiredService<IOptions<OpcoesDoDesign>>()));
        servicos.AddScoped<IDesignDaEmpresa, DesignDaEmpresa>();
        servicos.AddScoped<IAcessosAosProjetos, AcessosAosProjetos>();
        servicos.AddScoped<IProjetosDaEmpresa, ProjetosDaEmpresa>();
        servicos.AddScoped<IConsultaDeProjetos, ConsultaDeProjetos>();
        servicos.AddScoped<IProjetosCompartilhados, ProjetosCompartilhados>();
        // O projeto em outra máquina e os produtos do usuário (new-sync, item 8).
        servicos.AddScoped<IEstadoDosProjetos, EstadoDosProjetos>();
        servicos.AddScoped<IProdutosDosUsuarios, ProdutosDosUsuarios>();
        // Os artefatos do projeto (controle-v4, item 2): sem a seção Artefatos, o armazém e a conexão do Blob são os do design.
        servicos.AddOptions<OpcoesDosArtefatos>().Bind(configuracao.GetSection(OpcoesDosArtefatos.Secao))
            .PostConfigure<IOptions<OpcoesDoDesign>>((opcoes, design) =>
            {
                if (string.IsNullOrWhiteSpace(opcoes.Armazem))
                    opcoes.Armazem = design.Value.Armazem;
                if (string.IsNullOrWhiteSpace(opcoes.ConexaoDoBlob))
                    opcoes.ConexaoDoBlob = design.Value.ConexaoDoBlob;
            });
        servicos.TryAddSingleton<IArmazemDeArtefatos>(sp =>
            string.Equals(sp.GetRequiredService<IOptions<OpcoesDosArtefatos>>().Value.Armazem, OpcoesDoDesign.Blob, StringComparison.OrdinalIgnoreCase)
                ? new ArmazemDeArtefatosNoBlob(sp.GetRequiredService<IOptions<OpcoesDosArtefatos>>())
                : ActivatorUtilities.CreateInstance<ArmazemDeArtefatosEmDisco>(sp));
        servicos.AddScoped<IArtefatosDosProjetos, ArtefatosDosProjetosNoBanco>();
        servicos.AddScoped<IMatrizes, MatrizesNoBanco>();
        // O controle remoto, fase 1: o heartbeat e o retrato das máquinas, por usuário.
        servicos.Configure<OpcoesDoRemoto>(configuracao.GetSection(OpcoesDoRemoto.Secao));
        servicos.AddScoped<IRemoto, Remoto>();
        servicos.AddScoped<IExpurgoDoRemoto, ExpurgoDoRemoto>();
        // O handshake do chat remoto: o último catálogo de cada máquina.
        servicos.AddScoped<ICatalogoRemoto, CatalogosDoRemoto>();
        // O client credentials da máquina (remote-control-v3 item 9): o vínculo, os jti gastos e a revogação.
        servicos.Configure<OpcoesDoClienteDaMaquina>(configuracao.GetSection(OpcoesDoClienteDaMaquina.Secao));
        servicos.AddScoped<IClientesDaMaquina, ClientesDaMaquina>();
        // A conversa e os comandos remotos (fase 2): o SQL, a fila do usuário e o aviso do SSE. A fila do Azure lê a chave da
        // conta com a identidade gerenciada da API; a simulada é de desenvolvimento (a API não sobe com ela em Production).
        servicos.AddScoped<IConversaRemota, ConversaRemota>();
        // O key ring persistido e compartilhado (o blob com a identidade da API, protegido pelo Key Vault quando houver): a
        // escolha sai das opções na criação, e o KeyRing.Validar recusa Production sem ele.
        servicos.Configure<OpcoesDaProtecaoDeDados>(configuracao.GetSection(OpcoesDaProtecaoDeDados.Secao));
        servicos.AddDataProtection().SetApplicationName(OpcoesDaProtecaoDeDados.NomeDaAplicacao);
        servicos.AddSingleton<IConfigureOptions<KeyManagementOptions>, ConfiguracaoDoKeyRing>();
        servicos.TryAddSingleton<IKeyEncryptionKeyResolver>(sp => new KeyResolver(KeyRing.Credencial(sp)));
        servicos.AddScoped<ISegundoFator, SegundoFator>();
        servicos.AddScoped<IDecisoesRemotas, DecisoesRemotas>();
        servicos.Configure<OpcoesDoPush>(configuracao.GetSection(OpcoesDoPush.Secao));
        servicos.AddScoped<IPushDoBoard, PushDoBoard>();
        servicos.AddScoped<IProcessamentoDePush, ProcessamentoDePush>();
        servicos.AddScoped<ITransporteDePush, TransporteDePush>();
        servicos.AddHttpClient(TransporteDePush.NomeDoCliente, c => c.Timeout = TimeSpan.FromSeconds(15))
            .RemoveAllLoggers()
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false });
        servicos.AddScoped<IExpurgoDaConversa, ExpurgoDaConversa>();
        servicos.AddSingleton<IAvisoDaConversa, AvisoDaConversa>();
        servicos.AddSingleton<FilaSimulada>();
        // Sem redirecionamento automático: o token do ARM e a SAS assinada não seguem para outro host.
        servicos.AddHttpClient(FilaDoAzure.NomeDoCliente, cliente => cliente.Timeout = TimeSpan.FromSeconds(30))
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false });
        servicos.TryAddSingleton<IFilaDeComandos>(sp =>
        {
            var remoto = sp.GetRequiredService<IOptions<OpcoesDoRemoto>>();
            if (FilaDeComandos.Simulada(remoto.Value))
                return sp.GetRequiredService<FilaSimulada>();
            var producao = sp.GetService<IHostEnvironment>()?.IsProduction() ?? true;
            return new FilaDoAzure(sp.GetRequiredService<IHttpClientFactory>(), CredencialDoAzure.Criar(remoto.Value.IdentidadeClientId, producao),
                sp.GetRequiredService<Microsoft.Extensions.Caching.Memory.IMemoryCache>(), sp.GetRequiredService<TimeProvider>(), remoto);
        });
        // A provisão no Azure: a API grava o pedido (IProvisao) e o worker o executa (IMotorDeProvisao), na mesma base.
        servicos.Configure<OpcoesDaProvisao>(configuracao.GetSection(OpcoesDaProvisao.Secao));
        servicos.AddScoped<IProvisao, Provisao>();
        servicos.AddScoped<IFilasDoPro, FilasDoPro>();
        servicos.AddScoped<IMotorDeProvisao, MotorDeProvisao>();
        servicos.AddScoped<IContas, Contas>();
        servicos.AddScoped<IDownloadsDoTeste, DownloadsDoTeste>();
        servicos.AddScoped<IGestaoDaEmpresa, GestaoDaEmpresa>();
        servicos.AddScoped<ILicencas, Licencas>();
        // A licença por usuário na gestão do admin (US #687): o que a renovação acima respeita.
        servicos.AddScoped<ILicencasDosUsuarios, LicencasDosUsuarios>();
        servicos.AddScoped<IPagamentos, Pagamentos>();
        // A assinatura (assinaturas-e-leads, item 3): cancelar, renovar pelo Pix e a rotina dos avisos.
        servicos.Configure<OpcoesDaRenovacao>(configuracao.GetSection(OpcoesDaRenovacao.Secao));
        servicos.AddScoped<IAssinaturas, Assinaturas>();
        // O gateway Asaas (pagamento-asaas): o HttpClient tipado com nome fixo (o teste troca o handler por este nome), sem
        // redirecionamento (o access_token não segue para outro host) e sem os loggers do HttpClient (a URL da busca de
        // cliente leva o CPF/CNPJ e o e-mail). A chave e o token do webhook são segredos (docs/pagamentos-asaas.md).
        servicos.Configure<OpcoesDoAsaas>(configuracao.GetSection(OpcoesDoAsaas.Secao));
        servicos.AddHttpClient<IGatewayAsaas, ClienteDoAsaas>(ClienteDoAsaas.NomeDoCliente, ClienteDoAsaas.Configurar)
            .RemoveAllLoggers()
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false });
        servicos.AddScoped<IGestaoDoGateway, GestaoDoAsaas>();
        // Os catálogos nomeados (US #461): a gestão usa a MESMA instância da publicação (o manifesto da última release
        // decide a situação dos itens), e o armazém dos zips é o banco por ora.
        servicos.AddScoped<IArmazemDePacotes, ArmazemDePacotesNoBanco>();
        servicos.AddScoped<PublicacaoDeCatalogos>();
        servicos.AddScoped<IPublicacaoGit, PublicacaoGit>();
        servicos.AddScoped<IPublicacaoDeCatalogos>(sp => sp.GetRequiredService<PublicacaoDeCatalogos>());
        servicos.AddScoped<IGestaoDeCatalogos, GestaoDeCatalogos>();
        servicos.AddScoped<IImportacaoDeCatalogos, ImportacaoDeCatalogos>();
        servicos.AddHttpClient(ImportacaoDeCatalogos.ClienteGitHub, cliente => cliente.Timeout = TimeSpan.FromSeconds(45))
            .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
        // O teste troca o envio por um falso que guarda as mensagens (o TryAdd deixa o dele valer).
        servicos.TryAddSingleton<IEnvioDeEmail, EnvioDeEmail>();
        servicos.AddScoped<IEnviosDeEmail, EnviosDeEmail>();
        servicos.AddScoped<IExpurgoDeEmails, ExpurgoDeEmails>();
        // O modo demonstração (projeto previa-completa, item 1): desligado, nada muda.
        servicos.AdicionarModoDeDemonstracao(configuracao);
        servicos.AddScoped<InicializadorDaBase>();
        servicos.AddSingleton<EsquemaDoBanco>();
        return servicos;
    }
}

/// <summary>
/// A primeira (e cada) subida: aplica as migrations e semeia o admin UMA vez. A segunda subida não
/// altera nada — a semente só roda com a tabela de usuários vazia.
/// </summary>
public sealed class InicializadorDaBase(
    DevKitPageDb db, IPasswordHasher<Usuario> hasher, IOptions<OpcoesDaSemente> semente, TimeProvider relogio,
    ILogger<InicializadorDaBase> log, EsquemaDoBanco esquema, IOptions<OpcoesDoBanco> banco,
    IOptions<OpcoesDoModoDeDemonstracao> demonstracao, IServiceProvider servicos)
{
    public async Task InicializarAsync(CancellationToken ct = default)
    {
        if (db.Database.IsSqlite())
        {
            var arquivo = SqliteNaSubida.Arquivo(db.Database.GetConnectionString());
            CriarPastaDoArquivo(arquivo);
            await MigrarSqliteAsync(arquivo, ct);
        }
        else
        {
            // As migrations versionadas são as do SQLite (a base embarcada). Num provider trocado por
            // configuração (Azure SQL), o esquema nasce do modelo — ver docs/arquitetura.md. Numa base
            // que JÁ existe o EnsureCreated não cria tabela nova: ela vem dos scripts de api/scripts/sqlserver.
            await db.Database.EnsureCreatedAsync(ct);
            // ...e o que falta de um script esquecido fica dito na subida, no /health e no erro de cada consulta.
            await esquema.VerificarAsync(db, log, ct);
        }

        // No modo demonstração, a semente versionada ANTES do admin do Seed: o admin dela já é o primeiro usuário.
        if (demonstracao.Value.Ativo)
            await servicos.GetRequiredService<SementeDeDemonstracao>().SemearAsync(ct);
        await SemearAdminAsync(ct);
        await SemearCatalogoBasicoAsync(ct);
    }

    /// <summary>
    /// O registro do catálogo BÁSICO (US #461), uma vez: é ele que a sincronia de toda máquina pede e que o admin edita e
    /// publica no site. Sem release no site, ele continua servido pelas releases do GitHub.
    /// </summary>
    private async Task SemearCatalogoBasicoAsync(CancellationToken ct)
    {
        if (await db.Catalogos.AnyAsync(c => c.Basico, ct))
            return;
        db.Catalogos.Add(new Catalogo
        {
            Slug = Contracts.V1.Catalogos.Basico,
            Nome = "Básico",
            Descricao = "Skills, Rules e fluxos que vêm com o dev.kit — de todas as empresas.",
            Basico = true,
            CriadoEmUtc = relogio.GetUtcNow().UtcDateTime,
        });
        await db.SaveChangesAsync(ct);
    }

    private async Task SemearAdminAsync(CancellationToken ct)
    {
        if (await db.Usuarios.AnyAsync(ct))
            return;

        var login = string.IsNullOrWhiteSpace(semente.Value.AdminLogin) ? "admin" : semente.Value.AdminLogin.Trim();
        var senha = semente.Value.AdminPassword;
        var gerada = string.IsNullOrWhiteSpace(senha);
        if (gerada)
            senha = GeradorDeSenha.Temporaria();

        var admin = new Usuario
        {
            Login = login,
            EhAdmin = true,
            Papel = Contracts.V1.Papeis.Admin,
            DeveTrocarSenha = true,
            CriadoEmUtc = relogio.GetUtcNow().UtcDateTime,
        };
        admin.SenhaHash = hasher.HashPassword(admin, senha);
        db.Usuarios.Add(admin);
        await db.SaveChangesAsync(ct);

        if (gerada)
        {
            // UMA vez, na subida que criou o admin: é a única forma de saber a senha sem configurá-la.
            log.LogWarning("Usuário '{Login}' criado com a senha inicial gerada: {Senha} — troque-a no primeiro acesso.", login, senha);
        }
        else
        {
            log.LogInformation("Usuário '{Login}' criado com a senha de Seed:AdminPassword — troca obrigatória no primeiro acesso.", login);
        }
    }

    /// <summary>
    /// As migrations do SQLite (API fora do ar, 16/11 — ver <see cref="SqliteNaSubida"/>): antes, a trava de um processo morto sai;
    /// depois, o journal se ajusta e o esquema é conferido como no Azure SQL — a migration perdida fica dita no log e no
    /// <c>/health</c>, e não só no 500 da rota que a usa. O log diz onde a subida está: a que travou não deixou uma linha.
    /// </summary>
    private async Task MigrarSqliteAsync(string? arquivo, CancellationToken ct)
    {
        var opcoes = banco.Value;
        log.LogInformation("Base SQLite em {Arquivo}.", arquivo ?? "memória");
        if (arquivo is not null && File.Exists(arquivo))
        {
            await db.Database.OpenConnectionAsync(ct);
            try
            {
                await SqliteNaSubida.LiberarTravaAbandonadaAsync(db.Database.GetDbConnection(), relogio.GetUtcNow(),
                    TimeSpan.FromMinutes(Math.Max(1, opcoes.TravaAbandonadaMinutos)), log, ct);
            }
            finally
            {
                await db.Database.CloseConnectionAsync();
            }
        }

        var cronometro = Stopwatch.StartNew();
        log.LogInformation("Aplicando as migrations do SQLite.");
        await db.Database.MigrateAsync(ct);
        log.LogInformation("Migrations do SQLite em dia em {Segundos:0.0} s.", cronometro.Elapsed.TotalSeconds);

        if (arquivo is not null)
        {
            await db.Database.OpenConnectionAsync(ct);
            try
            {
                await SqliteNaSubida.AjustarJournalAsync(db.Database.GetDbConnection(), opcoes.JournalDoSqlite,
                    SqliteNaSubida.EmArmazenamentoDeRede(arquivo, Environment.GetEnvironmentVariable), log, ct);
            }
            finally
            {
                await db.Database.CloseConnectionAsync();
            }
        }

        await esquema.VerificarAsync(db, log, ct);
    }

    private static void CriarPastaDoArquivo(string? arquivo)
    {
        var pasta = arquivo is null ? null : Path.GetDirectoryName(arquivo);
        if (!string.IsNullOrEmpty(pasta))
            Directory.CreateDirectory(pasta);
    }
}
