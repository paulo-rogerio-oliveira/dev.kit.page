namespace DevKitPage.Contracts.V1;

/// <summary>A situação da assinatura de um usuário (assinaturas-e-leads, item 3).</summary>
public static class SituacoesDaAssinaturaV1
{
    /// <summary>Renova sozinha (cartão) ou pelo e-mail (Pix). Inclui os dias de tolerância depois do vencimento.</summary>
    public const string Ativa = "ativa";

    /// <summary>A tolerância terminou sem pagamento: o acesso parou. Pagar reativa.</summary>
    public const string Vencida = "vencida";

    /// <summary>Não renova mais; o acesso segue até o fim do período pago.</summary>
    public const string Cancelada = "cancelada";
}

/// <summary>Os códigos (<c>codigo</c> do ProblemDetails) das recusas das rotas da assinatura e da renovação.</summary>
public static class CodigosDaAssinaturaV1
{
    /// <summary>404: o usuário não tem assinatura (a compra avulsa anterior à assinatura não é uma).</summary>
    public const string SemAssinatura = "sem-assinatura";

    /// <summary>409: a assinatura foi cancelada; para voltar, é preciso assinar de novo.</summary>
    public const string Cancelada = "assinatura-cancelada";

    /// <summary>409: a renovação é no cartão, cobrada pelo Asaas: não há Pix a gerar.</summary>
    public const string RenovaNoCartao = "renova-no-cartao";

    /// <summary>409: o cartão acabou de ser contratado e o Asaas ainda não informou o número da assinatura.</summary>
    public const string EmConfirmacao = "assinatura-em-confirmacao";

    /// <summary>404: o link de renovação não existe (token errado ou adulterado).</summary>
    public const string LinkInvalido = "link-invalido";

    /// <summary>410: a validade do link de renovação passou.</summary>
    public const string LinkVencido = "link-vencido";

    /// <summary>410: a assinatura do link foi cancelada ou passou a renovar por outra forma.</summary>
    public const string LinkCancelado = "link-cancelado";
}

/// <summary>A assinatura na conta de quem está logado (<c>GET /api/conta</c>, campo <c>assinatura</c>).</summary>
/// <param name="Situacao">Uma de <see cref="SituacoesDaAssinaturaV1"/>.</param>
/// <param name="Valor">O valor CONTRATADO, em reais: a mudança de preço pelo admin só vale para compras novas.</param>
/// <param name="Forma">A forma de renovação ativa: <see cref="FormasDePagamentoV1.Cartao"/> ou <see cref="FormasDePagamentoV1.Pix"/>.</param>
/// <param name="AcessoAte">O fim do período pago, sem a tolerância do atraso.</param>
/// <param name="ProximaCobranca">O dia em que a renovação vence; nulo quando não haverá outra (cancelada ou vencida).</param>
/// <param name="FinalDoCartao">Os quatro últimos dígitos, quando o Asaas os informa; nulo no Pix.</param>
/// <param name="CobrancaEnviadaEm">Quando o último e-mail de renovação deste período foi pedido; nulo no cartão e antes do primeiro.</param>
/// <param name="ProximoAvisoEm">O dia do próximo e-mail de renovação do Pix; nulo quando não há outro neste período.</param>
public sealed record AssinaturaDaContaV1(
    string Situacao, string Plano, string Periodicidade, decimal Valor, string Forma, DateTimeOffset? AcessoAte, DateOnly? ProximaCobranca,
    string? FinalDoCartao = null, DateTimeOffset? CanceladaEm = null, DateTimeOffset? CobrancaEnviadaEm = null, DateOnly? ProximoAvisoEm = null);

/// <summary><c>POST /api/conta/assinatura/cancelar</c>.</summary>
/// <param name="Motivo">Opcional; guardado só para o dev.kit melhorar, cortado em 500 caracteres.</param>
public sealed record CancelamentoDaAssinaturaV1(string? Motivo = null);

/// <summary>
/// <c>POST /api/pagamentos/renovacao/abrir</c>: o token do link do e-mail, no corpo — o leitor de e-mail que segue o link não gera
/// cobrança, e o endereço que chega ao log não leva o token.
/// </summary>
public sealed record TokenDaRenovacaoV1(string? Token);

/// <summary>As situações de <see cref="RenovacaoDoPlanoV1.Situacao"/>.</summary>
public static class SituacoesDaRenovacaoV1
{
    /// <summary>Há uma cobrança Pix a pagar.</summary>
    public const string Aberta = "aberta";

    /// <summary>O período do link já foi pago: não há cobrança.</summary>
    public const string Paga = "paga";
}

/// <summary>
/// A renovação pelo Pix, pelo link do e-mail (sem login) ou pelo "Renovar agora" da conta: só o plano, o valor, as datas e o Pix —
/// sem nome, e-mail, documento nem o endereço da fatura do Asaas, que mostra quem paga.
/// </summary>
/// <param name="AcessoAte">O fim do período pago agora.</param>
/// <param name="NovoAcessoAte">Até quando o acesso vai com este pagamento; nulo na <see cref="SituacoesDaRenovacaoV1.Paga"/>.</param>
/// <param name="Compra">O código para acompanhar em <c>GET /api/pagamentos/compras/{codigo}</c>; nulo na paga.</param>
/// <param name="Vencimento">O vencimento da cobrança: depois dele, abrir o link gera outra.</param>
/// <param name="Pix">O QR Code e o copia e cola; sem a imagem quando o Asaas não a devolveu agora.</param>
public sealed record RenovacaoDoPlanoV1(
    string Situacao, string Plano, string Periodicidade, decimal Valor, DateOnly AcessoAte, DateOnly? NovoAcessoAte = null,
    string? Compra = null, DateOnly? Vencimento = null, PixDaCompraV1? Pix = null);
