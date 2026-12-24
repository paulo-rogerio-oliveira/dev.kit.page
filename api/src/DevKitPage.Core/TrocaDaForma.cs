using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// Uma troca da forma de pagamento da assinatura (assinaturas-e-leads, item 11): quem pediu, de qual para qual, quando e como terminou.
/// Só uma fica aberta por assinatura, garantida pelo índice único. Enquanto aberta, a forma antiga continua valendo.
/// </summary>
public sealed class TrocaDeForma
{
    public long Id { get; set; }
    public long AssinaturaId { get; set; }
    public Assinatura? Assinatura { get; set; }

    /// <summary>As formas (<see cref="FormasDePagamentoV1"/>): de um cartão para outro, as duas são <c>cartao</c>.</summary>
    public string De { get; set; } = string.Empty;

    public string Para { get; set; } = string.Empty;

    /// <summary>A <see cref="FormaDaAssinatura"/> que valia no pedido: se ela já não é a ativa, a troca não se aplica mais.</summary>
    public long DaFormaId { get; set; }

    /// <summary>A que passou a valer; nula enquanto a troca não se conclui.</summary>
    public long? ParaFormaId { get; set; }

    /// <summary>Uma de <see cref="SituacoesDaTrocaV1"/>.</summary>
    public string Situacao { get; set; } = SituacoesDaTrocaV1.Aberta;

    /// <summary>O login de quem pediu.</summary>
    public string PedidaPor { get; set; } = string.Empty;

    /// <summary>O código da compra da página do cartão que vale agora; vazio na ida para o Pix.</summary>
    public string Compra { get; set; } = string.Empty;

    /// <summary>O período pago quando a página foi aberta: se ele mudar, a página é refeita com a data nova.</summary>
    public DateTime PeriodoAteUtc { get; set; }

    public DateTime IniciadaEmUtc { get; set; }

    /// <summary>Até quando a página do cartão vale; nula na ida para o Pix e enquanto a página não abre.</summary>
    public DateTime? ExpiraEmUtc { get; set; }

    /// <summary>
    /// Quando o Asaas disse que o cartão novo foi digitado na página de agora: daí em diante ela não se larga nem se refaz. Nula até lá.
    /// </summary>
    public DateTime? CartaoInformadoEmUtc { get; set; }

    /// <summary>A bandeira e o final do cartão novo, à espera de ele valer; vazios quando o Asaas não os disse.</summary>
    public string BandeiraDoCartao { get; set; } = string.Empty;

    public string FinalDoCartao { get; set; } = string.Empty;

    /// <summary>Quando terminou, de qualquer jeito; nula só na aberta.</summary>
    public DateTime? EncerradaEmUtc { get; set; }
}

/// <summary>O que um evento do Asaas diz do cartão novo.</summary>
public enum SinalDoCartaoNovo
{
    /// <summary>A assinatura ou a cobrança dele existe no Asaas: ainda pode ser recusado.</summary>
    Criado,

    /// <summary>A página foi concluída: o Asaas aceitou o cartão.</summary>
    Contratado,

    /// <summary>Uma cobrança dele foi paga.</summary>
    Pago,

    /// <summary>Uma cobrança dele não passou.</summary>
    Recusado,
}

/// <summary>O que fazer com o cartão novo quando o evento chega.</summary>
public enum PassoDaTroca
{
    /// <summary>A forma nova passa a valer.</summary>
    Concluir,

    /// <summary>Falta saber se o cartão passou, ou o resultado da cobrança do período em aberto: a forma antiga continua até lá.</summary>
    Esperar,

    /// <summary>O cartão novo não passou: a antiga continua, e a assinatura nova sai do Asaas.</summary>
    Recusar,

    /// <summary>Ninguém espera mais este cartão: a assinatura dele sai do Asaas.</summary>
    Descartar,
}

/// <summary>As regras puras da troca de forma.</summary>
public static class RegrasDaTroca
{
    /// <summary>Por quanto tempo a ida para o Pix pode ficar aberta: além disso, a API parou no meio, e a rotina a resolve.</summary>
    public static readonly TimeSpan PrazoDoPix = TimeSpan.FromMinutes(5);

    /// <summary>
    /// Por quanto tempo a remoção do cartão avisada pelo Asaas ainda é a da troca que ele não confirmou (a resposta que se perdeu), e
    /// não um cancelamento feito no painel.
    /// </summary>
    public static readonly TimeSpan PrazoDaResposta = TimeSpan.FromDays(1);

    /// <summary>A folga depois do fim da página: o aviso do cartão concluído no último minuto ainda pode estar a caminho.</summary>
    public static readonly TimeSpan FolgaDaPagina = TimeSpan.FromHours(1);

    /// <summary>
    /// Por quanto tempo o cartão novo que só se sabe criado espera a página concluída ou a recusa. Passado o prazo sem recusa, ele vale: a
    /// documentação não garante o aviso da página quando a primeira cobrança é no futuro.
    /// </summary>
    public static readonly TimeSpan PrazoDaRecusa = TimeSpan.FromMinutes(10);

    /// <summary>
    /// O dia da primeira cobrança no cartão novo: o fim do período já pago. Com a assinatura em atraso é hoje, e a forma nova paga o
    /// período em aberto.
    /// </summary>
    public static DateOnly PrimeiraCobranca(DateTime periodoAte, DateTimeOffset agora)
        => DateOnly.FromDateTime(periodoAte) is var fim && fim > RegrasDosPagamentos.Hoje(agora) ? fim : RegrasDosPagamentos.Hoje(agora);

    /// <summary>A página cobra já no dia em que foi aberta: a assinatura estava em atraso, ou o período termina hoje.</summary>
    public static bool CobraNaHora(CompraDePagamento pagina)
        => pagina.Vencimento is { } dia
           && DateOnly.FromDateTime(dia) <= RegrasDosPagamentos.Hoje(new DateTimeOffset(DateTime.SpecifyKind(pagina.CriadaEmUtc, DateTimeKind.Utc)));

    /// <summary>
    /// A situação de agora: a página que venceu sem ser concluída expirou, mesmo antes de a rotina gravar. A concluída, que só espera a
    /// cobrança, continua aberta.
    /// </summary>
    public static string SituacaoAgora(TrocaDeForma troca, CompraDePagamento? pagina, DateTime agora)
        => troca.Situacao == SituacoesDaTrocaV1.Aberta && troca.ExpiraEmUtc <= agora && pagina is not null && !Informado(troca, pagina)
            ? SituacoesDaTrocaV1.Expirada
            : troca.Situacao;

    /// <summary>O cartão novo já foi digitado na página: pelo que a página avisou, ou pela assinatura que ela criou.</summary>
    public static bool Informado(TrocaDeForma troca, CompraDePagamento pagina) => troca.CartaoInformadoEmUtc is not null || pagina.AssinaturaExterna.Length > 0;

    /// <summary>O cartão novo foi criado há mais que o prazo, sem recusa, e não cobra agora: ele vale. O que cobra agora espera o resultado.</summary>
    public static bool PassouSemRecusa(TrocaDeForma troca, CompraDePagamento pagina, DateTime agora)
        => pagina.AssinaturaExterna.Length > 0 && !CobraNaHora(pagina) && (troca.CartaoInformadoEmUtc ?? troca.IniciadaEmUtc) <= agora - PrazoDaRecusa;

    /// <summary>
    /// A cobrança do cartão ainda não tem resultado: em análise; com o vencimento de hoje e nenhuma recusa; ou paga no Asaas sem que o
    /// aviso tenha chegado aqui. Trocar com ela no meio cobraria o período pelas duas formas.
    /// </summary>
    /// <param name="registrada">O pagamento dela já está gravado aqui.</param>
    /// <param name="recusada">O cartão já foi recusado neste período.</param>
    public static bool EmProcessamento(CobrancaNoAsaas cobranca, DateOnly hoje, bool registrada, bool recusada) => cobranca.Status switch
    {
        SituacoesNoAsaas.EmAnalise => true,
        SituacoesNoAsaas.Pendente => !recusada && cobranca.Vencimento <= hoje,
        SituacoesNoAsaas.Confirmada or SituacoesNoAsaas.Recebida => !registrada,
        _ => false,
    };

    /// <summary>
    /// O que o evento do cartão novo decide. O recusado nunca encerra a forma antiga, qualquer que seja o dia da primeira cobrança: por
    /// isso o evento que só diz que ele foi criado espera, em vez de concluir. A página que expirou aqui ainda vale se foi concluída antes
    /// e o aviso demorou; a que o usuário largou, ou trocou por outra, não.
    /// </summary>
    /// <param name="ultima">Nenhuma troca foi pedida depois desta.</param>
    public static PassoDaTroca Decidir(TrocaDeForma troca, Assinatura assinatura, bool ultima, bool cobraNaHora, SinalDoCartaoNovo sinal)
    {
        var vale = troca.Para == FormasDePagamentoV1.Cartao && assinatura.Situacao != SituacoesDaAssinaturaV1.Cancelada && assinatura.FormaAtiva?.Id == troca.DaFormaId
            && (troca.Situacao == SituacoesDaTrocaV1.Aberta || (troca.Situacao == SituacoesDaTrocaV1.Expirada && ultima));
        if (!vale)
            return PassoDaTroca.Descartar;
        return sinal switch
        {
            SinalDoCartaoNovo.Pago => PassoDaTroca.Concluir,
            SinalDoCartaoNovo.Recusado => PassoDaTroca.Recusar,
            SinalDoCartaoNovo.Contratado when !cobraNaHora => PassoDaTroca.Concluir,
            _ => PassoDaTroca.Esperar,
        };
    }

    /// <summary>As formas anteriores do MESMO contrato, da mais nova: as que saíram por uma troca, e não por outra compra.</summary>
    public static IReadOnlyList<FormaDaAssinatura> FormasTrocadas(Assinatura assinatura, IReadOnlyCollection<TrocaDeForma> trocas)
    {
        var formas = new List<FormaDaAssinatura>();
        var atual = assinatura.FormaAtiva;
        while (atual is not null && trocas.FirstOrDefault(t => t.ParaFormaId == atual.Id) is { } troca
               && assinatura.Formas.Find(f => f.Id == troca.DaFormaId) is { } anterior && !formas.Contains(anterior))
        {
            formas.Add(anterior);
            atual = anterior;
        }

        return formas;
    }
}
