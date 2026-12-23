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

    /// <summary>A fatura hospedada (<c>invoiceUrl</c>): a página do cartão e o recurso das outras formas.</summary>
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

/// <summary>Os eventos de cobrança do webhook do Asaas que a API trata (o resto é registrado e ignorado).</summary>
public static class EventosDoAsaas
{
    public const string PagamentoRecebido = "PAYMENT_RECEIVED";
    public const string PagamentoConfirmado = "PAYMENT_CONFIRMED";
    public const string PagamentoVencido = "PAYMENT_OVERDUE";
    public const string PagamentoEstornado = "PAYMENT_REFUNDED";
    public const string PagamentoRemovido = "PAYMENT_DELETED";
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

    /// <summary>As formas habilitadas em <see cref="OpcoesDoAsaas.Formas"/>, na ordem da tela; os nomes desconhecidos são ignorados.</summary>
    public static IReadOnlyList<string> FormasHabilitadas(OpcoesDoAsaas opcoes)
    {
        var tipos = (opcoes.Formas ?? string.Empty).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(t => t.ToUpperInvariant()).ToHashSet(StringComparer.Ordinal);
        return FormasDePagamentoV1.Todas.Where(f => tipos.Contains(TipoDeCobranca(f))).ToArray();
    }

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
    public static DateOnly Vencimento(DateTimeOffset agora, int dias)
        => DateOnly.FromDateTime(agora.ToOffset(Brasilia).DateTime).AddDays(Math.Max(1, dias));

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
}

/// <summary>Um cliente no Asaas.</summary>
public sealed record ClienteNoAsaas(string Id, string? Nome, string? Email, string? CpfCnpj);

/// <summary>O cliente a criar no Asaas (<c>POST /v3/customers</c>).</summary>
public sealed record NovoClienteNoAsaas(string Nome, string CpfCnpj, string Email, string? Celular, string? ReferenciaExterna);

/// <summary>A cobrança a criar no Asaas (<c>POST /v3/payments</c>).</summary>
public sealed record NovaCobrancaNoAsaas(string Cliente, string TipoDeCobranca, decimal Valor, DateOnly Vencimento, string Descricao, string ReferenciaExterna);

/// <summary>Uma cobrança no Asaas: o id, a situação (PENDING, RECEIVED...), a fatura, o PDF do boleto e o vencimento.</summary>
public sealed record CobrancaNoAsaas(string Id, string Status, string? UrlDaFatura, string? UrlDoBoleto, DateOnly? Vencimento);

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

    /// <summary><c>GET /v3/payments/{id}/identificationField</c>: a linha digitável do boleto.</summary>
    Task<string> LinhaDigitavelAsync(string cobranca, CancellationToken ct);

    /// <summary><c>GET /v3/pix/addressKeys</c>.</summary>
    Task<IReadOnlyList<ChavePixNoAsaas>> ChavesPixAsync(CancellationToken ct);

    /// <summary><c>POST /v3/pix/addressKeys</c> com <c>type: EVP</c> (a chave aleatória).</summary>
    Task<ChavePixNoAsaas> CriarChavePixAleatoriaAsync(CancellationToken ct);

    /// <summary><c>POST /v3/sandbox/payment/{id}/confirm</c>: confirma o pagamento SÓ no sandbox (não existe em produção).</summary>
    Task<CobrancaNoAsaas> ConfirmarNoSandboxAsync(string cobranca, CancellationToken ct);
}

/// <summary>A cobrança no corpo do webhook do Asaas (os campos que a API usa; os outros são ignorados).</summary>
public sealed record CobrancaNoEventoDoAsaas(string? Id, string? Customer, string? Status, string? BillingType, decimal? Value, string? ExternalReference);

/// <summary>O corpo do webhook de cobrança do Asaas: o id do evento (a chave da idempotência), o evento e a cobrança.</summary>
public sealed record EventoDoAsaas(string? Id, string? Event, CobrancaNoEventoDoAsaas? Payment);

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

    /// <summary>Confirma no sandbox a cobrança da compra; em produção, <see cref="FalhaNoGateway.Conflito"/> (<c>apenas-sandbox</c>).</summary>
    Task<ResultadoDoGateway<SimulacaoDePagamentoV1>> SimularPagamentoAsync(string codigo, CancellationToken ct);
}
