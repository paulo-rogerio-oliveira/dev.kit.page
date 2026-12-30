using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.Extensions.Options;

namespace DevKitPage.Api;

/// <summary>
/// O gateway Asaas (pagamento-asaas, item 1 — o contrato está em docs/pagamentos-asaas.md):
/// <list type="bullet">
/// <item><c>GET /api/pagamentos/configuracao</c> (anônima): simulado ou não, as formas habilitadas e se o CPF/CNPJ é exigido;</item>
/// <item><c>GET /api/pagamentos/compras/{codigo}</c> (anônima pelo código aleatório): a situação da compra para a tela acompanhar;</item>
/// <item><c>POST /api/pagamentos/compras/{codigo}/reenviar-email</c> (anônima, com a mesma resposta para qualquer código): o e-mail
/// da compra paga, de novo;</item>
/// <item><c>POST /api/pagamentos/asaas/webhook</c> (anônima na rota, conferida pelo header <c>asaas-access-token</c> em tempo
/// constante): o id do evento torna o reenvio inofensivo, e a resposta é 200 rápida;</item>
/// <item><c>/api/admin/pagamentos</c> (admin): o ambiente (sem a chave), as chaves Pix (listar e criar a aleatória), as compras,
/// as assinaturas em atraso ou canceladas e a simulação do pagamento no sandbox.</item>
/// </list>
/// O checkout continua em <c>POST /api/pagamentos/checkout</c> (<see cref="EndpointsDaUs425.MapearPagamentos"/>).
/// </summary>
public static class EndpointsDosPagamentos
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static void MapearPagamentosDoAsaas(this IEndpointRouteBuilder app)
    {
        var publico = app.MapGroup("/api/pagamentos").WithTags("Pagamentos");

        publico.MapGet("/configuracao", async (IPagamentos pagamentos, CancellationToken ct) => Results.Ok(await pagamentos.ConfiguracaoAsync(ct))).AllowAnonymous();

        publico.MapGet("/compras/{codigo}", async (string codigo, IPagamentos pagamentos, CancellationToken ct)
            => await pagamentos.CompraAsync(codigo, ct) is { } compra
                ? Results.Ok(compra)
                : Results.Problem("Compra não encontrada.", statusCode: StatusCodes.Status404NotFound)).AllowAnonymous();

        // A mesma resposta para qualquer código: a rota não diz se a compra existe, se foi paga nem se o e-mail saiu. Por isso o texto
        // traz as condições: o pedido dentro da espera, ou acima do limite, não manda nada.
        publico.MapPost("/compras/{codigo}/reenviar-email", async (string codigo, IPagamentos pagamentos, CancellationToken ct) =>
        {
            await pagamentos.ReenviarEmailDaCompraAsync(codigo, ct);
            return Results.Accepted(value: new AdesaoFeitaV1(
                $"Pedido recebido. Se ainda der para reenviar, o e-mail sai para o endereço informado na compra: a espera é de um minuto entre um envio e outro, e cada compra tem até {RegrasDosPagamentos.MaximoDeReenviosDoEmail} reenvios. Se ele não chegar, fale com o suporte."));
        }).AllowAnonymous().RequireRateLimiting(LimiteDeTaxa.PoliticaDaConta);

        publico.MapPost("/asaas/webhook", async (HttpContext http, IOptions<OpcoesDoAsaas> opcoes, IPagamentos pagamentos, CancellationToken ct) =>
        {
            // O token ANTES de ler o corpo: sem token configurado, nada confere (401), e o Asaas avisa no painel.
            if (!RegrasDosPagamentos.TokenDoWebhookValido(http.Request.Headers[RegrasDosPagamentos.CabecalhoDoWebhook].ToString(), opcoes.Value.TokenDoWebhook))
                return Results.Problem("Token do webhook inválido.", statusCode: StatusCodes.Status401Unauthorized);

            EventoDoAsaas? evento;
            try
            {
                evento = await JsonSerializer.DeserializeAsync<EventoDoAsaas>(http.Request.Body, Json, ct);
            }
            catch (JsonException)
            {
                return Results.Problem("O corpo não é um evento do Asaas.", statusCode: StatusCodes.Status400BadRequest);
            }

            if (evento is null || string.IsNullOrWhiteSpace(evento.Id) || evento.Id.Length > 100 || string.IsNullOrWhiteSpace(evento.Event))
                return Results.Problem("O evento precisa do id e do tipo.", statusCode: StatusCodes.Status400BadRequest);

            // 200 nos dois casos: o Asaas reenvia o que não teve 2xx (e para a fila depois de 15 falhas), e o repetido já foi feito.
            var novo = await pagamentos.ProcessarDoAsaasAsync(evento, ct);
            return Results.Ok(new { processado = novo });
        }).AllowAnonymous();

        var admin = app.MapGroup("/api/admin/pagamentos").WithTags("Pagamentos (admin)").RequireAuthorization(Seguranca.PoliticaAdmin);

        admin.MapGet("/", (IGestaoDoGateway gestao) => Results.Ok(gestao.Ambiente()));

        admin.MapGet("/chaves-pix", async (IGestaoDoGateway gestao, CancellationToken ct) => Resultado(await gestao.ChavesPixAsync(ct)));

        admin.MapPost("/chaves-pix", async (IGestaoDoGateway gestao, CancellationToken ct) => Resultado(await gestao.CriarChavePixAsync(ct)));

        admin.MapGet("/compras", async (IGestaoDoGateway gestao, CancellationToken ct) => Results.Ok(await gestao.ComprasAsync(ct)));

        admin.MapGet("/assinaturas", async (IGestaoDoGateway gestao, CancellationToken ct) => Results.Ok(await gestao.AssinaturasComPendenciaAsync(ct)));

        // As trocas da forma de pagamento e o que falta encerrar no Asaas (assinaturas-e-leads, item 11).
        admin.MapGet("/trocas", async (IAssinaturas assinaturas, CancellationToken ct) => Results.Ok(await assinaturas.TrocasAsync(ct)));

        admin.MapPost("/compras/{codigo}/simular", async (string codigo, IGestaoDoGateway gestao, CancellationToken ct)
            => Resultado(await gestao.SimularPagamentoAsync(codigo, ct)));
    }

    /// <summary>O valor em 200, ou a falha no status dela, com a mensagem (sem segredo) e o <c>codigo</c> quando há.</summary>
    internal static IResult Resultado<T>(ResultadoDoGateway<T> resultado) where T : class
    {
        if (resultado.Valor is { } valor)
            return Results.Ok(valor);
        var status = resultado.Falha switch
        {
            FalhaNoGateway.NaoEncontrado => StatusCodes.Status404NotFound,
            FalhaNoGateway.Conflito => StatusCodes.Status409Conflict,
            FalhaNoGateway.NaoConfigurado => StatusCodes.Status503ServiceUnavailable,
            FalhaNoGateway.Indisponivel => StatusCodes.Status502BadGateway,
            _ => StatusCodes.Status400BadRequest,
        };
        return Results.Problem(resultado.Mensagem, statusCode: status,
            extensions: resultado.Codigo is null ? null : new Dictionary<string, object?> { ["codigo"] = resultado.Codigo });
    }
}
