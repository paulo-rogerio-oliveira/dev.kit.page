using System.Security.Claims;
using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;

namespace DevKitPage.Api;

/// <summary>As rotas da API. Cada grupo diz a sua autorização; o resto cai na política padrão (usuário sem troca pendente).</summary>
public static class Endpoints
{
    public static void MapearAutenticacao(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/auth").WithTags("Autenticação");

        grupo.MapPost("/login", async (LoginRequest pedido, IUsuarios usuarios, EmissorDeToken emissor, CancellationToken ct) =>
        {
            var (resultado, usuario) = await usuarios.AutenticarAsync(pedido.Login, pedido.Senha, ct);
            return RespostaDoLogin(resultado, usuario, emissor);
        }).AllowAnonymous();

        // A RENOVAÇÃO do token (US #425): o app troca o token perto de vencer por um novo, sem pedir a senha — com as
        // MESMAS recusas do login (bloqueado pelo gestor, sem assento), para o corte do gestor valer também aqui.
        grupo.MapPost("/renovar", async (ClaimsPrincipal quem, IUsuarios usuarios, EmissorDeToken emissor, CancellationToken ct) =>
        {
            if (Seguranca.UsuarioId(quem) is not { } id)
                return Results.Unauthorized();
            var (resultado, usuario) = await usuarios.RenovarAsync(id, ct);
            return RespostaDoLogin(resultado, usuario, emissor);
        }).RequireAuthorization();

        // A renovação PELA MÁQUINA (o serviço do dev.kit com o app fechado): o app, logado, pede a renovação presa à máquina
        // (o JWT E a X-Machine-Key); o serviço a troca depois por um token novo só com a chave da máquina — sem a senha. Cada
        // troca devolve a renovação seguinte, e as recusas são as do login (bloqueio, assento) mais a senha trocada.
        // A máquina DESVINCULADA no site (o client credentials do item 9 do remote-control-v3) também não renova por aqui: o
        // "Desvincular" vale para o serviço inteiro, até o próximo login no app vincular de novo.
        grupo.MapPost("/sessao-da-maquina", async (HttpContext http, ClaimsPrincipal quem, IUsuarios usuarios, IMaquinas maquinas, IClientesDaMaquina clientes,
            EmissorDeToken emissor, CancellationToken ct) =>
        {
            if (Seguranca.UsuarioId(quem) is not { } id || await usuarios.ObterAsync(id, ct) is not { } usuario)
                return Results.Unauthorized();
            if (await maquinas.AutenticarAsync(http.Request.Headers[ContratoV1.CabecalhoDaChave].ToString(), ct) is not { } maquina)
                return Results.Problem("Informe a chave da máquina (X-Machine-Key): a renovação é de um usuário numa máquina.", statusCode: StatusCodes.Status401Unauthorized);
            if (await clientes.RevogadaAsync(maquina.Id, ct))
                return Results.Problem("Esta máquina foi desvinculada no site: entre no dev.kit com a sua conta para vinculá-la de novo.", statusCode: StatusCodes.Status401Unauthorized);
            return Results.Ok(emissor.EmitirRenovacaoDaMaquina(usuario, maquina.Id));
        });

        grupo.MapPost("/renovar-pela-maquina", async (RenovacaoPelaMaquinaV1? pedido, HttpContext http, IUsuarios usuarios, IMaquinas maquinas, IClientesDaMaquina clientes,
            EmissorDeToken emissor, CancellationToken ct) =>
        {
            const string invalida = "A renovação da máquina não vale mais: entre no dev.kit com a sua conta.";
            if (await maquinas.AutenticarAsync(http.Request.Headers[ContratoV1.CabecalhoDaChave].ToString(), ct) is not { } maquina
                || await emissor.LerRenovacaoDaMaquinaAsync(pedido?.Renovacao, maquina.Id) is not { } lida
                || await clientes.RevogadaAsync(maquina.Id, ct))
                return Results.Problem(invalida, statusCode: StatusCodes.Status401Unauthorized);
            var (resultado, usuario) = await usuarios.RenovarAsync(lida.UsuarioId, ct);
            if (resultado != ResultadoDoLogin.Ok)
                return RespostaDoLogin(resultado, usuario, emissor);
            // A senha trocada (o carimbo é outro) ou a troca pendente: só o login no app volta a valer.
            if (EmissorDeToken.Carimbo(usuario!) != lida.Carimbo || usuario!.DeveTrocarSenha)
                return Results.Problem(invalida, statusCode: StatusCodes.Status401Unauthorized);
            return Results.Ok(new SessaoRenovadaPelaMaquinaV1(emissor.Emitir(usuario), emissor.EmitirRenovacaoDaMaquina(usuario, maquina.Id)));
        }).AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        // A política de login do app (US #405), num ponto que NÃO depende do GitHub: o app a lê daqui, e o
        // GitHub fora do ar não muda quem precisa entrar. Desde a US #425 ela é POR EMPRESA: a da empresa do token
        // ou da máquina da chave (X-Machine-Key), e o DEVKIT_LOGIN_OBRIGATORIO vira só o padrão.
        grupo.MapGet("/politica", async (HttpContext http, ClaimsPrincipal quem, IMaquinas maquinas, IContas contas, CancellationToken ct)
                => Results.Ok(new PoliticaDeLoginV1(await EndpointsDaUs425.LoginObrigatorioAsync(http, quem, maquinas, contas, ct))))
            .AllowAnonymous();

        grupo.MapPost("/trocar-senha", async (TrocarSenhaRequest pedido, ClaimsPrincipal quem, IUsuarios usuarios, EmissorDeToken emissor, CancellationToken ct) =>
        {
            if (Seguranca.UsuarioId(quem) is not { } id)
                return Results.Unauthorized();

            var erro = await usuarios.TrocarSenhaAsync(id, pedido.SenhaAtual, pedido.NovaSenha, ct);
            if (erro.Length > 0)
                return Results.Problem(erro, statusCode: StatusCodes.Status400BadRequest);

            // Um token NOVO, sem a troca pendente: é ele que abre o dashboard.
            return Results.Ok(emissor.Emitir((await usuarios.ObterAsync(id, ct))!));
        }).RequireAuthorization(Seguranca.PoliticaAutenticado);
    }

    /// <summary>O token, ou a recusa — cada uma com o seu "codigo" (US #425): o dev.kit mostra a mensagem própria de cada caso.</summary>
    private static IResult RespostaDoLogin(ResultadoDoLogin resultado, Usuario? usuario, EmissorDeToken emissor)
        => resultado switch
        {
            ResultadoDoLogin.Ok => Results.Ok(emissor.Emitir(usuario!)),
            // O bloqueio temporário diz ATÉ quando (US #405): o app mostra a hora de tentar de novo.
            ResultadoDoLogin.Bloqueado => Results.Problem(
                "Usuário bloqueado por excesso de tentativas. Tente de novo mais tarde.", statusCode: StatusCodes.Status423Locked,
                extensions: usuario?.BloqueadoAteUtc is { } ate
                    ? new Dictionary<string, object?> { ["codigo"] = CodigosDeRecusa.BloqueadoTemporario, ["bloqueadoAte"] = new DateTimeOffset(DateTime.SpecifyKind(ate, DateTimeKind.Utc)) }
                    : new Dictionary<string, object?> { ["codigo"] = CodigosDeRecusa.BloqueadoTemporario }),
            // O bloqueio do admin (ou do gestor) não vence sozinho: sem bloqueadoAte.
            ResultadoDoLogin.BloqueadoPeloAdmin => Results.Problem(
                "Usuário bloqueado pelo administrador. Fale com ele para voltar a entrar.", statusCode: StatusCodes.Status423Locked,
                extensions: new Dictionary<string, object?> { ["codigo"] = CodigosDeRecusa.BloqueadoPeloAdmin }),
            ResultadoDoLogin.SemAssento => Results.Problem(
                "A sua empresa não tem assento livre para você. Fale com o gestor.", statusCode: StatusCodes.Status403Forbidden,
                extensions: new Dictionary<string, object?> { ["codigo"] = CodigosDeRecusa.SemAssento }),
            _ => Results.Problem("Login ou senha inválidos.", statusCode: StatusCodes.Status401Unauthorized),
        };

    public static void MapearMaquinas(this IEndpointRouteBuilder app)
    {
        // Anônimo NA ROTA, e conferido no corpo: registra quem tem o código de registro configurado,
        // ou o admin autenticado (sem troca pendente).
        // A máquina que JÁ existe só se registra de novo apresentando a chave atual (X-Machine-Key) ou pelo
        // admin; sem ela, 409 — o dev.kit que perdeu a chave se registra como máquina nova, com outro id.
        // Desde a US #425 o registro com a impressão da máquina devolve também o TRIAL assinado, contado do primeiro
        // registro daquela impressão — reinstalar o dev.kit não reinicia os 14 dias.
        app.MapPost("/api/maquinas/registrar", async (
            MachineRegistrationV1 pedido, HttpContext http, ClaimsPrincipal quem, IOptions<OpcoesDeTelemetria> opcoes, IMaquinas maquinas, ILicencas licencas,
            CancellationToken ct) =>
        {
            var maquinaId = (pedido.MaquinaId ?? string.Empty).Trim();
            if (maquinaId.Length is 0 or > 64)
                return Results.Problem("maquinaId é obrigatório (até 64 caracteres).", statusCode: StatusCodes.Status400BadRequest);

            var admin = Seguranca.EhAdmin(quem);
            var codigo = opcoes.Value.CodigoDeRegistro ?? string.Empty;
            var porCodigo = codigo.Length > 0 && ChaveDeMaquina.Iguais(codigo, pedido.CodigoRegistro ?? string.Empty);
            if (!admin && !porCodigo)
                return Results.Problem("Registro recusado: informe o código de registro (ou use um token de admin).", statusCode: StatusCodes.Status401Unauthorized);

            var chaveAtual = http.Request.Headers[ContratoV1.CabecalhoDaChave].ToString();
            if (await maquinas.RegistrarAsync(maquinaId, pedido.VersaoDevKit, pedido.CodigoEmpresa, pedido.Colaborador, chaveAtual, admin, ct) is not { } registro)
                return Results.Problem(
                    "Esta máquina já está registrada: registre de novo com a chave atual (X-Machine-Key), ou registre-se com outro id.",
                    statusCode: StatusCodes.Status409Conflict);
            var trial = await maquinas.AutenticarAsync(registro.Chave, ct) is { } maquina ? await licencas.TrialAsync(maquina.Id, pedido.Impressao, ct) : null;
            return Results.Ok(new MachineRegistrationResponseV1(registro.Chave, registro.Empresa, registro.Adesao, trial));
        }).AllowAnonymous().WithTags("Máquinas");
    }

    public static void MapearTelemetria(this IEndpointRouteBuilder app)
    {
        app.MapPost("/api/telemetria/lote", async (HttpContext http, IOptions<OpcoesDeTelemetria> opcoes, IIngestaoDeTelemetria ingestao, CancellationToken ct) =>
        {
            var limite = opcoes.Value.MaxBytesPorLote;
            if (http.Request.ContentLength > limite)
                return Results.Problem($"O lote passa de {limite} bytes.", statusCode: StatusCodes.Status413PayloadTooLarge);
            if (http.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } corpo)
                corpo.MaxRequestBodySize = limite; // o corpo sem Content-Length (chunked) também para no limite

            TelemetryBatchV1? lote;
            try
            {
                lote = await http.Request.ReadFromJsonAsync<TelemetryBatchV1>(ct);
            }
            catch (JsonException ex)
            {
                return Results.Problem($"O corpo não é um lote v1 válido: {ex.Message}", statusCode: StatusCodes.Status400BadRequest);
            }

            var maquina = int.Parse(http.User.FindFirstValue(AutenticacaoDeMaquina.ClaimDaMaquina)!, System.Globalization.CultureInfo.InvariantCulture);
            var publica = http.User.FindFirstValue(AutenticacaoDeMaquina.ClaimDoIdPublico) ?? string.Empty;
            if (ValidadorDeLote.Validar(lote, publica, opcoes.Value.MaxEventosPorLote) is { } recusa)
                return Results.Problem(recusa.Mensagem, statusCode: recusa.Status);

            return Results.Accepted(value: await ingestao.RegistrarAsync(maquina, lote!, ct));
        }).RequireAuthorization(Seguranca.PoliticaMaquina).WithTags("Telemetria");
    }

    /// <summary>
    /// O painel. Toda rota lê o <see cref="EscopoDoPainel"/> do token (US #381) e o passa às consultas,
    /// que o aplicam num ponto só; o filtro de máquina fora do escopo é 403, e não uma lista vazia — o
    /// gestor não sonda outra empresa pelo id. O que é só do admin (a reação aos erros, os pedidos de
    /// demonstração) está sob a <see cref="Seguranca.PoliticaAdmin"/>. O grupo inteiro exige a
    /// <see cref="Seguranca.PoliticaPainel"/> (US #405): o dev entra no app, mas não aqui.
    /// </summary>
    public static void MapearPainel(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/dashboard").WithTags("Dashboard").RequireAuthorization(Seguranca.PoliticaPainel);

        grupo.MapGet("/maquinas", (ClaimsPrincipal quem, IConsultasDoPainel consultas, CancellationToken ct)
            => ComEscopo(quem, consultas, null, async escopo => Results.Ok(await consultas.MaquinasAsync(escopo, ct)), ct));

        grupo.MapGet("/quantidade", (DateOnly? de, DateOnly? ate, int? maquina, ClaimsPrincipal quem, IConsultasDoPainel consultas, TimeProvider relogio, CancellationToken ct)
            => ComEscopo(quem, consultas, maquina, async escopo => Results.Ok(await consultas.QuantidadeAsync(escopo, Periodo.Pedido(de, ate, Hoje(relogio)), maquina, ct)), ct));

        grupo.MapGet("/qualidade", (DateOnly? de, DateOnly? ate, int? maquina, ClaimsPrincipal quem, IConsultasDoPainel consultas, TimeProvider relogio, CancellationToken ct)
            => ComEscopo(quem, consultas, maquina, async escopo => Results.Ok(await consultas.QualidadeAsync(escopo, Periodo.Pedido(de, ate, Hoje(relogio)), maquina, ct)), ct));

        // O log tem o recorte por tipo, detalhe e harness da sessão: é o que lista uma a uma as falhas que os
        // totais só contam (ex.: tipo=TurnoFalhou&detalhe=nao-classificada&harness=claude).
        grupo.MapGet("/eventos", (DateOnly? de, DateOnly? ate, int? maquina, string? tipo, string? detalhe, string? harness, int? pagina, int? tamanho,
                ClaimsPrincipal quem, IConsultasDoPainel consultas, TimeProvider relogio, CancellationToken ct)
            => ComHarnessValido(harness, cli => ComEscopo(quem, consultas, maquina, async escopo =>
                Results.Ok(await consultas.EventosAsync(escopo, Periodo.Pedido(de, ate, Hoje(relogio)), maquina,
                    new FiltroDoLog(tipo?.Trim(), detalhe?.Trim(), cli), pagina ?? 1, tamanho ?? 50, ct)), ct)));

        // As exceções não classificadas (US #381): os grupos, o detalhe com o trace, a reação e a
        // exportação — o dado para abrir o Bug ou escrever o detector que tira o grupo daqui. O harness
        // deixa só as falhas de turno daquele CLI.
        grupo.MapGet("/erros", (DateOnly? de, DateOnly? ate, int? maquina, string? harness, int? pagina, int? tamanho, ClaimsPrincipal quem, IConsultasDoPainel consultas, TimeProvider relogio, CancellationToken ct)
            => ComHarnessValido(harness, cli => ComEscopo(quem, consultas, maquina, async escopo =>
                Results.Ok(await consultas.ErrosAsync(escopo, Periodo.Pedido(de, ate, Hoje(relogio)), maquina, cli, pagina ?? 1, tamanho ?? 20, ct)), ct)));

        grupo.MapGet("/erros/{id:long}", (long id, DateOnly? de, DateOnly? ate, ClaimsPrincipal quem, IConsultasDoPainel consultas, TimeProvider relogio, CancellationToken ct)
            => ComErroVisivel(quem, consultas, id, async escopo =>
                await consultas.ErroAsync(escopo, id, Periodo.Pedido(de, ate, Hoje(relogio)), ct) is { } detalhe ? Results.Ok(detalhe) : Results.NotFound(), ct));

        grupo.MapPut("/erros/{id:long}/estado", async (long id, AlterarEstadoDoGrupo? pedido, IReacaoAErros reacao, CancellationToken ct) =>
        {
            var problema = RegrasDeErro.Validar(pedido);
            if (problema.Length > 0)
                return Results.Problem(problema, statusCode: StatusCodes.Status400BadRequest);
            return await reacao.AlterarEstadoAsync(id, pedido!, ct) ? Results.NoContent() : Results.NotFound();
        }).RequireAuthorization(Seguranca.PoliticaAdmin);

        grupo.MapGet("/erros/{id:long}/exportar", (long id, DateOnly? de, DateOnly? ate, ClaimsPrincipal quem, IConsultasDoPainel consultas,
                IAuditoriaDeAcesso auditoria, TimeProvider relogio, CancellationToken ct)
            => ComErroVisivel(quem, consultas, id, async escopo =>
            {
                var periodo = Periodo.Pedido(de, ate, Hoje(relogio));
                if (await consultas.ErroAsync(escopo, id, periodo, ct) is not { } detalhe)
                    return Results.NotFound();

                // A exportação leva os nomes das máquinas e as ocorrências: é acesso a dado, e fica na trilha como a do uso.
                await auditoria.RegistrarAsync(Seguranca.UsuarioId(quem) ?? 0, quem.FindFirstValue(JwtRegisteredClaimNames.Name) ?? string.Empty, escopo,
                    $"exportar json do grupo de exceção {detalhe.Grupo.Assinatura} de {periodo.De:yyyy-MM-dd} a {periodo.Ate:yyyy-MM-dd}", detalhe.Ocorrencias.Count, ct);
                var json = JsonSerializer.SerializeToUtf8Bytes(detalhe, Exportacao);
                return Results.File(json, "application/json", $"excecao-{detalhe.Grupo.Assinatura}.json");
            }, ct)).RequireRateLimiting(LimiteDeTaxa.PoliticaDaExportacao);

        // O plano empresarial (US #381): os colaboradores que consentiram e a COLETA — a exportação
        // por colaborador e dia, em CSV ou JSON, com cada acesso registrado na trilha de auditoria.
        grupo.MapGet("/colaboradores", (ClaimsPrincipal quem, IConsultasDoPainel consultas, CancellationToken ct)
            => ComEscopo(quem, consultas, null, async escopo => Results.Ok(await consultas.ColaboradoresAsync(escopo, ct)), ct));

        grupo.MapGet("/exportar", (string? formato, DateOnly? de, DateOnly? ate, int? maquina, ClaimsPrincipal quem,
                IConsultasDoPainel consultas, IAuditoriaDeAcesso auditoria, TimeProvider relogio, CancellationToken ct)
            => ComEscopo(quem, consultas, maquina, async escopo =>
            {
                var csv = !string.Equals(formato, "json", StringComparison.OrdinalIgnoreCase);
                if (formato is not null && csv && !string.Equals(formato, "csv", StringComparison.OrdinalIgnoreCase))
                    return Results.Problem("formato é csv ou json.", statusCode: StatusCodes.Status400BadRequest);

                var periodo = Periodo.Pedido(de, ate, Hoje(relogio));
                var linhas = await consultas.ExportarAsync(escopo, periodo, maquina, ct);
                var oQue = $"exportar {(csv ? "csv" : "json")} de {periodo.De:yyyy-MM-dd} a {periodo.Ate:yyyy-MM-dd}" + (maquina is null ? string.Empty : $" máquina {maquina}");
                await auditoria.RegistrarAsync(Seguranca.UsuarioId(quem) ?? 0, quem.FindFirstValue(JwtRegisteredClaimNames.Name) ?? string.Empty, escopo, oQue, linhas.Count, ct);

                var nome = $"uso-dos-colaboradores-{periodo.De:yyyyMMdd}-{periodo.Ate:yyyyMMdd}";
                return csv
                    ? Results.File(System.Text.Encoding.UTF8.GetPreamble().Concat(System.Text.Encoding.UTF8.GetBytes(ExportacaoCsv.Gerar(linhas))).ToArray(), "text/csv", nome + ".csv")
                    : Results.File(JsonSerializer.SerializeToUtf8Bytes(linhas, Exportacao), "application/json", nome + ".json");
            }, ct)).RequireRateLimiting(LimiteDeTaxa.PoliticaDaExportacao);

        // O ROI por work item (US #387): a foto mais recente de cada (máquina, item) que o dev.kit calculou.
        grupo.MapGet("/roi", (DateOnly? de, DateOnly? ate, int? maquina, ClaimsPrincipal quem, IConsultasDoPainel consultas, TimeProvider relogio, CancellationToken ct)
            => ComEscopo(quem, consultas, maquina, async escopo => Results.Ok(await consultas.RoiAsync(escopo, Periodo.Pedido(de, ate, Hoje(relogio)), maquina, ct)), ct));

        // O feedback das entregas (US #417): o joinha de cada turno avaliado e as métricas dele — o que a
        // ferramenta de análise do dev.kit lê (nunca o banco). O período invertido é 400, e não trocado em
        // silêncio como nas rotas da tela.
        grupo.MapGet("/feedback", (DateOnly? de, DateOnly? ate, int? maquina, int? pagina, int? tamanho, ClaimsPrincipal quem, IConsultasDoPainel consultas, TimeProvider relogio, CancellationToken ct)
            => ComPeriodoValido(de, ate, () => ComEscopo(quem, consultas, maquina, async escopo =>
                Results.Ok(await consultas.FeedbackAsync(escopo, Periodo.Pedido(de, ate, Hoje(relogio)), maquina, pagina ?? 1, tamanho ?? 50, ct)), ct)));

        grupo.MapGet("/feedback/metricas", (DateOnly? de, DateOnly? ate, int? maquina, ClaimsPrincipal quem, IConsultasDoPainel consultas, TimeProvider relogio, CancellationToken ct)
            => ComPeriodoValido(de, ate, () => ComEscopo(quem, consultas, maquina, async escopo =>
                Results.Ok(await consultas.MetricasDeFeedbackAsync(escopo, Periodo.Pedido(de, ate, Hoje(relogio)), maquina, ct)), ct)));

        // Os pedidos de demonstração: ler e excluir (eliminação a pedido do titular) — contatos de
        // venda, só do admin (o gestor de uma empresa cliente não os vê).
        grupo.MapGet("/demonstracoes", (int? pagina, int? tamanho, IPedidosDeDemonstracao pedidos, CancellationToken ct)
            => pedidos.ListarAsync(pagina ?? 1, tamanho ?? 20, ct)).RequireAuthorization(Seguranca.PoliticaAdmin);

        grupo.MapDelete("/demonstracoes/{id:long}", async (long id, IPedidosDeDemonstracao pedidos, CancellationToken ct)
            => await pedidos.ExcluirAsync(id, ct) ? Results.NoContent() : Results.NotFound()).RequireAuthorization(Seguranca.PoliticaAdmin);
    }

    /// <summary>As empresas e os gestores (US #381): só o admin cadastra.</summary>
    public static void MapearEmpresas(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/empresas").WithTags("Empresas").RequireAuthorization(Seguranca.PoliticaAdmin);

        grupo.MapGet("/", (IEmpresas empresas, CancellationToken ct) => empresas.ListarAsync(ct));

        grupo.MapPost("/", async (EmpresaNova? empresa, IEmpresas empresas, CancellationToken ct) =>
        {
            var erros = ValidadorDeEmpresa.Validar(empresa);
            if (erros.Count > 0)
                return Results.ValidationProblem(erros, "Confira os dados da empresa.");
            var criada = await empresas.CriarAsync(empresa!, ct);
            return Results.Created($"/api/empresas/{criada.Id}", criada);
        }).RequireRateLimiting(LimiteDeTaxa.PoliticaDaExportacao);

        grupo.MapPost("/{id:int}/gestores", async (int id, GestorNovo? gestor, IEmpresas empresas, CancellationToken ct) =>
        {
            var problema = ValidadorDeEmpresa.ValidarLogin(gestor?.Login);
            if (problema.Length > 0)
                return Results.Problem(problema, statusCode: StatusCodes.Status400BadRequest);

            var (criado, erro) = await empresas.CriarGestorAsync(id, gestor!.Login, ct);
            if (erro.Length > 0)
                return Results.Problem(erro, statusCode: StatusCodes.Status409Conflict);
            return criado is null ? Results.NotFound() : Results.Created($"/api/empresas/{id}/gestores/{criado.Id}", criado);
        }).RequireRateLimiting(LimiteDeTaxa.PoliticaDaExportacao);
    }

    /// <summary>
    /// A gestão de usuários (US #405): só o admin. A senha TEMPORÁRIA sai UMA vez — na criação e na
    /// redefinição —, e a lista nunca a traz. Criar e redefinir têm o limite por usuário das outras rotas
    /// que cadastram.
    /// </summary>
    public static void MapearUsuarios(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/usuarios").WithTags("Usuários").RequireAuthorization(Seguranca.PoliticaAdmin);

        grupo.MapGet("/", (IGestaoDeUsuarios usuarios, CancellationToken ct) => usuarios.ListarAsync(ct));

        grupo.MapPost("/", async (UsuarioNovo? novo, IGestaoDeUsuarios usuarios, CancellationToken ct) =>
        {
            var erros = ValidadorDeUsuario.Validar(novo);
            if (erros.Count > 0)
                return Results.ValidationProblem(erros, "Confira os dados do usuário.");
            var criado = await usuarios.CriarAsync(novo!, ct);
            return criado.Valor is { } valor ? Results.Created($"/api/usuarios/{valor.Usuario.Id}", valor) : Falha(criado);
        }).RequireRateLimiting(LimiteDeTaxa.PoliticaDaExportacao);

        grupo.MapPut("/{id:int}", async (int id, UsuarioEditado? edicao, ClaimsPrincipal quem, IGestaoDeUsuarios usuarios, CancellationToken ct) =>
        {
            var erros = ValidadorDeUsuario.Validar(edicao);
            if (erros.Count > 0)
                return Results.ValidationProblem(erros, "Confira os dados do usuário.");
            var editado = await usuarios.EditarAsync(id, edicao!, Seguranca.UsuarioId(quem) ?? 0, ct);
            return editado.Valor is { } valor ? Results.Ok(valor) : Falha(editado);
        });

        grupo.MapPut("/{id:int}/bloqueio", async (int id, BloqueioDoUsuario? pedido, ClaimsPrincipal quem, IGestaoDeUsuarios usuarios, CancellationToken ct) =>
        {
            if (pedido is null)
                return Results.Problem("Informe se o usuário fica bloqueado.", statusCode: StatusCodes.Status400BadRequest);
            var alterado = await usuarios.BloquearAsync(id, pedido.Bloqueado, Seguranca.UsuarioId(quem) ?? 0, ct);
            return alterado.Valor is { } valor ? Results.Ok(valor) : Falha(alterado);
        });

        grupo.MapPost("/{id:int}/senha", async (int id, IGestaoDeUsuarios usuarios, CancellationToken ct) =>
        {
            var redefinido = await usuarios.RedefinirSenhaAsync(id, ct);
            return redefinido.Valor is { } valor ? Results.Ok(valor) : Falha(redefinido);
        }).RequireRateLimiting(LimiteDeTaxa.PoliticaDaExportacao);
    }

    /// <summary>A falha da gestão de usuários no status HTTP: 404, 409 ou 400, sempre com a mensagem.</summary>
    private static IResult Falha<T>(ResultadoDaGestao<T> resultado) where T : class
        => Results.Problem(resultado.Mensagem, statusCode: resultado.Falha switch
        {
            FalhaNaGestao.NaoEncontrado => StatusCodes.Status404NotFound,
            FalhaNaGestao.Conflito => StatusCodes.Status409Conflict,
            FalhaNaGestao.Proibida => StatusCodes.Status403Forbidden,
            _ => StatusCodes.Status400BadRequest,
        });

    /// <summary>
    /// As versões do dev.kit (US #405), lidas das GitHub Releases pelo <see cref="IReleasesDoDevKit"/>. A
    /// última é anônima (a landing e o app a mostram antes do login, e os clientes antigos leem o campo). O download
    /// EXIGE o login desde o new-direction (item 8), que reverte a decisão da US #425 (o download anônimo): quem não tem
    /// conta se cadastra (<c>POST /api/conta/cadastro</c>) e recebe o link por e-mail. A conta de teste baixa pelo site SÓ por
    /// esse link (<see cref="EndpointsDoLinkDeDownload"/>; assinaturas-e-leads, item 4). Basta estar autenticado
    /// (<see cref="Seguranca.PoliticaAutenticado"/>: a troca de senha pendente não impede baixar), e o limite por IP
    /// (<see cref="LimiteDeTaxa.PoliticaDoDownload"/>) continua. Continua um PROXY em streaming do zip: o app e a landing
    /// nunca veem o token do GitHub, nem o endereço do asset.
    /// </summary>
    public static void MapearVersoes(this IEndpointRouteBuilder app)
    {
        var grupo = app.MapGroup("/api/versoes").WithTags("Versões");

        grupo.MapGet("/ultima", async (HttpContext http, ClaimsPrincipal quem, IReleasesDoDevKit releases, IMaquinas maquinas, IContas contas, CancellationToken ct) =>
        {
            if (await releases.EstaveisAsync(ct) is not [var ultima, ..])
                return Indisponivel();
            // O download aponta para a versão COMPLETA (/9.1/download): um cliente 8 segue esta URL e recebe o pacote da 9.1.
            return Results.Ok(new VersaoV1(
                ultima.Versao, ultima.Tag, ultima.Nome, ultima.PublicadaEm, ultima.Destaques, ultima.TamanhoBytes, ultima.Sha256,
                $"/api/versoes/{ultima.Completa}/download", await EndpointsDaUs425.LoginObrigatorioAsync(http, quem, maquinas, contas, ct),
                ultima.Completa.ToString(), ultima.Novidades));
        }).AllowAnonymous();

        // A versão pedida é o inteiro (/136/download, /9/download — a mais nova da linha) ou a completa (/9.1/download —
        // a exata): a rota inteira de sempre continua respondendo. O que não é versão (RegrasDeVersao.Pedida) é 404, como
        // era quando a rota só casava com o inteiro; o literal /ultima/download tem precedência sobre o parâmetro.
        // Com LOGIN desde o new-direction (item 8). É a rota do dev.kit INSTALADO (o PacoteDaVersao do git.kit) e aceita
        // também a conta de teste (assinaturas-e-leads): a atualização dela usa o token do login, e a senha só existe
        // porque um link do e-mail já foi usado.
        grupo.MapGet("/{versao}/download", (string versao, HttpContext http, IReleasesDoDevKit releases, CancellationToken ct)
            => BaixarVersaoAsync(versao, http, releases, ct))
            .RequireAuthorization(Seguranca.PoliticaAutenticado).RequireRateLimiting(LimiteDeTaxa.PoliticaDoDownload);

        // O ALIAS PERMANENTE da última versão (US #467 · task #471): o endereço que continua valendo quando sair a próxima
        // versão, o que o /{N}/download não faz. Mesmo handler, mesmo streaming, o MESMO login e a MESMA cota por IP: é o
        // mesmo download (a landing o baixa com o token da sessão) — menos para a conta de teste, que recebe o 403 próprio.
        grupo.MapGet("/ultima/download", async (HttpContext http, ClaimsPrincipal quem, IDownloadsDoTeste downloads, IReleasesDoDevKit releases, IRegistroDeLeads leads, CancellationToken ct) =>
            {
                if (Seguranca.UsuarioId(quem) is not { } id || await downloads.SoPeloLinkAsync(id, ct))
                    return EndpointsDoLinkDeDownload.SoPeloLink();
                var transmitiu = false;
                var resposta = await BaixarVersaoAsync(null, http, releases, ct, () =>
                {
                    transmitiu = true;
                    return Task.FromResult<IResult?>(null);
                });
                // Chegou ao fim: o interrompido lança antes daqui. A atualização do dev.kit (/{versao}/download) não é uma etapa do lead.
                if (transmitiu)
                    await leads.RegistrarDaContaAsync(id, EtapasDoLeadV1.Baixou);
                return resposta;
            })
            .RequireAuthorization(Seguranca.PoliticaAutenticado).RequireRateLimiting(LimiteDeTaxa.PoliticaDoDownload);
    }

    /// <summary>
    /// Transmite o zip de uma versão estável — a pedida, ou a última quando <paramref name="versao"/> é nulo (o alias
    /// <c>/api/versoes/ultima/download</c>). A pedida pelo inteiro é a mais nova daquele maior (a lista vem ordenada por
    /// maior.menor); pela completa, a exata (<see cref="RegrasDeVersao.Pedida"/>). 503 sem versão estável ou sem o
    /// pacote; 404 para a versão que não existe (inclusive o maior.menor antes da 9).
    /// </summary>
    /// <param name="antesDeTransmitir">Roda com o pacote já aberto, antes do primeiro byte: a recusa que devolver vira a resposta.</param>
    internal static async Task<IResult> BaixarVersaoAsync(
        string? versao, HttpContext http, IReleasesDoDevKit releases, CancellationToken ct, Func<Task<IResult?>>? antesDeTransmitir = null)
    {
        if (await releases.EstaveisAsync(ct) is not { Count: > 0 } estaveis)
            return Indisponivel();
        ReleaseDoDevKit? release;
        if (versao is null)
            release = estaveis[0];
        else if (RegrasDeVersao.Pedida(versao) is { } pedida)
            release = estaveis.FirstOrDefault(r => r.Completa.Maior == pedida.Maior && (pedida.Menor is null || r.Completa.Menor == pedida.Menor));
        else
            release = null;
        if (release is null)
            return Results.Problem($"A versão {versao} do dev.kit não existe (ou não é estável).", statusCode: StatusCodes.Status404NotFound);

        await using var pacote = await releases.AbrirPacoteAsync(release, ct);
        if (pacote is null)
            return Indisponivel();
        if (antesDeTransmitir is not null && await antesDeTransmitir() is { } recusa)
            return recusa;

        // Os cabeçalhos são NOSSOS (nada do GitHub passa adiante) e o corpo é copiado em streaming:
        // o zip nunca é bufferizado na API.
        await EndpointsDaUs425.Transmitir(http, pacote, $"devkit-{release.Completa}.zip", ct);
        return Results.Empty;
    }

    /// <summary>O 503 das versões: genérico, sem nada do GitHub (nem o corpo, nem o motivo, nem o token).</summary>
    private static IResult Indisponivel()
        => Results.Problem("A atualização do dev.kit está indisponível no momento. Tente de novo em alguns minutos.", statusCode: StatusCodes.Status503ServiceUnavailable);

    /// <summary>
    /// Roda a consulta com o escopo do token: sem escopo válido, 403; com filtro de máquina fora do
    /// escopo (outra empresa, ou sem consentimento), 403.
    /// </summary>
    private static async Task<IResult> ComEscopo(
        ClaimsPrincipal quem, IConsultasDoPainel consultas, int? maquina, Func<EscopoDoPainel, Task<IResult>> consulta, CancellationToken ct)
    {
        if (Seguranca.Escopo(quem) is not { } escopo)
            return Results.Forbid();
        if (maquina is { } id && !await consultas.MaquinaVisivelAsync(escopo, id, ct))
            return Results.Forbid();
        return await consulta(escopo);
    }

    /// <summary>Roda a consulta só com o período válido (<see cref="RegrasDeAvaliacao.ValidarPeriodo"/>); senão 400 com o ProblemDetails.</summary>
    private static Task<IResult> ComPeriodoValido(DateOnly? de, DateOnly? ate, Func<Task<IResult>> consulta)
    {
        var problema = RegrasDeAvaliacao.ValidarPeriodo(de, ate);
        return problema.Length > 0
            ? Task.FromResult(Results.Problem(problema, statusCode: StatusCodes.Status400BadRequest))
            : consulta();
    }

    /// <summary>Roda a consulta com o harness normalizado (<see cref="RegrasDoHarness.TryNormalizar"/>); o desconhecido é 400.</summary>
    private static Task<IResult> ComHarnessValido(string? harness, Func<string?, Task<IResult>> consulta)
        => RegrasDoHarness.TryNormalizar(harness, out var cli)
            ? consulta(cli)
            : Task.FromResult(Results.Problem(RegrasDoHarness.Invalido, statusCode: StatusCodes.Status400BadRequest));

    /// <summary>Roda a consulta de um grupo de erro só se ele tiver ocorrência no escopo — senão 403 para o gestor, 404 para o admin.</summary>
    private static async Task<IResult> ComErroVisivel(
        ClaimsPrincipal quem, IConsultasDoPainel consultas, long id, Func<EscopoDoPainel, Task<IResult>> consulta, CancellationToken ct)
    {
        if (Seguranca.Escopo(quem) is not { } escopo)
            return Results.Forbid();
        if (!await consultas.ErroVisivelAsync(escopo, id, ct))
            return escopo.EhAdmin ? Results.NotFound() : Results.Forbid();
        return await consulta(escopo);
    }

    public static void MapearDemonstracoes(this IEndpointRouteBuilder app)
    {
        // A única escrita anônima da API: validada antes do banco e limitada por IP do cliente.
        app.MapPost("/api/demonstracoes", async (PedidoDeDemonstracaoV1? pedido, IPedidosDeDemonstracao pedidos, CancellationToken ct) =>
        {
            var erros = ValidadorDeDemonstracao.Validar(pedido);
            if (erros.Count > 0)
                return Results.ValidationProblem(erros, "Confira os campos do pedido.");

            var criado = await pedidos.RegistrarAsync(pedido!, ct);
            return Results.Created($"/api/dashboard/demonstracoes/{criado.Id}", criado);
        }).AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDoFormulario).WithTags("Demonstrações");
    }

    /// <summary>
    /// O estado da prévia (projeto previa-completa, item 1): com o modo demonstração, <c>demonstracao: true</c> e as contas
    /// da semente — o login as mostra; sem ele, <c>false</c> e nenhuma conta. Anônima: é lida antes do login.
    /// </summary>
    public static void MapearPrevia(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/previa", (IOptions<OpcoesDoModoDeDemonstracao> demo) => demo.Value.Ativo
                ? new PreviaV1(true, RegrasDoModoDeDemonstracao.Contas)
                : new PreviaV1(false, []))
            .AllowAnonymous().WithTags("Prévia");
    }

    private static DateOnly Hoje(TimeProvider relogio) => DateOnly.FromDateTime(relogio.GetUtcNow().UtcDateTime);

    /// <summary>O JSON dos arquivos exportados: o mesmo camelCase da API, indentado para quem abre o arquivo.</summary>
    private static readonly JsonSerializerOptions Exportacao = new(JsonSerializerDefaults.Web) { WriteIndented = true };
}
