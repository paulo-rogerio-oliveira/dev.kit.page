using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace DevKitPage.Api;

/// <summary>
/// As DUAS autenticações da API, separadas de propósito: o USUÁRIO do dashboard entra por JWT
/// (login e senha), e a MÁQUINA do dev.kit entra pela chave no cabeçalho <c>X-Machine-Key</c>. A
/// ingestão aceita só a segunda — um JWT de usuário não ingere, e uma chave de máquina não lê o
/// dashboard.
/// </summary>
public static class Seguranca
{
    /// <summary>A claim do token emitido para quem ainda tem de trocar a senha.</summary>
    public const string ClaimTrocaPendente = "troca_pendente";

    /// <summary>A política da troca de senha: basta estar autenticado (mesmo com a troca pendente).</summary>
    public const string PoliticaAutenticado = "Autenticado";

    /// <summary>A política da ingestão: só a chave da máquina.</summary>
    public const string PoliticaMaquina = "Maquina";

    /// <summary>
    /// A política do que é só do admin (US #381): as empresas, os pedidos de demonstração e a reação
    /// aos erros. Inclui a regra da troca pendente, porque substitui a política padrão.
    /// </summary>
    public const string PoliticaAdmin = "Admin";

    /// <summary>
    /// A política do painel (<c>/api/dashboard</c>, US #405): o admin e o gestor, sem troca pendente. O dev
    /// (o usuário do dev.kit) entra no app e baixa a versão, mas recebe 403 aqui — a regra mora no
    /// <see cref="Papeis.EntraNoPainel"/>, e o <see cref="EscopoDoPainel"/> dele também é nulo (defesa em dobro).
    /// </summary>
    public const string PoliticaPainel = "Painel";

    /// <summary>A claim da empresa do gestor (US #381) — o <see cref="EscopoDoPainel"/> sai dela e do papel.</summary>
    public const string ClaimEmpresa = "empresa";

    /// <summary>
    /// A política das rotas que o SERVIÇO do dev.kit chama no controle remoto (remote-control-v3 item 9): o JWT do usuário, como
    /// sempre, OU o token da máquina (<see cref="TokenDaMaquina"/>), que só abre estas. Sem troca de senha pendente.
    /// </summary>
    public const string PoliticaRemotoDaMaquina = "RemotoDaMaquina";

    public static IServiceCollection AdicionarSeguranca(this IServiceCollection servicos, IHostEnvironment ambiente)
    {
        // Sem segredo configurado FORA de Production, um segredo efêmero (os tokens morrem na
        // reinicialização — é desenvolvimento). Em Production a API se recusa a subir: ver ValidarSegredo.
        servicos.PostConfigure<OpcoesDeAutenticacao>(opcoes =>
        {
            if (!ambiente.IsProduction() && (opcoes.Segredo?.Length ?? 0) < OpcoesDeAutenticacao.TamanhoMinimoDoSegredo)
                opcoes.Segredo = Convert.ToBase64String(RandomNumberGenerator.GetBytes(48));
        });

        servicos.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer()
            .AddJwtBearer(TokenDaMaquina.Esquema)
            .AddScheme<AuthenticationSchemeOptions, AutenticacaoDeMaquina>(AutenticacaoDeMaquina.Esquema, _ => { });

        servicos.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
            .Configure<IOptions<OpcoesDeAutenticacao>>((jwt, opcoes) =>
            {
                jwt.MapInboundClaims = false;
                jwt.TokenValidationParameters = Parametros(opcoes.Value);
            });

        // O token da máquina tem OUTRA audiência: o esquema padrão o recusa em toda rota, e só a PoliticaRemotoDaMaquina o
        // lê por este esquema — que confere a cada chamada se o vínculo ainda vale (a revogação é imediata).
        servicos.AddOptions<JwtBearerOptions>(TokenDaMaquina.Esquema)
            .Configure<IOptions<OpcoesDeAutenticacao>>((jwt, opcoes) =>
            {
                jwt.MapInboundClaims = false;
                jwt.TokenValidationParameters = Parametros(opcoes.Value);
                jwt.TokenValidationParameters.ValidAudience = TokenDaMaquina.Audiencia(opcoes.Value);
                jwt.Events = new JwtBearerEvents { OnTokenValidated = TokenDaMaquina.ConferirVinculoAsync };
            });

        servicos.AddAuthorizationBuilder()
            // TUDO exige usuário autenticado e SEM troca de senha pendente, a menos que diga o contrário.
            .SetFallbackPolicy(new AuthorizationPolicyBuilder(JwtBearerDefaults.AuthenticationScheme)
                .RequireAuthenticatedUser()
                .RequireAssertion(c => !c.User.HasClaim(ClaimTrocaPendente, "true"))
                .Build())
            .AddPolicy(PoliticaAutenticado, p => p.AddAuthenticationSchemes(JwtBearerDefaults.AuthenticationScheme).RequireAuthenticatedUser())
            .AddPolicy(PoliticaAdmin, p => p.AddAuthenticationSchemes(JwtBearerDefaults.AuthenticationScheme)
                .RequireAuthenticatedUser()
                .RequireRole(Papeis.Admin)
                .RequireAssertion(c => !c.User.HasClaim(ClaimTrocaPendente, "true")))
            .AddPolicy(PoliticaPainel, p => p.AddAuthenticationSchemes(JwtBearerDefaults.AuthenticationScheme)
                .RequireAuthenticatedUser()
                .RequireAssertion(c => !c.User.HasClaim(ClaimTrocaPendente, "true") && Papeis.EntraNoPainel(c.User.FindFirstValue("role"))))
            .AddPolicy(PoliticaMaquina, p => p.AddAuthenticationSchemes(AutenticacaoDeMaquina.Esquema).RequireClaim(AutenticacaoDeMaquina.ClaimDaMaquina))
            .AddPolicy(PoliticaRemotoDaMaquina, p => p.AddAuthenticationSchemes(JwtBearerDefaults.AuthenticationScheme, TokenDaMaquina.Esquema)
                .RequireAuthenticatedUser()
                .RequireAssertion(c => !c.User.HasClaim(ClaimTrocaPendente, "true")));

        servicos.AddSingleton<EmissorDeToken>();
        servicos.AdicionarAutomacaoDoCatalogo();
        return servicos;
    }

    /// <summary>Recusa subir em Production sem um segredo JWT de verdade (Key Vault, variável de ambiente).</summary>
    public static void ValidarSegredo(IServiceProvider provedor, IHostEnvironment ambiente)
    {
        var segredo = provedor.GetRequiredService<IOptions<OpcoesDeAutenticacao>>().Value.Segredo ?? string.Empty;
        if (ambiente.IsProduction() && segredo.Length < OpcoesDeAutenticacao.TamanhoMinimoDoSegredo)
            throw new InvalidOperationException(
                $"Jwt:Segredo não configurado (mínimo {OpcoesDeAutenticacao.TamanhoMinimoDoSegredo} caracteres): em Production ele vem do Key Vault ou da variável Jwt__Segredo.");
    }

    public static TokenValidationParameters Parametros(OpcoesDeAutenticacao opcoes) => new()
    {
        ValidateIssuer = true,
        ValidIssuer = opcoes.Emissor,
        ValidateAudience = true,
        ValidAudience = opcoes.Audiencia,
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = Chave(opcoes),
        ValidateLifetime = true,
        ClockSkew = TimeSpan.Zero, // o token vencido é vencido: a web volta ao login na hora
        NameClaimType = JwtRegisteredClaimNames.Name,
        RoleClaimType = "role",
    };

    public static SymmetricSecurityKey Chave(OpcoesDeAutenticacao opcoes) => new(Encoding.UTF8.GetBytes(opcoes.Segredo));

    /// <summary>
    /// O admin numa rota ANÔNIMA que muda a resposta para ele (o registro de máquina, os catálogos, os preços): o mesmo critério
    /// da <see cref="PoliticaAdmin"/> — o JWT do usuário validado pelo esquema padrão, o papel <c>admin</c> e sem a troca de senha
    /// pendente. O token da máquina (outra audiência) e o token torto não chegam aqui como autenticados.
    /// </summary>
    public static bool EhAdmin(ClaimsPrincipal quem)
        => quem.Identity?.IsAuthenticated == true && quem.IsInRole(Papeis.Admin) && !quem.HasClaim(ClaimTrocaPendente, "true");

    /// <summary>O id do usuário do token.</summary>
    public static int? UsuarioId(ClaimsPrincipal usuario)
        => int.TryParse(usuario.FindFirstValue(JwtRegisteredClaimNames.Sub), out var id) ? id : null;

    /// <summary>
    /// O escopo do painel de quem fez a requisição (US #381), das claims <c>role</c> e
    /// <see cref="ClaimEmpresa"/>. Nulo é token sem escopo válido — a rota responde 403.
    /// </summary>
    public static EscopoDoPainel? Escopo(ClaimsPrincipal usuario)
        => EscopoDoPainel.DasClaims(usuario.FindFirstValue("role"), usuario.FindFirstValue(ClaimEmpresa));

    /// <summary>
    /// O escopo da EMPRESA de quem fez a requisição (US #425) — o do catálogo da empresa e da gestão dela. Nulo é quem
    /// não tem empresa (o admin, um token torto): a rota responde 403.
    /// </summary>
    public static EscopoDaEmpresa? EscopoDaEmpresa(ClaimsPrincipal usuario)
        => Core.EscopoDaEmpresa.DasClaims(usuario.FindFirstValue("role"), usuario.FindFirstValue(ClaimEmpresa), usuario.FindFirstValue(JwtRegisteredClaimNames.Sub));

    /// <summary>
    /// O escopo do DESIGN de quem fez a requisição (US #669): todo usuário autenticado tem um — sem empresa, o design
    /// dele fica no nível usuário. Nulo só para o token sem usuário.
    /// </summary>
    public static EscopoDoDesign? EscopoDoDesign(ClaimsPrincipal usuario)
        => Core.EscopoDoDesign.DasClaims(usuario.FindFirstValue("role"), usuario.FindFirstValue(ClaimEmpresa), usuario.FindFirstValue(JwtRegisteredClaimNames.Sub));
}

/// <summary>Emite o JWT do usuário.</summary>
public sealed class EmissorDeToken(IOptions<OpcoesDeAutenticacao> opcoes, TimeProvider relogio, IOptions<OpcoesDeLicenca>? licencas = null)
{
    public LoginResponse Emitir(Usuario usuario)
    {
        var cfg = opcoes.Value;
        var agora = relogio.GetUtcNow();
        var expira = agora.AddMinutes(Math.Max(1, cfg.ExpiracaoMinutos));

        var claims = new Dictionary<string, object>
        {
            [JwtRegisteredClaimNames.Sub] = usuario.Id.ToString(System.Globalization.CultureInfo.InvariantCulture),
            [JwtRegisteredClaimNames.Name] = usuario.Login,
        };
        // O papel (US #381): o admin semeado continua "admin" pelo EhAdmin; o gestor leva a empresa — e, desde a
        // US #425, o dev também (o catálogo da empresa e a conta são dela). O painel continua fechado ao dev pela
        // PoliticaPainel e pelo EscopoDoPainel, que é nulo para ele com ou sem a claim.
        var papel = usuario.EhAdmin ? Papeis.Admin : usuario.Papel;
        claims["role"] = papel;
        if (papel is Papeis.Gestor or Papeis.Dev && usuario.EmpresaId is { } empresa)
            claims[Seguranca.ClaimEmpresa] = empresa.ToString(System.Globalization.CultureInfo.InvariantCulture);
        if (usuario.DeveTrocarSenha)
            claims[Seguranca.ClaimTrocaPendente] = "true";

        var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Claims = claims,
            Issuer = cfg.Emissor,
            Audience = cfg.Audiencia,
            IssuedAt = agora.UtcDateTime,
            NotBefore = agora.UtcDateTime,
            Expires = expira.UtcDateTime,
            SigningCredentials = new SigningCredentials(Seguranca.Chave(cfg), SecurityAlgorithms.HmacSha256),
        });

        // O plano que VALE agora (projeto sync) vai na RESPOSTA, e não no token: a API o confere no banco a cada requisição das rotas do Pro.
        var plano = RegrasDoPeriodoPago.DoUsuario(usuario, agora, licencas?.Value.ToleranciaDoPagamentoDias ?? RegrasDoPeriodoPago.DiasDeTolerancia);
        return new LoginResponse(token, expira, usuario.DeveTrocarSenha, usuario.Login, usuario.EhAdmin, papel, usuario.Empresa?.Nome,
            plano.Plano, plano.Recursos);
    }

    /// <summary>
    /// A renovação da MÁQUINA (<see cref="SessaoDaMaquinaV1"/>): um JWT assinado com o mesmo segredo, mas com OUTRA audiência — não
    /// abre rota nenhuma como Bearer —, preso ao usuário, à máquina e ao carimbo da senha dele. Sem estado no banco: trocar a
    /// senha invalida todas; o bloqueio e o assento são conferidos a cada uso, como no login.
    /// </summary>
    public SessaoDaMaquinaV1 EmitirRenovacaoDaMaquina(Usuario usuario, int maquinaId)
    {
        var cfg = opcoes.Value;
        var agora = relogio.GetUtcNow();
        var expira = agora.AddDays(Math.Max(1, cfg.RenovacaoDaMaquinaDias));
        var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Claims = new Dictionary<string, object>
            {
                [JwtRegisteredClaimNames.Sub] = usuario.Id.ToString(System.Globalization.CultureInfo.InvariantCulture),
                [AutenticacaoDeMaquina.ClaimDaMaquina] = maquinaId.ToString(System.Globalization.CultureInfo.InvariantCulture),
                [ClaimDoCarimbo] = Carimbo(usuario),
            },
            Issuer = cfg.Emissor,
            Audience = AudienciaDaMaquina(cfg),
            IssuedAt = agora.UtcDateTime,
            NotBefore = agora.UtcDateTime,
            Expires = expira.UtcDateTime,
            SigningCredentials = new SigningCredentials(Seguranca.Chave(cfg), SecurityAlgorithms.HmacSha256),
        });
        return new SessaoDaMaquinaV1(token, expira);
    }

    /// <summary>O usuário da renovação, se ela vale para ESTA máquina e ainda não venceu; o carimbo é conferido por quem tem o usuário.</summary>
    public async Task<(int UsuarioId, string Carimbo)?> LerRenovacaoDaMaquinaAsync(string? renovacao, int maquinaId)
    {
        if (string.IsNullOrWhiteSpace(renovacao) || renovacao.Length > 4096)
            return null;
        var cfg = opcoes.Value;
        var parametros = Seguranca.Parametros(cfg);
        parametros.ValidAudience = AudienciaDaMaquina(cfg);
        var lida = await new JsonWebTokenHandler { MapInboundClaims = false }.ValidateTokenAsync(renovacao, parametros);
        if (!lida.IsValid
            || !int.TryParse(Claim(lida.Claims, JwtRegisteredClaimNames.Sub), out var usuario)
            || Claim(lida.Claims, AutenticacaoDeMaquina.ClaimDaMaquina) != maquinaId.ToString(System.Globalization.CultureInfo.InvariantCulture)
            || Claim(lida.Claims, ClaimDoCarimbo) is not { Length: > 0 } carimbo)
            return null;
        return (usuario, carimbo);

        static string? Claim(IDictionary<string, object> claims, string nome) => claims.TryGetValue(nome, out var valor) ? valor as string : null;
    }

    /// <summary>
    /// O token da MÁQUINA (client credentials, remote-control-v3 item 9): o mesmo segredo, mas a audiência do
    /// <see cref="TokenDaMaquina"/> — só a <see cref="Seguranca.PoliticaRemotoDaMaquina"/> o aceita —, preso ao usuário, à máquina e
    /// ao vínculo (<see cref="ClienteParaEmitir"/>). Sem renovação: vencido, a máquina pede outro com uma asserção nova.
    /// </summary>
    public TokenDoClienteV1 EmitirDaMaquina(ClienteParaEmitir cliente, int validadeMinutos)
    {
        var cfg = opcoes.Value;
        var agora = relogio.GetUtcNow();
        var validade = TimeSpan.FromMinutes(Math.Clamp(validadeMinutos, 1, 60));
        var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Claims = new Dictionary<string, object>
            {
                [JwtRegisteredClaimNames.Sub] = cliente.UsuarioId.ToString(System.Globalization.CultureInfo.InvariantCulture),
                [AutenticacaoDeMaquina.ClaimDaMaquina] = cliente.MaquinaId.ToString(System.Globalization.CultureInfo.InvariantCulture),
                [AutenticacaoDeMaquina.ClaimDoIdPublico] = cliente.ClientId,
                [TokenDaMaquina.ClaimDoCliente] = cliente.Id.ToString(System.Globalization.CultureInfo.InvariantCulture),
                [TokenDaMaquina.ClaimDoEscopo] = ClientCredentialsV1.Escopo,
            },
            Issuer = cfg.Emissor,
            Audience = TokenDaMaquina.Audiencia(cfg),
            IssuedAt = agora.UtcDateTime,
            NotBefore = agora.UtcDateTime,
            Expires = (agora + validade).UtcDateTime,
            SigningCredentials = new SigningCredentials(Seguranca.Chave(cfg), SecurityAlgorithms.HmacSha256),
        });
        return new TokenDoClienteV1(token, "Bearer", (int)validade.TotalSeconds, ClientCredentialsV1.Escopo);
    }

    /// <summary>O carimbo da senha: muda quando a senha muda (o hash é outro), e não revela nada dela.</summary>
    public static string Carimbo(Usuario usuario) => RegrasDoClienteDaMaquina.Carimbo(usuario.SenhaHash);

    private const string ClaimDoCarimbo = "carimbo";

    private static string AudienciaDaMaquina(OpcoesDeAutenticacao cfg) => cfg.Audiencia + "/maquina";
}

/// <summary>
/// A autenticação da MÁQUINA: a chave do cabeçalho <see cref="ContratoV1.CabecalhoDaChave"/>,
/// conferida pelo hash. Sem cabeçalho, não opina (a política da ingestão devolve 401).
/// </summary>
public sealed class AutenticacaoDeMaquina(
    IOptionsMonitor<AuthenticationSchemeOptions> opcoes, ILoggerFactory log, UrlEncoder encoder, IMaquinas maquinas)
    : AuthenticationHandler<AuthenticationSchemeOptions>(opcoes, log, encoder)
{
    public const string Esquema = "Maquina";

    /// <summary>O id interno da máquina.</summary>
    public const string ClaimDaMaquina = "maquina";

    /// <summary>O id anônimo que o dev.kit gerou.</summary>
    public const string ClaimDoIdPublico = "maquina_publica";

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!Request.Headers.TryGetValue(ContratoV1.CabecalhoDaChave, out var valor) || string.IsNullOrWhiteSpace(valor))
            return AuthenticateResult.NoResult();

        var maquina = await maquinas.AutenticarAsync(valor.ToString(), Context.RequestAborted);
        if (maquina is null)
            return AuthenticateResult.Fail("Chave de máquina inválida.");

        var identidade = new ClaimsIdentity(new[]
        {
            new Claim(ClaimDaMaquina, maquina.Id.ToString(System.Globalization.CultureInfo.InvariantCulture)),
            new Claim(ClaimDoIdPublico, maquina.MaquinaId),
        }, Esquema);
        return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identidade), Esquema));
    }
}
