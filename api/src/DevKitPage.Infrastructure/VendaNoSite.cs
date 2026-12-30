using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace DevKitPage.Infrastructure;

/// <summary>
/// A Venda no site (bugs-v9, item 3), no banco: uma linha por plano ou forma que o admin já gravou (<see cref="ItemDaVenda"/>), lida a
/// cada pedido — sem cache: o que o admin desliga sai da compra nova já no pedido seguinte, em qualquer instância da API. O teto das
/// formas é a configuração (<see cref="RegrasDosPagamentos.TetoDasFormas"/>).
/// <para>
/// Sem a tabela (o <c>VendaNoSite.sql</c> ainda não aplicado no Azure SQL), tudo continua à venda, como antes do recurso: a leitura
/// pública e o checkout não caem, e só a gravação do admin é recusada, com o script a aplicar.
/// </para>
/// </summary>
public sealed class VendaNoSite(DevKitPageDb db, TimeProvider relogio, IOptions<OpcoesDoAsaas> asaas, EsquemaDoBanco esquema) : IVendaNoSite
{
    /// <summary>A tabela, para a API saber se o script do Azure SQL já rodou (<see cref="EsquemaDoBanco.TemATabela"/>).</summary>
    public const string Tabela = "VendaNoSite";

    private IReadOnlyList<string> Teto => RegrasDosPagamentos.TetoDasFormas(asaas.Value);

    public async Task<VendaDoSiteV1> LerAsync(CancellationToken ct)
    {
        var gravados = await GravadosAsync(ct);
        var teto = Teto;
        ItemDaVendaV1 Item(string tipo, string chave, bool permitido)
        {
            var gravado = gravados.FirstOrDefault(g => g.Tipo == tipo && g.Chave == chave);
            return new ItemDaVendaV1(chave, gravado?.Ligado ?? true, permitido,
                gravado is null ? null : DevKitPageDb.Utc(gravado.AlteradoEmUtc), gravado is null ? null : gravado.AlteradoPor);
        }

        return new VendaDoSiteV1(
            PlanosV1.Todos.Select(p => Item(RegrasDaVenda.Plano, p, permitido: true)).ToArray(),
            FormasDePagamentoV1.AVenda.Select(f => Item(RegrasDaVenda.Forma, f, teto.Contains(f))).ToArray());
    }

    public async Task<OfertaDoSite> OfertaAsync(CancellationToken ct) => RegrasDaVenda.Oferta(await GravadosAsync(ct), Teto);

    public async Task<ResultadoDaGestao<VendaDoSiteV1>> AlterarAsync(AlteracaoDaVendaV1? alteracao, string autor, CancellationToken ct)
    {
        var (problema, codigo) = RegrasDaVenda.Validar(alteracao, Teto);
        if (problema.Length > 0)
            return ResultadoDaGestao<VendaDoSiteV1>.Falhou(FalhaNaGestao.Recusada, problema, codigo);
        if (!esquema.TemATabela(Tabela))
            return ResultadoDaGestao<VendaDoSiteV1>.Falhou(FalhaNaGestao.Conflito,
                "O banco ainda não tem a tabela da Venda no site: aplique api/scripts/sqlserver/VendaNoSite.sql e reinicie a API.");

        var ligados = alteracao!.Planos!.Select(p => (RegrasDaVenda.Plano, PlanosV1.Normalizar(p)!))
            .Concat(alteracao.Formas!.Select(f => (RegrasDaVenda.Forma, RegrasDaVenda.NormalizarForma(f)!)))
            .ToHashSet();
        var agora = relogio.GetUtcNow().UtcDateTime;
        var atuais = await db.ItensDaVenda.ToListAsync(ct);
        var todos = PlanosV1.Todos.Select(p => (Tipo: RegrasDaVenda.Plano, Chave: p))
            .Concat(FormasDePagamentoV1.AVenda.Select(f => (Tipo: RegrasDaVenda.Forma, Chave: f)));
        foreach (var (tipo, chave) in todos)
        {
            var ligado = ligados.Contains((tipo, chave));
            var atual = atuais.FirstOrDefault(i => i.Tipo == tipo && i.Chave == chave);
            // O que não muda não reescreve a auditoria; o que nunca foi gravado só ganha linha quando sai da venda.
            if ((atual?.Ligado ?? true) == ligado)
                continue;
            if (atual is null)
            {
                atual = new ItemDaVenda { Tipo = tipo, Chave = chave };
                db.ItensDaVenda.Add(atual);
            }

            atual.Ligado = ligado;
            atual.AlteradoEmUtc = agora;
            atual.AlteradoPor = autor.Length <= 100 ? autor : autor[..100];
        }

        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Dois admins gravando a primeira vez ao mesmo tempo: o índice único decide; quem perdeu relê e grava de novo.
            db.ChangeTracker.Clear();
            return ResultadoDaGestao<VendaDoSiteV1>.Falhou(FalhaNaGestao.Conflito, "A venda mudou ao mesmo tempo em outra sessão: releia e grave de novo.");
        }

        return new(await LerAsync(ct));
    }

    private async Task<IReadOnlyList<ItemDaVenda>> GravadosAsync(CancellationToken ct)
        => esquema.TemATabela(Tabela) ? await db.ItensDaVenda.AsNoTracking().ToListAsync(ct) : [];
}
