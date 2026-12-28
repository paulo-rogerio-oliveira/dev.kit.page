using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DevKitPage.Infrastructure;

/// <summary>
/// A fila do controle remoto de quem comprou o Pro (assinaturas-e-leads, item 10): pedida logo depois do pagamento e, se aquele
/// pedido falhou ou a compra é anterior a esta versão, pela conferência periódica. Quem cria a fila no Azure continua sendo o worker.
/// </summary>
public sealed class FilasDoPro(
    DevKitPageDb db, IProvisao provisao, TimeProvider relogio, IOptions<OpcoesDaProvisao> opcoes, IOptions<OpcoesDeLicenca> licencas, ILogger<FilasDoPro> log)
    : IFilasDoPro
{
    public async Task<bool> PedirAsync(int usuarioId, CancellationToken ct)
    {
        try
        {
            var pedido = await provisao.PedirFilaAsync(usuarioId, RegrasDoPeriodoPago.AutorDaCompra, RegrasDaProvisao.RegiaoPadrao(opcoes.Value), ct, soSemNenhuma: true);
            if (pedido.Valor is not { } aceito)
            {
                log.LogWarning("A fila do Pro comprado pelo usuário {Usuario} não foi pedida: {Mensagem}", usuarioId, pedido.Mensagem);
                return false;
            }

            if (aceito.Novo)
                log.LogInformation("Fila {Recurso} pedida pelo Pro comprado do usuário {Usuario}.", aceito.Recurso.Id, usuarioId);
            return aceito.Novo;
        }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            // O que ficou rastreado do pedido que falhou não pode ir junto na próxima gravação deste contexto.
            db.ChangeTracker.Clear();
            log.LogError(e, "O pedido da fila do Pro comprado pelo usuário {Usuario} falhou; a conferência periódica pede de novo.", usuarioId);
            return false;
        }
    }

    public async Task<int> ConferirAsync(CancellationToken ct)
    {
        var semFila = db.Usuarios.Where(u => !db.RecursosProvisionados.Any(
            r => r.UsuarioId == u.Id && r.Tipo == ProvisaoV1.TipoFila && r.Estado != ProvisaoV1.EstadoRemovido));
        var pedidas = 0;
        foreach (var usuario in await EmVigorAsync(db, semFila, relogio.GetUtcNow(), licencas.Value.ToleranciaDoPagamentoDias, ct))
        {
            if (await PedirAsync(usuario, ct))
                pedidas++;
        }

        return pedidas;
    }

    /// <summary>Quais dos <paramref name="usuarios"/> têm o Pro comprado em vigor (<see cref="RegrasDoPeriodoPago.ProCompradoEmVigor"/>).</summary>
    internal static async Task<IReadOnlyList<int>> EmVigorAsync(DevKitPageDb db, IQueryable<Usuario> usuarios, DateTimeOffset agora, int diasDeTolerancia, CancellationToken ct)
    {
        var comPro = await usuarios.AsNoTracking().Include(u => u.Empresa).Where(u => u.Plano == PlanosV1.Pro && !u.EhAdmin).OrderBy(u => u.Id).ToListAsync(ct);
        // Só o Pro do admin precisa das compras: nos outros, o usuário já diz até quando vale o que comprou.
        var emails = comPro.Where(u => RegrasDoPeriodoPago.ProDoAdmin(u, u.Empresa)).SelectMany(u => new[] { u.Email, u.Login })
            .Where(e => e.Length > 0).Distinct().ToArray();
        var compras = (emails.Length == 0 ? [] : await db.ComprasDePagamento.AsNoTracking()
                .Where(c => c.Situacao == SituacoesDaCompraV1.Paga && c.PagaEmUtc != null && c.Ativacao != AtivacoesDaCompraV1.SemAtivacao && emails.Contains(c.Email))
                .ToListAsync(ct))
            .ToLookup(c => c.Email, StringComparer.OrdinalIgnoreCase);
        return comPro
            .Where(u => RegrasDoPeriodoPago.ProCompradoEmVigor(u, u.Empresa, compras[u.Email].Concat(compras[u.Login]).DistinctBy(c => c.Id), agora, diasDeTolerancia))
            .Select(u => u.Id).ToArray();
    }
}
