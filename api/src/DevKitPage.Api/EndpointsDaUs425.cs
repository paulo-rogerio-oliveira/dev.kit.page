using System.Security.Claims;
using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.Extensions.Options;

namespace DevKitPage.Api;

/// <summary>
/// As rotas da US #425: o catálogo básico (o proxy das releases <c>catalogo-vN</c>) e o da empresa, a conta do dev
/// (adesão, link de senha, <c>/conta</c>, a empresa do gestor), a licença assinada e o gateway de pagamento.
/// </summary>
public static class EndpointsDaUs425
{
    /// <summary>
    /// O catálogo BÁSICO (fase 1): anônimo como a última versão do app. Desde a US #461 ele é servido pela última release
    /// publicada NO SITE (<see cref="IPublicacaoDeCatalogos"/>) e, enquanto não houver uma, pelas releases <c>catalogo-vN</c>
    /// do GitHub, como antes — as rotas ficam para o dev.kit de versão anterior, que não conhece <c>/api/catalogos</c>. A
    /// delta (<c>?desde=N</c>) traz só o que mudou, e 304 sem mudança. As releases para o admin acompanhar ficam sob a
    /// <see cref="Seguranca.PoliticaAdmin"/>.
    /// </summary>
    public static void MapearCatalogoBase(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/catalogo/base").WithTags("Catálogo básico");

        grupo.MapGet("/", async (int? desde, HttpContext http, IPublicacaoDeCatalogos publicacao, CancellationToken ct) =>
        {
            if (await BasicoAsync(publicacao, ct) is not { } ultimo)
                return CatalogoIndisponivel();
            http.Response.Headers.ETag = $"\"{ultimo.Tag}\"";
            var inicio = Math.Max(0, desde ?? 0);
            if (RegrasDoCatalogoBase.Delta(ultimo.Manifesto, inicio) is not { } delta)
                return Results.StatusCode(StatusCodes.Status304NotModified);
            return Results.Ok(new CatalogoBaseV1(inicio, delta, "/api/catalogo/base/download", ultimo.Sha256));
        }).AllowAnonymous();

        grupo.MapGet("/download", async (HttpContext http, IPublicacaoDeCatalogos publicacao, CancellationToken ct) =>
        {
            if (await BasicoAsync(publicacao, ct) is not { } ultimo)
                return CatalogoIndisponivel();
            await using var pacote = await publicacao.AbrirPacoteAsync(ultimo, ct);
            if (pacote is null)
                return CatalogoIndisponivel();
            await Transmitir(http, pacote, $"catalogo-{ultimo.Versao}.zip", ct);
            return Results.Empty;
        }).AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDoDownload);

        grupo.MapGet("/vitrine", async (IPublicacaoDeCatalogos publicacao, CancellationToken ct) =>
            await BasicoAsync(publicacao, ct) is { } ultimo
                ? Results.Ok(RegrasDoCatalogoBase.Vitrine(ultimo.Manifesto, ultimo.PublicadaEm))
                : CatalogoIndisponivel()).AllowAnonymous();

        grupo.MapGet("/releases", async (IPublicacaoDeCatalogos publicacao, CancellationToken ct)
            => await publicacao.ReleasesAsync(Catalogos.Basico, ct) is { } lista ? Results.Ok(lista) : CatalogoIndisponivel())
            .RequireAuthorization(Seguranca.PoliticaAdmin);
    }

    /// <summary>
    /// O catálogo da EMPRESA (fase 2): o dev e o gestor de uma empresa publicam, listam, retiram, assinam e desistem —
    /// e a sincronia do dev.kit lê os assinados. O isolamento é o <see cref="EscopoDaEmpresa"/> do token, aplicado num
    /// ponto só no <c>CatalogoDaEmpresa</c>: o item de outra empresa é 403.
    /// </summary>
    public static void MapearCatalogoDaEmpresa(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/catalogo/empresa").WithTags("Catálogo da empresa");

        grupo.MapGet("/", (ClaimsPrincipal quem, ICatalogoDaEmpresa catalogo, CancellationToken ct)
            => ComEmpresa(quem, async escopo => Results.Ok(await catalogo.ListarAsync(escopo, ct))));

        grupo.MapGet("/{id:long}/assinantes", (long id, int? pagina, int? tamanho, ClaimsPrincipal quem, ICatalogoDaEmpresa catalogo, CancellationToken ct)
            => ComGestor(quem, async escopo => Resultado(await catalogo.AssinantesAsync(escopo, id, pagina ?? 1, tamanho ?? 20, ct))));

        grupo.MapPost("/", (PublicacaoV1? publicacao, ClaimsPrincipal quem, ICatalogoDaEmpresa catalogo, IPublicacaoDeCatalogos basico, CancellationToken ct)
            => ComEmpresa(quem, async escopo =>
            {
                var problema = RegrasDoCatalogoDaEmpresa.Validar(publicacao, await NomesDoBasicoAsync(basico, ct));
                if (problema.Length > 0)
                    return Results.Problem(problema, statusCode: problema.StartsWith("Já existe", StringComparison.Ordinal) ? StatusCodes.Status409Conflict : StatusCodes.Status400BadRequest);
                var feita = await catalogo.PublicarAsync(escopo, publicacao!, ct);
                return feita.Valor is { } valor
                    ? valor.Nova ? Results.Created($"/api/catalogo/empresa/{valor.Id}", valor) : Results.Ok(valor)
                    : Falha(feita);
            })).RequireRateLimiting(LimiteDeTaxa.PoliticaDaExportacao);

        grupo.MapDelete("/{id:long}", (long id, ClaimsPrincipal quem, ICatalogoDaEmpresa catalogo, CancellationToken ct)
            => ComEmpresa(quem, async escopo => Resultado(await catalogo.RetirarAsync(escopo, id, ct))));

        grupo.MapPost("/{id:long}/assinatura", (long id, ClaimsPrincipal quem, ICatalogoDaEmpresa catalogo, CancellationToken ct)
            => ComEmpresa(quem, async escopo => Resultado(await catalogo.AssinarAsync(escopo, id, ct))));

        grupo.MapDelete("/{id:long}/assinatura", (long id, ClaimsPrincipal quem, ICatalogoDaEmpresa catalogo, CancellationToken ct)
            => ComEmpresa(quem, async escopo => Resultado(await catalogo.DesistirAsync(escopo, id, ct))));

        grupo.MapGet("/assinados", (ClaimsPrincipal quem, ICatalogoDaEmpresa catalogo, CancellationToken ct)
            => ComEmpresa(quem, async escopo => Results.Ok(await catalogo.AssinadosAsync(escopo, ct))));
    }

    /// <summary>
    /// A conta do dev (fase 3). A adesão, o pedido de link e a definição da senha são ANÔNIMOS (o dev ainda não tem
    /// senha) e limitados por IP; <c>/api/conta</c> é de quem está logado; <c>/api/empresa</c> é do gestor, no escopo
    /// da empresa dele.
    /// </summary>
    public static void MapearConta(this IEndpointRouteBuilder app)
    {
        var conta = app.MapGroup("/api/conta").WithTags("Conta");

        conta.MapPost("/adesao", async (AdesaoV1? adesao, IContas contas, CancellationToken ct) =>
        {
            var erros = RegrasDaConta.Validar(adesao);
            if (erros.Count > 0)
                return Results.ValidationProblem(erros, "Confira os dados da adesão.");
            var feita = await contas.AderirAsync(adesao!, ct);
            return feita.Valor is { } valor ? Results.Accepted(value: valor) : Falha(feita);
        }).AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        // O cadastro avulso de quem quer testar (new-direction, item 8): o download do dev.kit exige o login, e quem não tem
        // conta se cadastra com nome e e-mail. Anônimo, limitado por IP, e com a MESMA resposta exista ou não o e-mail.
        conta.MapPost("/cadastro", async (CadastroV1? cadastro, IContas contas, CancellationToken ct) =>
        {
            var erros = RegrasDaConta.Validar(cadastro);
            if (erros.Count > 0)
                return Results.ValidationProblem(erros, "Confira os dados do cadastro.");
            return Results.Accepted(value: await contas.CadastrarAsync(cadastro!, ct));
        }).AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        // A mesma resposta exista ou não o e-mail: a rota não serve para descobrir quem tem conta.
        conta.MapPost("/link", async (PedidoDeLinkV1? pedido, IContas contas, CancellationToken ct) =>
        {
            await contas.PedirLinkAsync(pedido?.Email ?? string.Empty, ct);
            return Results.Accepted(value: new AdesaoFeitaV1("Se o e-mail tiver uma conta, o link para definir a senha chega em instantes."));
        }).AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        conta.MapPost("/definir-senha", async (DefinirSenhaV1? pedido, IContas contas, CancellationToken ct) =>
        {
            var erro = await contas.DefinirSenhaAsync(pedido?.Token ?? string.Empty, pedido?.NovaSenha ?? string.Empty, ct);
            return erro.Length > 0 ? Results.Problem(erro, statusCode: StatusCodes.Status400BadRequest) : Results.NoContent();
        }).AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        conta.MapGet("/", async (ClaimsPrincipal quem, IContas contas, CancellationToken ct)
            => Seguranca.UsuarioId(quem) is { } id && await contas.ContaAsync(id, ct) is { } dados ? Results.Ok(dados) : Results.Unauthorized());

        var empresa = app.MapGroup("/api/empresa").WithTags("Empresa do gestor");

        empresa.MapGet("/", (ClaimsPrincipal quem, IGestaoDaEmpresa gestao, CancellationToken ct)
            => ComGestor(quem, async escopo => await gestao.EmpresaAsync(escopo, ct) is { } dados ? Results.Ok(dados) : Results.NotFound()));

        empresa.MapGet("/usuarios", (ClaimsPrincipal quem, IGestaoDaEmpresa gestao, CancellationToken ct)
            => ComGestor(quem, async escopo => Results.Ok(await gestao.UsuariosAsync(escopo, ct))));

        empresa.MapPut("/usuarios/{id:int}/bloqueio", (int id, BloqueioDoUsuario? pedido, ClaimsPrincipal quem, IGestaoDaEmpresa gestao, CancellationToken ct)
            => ComGestor(quem, async escopo => pedido is null
                ? Results.Problem("Informe se o usuário fica bloqueado.", statusCode: StatusCodes.Status400BadRequest)
                : Resultado(await gestao.BloquearAsync(escopo, id, pedido.Bloqueado, ct))));

        empresa.MapPost("/codigo", (ClaimsPrincipal quem, IGestaoDaEmpresa gestao, CancellationToken ct)
            => ComGestor(quem, async escopo => Results.Ok(await gestao.NovoCodigoAsync(escopo, ct)))).RequireRateLimiting(LimiteDeTaxa.PoliticaDaExportacao);

        empresa.MapPut("/politica", (PoliticaDaEmpresaV1? pedido, ClaimsPrincipal quem, IGestaoDaEmpresa gestao, CancellationToken ct)
            => ComGestor(quem, async escopo => Results.Ok(await gestao.DefinirPoliticaAsync(escopo, pedido?.LoginObrigatorio, ct))));
    }

    /// <summary>
    /// A renovação da licença (fase 4): exige o login (o JWT do dev) E a chave da máquina (<c>X-Machine-Key</c>) — a
    /// licença é de um usuário NUMA máquina. Cada recusa tem o seu status e a sua mensagem.
    /// </summary>
    public static void MapearLicencas(this IEndpointRouteBuilder app)
    {
        app.MapPost("/api/licencas/renovar", async (RenovacaoV1? pedido, HttpContext http, ClaimsPrincipal quem, IMaquinas maquinas, ILicencas licencas, IRegistroDeLeads leads, CancellationToken ct) =>
        {
            if (!licencas.Disponivel)
                return Results.Problem(RespostasDaRenovacao.Indisponivel, statusCode: StatusCodes.Status503ServiceUnavailable);
            if (Seguranca.UsuarioId(quem) is not { } usuario)
                return Results.Unauthorized();
            var chave = http.Request.Headers[ContratoV1.CabecalhoDaChave].ToString();
            if (await maquinas.AutenticarAsync(chave, ct) is not { } maquina)
                return Results.Problem("Informe a chave da máquina (X-Machine-Key): a licença é de um usuário numa máquina.", statusCode: StatusCodes.Status401Unauthorized);

            // Só o dev.kit instalado tem a conta E a chave da máquina: é aqui, e não no login do site, que se sabe que a pessoa entrou
            // nele — mesmo que a licença seja recusada a seguir.
            await leads.RegistrarDaContaAsync(usuario, EtapasDoLeadV1.Entrou);
            var (licenca, recusa) = await licencas.RenovarAsync(usuario, maquina.Id, pedido?.LicencaAtual, ct);
            if (recusa == RecusaDaRenovacao.Nenhuma)
                return Results.Ok(licenca);
            var (status, detalhe) = RespostasDaRenovacao.Para(recusa);
            return Results.Problem(detalhe, statusCode: status);
        }).WithTags("Licenças");
    }

    /// <summary>
    /// A compra individual (fase 5): o checkout (anônimo, limitado por IP) e o aviso do gateway — anônimo NA ROTA e
    /// conferido no corpo pela assinatura HMAC; o id do evento torna o reenvio inofensivo.
    /// </summary>
    public static void MapearPagamentos(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/pagamentos").WithTags("Pagamentos");

        // (projeto sync) O plano e a periodicidade escolhidos, e o PREÇO GRAVADO pelo admin: o corpo não tem preço, e um valor
        // que o cliente mande a mais é ignorado. Sem o preço daquele plano e periodicidade, 409 (preco-indefinido).
        grupo.MapPost("/checkout", async (CheckoutV1? pedido, IPagamentos pagamentos, IRegistroDeLeads leads, CancellationToken ct) =>
        {
            var email = RegrasDaConta.Email(pedido?.Email);
            if (pedido is null || !ValidadorDeDemonstracao.EmailValido(email) || string.IsNullOrWhiteSpace(pedido.Plano) || pedido.Plano.Length > ValidadorDeEmpresa.TamanhoMaximoDoPlano)
                return Results.Problem("Informe um e-mail válido e o plano.", statusCode: StatusCodes.Status400BadRequest);
            if (RegrasDosPlanos.DoCheckout(pedido.Plano, pedido.Periodicidade) is not { } escolha)
                return Results.Problem($"O plano é um de: {string.Join(", ", PlanosV1.Todos)}; a periodicidade, uma de: {string.Join(", ", PlanosV1.Periodicidades)}.",
                    statusCode: StatusCodes.Status400BadRequest);
            // (pagamento-asaas) Com o Asaas configurado, a cobrança na forma pedida (CPF/CNPJ exigido); sem ele, o de antes.
            var checkout = await pagamentos.CheckoutAsync(pedido, escolha.Plano, escolha.Periodicidade, ct);
            // Só o checkout que abriu é uma compra iniciada. Sem aceite: ele não pede nenhum, e o lead mostra isso.
            if (checkout.Valor is not null)
                await leads.RegistrarAsync(new AtoDoLead(email, EtapasDoLeadV1.IniciouCompra, pedido.Nome, Origem: pedido.Origem));
            return EndpointsDosPagamentos.Resultado(checkout);
        }).AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        grupo.MapPost("/webhook", async (HttpContext http, IOptions<OpcoesDePagamento> opcoes, IPagamentos pagamentos, TimeProvider relogio, CancellationToken ct) =>
        {
            using var leitor = new StreamReader(http.Request.Body);
            var corpo = await leitor.ReadToEndAsync(ct);
            var cfg = opcoes.Value;
            if (!RegrasDoGateway.Valida(http.Request.Headers[RegrasDoGateway.Cabecalho].ToString(), cfg.SegredoDoWebhook, corpo, relogio.GetUtcNow(), cfg.ToleranciaSegundos))
                return Results.Problem("Assinatura do aviso inválida.", statusCode: StatusCodes.Status401Unauthorized);

            AvisoDoGatewayV1? aviso;
            try
            {
                aviso = JsonSerializer.Deserialize<AvisoDoGatewayV1>(corpo, Json);
            }
            catch (JsonException)
            {
                return Results.Problem("O corpo não é um aviso válido.", statusCode: StatusCodes.Status400BadRequest);
            }

            if (aviso is null || string.IsNullOrWhiteSpace(aviso.Id) || aviso.Id.Length > 100 || string.IsNullOrWhiteSpace(aviso.Tipo))
                return Results.Problem("O aviso precisa do id e do tipo.", statusCode: StatusCodes.Status400BadRequest);

            // 200 nos dois casos: o gateway reenvia o que não teve 2xx, e o repetido já foi feito.
            var novo = await pagamentos.ProcessarAsync(aviso, ct);
            return Results.Ok(new { processado = novo });
        }).AllowAnonymous();
    }

    /// <summary>A política de login que vale para o pedido: a da empresa do token, ou a da máquina da chave, ou a global.</summary>
    public static async Task<bool> LoginObrigatorioAsync(HttpContext http, ClaimsPrincipal quem, IMaquinas maquinas, IContas contas, CancellationToken ct)
    {
        int? empresa = int.TryParse(quem.FindFirstValue(Seguranca.ClaimEmpresa), System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var daClaim)
            ? daClaim
            : null;
        if (empresa is null && http.Request.Headers.TryGetValue(ContratoV1.CabecalhoDaChave, out var chave) && await maquinas.AutenticarAsync(chave.ToString(), ct) is { } maquina)
            empresa = maquina.EmpresaId;
        return await contas.LoginObrigatorioAsync(empresa, ct);
    }

    /// <summary>Copia o pacote para a resposta em streaming, com os cabeçalhos NOSSOS — nada do GitHub passa adiante.</summary>
    public static async Task Transmitir(HttpContext http, PacoteAberto pacote, string arquivo, CancellationToken ct)
    {
        http.Response.StatusCode = StatusCodes.Status200OK;
        http.Response.ContentType = "application/zip";
        http.Response.Headers.ContentDisposition = $"attachment; filename={arquivo}";
        if (pacote.Tamanho is { } tamanho)
            http.Response.ContentLength = tamanho;
        await pacote.Conteudo.CopyToAsync(http.Response.Body, ct);
    }

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>A última release do básico (a do site, ou a do GitHub antes da primeira publicação); nula quando indisponível.</summary>
    private static Task<ReleaseServida?> BasicoAsync(IPublicacaoDeCatalogos publicacao, CancellationToken ct)
        => publicacao.UltimaAsync(Catalogos.Basico, AcessoAoCatalogo.Anonimo, ct);

    /// <summary>
    /// Os nomes do catálogo básico (<c>tipo:nome</c>) para a regra da colisão. Sem o catálogo (GitHub fora do ar), a
    /// lista é vazia: a publicação segue, e a máquina continua preferindo o básico na sincronia.
    /// </summary>
    private static async Task<IReadOnlySet<string>> NomesDoBasicoAsync(IPublicacaoDeCatalogos publicacao, CancellationToken ct)
        => await BasicoAsync(publicacao, ct) is { } ultimo
            ? ultimo.Manifesto.Itens.Select(i => RegrasDoCatalogoDaEmpresa.Chave(i.Tipo, i.Nome)).ToHashSet(StringComparer.Ordinal)
            : new HashSet<string>(StringComparer.Ordinal);

    private static IResult CatalogoIndisponivel()
        => Results.Problem("O catálogo do dev.kit está indisponível no momento. Tente de novo em alguns minutos.", statusCode: StatusCodes.Status503ServiceUnavailable);

    /// <summary>A ação no escopo da empresa do token; sem empresa (o admin, ou o usuário avulso), 403.</summary>
    internal static Task<IResult> ComEmpresa(ClaimsPrincipal quem, Func<EscopoDaEmpresa, Task<IResult>> acao)
        => Seguranca.EscopoDaEmpresa(quem) is { } escopo ? acao(escopo) : Task.FromResult(Results.Forbid());

    private static Task<IResult> ComGestor(ClaimsPrincipal quem, Func<EscopoDaEmpresa, Task<IResult>> acao)
        => Seguranca.EscopoDaEmpresa(quem) is { EhGestor: true } escopo ? acao(escopo) : Task.FromResult(Results.Forbid());

    /// <summary>O valor em 200, ou a falha no status dela.</summary>
    internal static IResult Resultado<T>(ResultadoDaGestao<T> resultado) where T : class
        => resultado.Valor is { } valor ? Results.Ok(valor) : Falha(resultado);

    /// <summary>A falha no status HTTP: 404, 409, 403 ou 400, sempre com a mensagem.</summary>
    private static IResult Falha<T>(ResultadoDaGestao<T> resultado) where T : class
        => Results.Problem(resultado.Mensagem, statusCode: resultado.Falha switch
        {
            FalhaNaGestao.NaoEncontrado => StatusCodes.Status404NotFound,
            FalhaNaGestao.Conflito => StatusCodes.Status409Conflict,
            FalhaNaGestao.Proibida => StatusCodes.Status403Forbidden,
            _ => StatusCodes.Status400BadRequest,
        });
}
