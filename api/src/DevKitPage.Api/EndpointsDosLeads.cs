using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api;

/// <summary>
/// Os leads para o admin (assinaturas-e-leads, item 5):
/// <list type="bullet">
/// <item><c>GET /api/admin/leads</c>: a página, com os filtros <c>?etapa=&amp;situacao=&amp;origem=&amp;de=&amp;ate=</c>;</item>
/// <item><c>GET /api/admin/leads/totais</c>: quantos chegaram a cada etapa, nos mesmos filtros menos o da etapa;</item>
/// <item><c>GET /api/admin/leads/exportar</c>: o CSV do filtro, registrado na trilha de acesso;</item>
/// <item><c>GET</c>, <c>PUT</c> e <c>DELETE /api/admin/leads/{id}</c>: o detalhe, a situação e a anotação, e a exclusão — que não toca na
/// conta, na compra nem no pedido de demonstração.</item>
/// </list>
/// </summary>
public static class EndpointsDosLeads
{
    public static void MapearLeads(this IEndpointRouteBuilder app)
    {
        var admin = app.MapGroup("/api/admin/leads").WithTags("Leads (admin)").RequireAuthorization(Seguranca.PoliticaAdmin);

        admin.MapGet("/", ([AsParameters] FiltroDeLeads filtro, int? pagina, int? tamanho, ILeads leads, CancellationToken ct)
            => ComFiltro(filtro, async () => Results.Ok(await leads.ListarAsync(filtro, pagina ?? 1, tamanho ?? 20, ct))));

        admin.MapGet("/totais", ([AsParameters] FiltroDeLeads filtro, ILeads leads, CancellationToken ct)
            => ComFiltro(filtro, async () => Results.Ok(await leads.TotaisAsync(filtro, ct))));

        admin.MapGet("/exportar", ([AsParameters] FiltroDeLeads filtro, ClaimsPrincipal quem, ILeads leads, IAuditoriaDeAcesso auditoria, TimeProvider relogio, CancellationToken ct)
            => ComFiltro(filtro, async () =>
            {
                var linhas = await leads.ExportarAsync(filtro, ct);
                // A trilha antes do arquivo: sem o registro, nada é entregue.
                await auditoria.RegistrarAsync(Seguranca.UsuarioId(quem) ?? 0, quem.FindFirstValue(JwtRegisteredClaimNames.Name) ?? string.Empty, EscopoDoPainel.Tudo,
                    OQue(filtro), linhas.Count, ct);
                byte[] csv = [.. Encoding.UTF8.GetPreamble(), .. Encoding.UTF8.GetBytes(ExportacaoDeLeads.Gerar(linhas))];
                return Results.File(csv, "text/csv", $"leads-{relogio.GetUtcNow():yyyyMMdd}.csv");
            })).RequireRateLimiting(LimiteDeTaxa.PoliticaDaExportacao);

        admin.MapGet("/{id:long}", async (long id, ILeads leads, CancellationToken ct)
            => await leads.LerAsync(id, ct) is { } lead ? Results.Ok(lead) : Results.NotFound());

        admin.MapPut("/{id:long}", async (long id, LeadEditadoV1? edicao, ILeads leads, CancellationToken ct)
            => EndpointsDaUs425.Resultado(await leads.EditarAsync(id, edicao ?? new LeadEditadoV1(), ct)));

        admin.MapDelete("/{id:long}", async (long id, ILeads leads, CancellationToken ct)
            => await leads.ExcluirAsync(id, ct) ? Results.NoContent() : Results.NotFound());
    }

    /// <summary>O que foi exportado, para a trilha: o filtro, e nunca um lead.</summary>
    private static string OQue(FiltroDeLeads filtro)
    {
        var texto = new StringBuilder("exportar csv de leads");
        if (filtro.De is { } de)
            texto.Append($" de {de:yyyy-MM-dd}");
        if (filtro.Ate is { } ate)
            texto.Append($" até {ate:yyyy-MM-dd}");
        if (!string.IsNullOrEmpty(filtro.Etapa))
            texto.Append($", etapa {filtro.Etapa}");
        if (!string.IsNullOrEmpty(filtro.Situacao))
            texto.Append($", situação {filtro.Situacao}");
        if (!string.IsNullOrWhiteSpace(filtro.Origem))
            texto.Append($", origem {RegrasDosLeads.Limpar(filtro.Origem, RegrasDosLeads.TamanhoMaximoDaOrigem)}");
        return texto.ToString();
    }

    private static Task<IResult> ComFiltro(FiltroDeLeads filtro, Func<Task<IResult>> consulta)
        => RegrasDosLeads.Validar(filtro) is { Length: > 0 } problema
            ? Task.FromResult(Results.Problem(problema, statusCode: StatusCodes.Status400BadRequest))
            : consulta();
}
