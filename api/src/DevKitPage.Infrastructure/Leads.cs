using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DevKitPage.Infrastructure;

/// <summary>
/// O registro das etapas do lead (assinaturas-e-leads, item 5). Cada uma abre um escopo próprio: a falha não contamina o contexto nem a
/// transação de quem chamou, e nada daqui sobe — só o tipo do erro vai ao log, sem o e-mail.
/// </summary>
public sealed class RegistroDeLeads(IServiceScopeFactory escopos, IOptions<OpcoesDaConta> conta, TimeProvider relogio, ILogger<RegistroDeLeads> log) : IRegistroDeLeads
{
    /// <summary>Quanto a operação da pessoa espera, no máximo, pelo registro.</summary>
    private static readonly TimeSpan Prazo = TimeSpan.FromSeconds(5);

    public Task RegistrarAsync(AtoDoLead ato) => SemFalharAsync(ato.Etapa, ct => GravarAsync(ato, ct));

    public Task RegistrarDaContaAsync(int usuarioId, string etapa) => SemFalharAsync(etapa, async ct =>
    {
        await using var escopo = escopos.CreateAsyncScope();
        if (await escopo.ServiceProvider.GetRequiredService<DevKitPageDb>().Usuarios.AsNoTracking().FirstOrDefaultAsync(u => u.Id == usuarioId, ct) is { } usuario)
            await GravarAsync(new AtoDoLead(RegrasDoEmail.Destinatario(usuario), etapa), ct);
    });

    private async Task SemFalharAsync(string etapa, Func<CancellationToken, Task> gravar)
    {
        try
        {
            using var prazo = new CancellationTokenSource(Prazo);
            await gravar(prazo.Token);
        }
        catch (Exception ex)
        {
            log.LogError("A etapa {Etapa} de um lead não foi registrada ({Erro}); a operação da pessoa seguiu.", etapa, ex.GetType().Name);
        }
    }

    private async Task GravarAsync(AtoDoLead ato, CancellationToken ct)
    {
        var email = RegrasDaConta.Email(ato.Email);
        if (email.Length > ValidadorDeDemonstracao.TamanhoMaximoDoEmail || !ValidadorDeDemonstracao.EmailValido(email))
            return;
        for (var tentativa = 1; ; tentativa++)
        {
            await using var escopo = escopos.CreateAsyncScope();
            var db = escopo.ServiceProvider.GetRequiredService<DevKitPageDb>();
            var lead = await db.Leads.FirstOrDefaultAsync(l => l.Email == email, ct);
            var novo = lead is null;
            if (lead is null)
            {
                if (!RegrasDosLeads.Cria(ato.Etapa))
                    return;
                db.Leads.Add(lead = new Lead { Email = email });
            }

            if (!RegrasDosLeads.Aplicar(lead, ato, relogio.GetUtcNow().UtcDateTime, conta.Value.UrlDoSite))
                return;
            try
            {
                await db.SaveChangesAsync(ct);
                return;
            }
            catch (DbUpdateException) when (novo && tentativa == 1)
            {
                // Dois pedidos da mesma pessoa ao mesmo tempo: o índice único guarda um lead só, e a segunda volta o atualiza.
            }
        }
    }
}

/// <summary>Os leads para o admin.</summary>
public sealed class Leads(DevKitPageDb db, TimeProvider relogio) : ILeads
{
    /// <summary>Quantas origens o filtro da tela recebe.</summary>
    private const int MaximoDeOrigens = 200;

    public async Task<Pagina<LeadResumoV1>> ListarAsync(FiltroDeLeads filtro, int pagina, int tamanho, CancellationToken ct)
    {
        tamanho = Math.Clamp(tamanho, 1, 200);
        pagina = Math.Clamp(pagina, 1, int.MaxValue / tamanho);
        var consulta = Filtrar(filtro);
        var total = await consulta.CountAsync(ct);
        var linhas = await EmOrdem(consulta).Skip((pagina - 1) * tamanho).Take(tamanho).ToListAsync(ct);
        return new Pagina<LeadResumoV1>(linhas.Select(RegrasDosLeads.Resumo).ToArray(), total, pagina, tamanho);
    }

    public async Task<TotaisDosLeadsV1> TotaisAsync(FiltroDeLeads filtro, CancellationToken ct)
    {
        var consulta = Filtrar(filtro with { Etapa = null });
        var totais = new List<TotalDaEtapaV1>();
        foreach (var etapa in EtapasDoLeadV1.Todas)
            totais.Add(new(etapa, RegrasDosLeads.Titulo(etapa), await consulta.CountAsync(RegrasDosLeads.Chegou(etapa), ct)));
        var origens = await db.Leads.Where(l => l.Origem != string.Empty).Select(l => l.Origem).Distinct().OrderBy(o => o).Take(MaximoDeOrigens).ToListAsync(ct);
        return new TotaisDosLeadsV1(await consulta.CountAsync(ct), totais, origens);
    }

    public async Task<LeadV1?> LerAsync(long id, CancellationToken ct)
        => await db.Leads.AsNoTracking().FirstOrDefaultAsync(l => l.Id == id, ct) is { } lead ? RegrasDosLeads.Detalhe(lead) : null;

    public async Task<IReadOnlyList<LeadV1>> ExportarAsync(FiltroDeLeads filtro, CancellationToken ct)
        => (await EmOrdem(Filtrar(filtro)).ToListAsync(ct)).Select(RegrasDosLeads.Detalhe).ToArray();

    public async Task<ResultadoDaGestao<LeadV1>> EditarAsync(long id, LeadEditadoV1 edicao, CancellationToken ct)
    {
        if (RegrasDosLeads.Validar(edicao) is { Length: > 0 } problema)
            return ResultadoDaGestao<LeadV1>.Falhou(FalhaNaGestao.Recusada, problema);
        if (await db.Leads.FirstOrDefaultAsync(l => l.Id == id, ct) is not { } lead)
            return ResultadoDaGestao<LeadV1>.Falhou(FalhaNaGestao.NaoEncontrado, "Lead não encontrado.");
        lead.Situacao = edicao.Situacao ?? lead.Situacao;
        lead.Anotacao = edicao.Anotacao?.Trim() ?? lead.Anotacao;
        await db.SaveChangesAsync(ct);
        return new(RegrasDosLeads.Detalhe(lead));
    }

    public async Task<bool> ExcluirAsync(long id, CancellationToken ct)
    {
        if (await db.Leads.FirstOrDefaultAsync(l => l.Id == id, ct) is not { } lead)
            return false;
        await LeadsExcluidos.ApagarAsync(db, [lead], relogio.GetUtcNow().UtcDateTime, ct);
        return true;
    }

    private static IOrderedQueryable<Lead> EmOrdem(IQueryable<Lead> leads) => leads.OrderByDescending(l => l.UltimaAtividadeEmUtc).ThenByDescending(l => l.Id);

    private IQueryable<Lead> Filtrar(FiltroDeLeads filtro)
    {
        var leads = db.Leads.AsNoTracking();
        if (!string.IsNullOrEmpty(filtro.Etapa))
            leads = leads.Where(RegrasDosLeads.NaEtapa(filtro.Etapa));
        if (!string.IsNullOrEmpty(filtro.Situacao))
            leads = leads.Where(l => l.Situacao == filtro.Situacao);
        if (!string.IsNullOrWhiteSpace(filtro.Origem))
        {
            var origem = filtro.Origem.Trim().ToLowerInvariant();
            origem = origem == OrigensDoLeadV1.SemRegistro ? string.Empty : origem;
            leads = leads.Where(l => l.Origem == origem);
        }

        if (filtro.De is { } de)
        {
            var inicio = de.ToDateTime(TimeOnly.MinValue);
            leads = leads.Where(l => l.PrimeiroContatoEmUtc >= inicio);
        }

        if (filtro.Ate is { } ate && ate < DateOnly.MaxValue)
        {
            var fim = ate.AddDays(1).ToDateTime(TimeOnly.MinValue);
            leads = leads.Where(l => l.PrimeiroContatoEmUtc < fim);
        }

        return leads;
    }
}

/// <summary>A exclusão de um lead: a linha sai e o hash do e-mail fica, na mesma gravação, para a carga não o trazer de volta.</summary>
internal static class LeadsExcluidos
{
    public static async Task ApagarAsync(DevKitPageDb db, IReadOnlyCollection<Lead> leads, DateTime agora, CancellationToken ct)
    {
        var hashes = leads.Select(l => RegrasDosLeads.HashDoEmail(l.Email)).ToArray();
        var jaExcluidos = await db.LeadsExcluidos.Where(e => hashes.Contains(e.EmailHash)).Select(e => e.EmailHash).ToListAsync(ct);
        db.LeadsExcluidos.AddRange(hashes.Except(jaExcluidos).Select(h => new LeadExcluido { EmailHash = h, ExcluidoEmUtc = agora }));
        db.Leads.RemoveRange(leads);
        await db.SaveChangesAsync(ct);
    }
}

/// <summary>O expurgo dos leads sem atividade além de <see cref="OpcoesDeLeads.RetencaoDias"/>, na volta do expurgo diário.</summary>
public sealed class ExpurgoDeLeads(DevKitPageDb db, IOptions<OpcoesDeLeads> opcoes, TimeProvider relogio) : IExpurgoDeLeads
{
    private const int Lote = 200;

    public async Task<int> ExpurgarAsync(CancellationToken ct)
    {
        var agora = relogio.GetUtcNow().UtcDateTime;
        var corte = agora.AddDays(-Math.Max(1, opcoes.Value.RetencaoDias));
        var apagados = 0;
        while (await db.Leads.Where(l => l.UltimaAtividadeEmUtc < corte).OrderBy(l => l.Id).Take(Lote).ToListAsync(ct) is { Count: > 0 } vencidos)
        {
            await LeadsExcluidos.ApagarAsync(db, vencidos, agora, ct);
            db.ChangeTracker.Clear();
            apagados += vencidos.Count;
        }

        return apagados;
    }
}
