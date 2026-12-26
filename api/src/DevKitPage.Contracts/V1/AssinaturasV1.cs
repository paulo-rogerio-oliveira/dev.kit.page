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

    /// <summary>409: a assinatura já renova pelo Pix. De um cartão para outro a troca é permitida.</summary>
    public const string MesmaForma = "mesma-forma";

    /// <summary>409: há uma cobrança do cartão em processamento; trocar agora poderia cobrar o mesmo período duas vezes.</summary>
    public const string CobrancaEmProcessamento = "cobranca-em-processamento";

    /// <summary>404: esta assinatura nunca teve uma troca de forma.</summary>
    public const string SemTroca = "sem-troca";
}

/// <summary>A situação de uma troca da forma de pagamento (assinaturas-e-leads, item 11).</summary>
public static class SituacoesDaTrocaV1
{
    /// <summary>Em andamento: a forma antiga continua valendo.</summary>
    public const string Aberta = "aberta";

    /// <summary>A forma nova está valendo.</summary>
    public const string Concluida = "concluida";

    /// <summary>O usuário desistiu, no site ou na página do cartão.</summary>
    public const string Desistida = "desistida";

    /// <summary>A página do cartão venceu sem ser concluída.</summary>
    public const string Expirada = "expirada";

    /// <summary>O cartão novo não passou: a forma antiga continua.</summary>
    public const string Recusada = "recusada";

    /// <summary>Outra troca, uma compra nova ou o fim da assinatura a encerrou.</summary>
    public const string Substituida = "substituida";

    /// <summary>O Asaas não confirmou: nada mudou.</summary>
    public const string Falhou = "falhou";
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
/// <param name="BandeiraDoCartao">(campo novo, item 11) A bandeira, quando o Asaas a informa; nula no Pix.</param>
/// <param name="Troca">(campo novo, item 11) A troca da forma de pagamento em andamento; nula quando não há.</param>
/// <param name="UrlDaFatura">(campo novo, item 7) A fatura da renovação que não passou no cartão, para pagar; nula com o pagamento em dia, no Pix e na cancelada.</param>
public sealed record AssinaturaDaContaV1(
    string Situacao, string Plano, string Periodicidade, decimal Valor, string Forma, DateTimeOffset? AcessoAte, DateOnly? ProximaCobranca,
    string? FinalDoCartao = null, DateTimeOffset? CanceladaEm = null, DateTimeOffset? CobrancaEnviadaEm = null, DateOnly? ProximoAvisoEm = null,
    string? BandeiraDoCartao = null, TrocaDaFormaV1? Troca = null, string? UrlDaFatura = null);

/// <summary><c>POST /api/conta/assinatura/troca</c>: a forma nova, <c>pix</c> ou <c>cartao</c> (também de um cartão para outro).</summary>
public sealed record PedidoDeTrocaV1(string? Forma);

/// <summary>
/// Uma troca da forma de pagamento (<c>GET /api/conta/assinatura/troca</c> e o campo <c>troca</c> da assinatura). Nenhum dado do
/// cartão passa por aqui: ele é digitado na página do Asaas.
/// </summary>
/// <param name="Situacao">Uma de <see cref="SituacoesDaTrocaV1"/>.</param>
/// <param name="Valor">O valor contratado, que a troca não muda.</param>
/// <param name="PrimeiraCobranca">O dia da primeira cobrança no cartão novo: o fim do período pago ou, com a assinatura em atraso, hoje.</param>
/// <param name="Url">A página do Asaas em que o cartão novo é digitado; nula fora da troca aberta, e enquanto ela é refeita.</param>
/// <param name="ExpiraEm">Até quando a página vale.</param>
public sealed record TrocaDaFormaV1(
    string Situacao, string De, string Para, decimal Valor, DateTimeOffset IniciadaEm, DateOnly? PrimeiraCobranca = null, string? Url = null,
    DateTimeOffset? ExpiraEm = null, DateTimeOffset? EncerradaEm = null);

/// <summary>O que falta fazer no Asaas para só uma forma cobrar (<see cref="PendenciaDaTrocaV1.Tipo"/>).</summary>
public static class PendenciasDaTrocaV1
{
    /// <summary>A assinatura antiga do cartão ainda existe no Asaas, e pode cobrar.</summary>
    public const string EncerrarCartao = "encerrar-cartao";

    /// <summary>A próxima cobrança do cartão ainda está num período já pago.</summary>
    public const string AcertarData = "acertar-data";

    /// <summary>A cobrança Pix que não vale mais ainda está aberta.</summary>
    public const string RemoverPix = "remover-pix";

    /// <summary>A página do cartão que não vale mais ainda está aberta.</summary>
    public const string FecharPagina = "fechar-pagina";
}

/// <summary>Uma pendência no Asaas, que a rotina repete até conseguir.</summary>
/// <param name="Externo">O id no Asaas (<c>sub_</c>, <c>pay_</c> ou o da página).</param>
/// <param name="Erro">A última recusa do Asaas, sem a chave.</param>
public sealed record PendenciaDaTrocaV1(string Tipo, string Usuario, string Externo, DateTimeOffset Desde, int Tentativas = 0, string? Erro = null);

/// <summary>Uma troca na lista do admin: quem trocou, de qual para qual e quando.</summary>
public sealed record TrocaDoAdminV1(
    long Id, string Usuario, string PedidaPor, string De, string Para, string Situacao, DateTimeOffset IniciadaEm, DateTimeOffset? EncerradaEm);

/// <summary><c>GET /api/admin/pagamentos/trocas</c>: as pendências, da mais antiga, e as últimas 100 trocas.</summary>
public sealed record TrocasDoAdminV1(IReadOnlyList<PendenciaDaTrocaV1> Pendencias, IReadOnlyList<TrocaDoAdminV1> Trocas);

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
