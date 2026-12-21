using System.Buffers.Binary;
using System.IO.Compression;
using System.Security.Cryptography;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DevKitPage.Infrastructure;

/// <summary>
/// O modo demonstração na composição (projeto previa-completa, item 1): com <c>Demo:Ativo</c>, as integrações externas
/// ficam SIMULADAS por cima de qualquer configuração — o e-mail vai ao log, o checkout é o simulado, a fila do controle
/// remoto é a simulada, o design e os artefatos vão para o disco, o key ring fica na pasta — e a licença é assinada com uma
/// chave Ed25519 EFÊMERA, gerada na subida (nunca a de produção, mesmo que alguém a passe). Ver docs/previa-local.md.
/// </summary>
public static class ModoDeDemonstracao
{
    public static IServiceCollection AdicionarModoDeDemonstracao(this IServiceCollection servicos, IConfiguration configuracao)
    {
        servicos.Configure<OpcoesDoModoDeDemonstracao>(configuracao.GetSection(OpcoesDoModoDeDemonstracao.Secao));
        servicos.AddSingleton<ChaveEfemeraDaDemonstracao>();
        servicos.AddScoped<SementeDeDemonstracao>();

        servicos.AddOptions<OpcoesDeLicenca>().PostConfigure<IOptions<OpcoesDoModoDeDemonstracao>, ChaveEfemeraDaDemonstracao>(
            (licenca, demo, chave) => { if (demo.Value.Ativo) licenca.ChavePrivada = chave.Semente; });
        servicos.AddOptions<OpcoesDeEmail>().PostConfigure<IOptions<OpcoesDoModoDeDemonstracao>>(
            (email, demo) => { if (demo.Value.Ativo) email.Host = string.Empty; });
        servicos.AddOptions<OpcoesDePagamento>().PostConfigure<IOptions<OpcoesDoModoDeDemonstracao>>((pagamento, demo) =>
        {
            if (!demo.Value.Ativo)
                return;
            pagamento.UrlDoCheckout = string.Empty;
            pagamento.UrlDoPortal = string.Empty;
        });
        // (pagamento-asaas) O gateway também fica de fora: sem a chave, o checkout é o simulado, mesmo que a do sandbox venha.
        servicos.AddOptions<OpcoesDoAsaas>().PostConfigure<IOptions<OpcoesDoModoDeDemonstracao>>((asaas, demo) =>
        {
            if (!demo.Value.Ativo)
                return;
            asaas.ApiKey = string.Empty;
            asaas.TokenDoWebhook = string.Empty;
        });
        servicos.AddOptions<OpcoesDoRemoto>().PostConfigure<IOptions<OpcoesDoModoDeDemonstracao>>(
            (remoto, demo) => { if (demo.Value.Ativo) remoto.Fila = OpcoesDoRemoto.FilaSimulada; });
        servicos.AddOptions<OpcoesDoDesign>().PostConfigure<IOptions<OpcoesDoModoDeDemonstracao>>(
            (design, demo) => { if (demo.Value.Ativo) design.Armazem = OpcoesDoDesign.Disco; });
        servicos.AddOptions<OpcoesDosArtefatos>().PostConfigure<IOptions<OpcoesDoModoDeDemonstracao>>(
            (artefatos, demo) => { if (demo.Value.Ativo) artefatos.Armazem = OpcoesDoDesign.Disco; });
        servicos.AddOptions<OpcoesDaProtecaoDeDados>().PostConfigure<IOptions<OpcoesDoModoDeDemonstracao>>((protecao, demo) =>
        {
            if (!demo.Value.Ativo)
                return;
            protecao.Blob = string.Empty;
            protecao.ChaveDoCofre = string.Empty;
        });
        return servicos;
    }

    /// <summary>
    /// A recusa na subida: com o modo ligado em Production ou fora do SQLite, a API NÃO sobe — o motivo vai ao log (crítico)
    /// e à exceção. Com o modo ligado e aceito, o aviso de que a API está em demonstração fica no log.
    /// </summary>
    public static void Validar(IServiceProvider provedor, IHostEnvironment ambiente, ILogger log)
    {
        var demo = provedor.GetRequiredService<IOptions<OpcoesDoModoDeDemonstracao>>().Value;
        var banco = provedor.GetRequiredService<IOptions<OpcoesDoBanco>>().Value;
        var motivo = RegrasDoModoDeDemonstracao.MotivoDaRecusa(demo.Ativo, ambiente.EnvironmentName, banco.Provider);
        if (motivo.Length > 0)
        {
            log.LogCritical("{Motivo}", motivo);
            throw new InvalidOperationException(motivo);
        }

        if (demo.Ativo)
            log.LogWarning(
                "MODO DEMONSTRAÇÃO ligado ({Ambiente}): semente com contas de senha conhecida, licença com chave efêmera, e-mail no log e checkout simulado. Nunca use esta base fora da prévia local.",
                ambiente.EnvironmentName);
    }
}

/// <summary>A semente Ed25519 da licença no modo demonstração: gerada UMA vez por processo, e nunca gravada.</summary>
public sealed class ChaveEfemeraDaDemonstracao
{
    public string Semente { get; } = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
}

/// <summary>
/// A semente de demonstração, versionada e IDEMPOTENTE (rodar de novo não duplica nada): as contas de
/// <see cref="RegrasDoModoDeDemonstracao.Contas"/> sem troca de senha obrigatória (só neste modo), a empresa de demonstração
/// com a gestora e um dev, o Pro (assinante individual) com um projeto em ondas e um design de exemplo, o usuário gratuito e um
/// relato — o bastante para cada rota do site abrir com conteúdo. Cada parte é procurada pela sua chave natural (o login, o
/// nome da empresa, o slug, o número da versão e o hash do PNG, o texto do relato) antes de ser criada.
/// </summary>
public sealed class SementeDeDemonstracao(
    DevKitPageDb db, IPasswordHasher<Usuario> hasher, TimeProvider relogio, IDesignDaEmpresa design,
    IProjetosCompartilhados projetos, ILogger<SementeDeDemonstracao> log)
{
    /// <summary>O texto do relato de exemplo (a chave dele na idempotência).</summary>
    public const string TextoDoRelato = "Demonstração: o Board poderia mostrar o tempo de cada etapa da task.";

    public async Task SemearAsync(CancellationToken ct = default)
    {
        var agora = relogio.GetUtcNow().UtcDateTime;
        var empresa = await EmpresaAsync(RegrasDoModoDeDemonstracao.Empresa, "Empresarial", 10, individual: false, assinatura: "", agora, ct);
        var individual = await EmpresaAsync("Pro Demonstração", "individual-anual", 1, individual: true,
            assinatura: RegrasDoModoDeDemonstracao.AssinaturaDoPro, agora, ct);

        var contas = RegrasDoModoDeDemonstracao.Contas.ToDictionary(c => c.Login, StringComparer.Ordinal);
        // (projeto sync) O plano é do usuário: só o Pro abre o controle remoto, os Projetos e o Design; os demais ficam no Básico,
        // o padrão do cadastro (o admin acessa tudo pelo papel).
        await ContaAsync(contas["admin"], "Admin da demonstração", null, PlanosV1.Basico, agora, ct);
        await ContaAsync(contas["gestora.demo"], "Gestora Demonstração", empresa, PlanosV1.Basico, agora, ct);
        var dev = await ContaAsync(contas["dev.demo"], "Dev Demonstração", empresa, PlanosV1.Basico, agora, ct);
        var pro = await ContaAsync(contas["pro.demo"], "Pro Demonstração", individual, PlanosV1.Pro, agora, ct);
        await ContaAsync(contas["gratis.demo"], "Gratuito Demonstração", null, PlanosV1.Basico, agora, ct);
        await PrecosAsync(agora, ct);

        // O Pro assina: a licença de assinante válida (o gratuito fica sem nenhuma, como quem nunca abriu o dev.kit).
        if (pro.LicencaTipo != TiposDeLicenca.Assinatura)
        {
            pro.LicencaTipo = TiposDeLicenca.Assinatura;
            pro.LicencaValidaAteUtc = agora.AddDays(365);
            pro.LicencaAlteradaEmUtc = agora;
        }

        await db.SaveChangesAsync(ct);
        await RelatoAsync(dev, agora, ct);
        var escopoDoPro = new EscopoDoDesign(pro.Id, pro.EmpresaId, EhGestor: false);
        await ProjetoDoProAsync(escopoDoPro, ct);
        await DesignDoProAsync(escopoDoPro, ct);
        log.LogInformation("Semente de demonstração em dia: {Contas} contas ({Logins}).", contas.Count, string.Join(", ", contas.Keys));
    }

    private async Task<Empresa> EmpresaAsync(string nome, string plano, int assentos, bool individual, string assinatura, DateTime agora, CancellationToken ct)
    {
        var existente = await db.Empresas.FirstOrDefaultAsync(e => e.Nome == nome, ct);
        if (existente is not null)
            return existente;
        var codigo = CodigoDeAdesao.Gerar();
        while (await db.Empresas.AnyAsync(e => e.CodigoDeAdesao == codigo, ct))
            codigo = CodigoDeAdesao.Gerar();
        var empresa = new Empresa
        {
            Nome = nome, Plano = plano, Assentos = assentos, CodigoDeAdesao = codigo, CriadaEmUtc = agora, Individual = individual,
            AssinaturaExterna = assinatura, Segmento = "Demonstração", Cidade = "Local", Uf = "SP",
        };
        db.Empresas.Add(empresa);
        await db.SaveChangesAsync(ct);
        return empresa;
    }

    /// <summary>
    /// A conta pelo login: criada com a senha fixa da demonstração, ou, se já existe (a segunda subida, ou o admin do
    /// <c>Seed</c>), realinhada a ela — o papel, a empresa, a senha e SEM a troca obrigatória (só neste modo).
    /// </summary>
    private async Task<Usuario> ContaAsync(ContaDeDemonstracaoV1 conta, string nome, Empresa? empresa, string plano, DateTime agora, CancellationToken ct)
    {
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Login == conta.Login, ct);
        if (usuario is null)
        {
            usuario = new Usuario { Login = conta.Login, CriadoEmUtc = agora };
            db.Usuarios.Add(usuario);
        }

        usuario.Nome = nome;
        usuario.Email = $"{conta.Login}@demo.invalid";
        usuario.Papel = conta.Papel;
        usuario.EhAdmin = conta.Papel == Papeis.Admin;
        usuario.EmpresaId = empresa?.Id;
        usuario.Plano = plano;
        usuario.DeveTrocarSenha = false;
        usuario.BloqueadoPeloAdmin = false;
        usuario.FalhasSeguidas = 0;
        usuario.BloqueadoAteUtc = null;
        if (string.IsNullOrEmpty(usuario.SenhaHash)
            || hasher.VerifyHashedPassword(usuario, usuario.SenhaHash, conta.Senha) == PasswordVerificationResult.Failed)
            usuario.SenhaHash = hasher.HashPassword(usuario, conta.Senha);
        return usuario;
    }

    /// <summary>
    /// (projeto sync) Os preços de cada plano e periodicidade, para o checkout simulado e a aba Planos do admin: só os que faltam
    /// (pela chave plano + periodicidade), sem reescrever o que o admin da prévia mudou.
    /// </summary>
    private async Task PrecosAsync(DateTime agora, CancellationToken ct)
    {
        foreach (var (plano, periodicidade, valor) in RegrasDoModoDeDemonstracao.Precos)
        {
            if (await db.PrecosDosPlanos.AnyAsync(p => p.Plano == plano && p.Periodicidade == periodicidade, ct))
                continue;
            db.PrecosDosPlanos.Add(new PrecoDePlano { Plano = plano, Periodicidade = periodicidade, Valor = valor, AlteradoEmUtc = agora, AlteradoPor = "admin" });
        }

        await db.SaveChangesAsync(ct);
    }

    private async Task RelatoAsync(Usuario autor, DateTime agora, CancellationToken ct)
    {
        if (await db.Relatos.AnyAsync(r => r.Texto == TextoDoRelato, ct))
            return;
        db.Relatos.Add(new Relato
        {
            UsuarioId = autor.Id, EmpresaId = autor.EmpresaId, Categoria = CategoriasDeRelato.Sugestao, Texto = TextoDoRelato,
            Contexto = "{\"origem\":\"semente de demonstração\"}", VersaoDevKit = "demo", ChaveDoCliente = "demo-relato-1",
            Estado = EstadosDeRelato.Novo, CriadoEmUtc = agora, AtualizadoEmUtc = agora,
        });
        await db.SaveChangesAsync(ct);
    }

    private async Task ProjetoDoProAsync(EscopoDoDesign escopo, CancellationToken ct)
    {
        if ((await projetos.ListarAsync(escopo, null, null, ct)).Any(p => p.Slug == RegrasDoModoDeDemonstracao.ProjetoDoPro))
            return;
        var repositorio = RegrasDoModoDeDemonstracao.RepositorioDoPro;
        var branch = $"feature/dev/projeto-{RegrasDoModoDeDemonstracao.ProjetoDoPro}";
        var envio = new EnvioDeProjetoV1(
            RegrasDoModoDeDemonstracao.ProjetoDoPro, "Portal de demonstração", NiveisDeConvencao.Usuario, null, [repositorio], branch,
            false, "Projeto de exemplo da semente de demonstração: um portal com login, painel e relatório.", [], true, 2,
            "develop", "aprovado", null,
            [
                new(1, "Login e sessão", "Tela de login com a sessão do portal.", "", [repositorio], ["Login"], [], 1, 0, "integrado",
                    Branch: $"{branch}-item-1"),
                new(2, "Painel inicial", "O painel com os indicadores do dia.", "", [repositorio], ["Painel"], [1], 2, 0, "rodando",
                    Branch: $"{branch}-item-2"),
                new(3, "Relatório mensal", "O relatório exportável do mês.", "", [repositorio], ["Relatório"], [2], 3, 0, "planejado"),
            ]);
        var gravacao = await projetos.GravarAsync(escopo, null, envio, ct);
        if (gravacao.Projeto is null)
            throw new InvalidOperationException($"A semente de demonstração não gravou o projeto do Pro ({gravacao.Status}): {gravacao.Mensagem}");
    }

    private async Task DesignDoProAsync(EscopoDoDesign escopo, CancellationToken ct)
    {
        var png = ImagemDeExemplo.Png();
        var envio = new EnvioDeVersaoDeDesign(
            RegrasDoModoDeDemonstracao.RepositorioDoPro, NiveisDeConvencao.Empresa, null, RegrasDoModoDeDemonstracao.TelaDoPro,
            "Painel inicial", "em-andamento", 1, DesignV1.Captura, null, "light", "web", "/painel", "develop", "", "Captura de exemplo da semente.",
            DesignV1.AutorUsuario, "", new DateTimeOffset(2026, 12, 18, 0, 0, 0, TimeSpan.Zero));
        var erro = RegrasDoDesign.Validar(envio, png);
        if (erro.Length > 0)
            throw new InvalidOperationException($"A semente de demonstração tem um design inválido: {erro}");
        // Idempotente pelo serviço: o mesmo PNG no mesmo número volta como Repetida.
        var resultado = await design.EnviarAsync(escopo, envio, png, ct);
        if (resultado.Situacao is not (SituacaoDoEnvio.Nova or SituacaoDoEnvio.Repetida))
            throw new InvalidOperationException($"A semente de demonstração não gravou o design do Pro ({resultado.Situacao}): {resultado.Mensagem}");
    }
}

/// <summary>
/// O PNG do design de exemplo, gerado (sem arquivo binário no repositório) e DETERMINÍSTICO — o mesmo hash a cada subida, o
/// que torna o envio idempotente: um esboço de tela com a barra do topo, o menu e três cartões.
/// </summary>
public static class ImagemDeExemplo
{
    public const int Largura = 640;
    public const int Altura = 400;

    public static byte[] Png()
    {
        var linhas = new byte[Altura * (1 + Largura * 3)];
        for (var y = 0; y < Altura; y++)
        {
            var inicio = y * (1 + Largura * 3);
            linhas[inicio] = 0; // filtro "none"
            for (var x = 0; x < Largura; x++)
            {
                var (r, g, b) = Cor(x, y);
                var p = inicio + 1 + x * 3;
                linhas[p] = r;
                linhas[p + 1] = g;
                linhas[p + 2] = b;
            }
        }

        using var saida = new MemoryStream();
        saida.Write([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
        var cabecalho = new byte[13];
        BinaryPrimitives.WriteInt32BigEndian(cabecalho, Largura);
        BinaryPrimitives.WriteInt32BigEndian(cabecalho.AsSpan(4), Altura);
        cabecalho[8] = 8; // bits por canal
        cabecalho[9] = 2; // RGB
        Bloco(saida, "IHDR", cabecalho);
        using (var comprimido = new MemoryStream())
        {
            using (var zlib = new ZLibStream(comprimido, CompressionLevel.Optimal, leaveOpen: true))
                zlib.Write(linhas);
            Bloco(saida, "IDAT", comprimido.ToArray());
        }

        Bloco(saida, "IEND", []);
        return saida.ToArray();
    }

    private static (byte, byte, byte) Cor(int x, int y)
    {
        if (y < 48)
            return (0x1F, 0x29, 0x37); // o topo
        if (x < 140)
            return (0xF3, 0xF4, 0xF6); // o menu
        for (var i = 0; i < 3; i++)
        {
            var esquerda = 164 + i * 156;
            if (x >= esquerda && x < esquerda + 140 && y >= 80 && y < 200)
                return y < 92 ? ((byte)0x25, (byte)0x63, (byte)0xEB) : ((byte)0xFF, (byte)0xFF, (byte)0xFF);
        }

        return x >= 164 && x < 616 && y >= 224 && y < 372 ? ((byte)0xFF, (byte)0xFF, (byte)0xFF) : ((byte)0xE5, (byte)0xE7, (byte)0xEB);
    }

    private static void Bloco(Stream saida, string tipo, byte[] dados)
    {
        Span<byte> numero = stackalloc byte[4];
        BinaryPrimitives.WriteInt32BigEndian(numero, dados.Length);
        saida.Write(numero);
        var tipoEDados = new byte[4 + dados.Length];
        System.Text.Encoding.ASCII.GetBytes(tipo, tipoEDados);
        dados.CopyTo(tipoEDados, 4);
        saida.Write(tipoEDados);
        BinaryPrimitives.WriteUInt32BigEndian(numero, Crc32(tipoEDados));
        saida.Write(numero);
    }

    private static uint Crc32(byte[] dados)
    {
        var crc = 0xFFFFFFFFu;
        foreach (var b in dados)
        {
            crc ^= b;
            for (var k = 0; k < 8; k++)
                crc = (crc & 1) != 0 ? 0xEDB88320u ^ (crc >> 1) : crc >> 1;
        }

        return ~crc;
    }
}
