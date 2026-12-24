using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Infrastructure;

/// <summary>
/// O que a compra paga diz a quem tem só o código dela (assinaturas-e-leads, item 6): até quando o acesso vale, se o plano foi
/// ativado e se o e-mail saiu, com o reenvio. Nada aqui revela o e-mail nem se a conta já existia antes da compra.
/// </summary>
public sealed partial class Pagamentos
{
    /// <summary>
    /// O fim do período que ESTA compra pagou, e não o da conta: a soma com o que a conta já tinha diria que ela existia antes. A
    /// renovação conta do período que ela renova.
    /// </summary>
    private DateOnly AcessoDaCompra(CompraDePagamento compra, DateTime pagaEm)
    {
        var inicio = RegrasDaAssinatura.InicioDaRenovacao(compra.RenovaDeUtc, pagaEm, licencas.Value.ToleranciaDoPagamentoDias);
        return DateOnly.FromDateTime(new PeriodoPago(compra.RenovaDeUtc, compra.RenovaDeUtc).Somar(compra.Plano, compra.Periodicidade, inicio).AteUtc!.Value);
    }

    private async Task<string?> SituacaoDoEmailAsync(CompraDePagamento compra, DateTime pagaEm, CancellationToken ct)
    {
        if (await DonoDaCompraAsync(compra, ct) is not { } dono)
            return null;
        var ultimo = await EmailsDaCompra(dono, pagaEm, await PagamentoSeguinteAsync(compra, dono, pagaEm, ct)).OrderByDescending(r => r.Id)
            .Select(r => new { r.Situacao, r.ProximaTentativaEmUtc }).FirstOrDefaultAsync(ct);
        return ultimo switch
        {
            null => null,
            { Situacao: SituacoesDoEmailV1.Enviado } => EmailsDaCompraV1.Enviado,
            { ProximaTentativaEmUtc: not null } => EmailsDaCompraV1.Tentando,
            _ => EmailsDaCompraV1.Falhou,
        };
    }

    public async Task ReenviarEmailDaCompraAsync(string codigo, CancellationToken ct)
    {
        if (await PeloCodigoAsync(codigo, ct) is not { Situacao: SituacoesDaCompraV1.Paga, PagaEmUtc: { } pagaEm } compra
            || await DonoDaCompraAsync(compra, ct) is not { } dono
            // Outro pagamento já mandou um e-mail mais novo: é pela compra dele que se reenvia.
            || await PagamentoSeguinteAsync(compra, dono, pagaEm, ct) is not null)
            return;

        var daCompra = EmailsDaCompra(dono, pagaEm, null);
        var ultimo = await daCompra.OrderByDescending(r => r.Id).FirstOrDefaultAsync(ct);
        if (ultimo is null || (ultimo.UltimaTentativaEmUtc ?? ultimo.CriadoEmUtc) > relogio.GetUtcNow().UtcDateTime - RegrasDosPagamentos.EsperaDoReenvioDoEmail)
            return;
        if (ultimo is { Situacao: not SituacoesDoEmailV1.Enviado, ProximaTentativaEmUtc: not null })
        {
            // Já está na fila: antecipa a MESMA tentativa, e a que está em andamento continua sozinha.
            await envios.ReenviarAsync(ultimo.Id, ct);
            return;
        }

        if (await daCompra.CountAsync(ct) > RegrasDosPagamentos.MaximoDeReenviosDoEmail)
            return;

        RegistroDeEmail novo;
        await using (var transacao = await db.Database.BeginTransactionAsync(ct))
        {
            // De dois pedidos ao mesmo tempo, só o que troca a reserva do último envio manda outro.
            var reserva = Guid.NewGuid().ToString("N");
            if (await db.EnviosDeEmail.Where(r => r.Id == ultimo.Id && r.Reserva == ultimo.Reserva).ExecuteUpdateAsync(s => s.SetProperty(r => r.Reserva, reserva), ct) != 1)
                return;
            novo = envios.Registrar(await db.Usuarios.SingleAsync(u => u.Id == dono, ct), ultimo.Tipo);
            await db.SaveChangesAsync(ct);
            await transacao.CommitAsync(ct);
        }

        await envios.EntregarAsync(novo);
    }

    private async Task<CompraDePagamento?> PeloCodigoAsync(string? codigo, CancellationToken ct)
    {
        var chave = (codigo ?? string.Empty).Trim().ToLowerInvariant();
        return chave.Length != 32 || !chave.All(char.IsAsciiHexDigitLower) ? null
            : await db.ComprasDePagamento.AsNoTracking().FirstOrDefaultAsync(c => c.Codigo == chave, ct);
    }

    private Task<int?> DonoDaCompraAsync(CompraDePagamento compra, CancellationToken ct)
        => compra.AssinaturaId is { } renovada
            ? db.Assinaturas.Where(a => a.Id == renovada).Select(a => (int?)a.UsuarioId).FirstOrDefaultAsync(ct)
            : db.Usuarios.Where(u => u.Email == compra.Email || u.Login == compra.Email).Select(u => (int?)u.Id).FirstOrDefaultAsync(ct);

    /// <summary>Quando o mesmo dono pagou a compra seguinte; nulo se esta é a última.</summary>
    private Task<DateTime?> PagamentoSeguinteAsync(CompraDePagamento compra, int dono, DateTime pagaEm, CancellationToken ct)
        => db.ComprasDePagamento
            .Where(c => c.PagaEmUtc > pagaEm && (c.Email == compra.Email || db.Assinaturas.Any(a => a.Id == c.AssinaturaId && a.UsuarioId == dono)))
            .MinAsync(c => c.PagaEmUtc, ct);

    /// <summary>
    /// Os e-mails do resultado desta compra. O envio não guarda a compra: ele é registrado com o pagamento, e por isso está entre
    /// este e o seguinte do mesmo dono.
    /// </summary>
    private IQueryable<RegistroDeEmail> EmailsDaCompra(int dono, DateTime pagaEm, DateTime? seguinte)
        => db.EnviosDeEmail.AsNoTracking().Where(r => r.UsuarioId == dono && (r.Tipo == TiposDeEmailV1.Compra || r.Tipo == TiposDeEmailV1.CompraSemAtivacao)
            && r.CriadoEmUtc >= pagaEm && (seguinte == null || r.CriadoEmUtc < seguinte));
}
