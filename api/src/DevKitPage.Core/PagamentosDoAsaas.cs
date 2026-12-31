using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// Uma compra pelo gateway (pagamento-asaas): o comprador, o plano e o preço cobrados, a forma, a cobrança no gateway e a
/// situação que o webhook atualiza. O <see cref="Codigo"/> é aleatório (128 bits): é ele que a tela usa para acompanhar, sem
/// expor um id sequencial. O <see cref="Codigo"/> vai como <c>externalReference</c> da cobrança — o elo do webhook.
/// </summary>
public sealed class CompraDePagamento
{
    public long Id { get; set; }
    public string Codigo { get; set; } = string.Empty;

    /// <summary>O gateway da cobrança (<see cref="RegrasDosPagamentos.Asaas"/>).</summary>
    public string Gateway { get; set; } = string.Empty;

    public string Email { get; set; } = string.Empty;
    public string Nome { get; set; } = string.Empty;

    /// <summary>O CPF (11) ou CNPJ (14) só com os dígitos (e as letras do CNPJ alfanumérico).</summary>
    public string Documento { get; set; } = string.Empty;

    public string Telefone { get; set; } = string.Empty;
    public string Plano { get; set; } = string.Empty;
    public string Periodicidade { get; set; } = string.Empty;

    /// <summary>O preço gravado pelo admin no momento da compra, em reais.</summary>
    public decimal Valor { get; set; }

    /// <summary>Uma de <see cref="FormasDePagamentoV1"/>.</summary>
    public string Forma { get; set; } = string.Empty;

    /// <summary>Uma de <see cref="SituacoesDaCompraV1"/>.</summary>
    public string Situacao { get; set; } = SituacoesDaCompraV1.Pendente;

    /// <summary>O cliente no gateway (<c>cus_...</c>): vira a <c>AssinaturaExterna</c> da empresa individual criada no pagamento.</summary>
    public string ClienteExterno { get; set; } = string.Empty;

    /// <summary>A cobrança no gateway (<c>pay_...</c>).</summary>
    public string CobrancaExterna { get; set; } = string.Empty;

    /// <summary>
    /// A compra contrata ou renova uma assinatura (assinaturas-e-leads, item 3). Falsa nas compras de antes: pagas, valem só pelo
    /// período delas.
    /// </summary>
    public bool Recorrente { get; set; }

    /// <summary>A assinatura que esta cobrança RENOVA; nula na compra feita pelo checkout, que a contrata.</summary>
    public long? AssinaturaId { get; set; }

    /// <summary>O fim do período que esta cobrança renova: há uma cobrança em aberto por período.</summary>
    public DateTime? RenovaDeUtc { get; set; }

    /// <summary>A troca de forma que abriu esta página do cartão (item 11); nula nas outras compras.</summary>
    public long? TrocaId { get; set; }

    /// <summary>A sessão do Asaas Checkout (o cartão); vazia nas outras formas.</summary>
    public string CheckoutExterno { get; set; } = string.Empty;

    /// <summary>A assinatura do Asaas que gerou esta cobrança (<c>sub_...</c>); vazia fora do cartão.</summary>
    public string AssinaturaExterna { get; set; } = string.Empty;

    /// <summary>A cobrança do Asaas ainda precisa ser removida (substituída, ou de assinatura cancelada): a rotina tenta até conseguir.</summary>
    public DateTime? RemocaoPedidaEmUtc { get; set; }

    /// <summary>A página de pagamento do Asaas: a do Asaas Checkout no cartão, a fatura hospedada (<c>invoiceUrl</c>) nas outras.</summary>
    public string UrlDaFatura { get; set; } = string.Empty;

    public string PixCopiaECola { get; set; } = string.Empty;
    public string LinhaDigitavel { get; set; } = string.Empty;
    public string UrlDoBoleto { get; set; } = string.Empty;

    /// <summary>O vencimento da cobrança (a data, à meia-noite).</summary>
    public DateTime? Vencimento { get; set; }

    public DateTime CriadaEmUtc { get; set; }
    public DateTime AtualizadaEmUtc { get; set; }
    public DateTime? PagaEmUtc { get; set; }

    /// <summary>
    /// O que a compra paga fez na conta: uma de <see cref="AtivacoesDaCompraV1"/>. Vazia na não paga e na paga antes desta coluna
    /// (assinaturas-e-leads, item 2).
    /// </summary>
    public string Ativacao { get; set; } = string.Empty;
}

/// <summary>Os eventos do webhook do Asaas que a API trata (o resto é registrado e ignorado).</summary>
public static class EventosDoAsaas
{
    public const string PagamentoRecebido = "PAYMENT_RECEIVED";
    public const string PagamentoConfirmado = "PAYMENT_CONFIRMED";
    public const string PagamentoVencido = "PAYMENT_OVERDUE";
    public const string PagamentoEstornado = "PAYMENT_REFUNDED";
    public const string PagamentoRemovido = "PAYMENT_DELETED";

    /// <summary>O cartão não foi capturado.</summary>
    public const string CartaoRecusado = "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED";

    /// <summary>A análise de risco do Asaas reprovou a cobrança no cartão.</summary>
    public const string ReprovadoNaAnalise = "PAYMENT_REPROVED_BY_RISK_ANALYSIS";

    public const string AssinaturaCriada = "SUBSCRIPTION_CREATED";
    public const string AssinaturaAtualizada = "SUBSCRIPTION_UPDATED";
    public const string AssinaturaInativada = "SUBSCRIPTION_INACTIVATED";
    public const string AssinaturaRemovida = "SUBSCRIPTION_DELETED";
    public const string CheckoutPago = "CHECKOUT_PAID";
    public const string CheckoutCancelado = "CHECKOUT_CANCELED";
    public const string CheckoutExpirado = "CHECKOUT_EXPIRED";

    /// <summary>O evento diz que o dinheiro entrou (o cartão confirma e, semanas depois, recebe).</summary>
    public static bool Paga(string? evento) => evento is PagamentoRecebido or PagamentoConfirmado;

    /// <summary>O evento diz que a cobrança no cartão não passou.</summary>
    public static bool NaoPassou(string? evento) => evento is PagamentoVencido or CartaoRecusado or ReprovadoNaAnalise;
}

/// <summary>
/// As regras puras do pagamento pelo Asaas: o CPF/CNPJ pelos dígitos verificadores, o telefone, as formas e os
/// <c>billingType</c>, o modo (simulado, sandbox, produção), o vencimento e a conferência do token do webhook.
/// </summary>
public static class RegrasDosPagamentos
{
    /// <summary>O nome do gateway gravado na compra.</summary>
    public const string Asaas = "asaas";

    /// <summary>O header com o token do webhook do Asaas.</summary>
    public const string CabecalhoDoWebhook = "asaas-access-token";

    /// <summary>A rota do webhook do Asaas nesta API (a URL cadastrada no painel do Asaas).</summary>
    public const string RotaDoWebhook = "/api/pagamentos/asaas/webhook";

    /// <summary>A espera entre dois envios do e-mail da mesma compra pedidos por quem tem o código dela.</summary>
    public static readonly TimeSpan EsperaDoReenvioDoEmail = TimeSpan.FromMinutes(1);

    /// <summary>Quantos e-mails a mais uma compra manda a pedido: ninguém enche a caixa do comprador. O admin reenvia além disso.</summary>
    public const int MaximoDeReenviosDoEmail = 5;

    /// <summary>O fuso das datas de vencimento: o horário de Brasília (sem horário de verão desde 2019).</summary>
    private static readonly TimeSpan Brasilia = TimeSpan.FromHours(-3);

    /// <summary>
    /// O CPF ou o CNPJ normalizado (só os dígitos; no CNPJ alfanumérico, as letras em maiúsculas), ou nulo quando não é um
    /// documento válido pelos dígitos verificadores — inclusive o de dígitos todos iguais.
    /// </summary>
    public static string? Documento(string? texto)
    {
        var limpo = new string((texto ?? string.Empty).Where(char.IsLetterOrDigit).Select(char.ToUpperInvariant).ToArray());
        return limpo.Length switch
        {
            11 when limpo.All(char.IsAsciiDigit) && CpfValido(limpo) => limpo,
            14 when CnpjValido(limpo) => limpo,
            _ => null,
        };
    }

    /// <summary>
    /// O telefone só com os dígitos; vazio é válido (é opcional); senão, 10 ou 11 dígitos (DDD + número), com a pontuação
    /// comum (espaço, parênteses, hífen, ponto) e nada além.
    /// </summary>
    public static (bool Valido, string Digitos) Telefone(string? texto)
    {
        if (string.IsNullOrWhiteSpace(texto))
            return (true, string.Empty);
        var digitos = new string(texto.Where(char.IsAsciiDigit).ToArray());
        var soPontuacao = texto.All(c => char.IsAsciiDigit(c) || c is ' ' or '(' or ')' or '-' or '.');
        return (soPontuacao && digitos.Length is 10 or 11, digitos);
    }

    /// <summary>O tamanho máximo do número do endereço de cobrança.</summary>
    public const int TamanhoMaximoDoNumero = 10;

    /// <summary>
    /// O CEP só com os 8 dígitos, ou nulo quando não é um: aceita a pontuação comum (hífen, ponto, espaço) e nada além. O Asaas
    /// completa o logradouro, o bairro e a cidade por ele (confirmado no sandbox, bugs-v9).
    /// </summary>
    public static string? Cep(string? texto)
    {
        if (string.IsNullOrWhiteSpace(texto) || !texto.All(c => char.IsAsciiDigit(c) || c is '-' or '.' or ' '))
            return null;
        var digitos = new string(texto.Where(char.IsAsciiDigit).ToArray());
        return digitos.Length == 8 ? digitos : null;
    }

    /// <summary>O número do endereço de cobrança sem os espaços das pontas (<c>1000</c>, <c>S/N</c>), ou nulo vazio ou longo demais.</summary>
    public static string? NumeroDoEndereco(string? texto)
    {
        var limpo = (texto ?? string.Empty).Trim();
        return limpo.Length is > 0 and <= TamanhoMaximoDoNumero && !limpo.Any(char.IsControl) ? limpo : null;
    }

    /// <summary>A forma pedida, normalizada, quando é uma de <see cref="FormasDePagamentoV1.Todas"/>; senão nula.</summary>
    public static string? Forma(string? texto)
    {
        var forma = (texto ?? string.Empty).Trim().ToLowerInvariant();
        return FormasDePagamentoV1.Todas.Contains(forma) ? forma : null;
    }

    /// <summary>O <c>billingType</c> do Asaas de cada forma.</summary>
    public static string TipoDeCobranca(string forma) => forma switch
    {
        FormasDePagamentoV1.Pix => "PIX",
        FormasDePagamentoV1.Boleto => "BOLETO",
        FormasDePagamentoV1.Cartao => "CREDIT_CARD",
        _ => throw new ArgumentOutOfRangeException(nameof(forma), forma, "Forma de pagamento desconhecida."),
    };

    /// <summary>
    /// As formas habilitadas em <see cref="OpcoesDoAsaas.Formas"/>, na ordem da tela. O boleto, que saiu da venda, e os nomes
    /// desconhecidos são ignorados.
    /// </summary>
    public static IReadOnlyList<string> FormasHabilitadas(OpcoesDoAsaas opcoes)
    {
        var tipos = (opcoes.Formas ?? string.Empty).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(t => t.ToUpperInvariant()).ToHashSet(StringComparer.Ordinal);
        return FormasDePagamentoV1.AVenda.Where(f => tipos.Contains(TipoDeCobranca(f))).ToArray();
    }

    /// <summary>
    /// (bugs-v9, item 3) O teto das formas da compra nova: com o Asaas configurado, as de <see cref="FormasHabilitadas"/>; sem ele
    /// (o simulado), as de <see cref="FormasDePagamentoV1.AVenda"/>. O admin desliga dentro dele e nunca liga fora.
    /// </summary>
    public static IReadOnlyList<string> TetoDasFormas(OpcoesDoAsaas opcoes)
        => opcoes.Configurado ? FormasHabilitadas(opcoes) : FormasDePagamentoV1.AVenda;

    /// <summary>O modo: <c>simulado</c> sem a chave; <c>sandbox</c> quando a URL base é a do sandbox; senão <c>producao</c>.</summary>
    public static string Modo(OpcoesDoAsaas opcoes)
    {
        if (!opcoes.Configurado)
            return ModosDoGatewayV1.Simulado;
        return Uri.TryCreate(opcoes.BaseUrl, UriKind.Absolute, out var url) && url.Host.Contains("sandbox", StringComparison.OrdinalIgnoreCase)
            ? ModosDoGatewayV1.Sandbox
            : ModosDoGatewayV1.Producao;
    }

    /// <summary>O vencimento: hoje em Brasília mais os dias configurados (no mínimo 1).</summary>
    public static DateOnly Vencimento(DateTimeOffset agora, int dias) => Hoje(agora).AddDays(Math.Max(1, dias));

    /// <summary>O dia de hoje em Brasília: o do vencimento das cobranças e o dos avisos.</summary>
    public static DateOnly Hoje(DateTimeOffset agora) => DateOnly.FromDateTime(agora.ToOffset(Brasilia).DateTime);

    /// <summary>Os minutos da página do cartão, dentro do que o Asaas aceita.</summary>
    public static int MinutosDoCheckout(OpcoesDoAsaas opcoes) => Math.Clamp(opcoes.MinutosDoCheckout, 10, 1440);

    /// <summary>O <c>cycle</c> do Asaas de cada periodicidade.</summary>
    public static string Ciclo(string periodicidade) => periodicidade == PlanosV1.Anual ? "YEARLY" : "MONTHLY";

    /// <summary>
    /// A página do Asaas Checkout quando a resposta não traz o <c>link</c>
    /// (docs.asaas.com/docs/checkout-link-and-customer-redirection).
    /// </summary>
    public static string UrlDoCheckout(OpcoesDoAsaas opcoes, string id)
        => $"https://{(Modo(opcoes) == ModosDoGatewayV1.Sandbox ? "sandbox." : string.Empty)}asaas.com/checkoutSession/show?id={Uri.EscapeDataString(id)}";

    /// <summary>Os quatro últimos dígitos do cartão, do que o webhook trouxer; vazio quando não são dígitos. Nada além deles é guardado.</summary>
    public static string FinalDoCartao(string? numero)
    {
        var digitos = new string((numero ?? string.Empty).Where(char.IsAsciiDigit).ToArray());
        return digitos.Length >= 4 ? digitos[^4..] : string.Empty;
    }

    /// <summary>
    /// O token do header confere com o configurado? Em tempo constante (o SHA-256 dos dois, comparado por
    /// <see cref="CryptographicOperations.FixedTimeEquals"/>, não vaza nem o tamanho); sem token configurado, nada confere.
    /// </summary>
    public static bool TokenDoWebhookValido(string? recebido, string? configurado)
    {
        if (string.IsNullOrEmpty(configurado) || string.IsNullOrEmpty(recebido))
            return false;
        return CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(recebido)), SHA256.HashData(Encoding.UTF8.GetBytes(configurado)));
    }

    /// <summary>A bandeira do cartão como o Asaas a escreve (<c>VISA</c>); vazia quando não é uma palavra curta.</summary>
    public static string BandeiraDoCartao(string? bandeira)
    {
        var limpa = (bandeira ?? string.Empty).Trim();
        return limpa.Length is > 0 and <= 20 && limpa.All(c => char.IsAsciiLetter(c) || c is ' ' or '_') ? limpa : string.Empty;
    }

    /// <summary>Um código de compra novo: 128 bits aleatórios em hexadecimal (32 caracteres).</summary>
    public static string NovoCodigo() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));

    /// <summary>
    /// A situação da compra depois do evento, ou nula quando o evento não a muda. A compra paga só sai de "paga" pelo estorno;
    /// o pagamento repetido (CONFIRMED depois RECEIVED, no cartão) não a reativa.
    /// </summary>
    public static string? SituacaoDepoisDe(string evento, string atual) => evento switch
    {
        EventosDoAsaas.PagamentoRecebido or EventosDoAsaas.PagamentoConfirmado when atual is not SituacoesDaCompraV1.Paga and not SituacoesDaCompraV1.Estornada
            => SituacoesDaCompraV1.Paga,
        EventosDoAsaas.PagamentoVencido when atual == SituacoesDaCompraV1.Pendente => SituacoesDaCompraV1.Vencida,
        EventosDoAsaas.PagamentoEstornado when atual != SituacoesDaCompraV1.Estornada => SituacoesDaCompraV1.Estornada,
        EventosDoAsaas.PagamentoRemovido when atual is SituacoesDaCompraV1.Pendente or SituacoesDaCompraV1.Vencida => SituacoesDaCompraV1.Cancelada,
        _ => null,
    };

    /// <summary>
    /// A data e hora do Asaas (<c>2022-06-24 23:59:59</c>, no horário de Brasília) ou ISO 8601; nula quando não dá para ler.
    /// </summary>
    public static DateTimeOffset? DataDoAsaas(string? texto)
    {
        if (string.IsNullOrWhiteSpace(texto))
            return null;
        if (DateTime.TryParseExact(texto.Trim(), ["yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd"], CultureInfo.InvariantCulture, DateTimeStyles.None, out var local))
            return new DateTimeOffset(local, Brasilia);
        return DateTimeOffset.TryParse(texto, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var iso) ? iso : null;
    }

    /// <summary>A data (<c>yyyy-MM-dd</c>) do Asaas; nula quando não dá para ler.</summary>
    public static DateOnly? DiaDoAsaas(string? texto)
        => DateOnly.TryParseExact((texto ?? string.Empty).Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var dia) ? dia : null;

    private static bool CpfValido(string cpf)
    {
        if (cpf.Distinct().Count() == 1)
            return false;
        return Digito(cpf, 9, 10) == cpf[9] - '0' && Digito(cpf, 10, 11) == cpf[10] - '0';

        static int Digito(string cpf, int quantos, int pesoInicial)
        {
            var soma = 0;
            for (var i = 0; i < quantos; i++)
                soma += (cpf[i] - '0') * (pesoInicial - i);
            var resto = soma % 11;
            return resto < 2 ? 0 : 11 - resto;
        }
    }

    /// <summary>O CNPJ numérico ou alfanumérico (IN RFB 2.229/2024): 12 posições [0-9A-Z] e 2 dígitos verificadores, o valor de cada posição é o código ASCII menos 48.</summary>
    private static bool CnpjValido(string cnpj)
    {
        if (!cnpj[..12].All(c => char.IsAsciiDigit(c) || char.IsAsciiLetterUpper(c)) || !cnpj[12..].All(char.IsAsciiDigit) || cnpj.Distinct().Count() == 1)
            return false;
        int[] pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
        int[] pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
        return Digito(cnpj, pesos1) == cnpj[12] - '0' && Digito(cnpj, pesos2) == cnpj[13] - '0';

        static int Digito(string cnpj, int[] pesos)
        {
            var soma = 0;
            for (var i = 0; i < pesos.Length; i++)
                soma += (cnpj[i] - '0') * pesos[i];
            var resto = soma % 11;
            return resto < 2 ? 0 : 11 - resto;
        }
    }
}

/// <summary>Por que uma operação do gateway não deu certo — o status HTTP de cada uma está em <c>EndpointsDosPagamentos</c>.</summary>
public enum FalhaNoGateway
{
    Nenhuma,

    /// <summary>400: os dados do pedido.</summary>
    Invalido,

    /// <summary>404: a compra não existe.</summary>
    NaoEncontrado,

    /// <summary>409: o estado não permite (o preço indefinido, a simulação fora do sandbox).</summary>
    Conflito,

    /// <summary>503: o Asaas não está configurado.</summary>
    NaoConfigurado,

    /// <summary>502: o Asaas não respondeu ou recusou.</summary>
    Indisponivel,
}

/// <summary>O valor, ou a falha com a mensagem (sem segredo) e o código do ProblemDetails (<see cref="CodigosDePagamentoV1"/>).</summary>
public sealed record ResultadoDoGateway<T>(T? Valor, FalhaNoGateway Falha = FalhaNoGateway.Nenhuma, string Mensagem = "", string? Codigo = null)
    where T : class
{
    public static ResultadoDoGateway<T> Ok(T valor) => new(valor);

    public static ResultadoDoGateway<T> Falhou(FalhaNoGateway falha, string mensagem, string? codigo = null) => new(null, falha, mensagem, codigo);
}

/// <summary>
/// A recusa do Asaas, ou a falta de resposta, com uma mensagem clara para quem opera — e NUNCA a chave de API.
/// <see cref="Status"/> é o HTTP do Asaas (nulo quando ele nem respondeu).
/// </summary>
public sealed class ErroDoAsaas(int? status, string mensagem) : Exception(mensagem)
{
    public int? Status { get; } = status;

    /// <summary>
    /// O Asaas entendeu o pedido e a resposta não muda ao repetir (400 e 404). A credencial recusada (401, 403), o limite, a demora e
    /// a queda passam: quem desistisse nelas perderia um pagamento ou deixaria uma cobrança aberta.
    /// </summary>
    public bool Definitivo => Status is 400 or 404;
}

/// <summary>Um cliente no Asaas.</summary>
/// <param name="ReferenciaExterna">O <c>externalReference</c>: o e-mail, nos clientes criados por esta API.</param>
/// <param name="SemNotificacoes">O <c>notificationDisabled</c>: os avisos de cobrança do Asaas estão desligados.</param>
public sealed record ClienteNoAsaas(string Id, string? Nome, string? Email, string? CpfCnpj, string? ReferenciaExterna = null, bool SemNotificacoes = false);

/// <summary>O cliente a criar no Asaas (<c>POST /v3/customers</c>).</summary>
/// <param name="Endereco">O endereço de cobrança, que o cartão exige; nulo no Pix.</param>
public sealed record NovoClienteNoAsaas(string Nome, string CpfCnpj, string Email, string? Celular, string? ReferenciaExterna, EnderecoNoAsaas? Endereco = null);

/// <summary>
/// O endereço de cobrança do cliente no Asaas: o <c>postalCode</c> (8 dígitos) e o <c>addressNumber</c>. O Asaas Checkout do
/// cartão recusa o cliente sem eles; o logradouro, o bairro e a cidade o Asaas completa pelo CEP.
/// </summary>
public sealed record EnderecoNoAsaas(string Cep, string Numero);

/// <summary>A cobrança a criar no Asaas (<c>POST /v3/payments</c>).</summary>
public sealed record NovaCobrancaNoAsaas(string Cliente, string TipoDeCobranca, decimal Valor, DateOnly Vencimento, string Descricao, string ReferenciaExterna);

/// <summary>
/// O Asaas Checkout do cartão a criar (<c>POST /v3/checkouts</c>): a página hospedada em que o comprador digita o cartão e contrata
/// a assinatura. Não leva nenhum dado do cartão.
/// </summary>
/// <param name="Ciclo"><c>MONTHLY</c> ou <c>YEARLY</c>.</param>
/// <param name="PrimeiraCobranca">O <c>nextDueDate</c>: hoje, na contratação.</param>
public sealed record NovoCheckoutNoAsaas(
    string Cliente, string Item, string Descricao, decimal Valor, string Ciclo, DateOnly PrimeiraCobranca, string ReferenciaExterna, int Minutos,
    string UrlDeSucesso, string UrlDeCancelamento, string UrlDeExpiracao);

/// <summary>A sessão do Asaas Checkout: o id e a página (nula quando a resposta não a traz).</summary>
public sealed record CheckoutNoAsaas(string Id, string? Link);

/// <summary>Uma assinatura no Asaas (<c>GET /v3/subscriptions/{id}</c>): o que a liga à compra desta API.</summary>
public sealed record AssinaturaNoAsaas(string Id, string? Cliente, string? Situacao, bool Removida, string? ReferenciaExterna, string? Checkout, DateOnly? ProximaCobranca);

/// <summary>Uma cobrança no Asaas: o id, a situação (PENDING, RECEIVED...), a fatura, o PDF do boleto e o vencimento.</summary>
public sealed record CobrancaNoAsaas(string Id, string Status, string? UrlDaFatura, string? UrlDoBoleto, DateOnly? Vencimento);

/// <summary>As situações de uma cobrança no Asaas que a troca de forma confere.</summary>
public static class SituacoesNoAsaas
{
    public const string Pendente = "PENDING";
    public const string Vencida = "OVERDUE";
    public const string EmAnalise = "AWAITING_RISK_ANALYSIS";
    public const string Confirmada = "CONFIRMED";
    public const string Recebida = "RECEIVED";
}

/// <summary>O QR Code Pix da cobrança (<c>GET /v3/payments/{id}/pixQrCode</c>).</summary>
public sealed record PixNoAsaas(string ImagemBase64, string CopiaECola, DateTimeOffset? ExpiraEm);

/// <summary>Uma chave Pix da conta (<c>/v3/pix/addressKeys</c>).</summary>
public sealed record ChavePixNoAsaas(string Id, string Chave, string Tipo, string Status, DateTimeOffset? CriadaEm);

/// <summary>
/// O cliente HTTP do Asaas (API v3, docs.asaas.com): cada chamada leva o <c>access_token</c> e o <c>User-Agent</c> e devolve o
/// resultado, ou lança <see cref="ErroDoAsaas"/> com a mensagem do Asaas e sem a chave.
/// </summary>
public interface IGatewayAsaas
{
    /// <summary><c>GET /v3/customers?cpfCnpj=</c>: o primeiro cliente com o documento, ou nulo.</summary>
    Task<ClienteNoAsaas?> ClientePorDocumentoAsync(string cpfCnpj, CancellationToken ct);

    /// <summary><c>GET /v3/customers?email=</c>: o primeiro cliente com o e-mail, ou nulo.</summary>
    Task<ClienteNoAsaas?> ClientePorEmailAsync(string email, CancellationToken ct);

    /// <summary><c>POST /v3/customers</c>.</summary>
    Task<ClienteNoAsaas> CriarClienteAsync(NovoClienteNoAsaas cliente, CancellationToken ct);

    /// <summary><c>POST /v3/payments</c>.</summary>
    Task<CobrancaNoAsaas> CriarCobrancaAsync(NovaCobrancaNoAsaas cobranca, CancellationToken ct);

    /// <summary><c>GET /v3/payments/{id}/pixQrCode</c>.</summary>
    Task<PixNoAsaas> PixAsync(string cobranca, CancellationToken ct);

    /// <summary><c>PUT /v3/customers/{id}</c> com <c>notificationDisabled</c>: o site é quem avisa, e o cliente não recebe em dobro.</summary>
    Task DesligarNotificacoesAsync(string cliente, CancellationToken ct);

    /// <summary>
    /// <c>PUT /v3/customers/{id}</c> com o <c>postalCode</c> e o <c>addressNumber</c> (e o <c>mobilePhone</c>, quando vem): o
    /// cliente que já existia sem endereço, antes de abrir a página do cartão.
    /// </summary>
    Task AtualizarEnderecoAsync(string cliente, EnderecoNoAsaas endereco, string? celular, CancellationToken ct);

    /// <summary><c>GET /v3/payments?externalReference=</c>: a cobrança já criada com o código da compra, ou nula.</summary>
    Task<CobrancaNoAsaas?> CobrancaPorReferenciaAsync(string referencia, CancellationToken ct);

    /// <summary><c>DELETE /v3/payments/{id}</c>; falso quando ela já não existe.</summary>
    Task<bool> RemoverCobrancaAsync(string cobranca, CancellationToken ct);

    /// <summary><c>POST /v3/checkouts</c>: a página do cartão, com a assinatura.</summary>
    Task<CheckoutNoAsaas> CriarCheckoutAsync(NovoCheckoutNoAsaas checkout, CancellationToken ct);

    /// <summary><c>POST /v3/checkouts/{id}/cancel</c>: a página deixa de aceitar o cartão; falso quando ela já não existe.</summary>
    Task<bool> CancelarCheckoutAsync(string checkout, CancellationToken ct);

    /// <summary><c>GET /v3/payments?subscription=</c>: as cobranças já geradas de uma assinatura (até 100).</summary>
    Task<IReadOnlyList<CobrancaNoAsaas>> CobrancasDaAssinaturaAsync(string assinatura, CancellationToken ct);

    /// <summary><c>PUT /v3/subscriptions/{id}</c> só com o <c>nextDueDate</c>: o dia da próxima cobrança ainda não gerada.</summary>
    Task AlterarProximaCobrancaAsync(string assinatura, DateOnly dia, CancellationToken ct);

    /// <summary><c>GET /v3/subscriptions/{id}</c>; nula quando não existe.</summary>
    Task<AssinaturaNoAsaas?> AssinaturaAsync(string assinatura, CancellationToken ct);

    /// <summary>
    /// <c>DELETE /v3/subscriptions/{id}</c>, que remove também as cobranças pendentes ou vencidas dela; falso quando já não existe.
    /// </summary>
    Task<bool> RemoverAssinaturaAsync(string assinatura, CancellationToken ct);

    /// <summary><c>GET /v3/pix/addressKeys</c>.</summary>
    Task<IReadOnlyList<ChavePixNoAsaas>> ChavesPixAsync(CancellationToken ct);

    /// <summary><c>POST /v3/pix/addressKeys</c> com <c>type: EVP</c> (a chave aleatória).</summary>
    Task<ChavePixNoAsaas> CriarChavePixAleatoriaAsync(CancellationToken ct);

    /// <summary><c>POST /v3/sandbox/payment/{id}/confirm</c>: confirma o pagamento SÓ no sandbox (não existe em produção).</summary>
    Task<CobrancaNoAsaas> ConfirmarNoSandboxAsync(string cobranca, CancellationToken ct);
}

/// <summary>A cobrança no corpo do webhook do Asaas (os campos que a API usa; os outros são ignorados).</summary>
/// <param name="Subscription">A assinatura que gerou a cobrança (<c>sub_...</c>); nula na avulsa.</param>
/// <param name="CheckoutSession">A sessão do Asaas Checkout, quando o Asaas a informa.</param>
public sealed record CobrancaNoEventoDoAsaas(
    string? Id, string? Customer, string? Status, string? BillingType, decimal? Value, string? ExternalReference,
    string? Subscription = null, string? CheckoutSession = null, string? InvoiceUrl = null, CartaoNoEventoDoAsaas? CreditCard = null);

/// <summary>O cartão no webhook: só o final, já mascarado pelo Asaas, e a bandeira. O token do cartão, que o corpo também traz, não é lido.</summary>
public sealed record CartaoNoEventoDoAsaas(string? CreditCardNumber = null, string? CreditCardBrand = null);

/// <summary>A assinatura no corpo do webhook (<c>SUBSCRIPTION_*</c>, docs.asaas.com/docs/subscription-events).</summary>
public sealed record AssinaturaNoEventoDoAsaas(string? Id, string? Customer = null, decimal? Value = null, string? ExternalReference = null, string? CheckoutSession = null);

/// <summary>A sessão do Asaas Checkout no corpo do webhook (<c>CHECKOUT_*</c>, docs.asaas.com/docs/checkout-events).</summary>
public sealed record CheckoutNoEventoDoAsaas(string? Id, string? Customer = null, string? ExternalReference = null);

/// <summary>O corpo do webhook do Asaas: o id do evento (a chave da idempotência), o evento e o objeto dele.</summary>
public sealed record EventoDoAsaas(
    string? Id, string? Event, CobrancaNoEventoDoAsaas? Payment, AssinaturaNoEventoDoAsaas? Subscription = null, CheckoutNoEventoDoAsaas? Checkout = null);

/// <summary>
/// A administração do gateway pelo admin (pagamento-asaas): o ambiente configurado (sem a chave), as chaves Pix da conta, as
/// compras e a simulação do pagamento no sandbox.
/// </summary>
public interface IGestaoDoGateway
{
    AmbienteDoGatewayV1 Ambiente();

    Task<ResultadoDoGateway<ChavesPixV1>> ChavesPixAsync(CancellationToken ct);

    Task<ResultadoDoGateway<ChavePixV1>> CriarChavePixAsync(CancellationToken ct);

    Task<IReadOnlyList<CompraDoAdminV1>> ComprasAsync(CancellationToken ct);

    /// <summary>As assinaturas que passaram do vencimento sem pagamento e as canceladas (as em atraso antes, até 100).</summary>
    Task<IReadOnlyList<AssinaturaDoAdminV1>> AssinaturasComPendenciaAsync(CancellationToken ct);

    /// <summary>Confirma no sandbox a cobrança da compra; em produção, <see cref="FalhaNoGateway.Conflito"/> (<c>apenas-sandbox</c>).</summary>
    Task<ResultadoDoGateway<SimulacaoDePagamentoV1>> SimularPagamentoAsync(string codigo, CancellationToken ct);
}
