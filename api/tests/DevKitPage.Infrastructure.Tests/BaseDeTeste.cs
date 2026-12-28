using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>O envio de e-mail falso (US #425): guarda as mensagens para o teste ler o link.</summary>
public sealed class EmailsGuardados : IEnvioDeEmail
{
    public List<MensagemDeEmail> Mensagens { get; } = [];

    /// <summary>O que o "servidor" responde a cada mensagem; sem ele, tudo sai. Só o que saiu entra em <see cref="Mensagens"/>.</summary>
    public Func<MensagemDeEmail, ResultadoDoEnvioDeEmail>? Responder { get; set; }

    public Task<ResultadoDoEnvioDeEmail> EnviarAsync(MensagemDeEmail mensagem, CancellationToken ct)
    {
        var resultado = Responder?.Invoke(mensagem) ?? ResultadoDoEnvioDeEmail.Ok;
        if (resultado.Enviado)
        {
            lock (Mensagens)
                Mensagens.Add(mensagem);
        }

        return Task.FromResult(resultado);
    }

    /// <summary>O token do último link de definir a senha mandado ao e-mail.</summary>
    public string TokenPara(string email) => Token(email, "/definir-senha?token=");

    /// <summary>O token do último link de baixar o teste mandado ao e-mail.</summary>
    public string TokenDoDownloadPara(string email) => Token(email, "/baixar?token=");

    private string Token(string email, string marca)
    {
        var texto = Mensagens.Last(m => m.Para == email).Texto;
        var inicio = texto.IndexOf(marca, StringComparison.Ordinal) + marca.Length;
        var fim = texto.IndexOfAny([' ', '\n', '\r'], inicio);
        return Uri.UnescapeDataString(texto[inicio..(fim < 0 ? texto.Length : fim)]);
    }
}

/// <summary>Um relógio que o teste move.</summary>
public sealed class RelogioDeTeste(DateTimeOffset agora) : TimeProvider
{
    public DateTimeOffset Agora { get; set; } = agora;

    public override DateTimeOffset GetUtcNow() => Agora;
}

/// <summary>
/// Uma base SQLite NOVA num arquivo temporário, com a composição de verdade (as migrations, a
/// semente e os serviços) — o mesmo caminho da API, sem o HTTP.
/// </summary>
public sealed class BaseDeTeste : IAsyncDisposable
{
    private readonly string _arquivo = Path.Combine(Path.GetTempPath(), $"devkitpage-{Guid.NewGuid():N}.db");

    public RelogioDeTeste Relogio { get; } = new(new DateTimeOffset(2026, 10, 3, 12, 0, 0, TimeSpan.Zero));

    public ServiceProvider Servicos { get; }

    /// <param name="trocar">Registros que valem por cima da composição (o último vale): a fila falsa da conversa, por exemplo.</param>
    public BaseDeTeste(Dictionary<string, string?>? configuracao = null, Action<IServiceCollection>? trocar = null)
    {
        var valores = new Dictionary<string, string?>
        {
            ["ConnectionStrings:DevKitPage"] = $"Data Source={_arquivo}",
            ["Seed:AdminPassword"] = "senhaInicial2026",
            ["Telemetria:RetencaoDias"] = "30",
            // Sem a URL do site o e-mail com link não sai (assinaturas-e-leads, item 1).
            ["Conta:UrlDoSite"] = "https://site.test",
            // Sem o remetente próprio o envio não está configurado, e a fila espera (doc-user, item 3).
            ["Email:Remetente"] = "dev.kit <nao-responda@site.test>",
        };
        foreach (var (chave, valor) in configuracao ?? new())
            valores[chave] = valor;

        Conexao = valores["ConnectionStrings:DevKitPage"]!;

        var cfg = new ConfigurationBuilder().AddInMemoryCollection(valores).Build();
        var servicos = new ServiceCollection().AddLogging().AddSingleton<IConfiguration>(cfg);
        servicos.AddSingleton<TimeProvider>(Relogio);
        servicos.AdicionarInfraestrutura(cfg);
        // O e-mail falso (US #425) depois da composição: o registro de verdade é TryAdd, e o último vale.
        servicos.AddSingleton<IEnvioDeEmail>(Emails);
        trocar?.Invoke(servicos);
        Servicos = servicos.BuildServiceProvider();
    }

    /// <summary>Os e-mails que a infraestrutura "mandou" (US #425).</summary>
    public EmailsGuardados Emails { get; } = new();

    public async Task InicializarAsync()
    {
        using var escopo = Servicos.CreateScope();
        await escopo.ServiceProvider.GetRequiredService<InicializadorDaBase>().InicializarAsync();
    }

    /// <summary>Executa com um escopo novo (um DbContext novo), como cada requisição da API.</summary>
    public async Task<T> ComAsync<T>(Func<IServiceProvider, Task<T>> acao)
    {
        using var escopo = Servicos.CreateScope();
        return await acao(escopo.ServiceProvider);
    }

    /// <summary>A chave atual de cada máquina registrada aqui — o registro de novo a apresenta, como o dev.kit.</summary>
    public Dictionary<string, string> Chaves { get; } = new(StringComparer.Ordinal);

    /// <summary>
    /// Registra uma máquina (com a adesão à empresa, quando há código) e devolve o id interno. A que já
    /// foi registrada aqui se registra de novo com a chave atual.
    /// </summary>
    public async Task<int> MaquinaAsync(string maquinaId, string? codigoEmpresa = null, string? colaborador = null)
    {
        // (o registro devolve nulo quando recusado: a máquina existe e a chave não confere)
        var registro = await ComAsync(sp => sp.GetRequiredService<IMaquinas>()
            .RegistrarAsync(maquinaId, "1.4.0", codigoEmpresa, colaborador, Chaves.GetValueOrDefault(maquinaId), peloAdmin: false, default));
        Chaves[maquinaId] = registro?.Chave ?? throw new InvalidOperationException($"O registro de {maquinaId} foi recusado.");
        return await ComAsync(sp => sp.GetRequiredService<DevKitPageDb>().Maquinas
            .Where(m => m.MaquinaId == maquinaId).Select(m => m.Id).SingleAsync());
    }

    public static TelemetryEventV1 Evento(string id, string tipo, DateTimeOffset em, int quantidade = 1, long? valor = null, string detalhe = "")
        => new(id, tipo, "s1", quantidade, valor, detalhe, em);

    /// <summary>Uma exceção não classificada (US #381), com o trace e a assinatura que o dev.kit manda.</summary>
    public static TelemetryEventV1 Excecao(string id, DateTimeOffset em, string assinatura, string trace)
        => new(id, TiposDeEvento.ExcecaoNaoClassificada, "s1", 1, null, assinatura, em, trace, assinatura);

    /// <summary>
    /// As colunas de uma tabela no <c>CREATE TABLE</c> que o EnsureCreated faria no SQL Server, a partir
    /// do MESMO modelo — o que cada script de <c>api/scripts/sqlserver</c> tem de repetir.
    /// </summary>
    public static IReadOnlyList<string> ColunasNoSqlServer(string tabela)
    {
        var opcoes = new DbContextOptionsBuilder<DevKitPageDb>().UseSqlServer("Server=.;Database=modelo").Options;
        using var db = new DevKitPageDb(opcoes);
        var doModelo = db.Database.GenerateCreateScript();
        var bloco = doModelo[doModelo.IndexOf($"CREATE TABLE [{tabela}]", StringComparison.Ordinal)..];
        bloco = bloco[..bloco.IndexOf(");", StringComparison.Ordinal)];
        return bloco.Split('\n').Select(l => l.Trim().TrimEnd(',')).Where(l => l.StartsWith('[')).ToList();
    }

    /// <summary>O texto de um script versionado, achado subindo da pasta do teste até a raiz da API.</summary>
    public static string ScriptDoAzureSql(string nome)
    {
        for (var pasta = new DirectoryInfo(AppContext.BaseDirectory); pasta is not null; pasta = pasta.Parent)
        {
            var arquivo = Path.Combine(pasta.FullName, "scripts", "sqlserver", nome);
            if (File.Exists(arquivo))
                return File.ReadAllText(arquivo);
        }

        throw new FileNotFoundException($"api/scripts/sqlserver/{nome} não encontrado.");
    }

    /// <summary>
    /// Solta o arquivo da base (as conexões guardadas no pool dela). Só o pool DESTA conexão: o ClearAllPools vale para o processo
    /// inteiro e derruba a conexão em uso de um teste em paralelo.
    /// </summary>
    public static void LimparPool(string conexaoComABase)
    {
        using var conexao = new SqliteConnection(conexaoComABase);
        SqliteConnection.ClearPool(conexao);
    }

    /// <summary>A conexão em uso: a da base própria ou a que o teste passou na configuração.</summary>
    public string Conexao { get; }

    public async ValueTask DisposeAsync()
    {
        await Servicos.DisposeAsync();
        LimparPool(Conexao);
        try { File.Delete(_arquivo); } catch (IOException) { }
    }
}

/// <summary>
/// O usuário gravado numa base migrada só até uma migration ANTERIOR (os testes de migração): pelo SQL do esquema de então —
/// o modelo de agora tem colunas que aquela base ainda não tem (o <c>Plano</c> do projeto sync) e não pode gravá-lo. As colunas são
/// as que existem desde a Us687/UltimoLogin, anteriores a todas as migrations-alvo desses testes.
/// </summary>
public static class UsuarioDaBaseAntiga
{
    public static async Task<int> InserirAsync(DevKitPageDb db, string login, string papel = "dev", int? empresaId = null, string senhaHash = "")
    {
        var criado = DateTime.UtcNow;
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO Usuarios (Login, SenhaHash, EhAdmin, Nome, Email, Papel, EmpresaId, BloqueadoPeloAdmin, DeveTrocarSenha, FalhasSeguidas,
                CriadoEmUtc, LicencaSemPrazo, LicencaTipo)
            VALUES ({login}, {senhaHash}, 0, '', '', {papel}, {empresaId}, 0, 0, 0, {criado}, 0, '')
            """);
        return await db.Database.SqlQuery<int>($"SELECT Id AS Value FROM Usuarios WHERE Login = {login}").SingleAsync();
    }
}
