using System.Security.Claims;
using DevKit.Matrix;
using DevKitPage.Core;

namespace DevKitPage.Api;

/// <summary>Corpo das operações de obrigação (matrix-v2): as mesmas do <c>devcli matrix</c>, pelo mesmo <see cref="OperacoesDeObrigacaoMatrix"/>.</summary>
public sealed record ObrigacaoNovaV1(int VersaoEsperada, string Celula, string Texto, string Criterio, string EvidenciaEsperada, string? Origem = null);
public sealed record ObrigacaoEditadaV1(int VersaoEsperada, string? Texto = null, string? Criterio = null, string? EvidenciaEsperada = null, string? Origem = null);
public sealed record DesativacaoDaObrigacaoV1(int VersaoEsperada, string Motivo, string? Origem = null);
/// <summary>O aceite é em nome do login do token; <paramref name="OrdemDoDev"/> é a ordem explícita do desenvolvedor quando um agente a registra.</summary>
public sealed record AceiteDaObrigacaoV1(string Motivo, string? OrdemDoDev = null);

public static class EndpointsMatrix
{
    public static void MapearMatrix(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/matrix").WithTags("Matrix");
        grupo.MapGet("", async (HttpRequest request, ClaimsPrincipal quem, IMatrizes matrizes, CancellationToken ct) =>
        {
            if (Seguranca.EscopoDoDesign(quem) is not { } e) return Results.Forbid();
            var r = await matrizes.ListarAsync(e, ct);
            if (r.Status != 200) return Results.Problem(r.Erro, statusCode: r.Status);
            // matrix-desenho-v1: só quem manda o cabeçalho do desenho vê os streams de desenho na listagem (o host os sincroniza);
            // o cliente anterior tentaria lê-los pela rota genérica, que não os serve.
            if (!CompatibilidadeMatrix.Desenho(request)) return CompatibilidadeMatrix.Responder(request, r.Valor);
            var desenhos = await matrizes.ListarDesenhosAsync(e, ct);
            return desenhos.Status == 200 ? CompatibilidadeMatrix.Responder(request, r.Valor!.Concat(desenhos.Valor!).ToArray())
                : Results.Problem(desenhos.Erro, statusCode: desenhos.Status);
        });
        grupo.MapGet("/{aplicacao}/{tipo}/{id}", async (string aplicacao, string tipo, string id, HttpRequest request, ClaimsPrincipal quem, IMatrizes matrizes, CancellationToken ct) =>
        {
            if (Seguranca.EscopoDoDesign(quem) is not { } e) return Results.Forbid();
            if (tipo == "evento" && !CompatibilidadeMatrix.Avaliacao(request)) return Results.NotFound();
            if (tipo == RegrasDoDesenhoMatrix.Tipo) return Results.NotFound();
            var r = await matrizes.HistoricoAsync(e, aplicacao, tipo, id, ct);
            return r.Status == 200 ? CompatibilidadeMatrix.Responder(request, r.Valor) : Results.Problem(r.Erro, statusCode: r.Status);
        });
        grupo.MapPut("/{aplicacao}/{tipo}/{id}", async (string aplicacao, string tipo, string id, bool? aplicar, EdicaoMatrix edicao,
            HttpRequest request, ClaimsPrincipal quem, IMatrizes matrizes, TimeProvider relogio, CancellationToken ct) =>
        {
            if (Seguranca.EscopoDoDesign(quem) is not { } e) return Results.Forbid();
            if (edicao.Documento is not { } d || d.Aplicacao != aplicacao || d.Tipo != tipo || d.Id != id)
                return Results.Problem("Alvo do arquivo difere da rota.", statusCode: 400);
            if (tipo == "evento" && !CompatibilidadeMatrix.Avaliacao(request)) return Results.Problem("Recibo exige recurso matrix-avaliacao-v1.", statusCode: 400);
            // matrix-desenho-v1: sem o cabeçalho do desenho, o cadastro que o cliente não conhece é preservado da revisão anterior.
            var r = await matrizes.EditarAsync(e, edicao, aplicar == true, ct, Login(quem), conheceCadastro: CompatibilidadeMatrix.Desenho(request));
            return r.Status == 200 ? CompatibilidadeMatrix.Responder(request, r.Valor) : Results.Problem(r.Erro, statusCode: r.Status);
        });

        // matrix-desenho-v1: o documento de desenho (posições dos cartões), com versão esperada própria e o ACL da matriz. Só para quem
        // manda o cabeçalho do desenho: o cliente anterior não o recebe e não o grava.
        var desenho = grupo.MapGroup("/{aplicacao}/matriz/{id}/desenho").WithTags("Matrix");
        desenho.MapGet("", async (string aplicacao, string id, HttpRequest request, ClaimsPrincipal quem, IMatrizes matrizes, CancellationToken ct) =>
        {
            if (Seguranca.EscopoDoDesign(quem) is not { } e) return Results.Forbid();
            if (!CompatibilidadeMatrix.Desenho(request)) return Results.NotFound();
            var r = await matrizes.HistoricoDoDesenhoAsync(e, aplicacao, id, ct);
            return r.Status == 200 ? Results.Ok(r.Valor) : Results.Problem(r.Erro, statusCode: r.Status);
        });
        desenho.MapPut("", async (string aplicacao, string id, bool? aplicar, EdicaoDoDesenhoMatrix edicao, HttpRequest request, ClaimsPrincipal quem,
            IMatrizes matrizes, CancellationToken ct) =>
        {
            if (Seguranca.EscopoDoDesign(quem) is not { } e) return Results.Forbid();
            if (!CompatibilidadeMatrix.Desenho(request))
                return Results.Problem($"O desenho exige o recurso {VersoesDaMatrix.RecursoDesenho} ({VersoesDaMatrix.CabecalhoDeDesenho}: 1).", statusCode: 400);
            if (edicao.Desenho is not { } d || d.Aplicacao != aplicacao || d.Matriz != id)
                return Results.Problem("Alvo do desenho difere da rota.", statusCode: 400);
            var r = await matrizes.EditarDesenhoAsync(e, edicao, aplicar == true, ct);
            return r.Status == 200 ? Results.Ok(r.Valor) : Results.Problem(r.Erro, statusCode: r.Status);
        });

        // matrix-v2: as operações de obrigação e de aceite, equivalentes às do devcli, para o Board e os demais clientes.
        var obrigacoes = grupo.MapGroup("/{aplicacao}/matriz/{id}").WithTags("Matrix");
        obrigacoes.MapPost("/obrigacoes", async (string aplicacao, string id, bool? aplicar, ObrigacaoNovaV1 corpo, HttpRequest request, ClaimsPrincipal quem,
            IMatrizes matrizes, TimeProvider relogio, CancellationToken ct) =>
        {
            if (Seguranca.EscopoDoDesign(quem) is not { } e) return Results.Forbid();
            var atual = await Atual(matrizes, e, aplicacao, id, ct);
            if (atual.Problema is not null) return Results.Problem(atual.Problema, statusCode: atual.Status);
            return await Operar(request, matrizes, e, aplicar, () => OperacoesDeObrigacaoMatrix.Acrescentar(atual.Revisao!, corpo.Celula, corpo.Texto,
                corpo.Criterio, corpo.EvidenciaEsperada, corpo.Origem, corpo.VersaoEsperada, relogio.GetUtcNow()), ct, Login(quem));
        });
        obrigacoes.MapPut("/obrigacoes/{obrigacao}", async (string aplicacao, string id, string obrigacao, bool? aplicar, ObrigacaoEditadaV1 corpo, HttpRequest request,
            ClaimsPrincipal quem, IMatrizes matrizes, CancellationToken ct) =>
        {
            if (Seguranca.EscopoDoDesign(quem) is not { } e) return Results.Forbid();
            var atual = await Atual(matrizes, e, aplicacao, id, ct);
            if (atual.Problema is not null) return Results.Problem(atual.Problema, statusCode: atual.Status);
            return await Operar(request, matrizes, e, aplicar, () => OperacoesDeObrigacaoMatrix.Editar(atual.Revisao!, obrigacao, corpo.Texto,
                corpo.Criterio, corpo.EvidenciaEsperada, corpo.Origem, corpo.VersaoEsperada), ct, Login(quem));
        });
        obrigacoes.MapPost("/obrigacoes/{obrigacao}/desativacao", async (string aplicacao, string id, string obrigacao, bool? aplicar, DesativacaoDaObrigacaoV1 corpo,
            HttpRequest request, ClaimsPrincipal quem, IMatrizes matrizes, TimeProvider relogio, CancellationToken ct) =>
        {
            if (Seguranca.EscopoDoDesign(quem) is not { } e) return Results.Forbid();
            var atual = await Atual(matrizes, e, aplicacao, id, ct);
            if (atual.Problema is not null) return Results.Problem(atual.Problema, statusCode: atual.Status);
            return await Operar(request, matrizes, e, aplicar, () => OperacoesDeObrigacaoMatrix.Desativar(atual.Revisao!, obrigacao, corpo.Motivo,
                corpo.Origem, corpo.VersaoEsperada, relogio.GetUtcNow()), ct, Login(quem));
        });
        obrigacoes.MapPost("/obrigacoes/{obrigacao}/aceite", async (string aplicacao, string id, string obrigacao, bool? aplicar, AceiteDaObrigacaoV1 corpo,
            HttpRequest request, ClaimsPrincipal quem, IMatrizes matrizes, TimeProvider relogio, CancellationToken ct) =>
        {
            if (Seguranca.EscopoDoDesign(quem) is not { } e) return Results.Forbid();
            var atual = await Atual(matrizes, e, aplicacao, id, ct);
            if (atual.Problema is not null) return Results.Problem(atual.Problema, statusCode: atual.Status);
            var registros = await matrizes.HistoricoAsync(e, aplicacao, "registro", id, ct);
            if (registros.Status is not (200 or 404)) return Results.Problem(registros.Erro, statusCode: registros.Status);
            var login = Login(quem) ?? "";
            return await Operar(request, matrizes, e, aplicar, () => OperacoesDeObrigacaoMatrix.Aceitar(atual.Revisao!, registros.Valor ?? [], obrigacao,
                corpo.Motivo, corpo.OrdemDoDev, login, relogio.GetUtcNow()), ct, login);
        });
    }

    /// <summary>O login do token: é ele o desenvolvedor conectado em cujo nome o aceite fica registrado.</summary>
    private static string? Login(ClaimsPrincipal quem) => string.IsNullOrWhiteSpace(quem.Identity?.Name) ? null : quem.Identity.Name;

    /// <summary>A revisão atual da matriz, pelo mesmo ACL das rotas de leitura.</summary>
    private static async Task<(RevisaoMatrix? Revisao, string? Problema, int Status)> Atual(IMatrizes matrizes, EscopoDoDesign e, string aplicacao, string id, CancellationToken ct)
    {
        var historia = await matrizes.HistoricoAsync(e, aplicacao, "matriz", id, ct);
        if (historia.Status != 200) return (null, historia.Erro, historia.Status);
        var atual = historia.Valor!.LastOrDefault();
        return atual is null ? (null, "Documento matrix não encontrado.", 404) : (atual, null, 200);
    }

    /// <summary>A composição das operações pode recusar (Argument/InvalidOperation): vira 400, como as demais validações.</summary>
    private static async Task<IResult> Operar(HttpRequest request, IMatrizes matrizes, EscopoDoDesign e, bool? aplicar, Func<EdicaoMatrix> compor,
        CancellationToken ct, string? autor)
    {
        EdicaoMatrix edicao;
        try { edicao = compor(); }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException) { return Results.Problem(ex.Message, statusCode: 400); }
        var r = await matrizes.EditarAsync(e, edicao, aplicar == true, ct, autor);
        return r.Status == 200 ? CompatibilidadeMatrix.Responder(request, r.Valor) : Results.Problem(r.Erro, statusCode: r.Status);
    }
}
