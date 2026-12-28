using System.Globalization;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// A assinatura de um usuário (assinaturas-e-leads, item 3): o que foi contratado, até quando está pago e a situação. É uma por
/// usuário: assinar de novo reativa a mesma, com o plano e o valor da compra nova. A compra avulsa de antes desta versão não vira
/// assinatura.
/// </summary>
public sealed class Assinatura
{
    public long Id { get; set; }
    public int UsuarioId { get; set; }
    public Usuario? Usuario { get; set; }

    public string Plano { get; set; } = string.Empty;
    public string Periodicidade { get; set; } = string.Empty;

    /// <summary>O valor CONTRATADO, em reais: é o que a renovação cobra, qualquer que seja o preço de hoje.</summary>
    public decimal Valor { get; set; }

    /// <summary>Uma de <see cref="SituacoesDaAssinaturaV1"/>.</summary>
    public string Situacao { get; set; } = SituacoesDaAssinaturaV1.Ativa;

    /// <summary>O cliente no Asaas (<c>cus_...</c>): a renovação pelo Pix cobra dele, sem pedir os dados de novo.</summary>
    public string ClienteExterno { get; set; } = string.Empty;

    /// <summary>O fim do período pago do plano assinado; nulo quando o pagamento não mudou a conta (a de uma empresa, por exemplo).</summary>
    public DateTime? PeriodoAteUtc { get; set; }

    public DateTime CriadaEmUtc { get; set; }
    public DateTime AtualizadaEmUtc { get; set; }
    public DateTime? CanceladaEmUtc { get; set; }

    /// <summary>O login de quem cancelou, ou um de <see cref="RegrasDaAssinatura.CanceladaNoAsaas"/> e <see cref="RegrasDaAssinatura.CanceladaPeloEstorno"/>.</summary>
    public string CanceladaPor { get; set; } = string.Empty;

    public string MotivoDoCancelamento { get; set; } = string.Empty;

    /// <summary>As formas de renovação: a ativa e o histórico das anteriores.</summary>
    public List<FormaDaAssinatura> Formas { get; set; } = [];

    /// <summary>A forma que renova agora: só uma por vez, garantida pelo índice único do banco.</summary>
    public FormaDaAssinatura? FormaAtiva => Formas.Find(f => f.FimEmUtc is null);
}

/// <summary>Uma forma de renovação da assinatura: a ativa tem o fim nulo; as outras são o histórico.</summary>
public sealed class FormaDaAssinatura
{
    public long Id { get; set; }
    public long AssinaturaId { get; set; }
    public Assinatura? Assinatura { get; set; }

    /// <summary><see cref="FormasDePagamentoV1.Cartao"/> ou <see cref="FormasDePagamentoV1.Pix"/>.</summary>
    public string Forma { get; set; } = string.Empty;

    /// <summary>A assinatura no Asaas (<c>sub_...</c>); vazia no Pix.</summary>
    public string AssinaturaExterna { get; set; } = string.Empty;

    /// <summary>Só os quatro últimos dígitos, quando o webhook os traz.</summary>
    public string FinalDoCartao { get; set; } = string.Empty;

    /// <summary>A bandeira do cartão, quando o webhook a traz (item 11).</summary>
    public string BandeiraDoCartao { get; set; } = string.Empty;

    /// <summary>O código da compra que contratou esta forma; no Pix que veio de uma troca, o da forma anterior.</summary>
    public string Compra { get; set; } = string.Empty;

    public DateTime InicioEmUtc { get; set; }
    public DateTime? FimEmUtc { get; set; }

    /// <summary>
    /// A assinatura do Asaas ainda precisa ser removida (trocada por outra compra, ou estornada): a rotina tenta até conseguir, para
    /// ninguém ser cobrado em dobro. Nula quando não há nada a remover.
    /// </summary>
    public DateTime? RemocaoPedidaEmUtc { get; set; }

    /// <summary>Quantas vezes a remoção já falhou, e a última recusa do Asaas: o que o admin vê da pendência.</summary>
    public int TentativasDeRemocao { get; set; }

    public string ErroDaRemocao { get; set; } = string.Empty;

    /// <summary>
    /// O período foi pago por outra forma, e a próxima cobrança deste cartão precisa ir para o fim novo: a rotina tenta até conseguir.
    /// </summary>
    public DateTime? AjustePedidoEmUtc { get; set; }
}

/// <summary>
/// Um e-mail da renovação já pedido. O índice único por assinatura, período e tipo é o que faz cada aviso sair uma vez, com a API
/// reiniciando ou com duas instâncias.
/// </summary>
public sealed class AvisoDaAssinatura
{
    public long Id { get; set; }
    public long AssinaturaId { get; set; }
    public DateTime PeriodoAteUtc { get; set; }

    /// <summary>O tipo do e-mail (<see cref="TiposDeEmailV1"/>).</summary>
    public string Tipo { get; set; } = string.Empty;

    public DateTime CriadoEmUtc { get; set; }
}

/// <summary>O link do e-mail de renovação do Pix. O token só existe na mensagem: aqui fica o hash.</summary>
public sealed class LinkDeRenovacao
{
    public long Id { get; set; }
    public long AssinaturaId { get; set; }
    public Assinatura? Assinatura { get; set; }
    public string TokenHash { get; set; } = string.Empty;

    /// <summary>O período que este link renova: pago, o link só diz que está pago.</summary>
    public DateTime PeriodoAteUtc { get; set; }

    public DateTime CriadoEmUtc { get; set; }
    public DateTime ExpiraEmUtc { get; set; }

    /// <summary>Quando deixou de valer pelo cancelamento: assinar de novo não o ressuscita.</summary>
    public DateTime? RevogadoEmUtc { get; set; }
}

/// <summary>Por que o link de renovação foi recusado.</summary>
public enum RecusaDaRenovacaoDoPlano
{
    Nenhuma,
    Invalido,
    Vencido,
    Cancelado,
}

/// <summary>As regras puras da assinatura: a situação, os avisos do Pix, o cancelamento e o estorno.</summary>
public static class RegrasDaAssinatura
{
    /// <summary>O autor do cancelamento feito no painel do Asaas, avisado pelo webhook.</summary>
    public const string CanceladaNoAsaas = "asaas";

    /// <summary>O autor do cancelamento causado pelo estorno.</summary>
    public const string CanceladaPeloEstorno = "estorno";

    public const int TamanhoMaximoDoMotivo = 500;

    /// <summary>O link do e-mail de renovação: a página <c>/renovar</c> do site, que manda o token no corpo.</summary>
    public static string Link(string urlDoSite, string token) => $"{(urlDoSite ?? string.Empty).TrimEnd('/')}/renovar?token={Uri.EscapeDataString(token)}";

    /// <summary>O fim do período do plano assinado na conta: o do Pro comprado, ou o de tudo que foi pago.</summary>
    public static DateTime? FimDoPeriodo(Usuario usuario, string plano)
        => plano == PlanosV1.Pro ? usuario.ProPagoAteUtc ?? usuario.PagoAteUtc : usuario.PagoAteUtc;

    /// <summary>A situação de agora: a ativa que passou da tolerância está vencida, mesmo antes de a rotina gravar.</summary>
    public static string SituacaoAgora(Assinatura assinatura, DateTime agora, int diasDeTolerancia)
        => assinatura.Situacao == SituacoesDaAssinaturaV1.Ativa && assinatura.PeriodoAteUtc is { } fim && RegrasDoPeriodoPago.ComTolerancia(fim, diasDeTolerancia) <= agora
            ? SituacoesDaAssinaturaV1.Vencida
            : assinatura.Situacao;

    /// <summary>
    /// Os dias dos três avisos do Pix. Sem tolerância não há o terceiro: o do vencimento já é o último.
    /// </summary>
    public static IReadOnlyList<(string Tipo, DateOnly Dia)> Avisos(DateTime periodoAte, int diasAntes, int diasDeTolerancia)
    {
        var vencimento = DateOnly.FromDateTime(periodoAte);
        var avisos = new List<(string, DateOnly)>();
        if (diasAntes > 0)
            avisos.Add((TiposDeEmailV1.RenovacaoAntes, vencimento.AddDays(-diasAntes)));
        avisos.Add((TiposDeEmailV1.RenovacaoNoVencimento, vencimento));
        if (diasDeTolerancia > 0)
            avisos.Add((TiposDeEmailV1.RenovacaoNoFim, vencimento.AddDays(diasDeTolerancia)));
        return avisos;
    }

    /// <summary>
    /// O aviso que cabe agora, ou nulo. É sempre o ÚLTIMO cujo dia chegou: a API que ficou parada não manda de uma vez os que
    /// perdeu. Passada a tolerância não há aviso — a assinatura venceu.
    /// </summary>
    public static string? AvisoDevido(DateTime periodoAte, DateTimeOffset agora, int diasAntes, int diasDeTolerancia)
    {
        if (RegrasDoPeriodoPago.ComTolerancia(periodoAte, diasDeTolerancia) <= agora.UtcDateTime)
            return null;
        var hoje = RegrasDosPagamentos.Hoje(agora);
        return Avisos(periodoAte, diasAntes, diasDeTolerancia).LastOrDefault(a => a.Dia <= hoje).Tipo;
    }

    /// <summary>
    /// De quando o período novo da renovação conta: do fim do atual enquanto há acesso (antes do vencimento e na tolerância); do
    /// pagamento quando o acesso já tinha parado.
    /// </summary>
    public static DateTime InicioDaRenovacao(DateTime? periodoAte, DateTime agora, int diasDeTolerancia)
        => periodoAte is { } fim && agora < RegrasDoPeriodoPago.ComTolerancia(fim, diasDeTolerancia) && fim < agora ? fim : agora;

    /// <summary>Até quando o plano assinado vai se a renovação for paga agora: a mesma soma do pagamento.</summary>
    public static DateTime NovoFim(Usuario usuario, Assinatura assinatura, DateTime agora, int diasDeTolerancia)
    {
        var novo = new PeriodoPago(usuario.ProPagoAteUtc, usuario.PagoAteUtc)
            .Somar(assinatura.Plano, assinatura.Periodicidade, InicioDaRenovacao(assinatura.PeriodoAteUtc, agora, diasDeTolerancia));
        return (assinatura.Plano == PlanosV1.Pro && usuario.ProPagoAteUtc is not null ? novo.ProAteUtc : novo.AteUtc)!.Value;
    }

    /// <summary>
    /// Marca o cancelamento na assinatura e na conta: nada mais renova, e o acesso vai até o fim do que foi pago, sem a tolerância
    /// (não há atraso a esperar). A empresa que não é a individual do assinante não muda.
    /// </summary>
    public static void Cancelar(Assinatura assinatura, Usuario usuario, Empresa? empresa, DateTime agora, string por, string motivo)
    {
        assinatura.Situacao = SituacoesDaAssinaturaV1.Cancelada;
        assinatura.CanceladaEmUtc = agora;
        assinatura.CanceladaPor = por;
        assinatura.MotivoDoCancelamento = motivo;
        assinatura.AtualizadaEmUtc = agora;
        EncerrarRenovacao(usuario, empresa, agora);
    }

    /// <summary>A conta que não espera mais nenhum pagamento: o acesso para no fim do período pago.</summary>
    public static void EncerrarRenovacao(Usuario usuario, Empresa? empresa, DateTime agora)
    {
        if (empresa is { Individual: false })
            return;
        usuario.RenovacaoEncerrada = true;
        if (empresa is not null)
            empresa.AssinaturaCanceladaEmUtc ??= agora;
    }

    /// <summary>
    /// Tira da conta o período de uma compra estornada; falso quando ele já tinha sido usado por inteiro (o estorno de uma compra
    /// antiga não corta o que foi pago depois). Sem outra compra que cubra o dia de hoje, o acesso termina agora.
    /// </summary>
    /// <param name="pagas">As compras pagas do usuário, com a estornada.</param>
    public static bool Estornar(Usuario usuario, CompraDePagamento estornada, IReadOnlyCollection<CompraDePagamento> pagas, DateTime agora)
    {
        if (usuario.PagoAteUtc is not { } pagoAte || pagoAte <= agora
            || PeriodoPago.Das(pagas.Where(c => c.PagaEmUtc <= estornada.PagaEmUtc)).AteUtc is not { } coberto || coberto <= agora)
            return false;
        var resta = PeriodoPago.Das(pagas.Where(c => c.Id != estornada.Id));
        usuario.PagoAteUtc = Menor(pagoAte, resta.AteUtc);
        if (usuario.ProPagoAteUtc is { } proAte)
            usuario.ProPagoAteUtc = Menor(proAte, resta.ProAteUtc);
        usuario.LicencaAlteradaEmUtc = agora;
        return true;

        DateTime Menor(DateTime atual, DateTime? novo)
        {
            var fim = novo is { } n && n > agora ? n : agora;
            return fim < atual ? fim : atual;
        }
    }

    /// <summary>
    /// A compra é da forma que renova a assinatura hoje: a que a contratou ou uma renovação dela. Falso para a que outra compra já
    /// substituiu — estorná-la devolve o período dela, e não cancela a assinatura que a pessoa escolheu depois.
    /// </summary>
    /// <param name="contratadaEmUtc">Quando a compra que contratou a assinatura foi paga.</param>
    /// <param name="trocadas">
    /// As formas anteriores do mesmo contrato (<see cref="RegrasDaTroca.FormasTrocadas"/>): trocar a forma não é comprar de novo. A
    /// cobrança que a antiga fez DEPOIS da troca é indevida, e estorná-la não cancela a assinatura.
    /// </param>
    public static bool DaFormaAtiva(
        Assinatura assinatura, CompraDePagamento compra, DateTime? contratadaEmUtc, IReadOnlyCollection<FormaDaAssinatura>? trocadas = null)
    {
        return assinatura.FormaAtiva is { } ativa && (Da(ativa) || trocadas?.Any(f => compra.PagaEmUtc <= f.FimEmUtc && Da(f)) == true);

        bool Da(FormaDaAssinatura forma)
        {
            if (forma.Forma != compra.Forma)
                return false;
            if (forma.Compra == compra.Codigo)
                return true;
            // No cartão, toda cobrança traz a assinatura do Asaas. O Pix não tem uma: vale a renovação paga depois do contrato.
            return forma.AssinaturaExterna.Length > 0
                ? forma.AssinaturaExterna == compra.AssinaturaExterna
                : forma.Forma == FormasDePagamentoV1.Pix && compra.AssinaturaId == assinatura.Id && compra.PagaEmUtc >= contratadaEmUtc;
        }
    }

    /// <summary>O código e a mensagem de cada recusa do link de renovação.</summary>
    public static (string Codigo, string Mensagem) Descrever(RecusaDaRenovacaoDoPlano recusa) => recusa switch
    {
        RecusaDaRenovacaoDoPlano.Vencido => (CodigosDaAssinaturaV1.LinkVencido, "Este link de renovação venceu. Entre na sua conta e use Renovar agora."),
        RecusaDaRenovacaoDoPlano.Cancelado => (CodigosDaAssinaturaV1.LinkCancelado, "Este link não vale mais: a assinatura foi cancelada ou renova por outra forma. Entre na sua conta para ver a situação."),
        _ => (CodigosDaAssinaturaV1.LinkInvalido, "Link de renovação inválido. Abra o link do e-mail mais recente, ou entre na sua conta."),
    };

    public static string Dia(DateTime data) => data.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture);

    public static string Reais(decimal valor) => "R$ " + valor.ToString("0.00", CultureInfo.InvariantCulture).Replace('.', ',');

    /// <summary>"por mês" ou "por ano".</summary>
    public static string PorPeriodo(string periodicidade) => periodicidade == PlanosV1.Anual ? "por ano" : "por mês";
}

/// <summary>
/// A assinatura pelo lado de quem assina (assinaturas-e-leads, item 3): cancelar, renovar e trocar a forma (item 11) da PRÓPRIA, abrir
/// o link do e-mail, e a rotina que avisa, vence e limpa o que ficou no Asaas. O webhook, que cria e estende a assinatura, está em <see cref="IPagamentos"/>.
/// </summary>
public interface IAssinaturas
{
    /// <summary>
    /// Cancela a assinatura do usuário e manda o e-mail com a data final do acesso. No cartão, primeiro no Asaas: se ele falhar,
    /// nada é gravado. Repetir devolve o mesmo resultado, sem outro e-mail.
    /// </summary>
    Task<ResultadoDoGateway<AssinaturaDaContaV1>> CancelarAsync(int usuarioId, string? motivo, CancellationToken ct);

    /// <summary>A cobrança Pix do período do usuário: a mesma enquanto valer.</summary>
    Task<ResultadoDoGateway<RenovacaoDoPlanoV1>> RenovarAsync(int usuarioId, CancellationToken ct);

    /// <summary>A mesma cobrança, pelo token do e-mail e sem login.</summary>
    Task<(ResultadoDoGateway<RenovacaoDoPlanoV1>? Resultado, RecusaDaRenovacaoDoPlano Recusa)> AbrirAsync(string? token, CancellationToken ct);

    /// <summary>
    /// Troca a forma de pagamento sem cobrar na hora. Para o Pix, encerra antes a assinatura do cartão no Asaas: se ele falhar, o
    /// cartão continua. Para o cartão, abre a página do Asaas, e a forma antiga vale até o webhook confirmar o cartão novo. Pedir
    /// outra troca encerra a anterior.
    /// </summary>
    Task<ResultadoDoGateway<AssinaturaDaContaV1>> TrocarAsync(int usuarioId, string? forma, CancellationToken ct);

    /// <summary>A última troca do usuário, em qualquer situação: é o que o site consulta na volta da página do cartão.</summary>
    Task<ResultadoDoGateway<TrocaDaFormaV1>> TrocaAsync(int usuarioId, CancellationToken ct);

    /// <summary>Desiste da troca aberta, e a forma atual continua. Sem troca aberta, não faz nada.</summary>
    Task<ResultadoDoGateway<AssinaturaDaContaV1>> DesistirDaTrocaAsync(int usuarioId, CancellationToken ct);

    /// <summary>
    /// O que uma assinatura tem a fazer no Asaas depois de um evento ou de uma troca, sem esperar a rotina. Nunca lança: o que falhar
    /// fica para ela.
    /// </summary>
    Task AcompanharAsync(long assinaturaId);

    /// <summary>As pendências no Asaas e as últimas trocas, para o admin.</summary>
    Task<TrocasDoAdminV1> TrocasAsync(CancellationToken ct);

    /// <summary>
    /// Uma volta da rotina: os avisos do Pix, as assinaturas que venceram, as trocas em andamento e as pendências no Asaas. Devolve
    /// quantos avisos pediu.
    /// </summary>
    Task<int> ProcessarAsync(CancellationToken ct);
}
