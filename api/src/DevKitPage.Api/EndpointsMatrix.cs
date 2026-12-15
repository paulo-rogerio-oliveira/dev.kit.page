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

        // matrix-gesto-v1 (projeto visual · item 9): o gesto composto — o mapa e a matriz gravados numa operação, com as duas versões
        // esperadas — e os gestos sobre os dois documentos em edição (criar cartão, ligar layer, não se aplica, a decisão única e a seta),
        // aplicados pelas mesmas regras do desktop e do devcli: o Board não duplica as regras em TS. Só para quem manda o cabeçalho do desenho.
        var composto = grupo.MapGroup("/{aplicacao}/matriz/{id}/mapa-e-matriz").WithTags("Matrix");
        composto.MapPut("", async (string aplicacao, string id, bool? aplicar, EdicaoCompostaMatrix edicao, HttpRequest request, ClaimsPrincipal quem,
            IMatrizes matrizes, CancellationToken ct) =>
        {
            if (Seguranca.EscopoDoDesign(quem) is not { } e) return Results.Forbid();
            if (!CompatibilidadeMatrix.Desenho(request))
                return Results.Problem($"O gesto composto exige o recurso {VersoesDaMatrix.RecursoGesto} ({VersoesDaMatrix.CabecalhoDeDesenho}: 1).", statusCode: 400);
            if (edicao.Matriz is not { Matriz: not null, Tipo: "matriz" } alvo || alvo.Aplicacao != aplicacao || alvo.Id != id)
                return Results.Problem("Alvo do gesto difere da rota.", statusCode: 400);
            if (edicao.Mapa is { } mapa && (mapa.Mapa is null || mapa.Aplicacao != aplicacao || mapa.Id != aplicacao || mapa.Tipo != "mapa"))
                return Results.Problem("O mapa do gesto é o documento de mapa da aplicação da matriz.", statusCode: 400);
            var r = await matrizes.EditarJuntasAsync(e, edicao, aplicar == true, ct, Login(quem));
            return r.Status == 200 ? Results.Ok(r.Valor) : Results.Problem(r.Erro, statusCode: r.Status);
        });
        var gestos = grupo.MapGroup("/{aplicacao}/matriz/{id}/gestos").WithTags("Matrix");
        gestos.MapPost("", async (string aplicacao, string id, GestoDoDesenhoV1 gesto, HttpRequest request, ClaimsPrincipal quem, IMatrizes matrizes,
            TimeProvider relogio, CancellationToken ct) =>
        {
            if (Seguranca.EscopoDoDesign(quem) is not { } e) return Results.Forbid();
            if (!CompatibilidadeMatrix.Desenho(request))
                return Results.Problem($"Os gestos do desenho exigem o recurso {VersoesDaMatrix.RecursoGesto} ({VersoesDaMatrix.CabecalhoDeDesenho}: 1).", statusCode: 400);
            if (gesto.Matriz is not { Matriz: not null } alvo || alvo.Aplicacao != aplicacao || alvo.Id != id)
                return Results.Problem("Alvo do gesto difere da rota.", statusCode: 400);
            if (gesto.Mapa is not { Mapa: not null } mapaEmEdicao || mapaEmEdicao.Aplicacao != aplicacao || gesto.Mapa.Id != aplicacao)
                return Results.Problem("Informe o mapa em edição: o documento de mapa da aplicação da matriz.", statusCode: 400);
            // O histórico da matriz, pelo ACL de leitura: é dele que o id estável da célula saí.
            var historia = await matrizes.HistoricoAsync(e, aplicacao, "matriz", id, ct);
            if (historia.Status != 200) return Results.Problem(historia.Erro, statusCode: historia.Status);
            try
            {
                var r = AplicarGesto(gesto, historia.Valor!, Login(quem) ?? e.UsuarioId.ToString(System.Globalization.CultureInfo.InvariantCulture), relogio.GetUtcNow());
                RegrasMatrix.Validar(r.Matriz);
                if (r.Mapa.Mapa is not null) RegrasMatrix.Validar(r.Mapa);
                return Results.Ok(r);
            }
            catch (Exception ex) when (ex is ArgumentException or InvalidOperationException) { return Results.Problem(ex.Message, statusCode: 400); }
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

    /// <summary>
    /// (projeto visual · item 9) Um gesto do desenho sobre os dois documentos em edição, aplicado por <see cref="GestosDoDesenhoMatrix"/> — as
    /// mesmas regras do desktop e do devcli. Nada grava: o Board guarda o resultado como rascunho e salva pelo gesto composto. O autor do
    /// eixo que nasce é o usuário do token; sem origem informada, a célula mínima leva a sua.
    /// </summary>
    private static ResultadoDoGestoV1 AplicarGesto(GestoDoDesenhoV1 g, IReadOnlyList<RevisaoMatrix> historico, string login, DateTimeOffset agora)
    {
        var d = new GestosDoDesenhoMatrix.Dupla(g.Mapa, g.Matriz);
        var autor = new AutorDoEixoMatrix(CadastroDosEixosMatrix.Usuario, login, agora);
        var origem = string.IsNullOrWhiteSpace(g.Origem) ? null : g.Origem.Trim();
        switch (g.Tipo)
        {
            case "criar-cartao":
                d = GestosDoDesenhoMatrix.CriarCartao(d, g.Componente!, g.Nome, g.Descricao, g.Referencia, g.Rotulo, autor);
                return new(d.Mapa, d.Matriz, [], null);
            case "cadastrar-eixo":
                // O componente ou a layer nova no mapa (o "+ Novo" da paleta), cadastrado pelo usuário: entra no desenho quando for solto num cartão.
                RegrasMatrix.Exigir(g.Papel is CadastroDosEixosMatrix.Componente or CadastroDosEixosMatrix.Layer, "Papel: componente ou layer.");
                return new(OperacoesDeComponenteMatrix.ComEixo(d.Mapa, g.Componente!, g.Papel, g.Nome, g.Descricao, null, g.Referencia, false, autor), d.Matriz, [], null);
            case "ligar-layer":
                d = GestosDoDesenhoMatrix.LigarLayer(d, historico, g.Componente!, g.Layer!, g.Nome, g.Frase, g.Dono, origem, autor, agora);
                return new(d.Mapa, d.Matriz, [], null);
            case "nao-se-aplica":
                d = GestosDoDesenhoMatrix.MarcarNaoSeAplica(d, historico, g.Componente!, g.Layer!, g.Nome, g.Motivo!, g.Dono, origem, autor);
                return new(d.Mapa, d.Matriz, [], null);
            case "decidir-as-demais":
                var (decidido, decididas) = GestosDoDesenhoMatrix.DecidirAsDemais(d, historico, g.Componente!, g.Motivo!, g.Dono, origem, autor);
                return new(decidido.Mapa, decidido.Matriz, decididas, null);
            case "tracar-seta":
                var (comSeta, relacao) = GestosDoDesenhoMatrix.TracarSeta(d, g.Componente!, g.Destino!, g.Motivo!);
                return new(comSeta.Mapa, comSeta.Matriz, [], relacao);
            default:
                throw new ArgumentException($"Gesto do desenho desconhecido: {g.Tipo}.");
        }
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
