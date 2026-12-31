using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace DevKitPage.Infrastructure;

/// <summary>
/// Os planos do usuário e os preços (projeto sync, item 1), no banco: o plano mora no <see cref="Usuario"/> e é lido a cada
/// requisição das rotas do Pro (uma consulta pela chave, sem cache: a troca pelo admin e o fim do período pago valem na chamada
/// seguinte); os preços moram em <see cref="PrecoDePlano"/>, um por plano e periodicidade.
/// </summary>
public sealed class Planos(DevKitPageDb db, TimeProvider relogio, IOptions<OpcoesDeLicenca> licencas, IVendaNoSite venda) : IPlanos
{
    private int Tolerancia => licencas.Value.ToleranciaDoPagamentoDias;

    public async Task<PlanoDoUsuario?> DoUsuarioAsync(int usuarioId, CancellationToken ct)
        => await db.Usuarios.AsNoTracking().Where(u => u.Id == usuarioId)
            .Select(u => new { u.Id, u.Plano, u.ProPagoAteUtc, u.PagoAteUtc, u.RenovacaoEncerrada, u.EhAdmin })
            .FirstOrDefaultAsync(ct) is { } u
            ? new PlanoDoUsuario(u.Id, RegrasDoPeriodoPago.Vigente(u.Plano, u.ProPagoAteUtc, u.PagoAteUtc, relogio.GetUtcNow(),
                RegrasDoPeriodoPago.Tolerancia(u.RenovacaoEncerrada, Tolerancia)), u.EhAdmin)
            : null;

    public async Task<IReadOnlyList<UsuarioDoPlanoV1>> ListarAsync(CancellationToken ct)
        => (await db.Usuarios.AsNoTracking().Include(u => u.Empresa).OrderBy(u => u.Login).ToListAsync(ct)).Select(Resumo).ToArray();

    public async Task<IReadOnlyList<CompradorSemPeriodoV1>> SemPeriodoAsync(CancellationToken ct)
    {
        // Só as compras pagas ANTES de a ativação ser gravada: as novas já dizem o que fizeram.
        var compras = (await db.ComprasDePagamento.AsNoTracking()
                .Where(c => c.Situacao == SituacoesDaCompraV1.Paga && c.PagaEmUtc != null && c.Ativacao == string.Empty).ToListAsync(ct))
            .ToLookup(c => c.Email, StringComparer.OrdinalIgnoreCase);
        var emails = compras.Select(g => g.Key).ToArray();
        var usuarios = await db.Usuarios.AsNoTracking().Include(u => u.Empresa)
            .Where(u => (u.Empresa != null && u.Empresa.Individual) || emails.Contains(u.Email) || emails.Contains(u.Login))
            .OrderBy(u => u.Login).ToListAsync(ct);
        return usuarios
            .Select(u => (Usuario: u, Compras: compras[RegrasDoEmail.Destinatario(u)].Concat(compras[u.Login]).DistinctBy(c => c.Id).OrderByDescending(c => c.PagaEmUtc).ToArray()))
            .Where(x => RegrasDoPeriodoPago.EsperaDecisao(x.Usuario, x.Usuario.Empresa, x.Compras.Length > 0))
            .Select(x => new CompradorSemPeriodoV1(Resumo(x.Usuario), x.Compras.Select(GestaoDoAsaas.Resumo).ToArray(), Utc(PeriodoPago.Das(x.Compras).AteUtc)))
            .ToArray();
    }

    public async Task<ResultadoDaGestao<UsuarioDoPlanoV1>> AlterarAsync(int usuarioId, string? plano, int quem, string autor, CancellationToken ct)
    {
        if (PlanosV1.Normalizar(plano) is not { } novo)
            return ResultadoDaGestao<UsuarioDoPlanoV1>.Falhou(FalhaNaGestao.Recusada, $"O plano é um de: {string.Join(", ", PlanosV1.Todos)}.");
        var usuario = await db.Usuarios.Include(u => u.Empresa).FirstOrDefaultAsync(u => u.Id == usuarioId, ct);
        if (usuario is null)
            return ResultadoDaGestao<UsuarioDoPlanoV1>.Falhou(FalhaNaGestao.NaoEncontrado, "Usuário não encontrado.");
        // O admin acessa tudo qualquer que seja o plano: trocar o próprio não muda nada, e a trilha ficaria enganosa.
        if (usuarioId == quem)
            return ResultadoDaGestao<UsuarioDoPlanoV1>.Falhou(FalhaNaGestao.Recusada, "Você não pode mudar o seu próprio plano.");

        // Conta o plano que VALE: dar o Pro a quem o comprou e deixou vencer é uma troca. O Pro comprado que ainda vale, no prazo ou
        // sem fim conhecido, também vira o do admin; só o que já é dele fica como está, sem reescrever a auditoria.
        if (Vigente(usuario).Plano != novo || (novo == PlanosV1.Pro && !RegrasDoPeriodoPago.ProDoAdmin(usuario, usuario.Empresa)))
        {
            usuario.Plano = novo;
            usuario.ProPagoAteUtc = null; // o Pro do admin não vence, e o Básico não tem Pro pago; o fim do período pago fica
            usuario.PlanoAlteradoEmUtc = relogio.GetUtcNow().UtcDateTime;
            usuario.PlanoAlteradoPor = Cortar(autor, 100);
            await db.SaveChangesAsync(ct);
        }

        return new(Resumo(usuario));
    }

    // (bugs-v9, item 3) Com os planos à venda: a landing e o /comprar leem os dois juntos.
    public async Task<PrecosDosPlanosV1> PrecosAsync(bool comAutor, CancellationToken ct)
        => new((await db.PrecosDosPlanos.AsNoTracking().ToListAsync(ct))
            .OrderBy(p => Ordem(PlanosV1.Todos, p.Plano)).ThenBy(p => Ordem(PlanosV1.Periodicidades, p.Periodicidade))
            .Select(p => Preco(p, comAutor))
            .ToArray(), (await venda.OfertaAsync(ct)).Planos);

    public async Task<PrecoDoPlanoV1?> PrecoAsync(string plano, string periodicidade, CancellationToken ct)
        => await db.PrecosDosPlanos.AsNoTracking().FirstOrDefaultAsync(p => p.Plano == plano && p.Periodicidade == periodicidade, ct) is { } preco
            ? Preco(preco, comAutor: false)
            : null;

    public async Task<ResultadoDaGestao<PrecosDosPlanosV1>> AlterarPrecosAsync(AlteracaoDePrecosV1? alteracao, string autor, CancellationToken ct)
    {
        var problema = RegrasDosPlanos.ValidarPrecos(alteracao);
        if (problema.Length > 0)
            return ResultadoDaGestao<PrecosDosPlanosV1>.Falhou(FalhaNaGestao.Recusada, problema);

        var agora = relogio.GetUtcNow().UtcDateTime;
        var atuais = await db.PrecosDosPlanos.ToListAsync(ct);
        foreach (var novo in alteracao!.Precos!)
        {
            var plano = PlanosV1.Normalizar(novo.Plano)!;
            var periodicidade = PlanosV1.NormalizarPeriodicidade(novo.Periodicidade)!;
            var atual = atuais.FirstOrDefault(p => p.Plano == plano && p.Periodicidade == periodicidade);
            if (atual is null)
            {
                atual = new PrecoDePlano { Plano = plano, Periodicidade = periodicidade };
                db.PrecosDosPlanos.Add(atual);
                atuais.Add(atual);
            }
            else if (atual.Valor == novo.Valor)
            {
                continue; // o mesmo valor não reescreve a auditoria
            }

            atual.Valor = novo.Valor;
            atual.AlteradoEmUtc = agora;
            atual.AlteradoPor = Cortar(autor, 100);
        }

        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Dois admins gravando o primeiro preço ao mesmo tempo: o índice único decide; quem perdeu relê e grava de novo.
            db.ChangeTracker.Clear();
            return ResultadoDaGestao<PrecosDosPlanosV1>.Falhou(FalhaNaGestao.Conflito, "Os preços mudaram ao mesmo tempo em outra sessão: releia e grave de novo.");
        }

        return new(await PrecosAsync(comAutor: true, ct));
    }

    private PlanoDoUsuario Vigente(Usuario u) => RegrasDoPeriodoPago.DoUsuario(u, relogio.GetUtcNow(), Tolerancia);

    private UsuarioDoPlanoV1 Resumo(Usuario u)
    {
        var vale = Vigente(u);
        return new(u.Id, u.Login, u.Nome, u.EhAdmin ? Papeis.Admin : u.Papel, u.EmpresaId, u.Empresa?.Nome, vale.Plano, vale.Recursos,
            Utc(u.PlanoAlteradoEmUtc), u.PlanoAlteradoPor.Length > 0 ? u.PlanoAlteradoPor : null, Utc(u.PagoAteUtc), Utc(u.ProPagoAteUtc));
    }

    private static DateTimeOffset? Utc(DateTime? data) => data is { } d ? DevKitPageDb.Utc(d) : null;

    private static PrecoDoPlanoV1 Preco(PrecoDePlano p, bool comAutor)
        => new(p.Plano, p.Periodicidade, p.Valor, PlanosV1.Moeda, DevKitPageDb.Utc(p.AlteradoEmUtc), comAutor ? p.AlteradoPor : null);

    private static int Ordem(IReadOnlyList<string> lista, string valor)
    {
        var indice = lista.ToList().IndexOf(valor);
        return indice < 0 ? int.MaxValue : indice;
    }

    private static string Cortar(string texto, int tamanho) => texto.Length <= tamanho ? texto : texto[..tamanho];
}
