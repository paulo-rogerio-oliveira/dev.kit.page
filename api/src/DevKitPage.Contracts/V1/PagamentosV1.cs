namespace DevKitPage.Contracts.V1;

/// <summary>
/// As formas de pagamento (pagamento-asaas). A compra nova usa as de <see cref="AVenda"/>: o Pix mostrado no próprio site e o
/// cartão na página do Asaas Checkout — os dados do cartão não passam pela API. O boleto saiu da venda (assinaturas-e-leads, item
/// 3) e continua aqui pelo que já foi emitido: o webhook o reconhece e o histórico do admin o mostra.
/// </summary>
public static class FormasDePagamentoV1
{
    public const string Pix = "pix";
    public const string Boleto = "boleto";
    public const string Cartao = "cartao";

    /// <summary>As formas conhecidas, inclusive a que só existe no histórico.</summary>
    public static IReadOnlyList<string> Todas { get; } = [Pix, Boleto, Cartao];

    /// <summary>As formas de uma compra nova, na ordem da tela.</summary>
    public static IReadOnlyList<string> AVenda { get; } = [Pix, Cartao];
}

/// <summary>A situação de uma compra pelo gateway, atualizada pelo webhook.</summary>
public static class SituacoesDaCompraV1
{
    /// <summary>A cobrança foi criada e aguarda o pagamento.</summary>
    public const string Pendente = "pendente";

    /// <summary>Pagamento recebido ou confirmado (PAYMENT_RECEIVED/PAYMENT_CONFIRMED): a conta e a licença estão ativas.</summary>
    public const string Paga = "paga";

    /// <summary>Venceu sem pagamento (PAYMENT_OVERDUE).</summary>
    public const string Vencida = "vencida";

    /// <summary>Estornada (PAYMENT_REFUNDED).</summary>
    public const string Estornada = "estornada";

    /// <summary>A cobrança foi removida no gateway (PAYMENT_DELETED).</summary>
    public const string Cancelada = "cancelada";
}

/// <summary>Os códigos (<c>codigo</c> do ProblemDetails) das recusas das rotas de pagamento.</summary>
public static class CodigosDePagamentoV1
{
    /// <summary>400: a forma pedida não está habilitada em <c>Pagamentos:Asaas:Formas</c>, ou é o boleto, que saiu da venda.</summary>
    public const string FormaDesabilitada = "forma-desabilitada";

    /// <summary>400: CPF/CNPJ ausente ou com dígitos verificadores inválidos.</summary>
    public const string DocumentoInvalido = "documento-invalido";

    /// <summary>400 (bugs-v9): o cartão sem o CEP (8 dígitos) ou sem o número do endereço de cobrança.</summary>
    public const string EnderecoInvalido = "endereco-invalido";

    /// <summary>400 (bugs-v9): o cartão sem o celular, que o Asaas Checkout exige do cliente; no Pix ele continua opcional.</summary>
    public const string TelefoneObrigatorio = "telefone-obrigatorio";

    /// <summary>502: o Asaas não respondeu, ou recusou o pedido — a mensagem diz o porquê, nunca a chave.</summary>
    public const string GatewayIndisponivel = "gateway-indisponivel";

    /// <summary>503: o Asaas não está configurado (sem <c>Pagamentos:Asaas:ApiKey</c>).</summary>
    public const string GatewayNaoConfigurado = "gateway-nao-configurado";

    /// <summary>409: a simulação de pagamento só existe no sandbox.</summary>
    public const string ApenasSandbox = "apenas-sandbox";
}

/// <summary>O Pix da compra: o QR Code (PNG em base64), o copia-e-cola e a expiração.</summary>
public sealed record PixDaCompraV1(string QrCodeBase64, string CopiaECola, DateTimeOffset? ExpiraEm);

/// <summary>O boleto de uma compra antiga: a linha digitável, o PDF (<c>bankSlipUrl</c>) e o vencimento.</summary>
public sealed record BoletoDaCompraV1(string LinhaDigitavel, string? Url, DateOnly? Vencimento);

/// <summary>
/// A configuração pública do checkout (<c>GET /api/pagamentos/configuracao</c>, anônima): se a compra é simulada, as formas
/// habilitadas e se o CPF/CNPJ é exigido — o que a página <c>/comprar</c> mostra.
/// </summary>
public sealed record ConfiguracaoDoCheckoutV1(bool Simulado, IReadOnlyList<string> Formas, bool ExigeDocumento);

/// <summary>
/// A compra para a tela acompanhar (<c>GET /api/pagamentos/compras/{codigo}</c>, anônima pelo código aleatório): a situação e
/// os dados de pagamento — sem e-mail, nome ou documento. Os três últimos campos (novos, assinaturas-e-leads, item 6) só vêm na
/// compra PAGA, e nenhum diz se a conta já existia.
/// </summary>
/// <param name="AcessoAte">O fim do período que esta compra pagou; nulo quando ela não ativou o plano. O que a conta já tinha é somado, e só a própria conta o mostra.</param>
/// <param name="Ativacao">Uma de <see cref="AtivacoesDaCompraV1"/>; nula na paga antes de o campo existir.</param>
/// <param name="Email">Uma de <see cref="EmailsDaCompraV1"/>; nula quando não há registro do envio.</param>
public sealed record CompraV1(
    string Codigo, string Situacao, string Forma, string Plano, string Periodicidade, decimal Valor,
    DateTimeOffset CriadaEm, DateTimeOffset? PagaEm, DateOnly? Vencimento, string? UrlDaFatura, string? PixCopiaECola, BoletoDaCompraV1? Boleto,
    DateOnly? AcessoAte = null, string? Ativacao = null, string? Email = null);

/// <summary>A situação do último e-mail do resultado da compra (<see cref="CompraV1.Email"/>).</summary>
public static class EmailsDaCompraV1
{
    public const string Enviado = "enviado";

    /// <summary>Ainda não saiu, e a API tenta de novo sozinha.</summary>
    public const string Tentando = "tentando";

    /// <summary>Não saiu, e não há outra tentativa marcada.</summary>
    public const string Falhou = "falhou";
}

/// <summary>
/// O ambiente do gateway para o admin (<c>GET /api/admin/pagamentos</c>): o modo (<c>simulado</c>, <c>sandbox</c> ou
/// <c>producao</c>), a URL base e se a chave e o token do webhook estão configurados — NUNCA os valores deles.
/// </summary>
public sealed record AmbienteDoGatewayV1(
    string Gateway, string Modo, string BaseUrl, bool ChaveConfigurada, bool WebhookConfigurado, IReadOnlyList<string> Formas,
    int DiasDeVencimento, string RotaDoWebhook);

/// <summary>Os modos do gateway em <see cref="AmbienteDoGatewayV1.Modo"/>.</summary>
public static class ModosDoGatewayV1
{
    public const string Simulado = "simulado";
    public const string Sandbox = "sandbox";
    public const string Producao = "producao";
}

/// <summary>Uma chave Pix da conta Asaas: o id, a chave, o tipo (EVP, CPF...) e a situação (ACTIVE, AWAITING_ACTIVATION...).</summary>
public sealed record ChavePixV1(string Id, string Chave, string Tipo, string Situacao, DateTimeOffset? CriadaEm);

/// <summary>As chaves Pix da conta (<c>GET /api/admin/pagamentos/chaves-pix</c>).</summary>
public sealed record ChavesPixV1(IReadOnlyList<ChavePixV1> Chaves);

/// <summary>O que a compra PAGA fez na conta do comprador.</summary>
public static class AtivacoesDaCompraV1
{
    /// <summary>O plano comprado foi aplicado à conta.</summary>
    public const string Ativada = "ativada";

    /// <summary>Paga e sem ativação: a conta é de uma empresa, é de administração, ou está bloqueada ou revogada. O suporte trata.</summary>
    public const string SemAtivacao = "sem-ativacao";
}

/// <summary>Uma compra na lista do admin (<c>GET /api/admin/pagamentos/compras</c>): as últimas 100, da mais nova.</summary>
/// <param name="Ativacao">
/// (campo novo, assinaturas-e-leads) Uma de <see cref="AtivacoesDaCompraV1"/>; nula na compra não paga e na paga antes do campo.
/// </param>
public sealed record CompraDoAdminV1(
    string Codigo, string Email, string Nome, string Plano, string Periodicidade, decimal Valor, string Forma, string Situacao,
    string Cobranca, DateTimeOffset CriadaEm, DateTimeOffset? PagaEm, string? Ativacao = null);

/// <summary>
/// Uma assinatura que pede a atenção do admin (<c>GET /api/admin/pagamentos/assinaturas</c>): em atraso ou cancelada, até 100, com as
/// em atraso antes.
/// </summary>
/// <param name="Situacao">
/// Uma de <see cref="SituacoesDaAssinaturaV1"/>. A <c>ativa</c> DESTA lista já passou do vencimento e está nos dias de tolerância.
/// </param>
/// <param name="Forma">A forma de renovação ativa, uma de <see cref="FormasDePagamentoV1"/>; nula sem nenhuma.</param>
/// <param name="AcessoAte">O fim do período pago, sem a tolerância do atraso.</param>
/// <param name="CanceladaPor">O login de quem cancelou, <c>asaas</c> ou <c>estorno</c>; nulo na não cancelada.</param>
public sealed record AssinaturaDoAdminV1(
    int UsuarioId, string Email, string Nome, string Situacao, string Plano, string Periodicidade, decimal Valor, string? Forma,
    DateTimeOffset? AcessoAte, DateTimeOffset? CanceladaEm = null, string? CanceladaPor = null);

/// <summary>
/// A simulação do pagamento no sandbox (<c>POST /api/admin/pagamentos/compras/{codigo}/simular</c>): a cobrança e a situação
/// devolvida pelo Asaas. O efeito na conta chega pelo webhook, como num pagamento real.
/// </summary>
public sealed record SimulacaoDePagamentoV1(string Compra, string Cobranca, string SituacaoNoGateway);
