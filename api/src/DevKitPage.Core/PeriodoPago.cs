using System.Globalization;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// Até quando vai o que foi pago (assinaturas-e-leads, item 2): o fim do Pro comprado e o fim de tudo. O Pro é usado primeiro e
/// o Básico pago vem depois dele, em qualquer ordem de compra: nenhum tempo pago se perde.
/// </summary>
public sealed record PeriodoPago(DateTime? ProAteUtc, DateTime? AteUtc)
{
    /// <summary>
    /// Soma um período pago em <paramref name="em"/>. O mesmo plano continua de onde o atual termina (ou de agora, se já
    /// terminou); o Pro começa na hora e empurra os dias de Básico que ainda restam.
    /// </summary>
    public PeriodoPago Somar(string plano, string periodicidade, DateTime em)
    {
        var inicio = Maior(em, ProAteUtc);
        if (plano != PlanosV1.Pro)
            return this with { AteUtc = Fim(Maior(inicio, AteUtc), periodicidade) };
        var fimDoPro = Fim(inicio, periodicidade);
        var diasDeBasico = AteUtc is { } ate && ate > inicio ? (ate.Date - inicio.Date).Days : 0;
        return new PeriodoPago(fimDoPro, fimDoPro.AddDays(diasDeBasico));
    }

    /// <summary>O período das compras pagas, na ordem do pagamento.</summary>
    public static PeriodoPago Das(IEnumerable<CompraDePagamento> compras)
        => compras.Where(c => c.PagaEmUtc is not null).OrderBy(c => c.PagaEmUtc)
            .Aggregate(new PeriodoPago(null, null), (periodo, c) => periodo.Somar(c.Plano, c.Periodicidade, c.PagaEmUtc!.Value));

    private static DateTime Maior(DateTime a, DateTime? b) => b is { } outra && outra > a ? outra : a;

    /// <summary>O fim do dia (UTC), um mês ou um ano depois: a validade "até 28/10" vale o dia 28 inteiro, como a da licença.</summary>
    private static DateTime Fim(DateTime inicio, string periodicidade)
        => RegrasDeLicenca.FimDoDia(DateOnly.FromDateTime(inicio).AddMonths(periodicidade == PlanosV1.Anual ? 12 : 1)).UtcDateTime;
}

/// <summary>
/// As regras do plano pago (assinaturas-e-leads, item 2). <see cref="Vigente"/> é a ÚNICA resposta a "que plano vale agora": as
/// rotas do Pro, o heartbeat, o login, a renovação da sessão, a conta e as listas do admin passam por ela. O plano comprado
/// continua gravado depois de vencido, e um novo pagamento devolve tudo.
/// </summary>
public static class RegrasDoPeriodoPago
{
    /// <summary>Os dias de atraso do pagamento que ainda mantêm o acesso (o padrão de <see cref="OpcoesDeLicenca.ToleranciaDoPagamentoDias"/>).</summary>
    public const int DiasDeTolerancia = 3;

    /// <summary>O autor da troca de plano feita pelo pagamento (a auditoria do <c>PlanoAlteradoPor</c>).</summary>
    public const string AutorDaCompra = "pagamento";

    /// <summary>
    /// O plano que vale agora. O Pro sem fim gravado (dado pelo admin, ou comprado antes desta versão) não vence. O comprado vale
    /// até o fim do período mais a tolerância — sem ela quando já há Básico pago depois: aí não há atraso, há a troca de plano.
    /// </summary>
    public static string Vigente(string plano, DateTime? proPagoAteUtc, DateTime? pagoAteUtc, DateTimeOffset agora, int diasDeTolerancia)
    {
        if (plano != PlanosV1.Pro || proPagoAteUtc is not { } fim)
            return plano;
        if (pagoAteUtc is null || pagoAteUtc <= fim)
            fim = ComTolerancia(fim, diasDeTolerancia);
        return agora.UtcDateTime < fim ? PlanosV1.Pro : PlanosV1.Basico;
    }

    /// <summary>O plano que vale agora para o usuário, com o que ele libera.</summary>
    public static PlanoDoUsuario DoUsuario(Usuario usuario, DateTimeOffset agora, int diasDeTolerancia)
        => new(usuario.Id, Vigente(usuario.Plano, usuario.ProPagoAteUtc, usuario.PagoAteUtc, agora, Tolerancia(usuario.RenovacaoEncerrada, diasDeTolerancia)), usuario.EhAdmin);

    /// <summary>A tolerância que vale: nenhuma para quem cancelou ou foi estornado, porque não há pagamento atrasado a esperar.</summary>
    public static int Tolerancia(bool renovacaoEncerrada, int diasDeTolerancia) => renovacaoEncerrada ? 0 : diasDeTolerancia;

    public static DateTime ComTolerancia(DateTime fim, int diasDeTolerancia) => fim.AddDays(Math.Max(0, diasDeTolerancia));

    /// <summary>O Pro que veio do admin, e não de uma compra: nenhuma compra o rebaixa nem lhe põe prazo.</summary>
    public static bool ProDoAdmin(Usuario usuario, Empresa? empresa)
        => usuario is { Plano: PlanosV1.Pro, ProPagoAteUtc: null }
           && (empresa is not { Individual: true } || AlteradoPeloAdmin(usuario));

    /// <summary>A última troca de plano foi de um admin, e não de um pagamento.</summary>
    private static bool AlteradoPeloAdmin(Usuario usuario) => usuario.PlanoAlteradoPor is not ("" or AutorDaCompra);

    /// <summary>O Pro comprado antes de o fim do período ser gravado: vale até o admin decidir ou a próxima compra.</summary>
    public static bool ProSemFim(Usuario usuario, Empresa? empresa)
        => usuario is { Plano: PlanosV1.Pro, ProPagoAteUtc: null } && !ProDoAdmin(usuario, empresa);

    /// <summary>
    /// O Pro COMPRADO que vale agora (assinaturas-e-leads, item 10): é ele que dá a fila do controle remoto sem a liberação do
    /// admin. Inclui o comprado antes de o fim do período ser gravado. O Pro só dado pelo admin não conta, e a conta bloqueada ou
    /// revogada espera o admin, como o resto do acesso.
    /// </summary>
    /// <param name="comprasPagas">
    /// As compras pagas que ativaram a conta, usadas só com o Pro do admin: ele não grava o fim do Pro comprado por cima dele.
    /// </param>
    public static bool ProCompradoEmVigor(Usuario usuario, Empresa? empresa, IEnumerable<CompraDePagamento> comprasPagas, DateTimeOffset agora, int diasDeTolerancia)
    {
        if (usuario.EhAdmin || usuario.BloqueadoPeloAdmin || usuario.LicencaRevogadaEmUtc is not null
            || DoUsuario(usuario, agora, diasDeTolerancia).Plano != PlanosV1.Pro)
            return false;
        if (!ProDoAdmin(usuario, empresa))
            return true;
        return empresa is not { Individual: false }
            && PeriodoPago.Das(comprasPagas).ProAteUtc is { } fim
            && agora.UtcDateTime < ComTolerancia(fim, Tolerancia(usuario.RenovacaoEncerrada, diasDeTolerancia));
    }

    /// <summary>
    /// Quem comprou antes desta versão e ainda espera a decisão do admin: a licença sem fim gravado nem definida por ele, ou o
    /// Pro comprado sem fim. <paramref name="comprouAntes"/> cobre quem pagou e nunca foi ativado (a conta de teste).
    /// </summary>
    public static bool EsperaDecisao(Usuario usuario, Empresa? empresa, bool comprouAntes)
        => !usuario.EhAdmin && (ProSemFim(usuario, empresa)
            || (usuario is { PagoAteUtc: null, LicencaValidaAteUtc: null, LicencaSemPrazo: false, LicencaRevogadaEmUtc: null }
                && (comprouAntes || empresa is { Individual: true })));

    /// <summary>
    /// Aplica a compra paga ao usuário: soma o período, libera o plano comprado e abre a janela de renovação da licença. O
    /// Básico comprado com o Pro pago no prazo espera o Pro terminar; com o Pro vencido, vale na hora.
    /// </summary>
    /// <param name="empresa">A empresa individual do usuário ANTES da compra; nula na conta de teste.</param>
    /// <param name="anteriores">As compras pagas antes de o período ser gravado: o que resta delas não se perde.</param>
    /// <param name="inicio">De quando o período novo conta (<see cref="RegrasDaAssinatura.InicioDaRenovacao"/>); nulo, de agora.</param>
    public static void Aplicar(
        Usuario usuario, Empresa? empresa, string plano, string periodicidade, DateTime agora, IEnumerable<CompraDePagamento> anteriores, DateTime? inicio = null)
    {
        usuario.RenovacaoEncerrada = false;
        var doAdmin = ProDoAdmin(usuario, empresa);
        var atual = usuario.PagoAteUtc is null ? PeriodoPago.Das(anteriores) : new PeriodoPago(usuario.ProPagoAteUtc, usuario.PagoAteUtc);
        var novo = atual.Somar(plano, periodicidade, inicio ?? agora);
        usuario.PagoAteUtc = novo.AteUtc;
        // O Pro sem fim conhecido e sem compra registrada que diga qual é continua como está: é da lista do admin.
        var proDesconhecido = plano != PlanosV1.Pro && usuario.Plano == PlanosV1.Pro && novo.ProAteUtc is null;
        if (!doAdmin && !proDesconhecido)
        {
            // O Pro pago que resta continua — menos para quem o admin já tinha passado ao Básico.
            var rebaixado = usuario.Plano == PlanosV1.Basico && AlteradoPeloAdmin(usuario);
            var fica = plano == PlanosV1.Pro || (novo.ProAteUtc > agora && !rebaixado) ? PlanosV1.Pro : PlanosV1.Basico;
            usuario.ProPagoAteUtc = fica == PlanosV1.Pro ? novo.ProAteUtc : null;
            if (usuario.Plano != fica)
            {
                usuario.Plano = fica;
                usuario.PlanoAlteradoEmUtc = agora;
                usuario.PlanoAlteradoPor = AutorDaCompra;
            }
        }

        // A validade do admin vem antes do período pago, mas a que já passou — ou a extensão do teste de quem agora paga — não
        // pode segurar o que foi comprado. A revogação e o bloqueio continuam: só o admin os desfaz.
        if (usuario.LicencaValidaAteUtc is { } doTesteOuVencida && (doTesteOuVencida <= agora || (empresa is null && doTesteOuVencida < usuario.PagoAteUtc)))
            usuario.LicencaValidaAteUtc = null;
        if (usuario.LicencaTipo == TiposDaLicencaDoUsuario.Trial)
            usuario.LicencaTipo = string.Empty;
        if (empresa?.ContratoAteUtc <= agora)
            empresa.ContratoAteUtc = null;
        usuario.LicencaAlteradaEmUtc = agora;
    }

    /// <summary>O plano e a validade no e-mail da compra; vazia quando o período não está gravado.</summary>
    public static string Descrever(Usuario usuario, DateTime agora)
    {
        if (usuario.PagoAteUtc is not { } ate)
            return string.Empty;
        if (usuario.Plano == PlanosV1.Pro && usuario.ProPagoAteUtc is { } proAte && proAte > agora && proAte < ate)
            return $"Plano {RegrasDosPlanos.Titulo(PlanosV1.Pro)} até {Dia(proAte)}; depois, plano {RegrasDosPlanos.Titulo(PlanosV1.Basico)} até {Dia(ate)}.";
        var plano = Vigente(usuario.Plano, usuario.ProPagoAteUtc, ate, new DateTimeOffset(DateTime.SpecifyKind(agora, DateTimeKind.Utc)), 0);
        return $"Plano {RegrasDosPlanos.Titulo(plano)}, com acesso até {Dia(ate)}.";
    }

    private static string Dia(DateTime data) => data.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture);
}
