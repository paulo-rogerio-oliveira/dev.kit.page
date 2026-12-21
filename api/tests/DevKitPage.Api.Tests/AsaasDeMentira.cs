using System.Net;
using System.Text;
using System.Text.Json.Nodes;

namespace DevKitPage.Api.Tests;

/// <summary>
/// O Asaas de mentira por trás do HttpClient <c>asaas</c> (pagamento-asaas): responde às rotas da API v3 que a API usa, com o
/// formato da documentação (docs.asaas.com/reference), e guarda cada pedido — o teste confere o <c>access_token</c>, o
/// <c>User-Agent</c> e os corpos. Nenhum teste sai para a rede.
/// </summary>
public sealed class AsaasDeMentira : HttpMessageHandler
{
    /// <summary>Um pedido recebido: o método, a rota sem o <c>/v3/</c>, a query, os headers que importam e o corpo.</summary>
    public sealed record Pedido(string Metodo, string Rota, string Query, string? Token, string? UserAgent, string Corpo)
    {
        public JsonNode? Json => Corpo.Length == 0 ? null : JsonNode.Parse(Corpo);
    }

    private readonly List<Pedido> _pedidos = [];
    private int _sequencia;

    /// <summary>Os clientes que já existem na conta: (id, cpfCnpj, e-mail).</summary>
    public List<(string Id, string CpfCnpj, string Email)> Clientes { get; } = [];

    /// <summary>As chaves Pix da conta: (id, chave, tipo, status).</summary>
    public List<(string Id, string Chave, string Tipo, string Status)> ChavesPix { get; } = [];

    /// <summary>Quando definido, TODA rota responde este status com o <see cref="CorpoDaFalha"/>.</summary>
    public HttpStatusCode? Falha { get; set; }

    public string CorpoDaFalha { get; set; } = """{"errors":[{"code":"invalid_action","description":"Falha de teste do Asaas."}]}""";

    /// <summary>Simula a rede fora: toda chamada lança <see cref="HttpRequestException"/>.</summary>
    public bool SemRede { get; set; }

    /// <summary>O QR Code Pix falha (a conta sem chave Pix ativa, por exemplo): a API cai na fatura hospedada.</summary>
    public bool PixFalha { get; set; }

    public IReadOnlyList<Pedido> Pedidos
    {
        get
        {
            lock (_pedidos)
                return _pedidos.ToArray();
        }
    }

    public const string ImagemDoQr = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==";
    public const string CopiaECola = "00020101021226820014br.gov.bcb.pix2560qrpix-h.bradesco.com.br/9d36b84f-c70b-478f-b95c-12729b90ca255204000053039865406990.005802BR5905ASAAS6009JOINVILLE62070503***6304A1B2";
    public const string LinhaDigitavel = "00190000090275928800021932978170187890000005000";

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var corpo = request.Content is null ? string.Empty : await request.Content.ReadAsStringAsync(cancellationToken);
        var caminho = request.RequestUri!.AbsolutePath;
        var rota = caminho.StartsWith("/v3/", StringComparison.Ordinal) ? caminho[4..] : caminho.TrimStart('/');
        var pedido = new Pedido(request.Method.Method, rota, request.RequestUri.Query,
            request.Headers.TryGetValues("access_token", out var token) ? token.Single() : null,
            request.Headers.TryGetValues("User-Agent", out var agente) ? string.Join(" ", agente) : null, corpo);
        lock (_pedidos)
            _pedidos.Add(pedido);

        if (SemRede)
            throw new HttpRequestException("Conexão recusada (teste).");
        if (Falha is { } falha)
            return Resposta(falha, CorpoDaFalha);

        var partes = rota.Split('/');
        return (pedido.Metodo, partes) switch
        {
            ("GET", ["customers"]) => ListarClientes(request.RequestUri),
            ("POST", ["customers"]) => CriarCliente(pedido.Json!),
            ("POST", ["payments"]) => CriarCobranca(pedido.Json!),
            ("GET", ["payments", _, "pixQrCode"]) => PixFalha
                ? Resposta(HttpStatusCode.BadRequest, """{"errors":[{"code":"invalid_action","description":"Não há chave Pix ativa."}]}""")
                : Ok(new JsonObject { ["encodedImage"] = ImagemDoQr, ["payload"] = CopiaECola, ["expirationDate"] = "2026-12-21 23:59:59" }),
            ("GET", ["payments", _, "identificationField"]) => Ok(new JsonObject
                { ["identificationField"] = LinhaDigitavel, ["nossoNumero"] = "6543", ["barCode"] = "00191758700000050000000002759288002193297817" }),
            ("GET", ["pix", "addressKeys"]) => Ok(new JsonObject
            {
                ["data"] = new JsonArray(ChavesPix.Select(c => (JsonNode)Chave(c)).ToArray()),
            }),
            ("POST", ["pix", "addressKeys"]) => CriarChave(pedido.Json!),
            ("POST", ["sandbox", "payment", var id, "confirm"]) => Ok(new JsonObject
                { ["object"] = "payment", ["id"] = id, ["status"] = "RECEIVED", ["invoiceUrl"] = $"https://sandbox.asaas.com/i/{id}", ["dueDate"] = "2026-12-21" }),
            _ => Resposta(HttpStatusCode.NotFound, """{"errors":[{"code":"not_found","description":"Rota desconhecida no Asaas de mentira."}]}"""),
        };
    }

    private HttpResponseMessage ListarClientes(Uri url)
    {
        var query = System.Web.HttpUtility.ParseQueryString(url.Query);
        var achados = Clientes.Where(c => (query["cpfCnpj"] is not { } doc || c.CpfCnpj == doc) && (query["email"] is not { } email || c.Email == email));
        return Ok(new JsonObject
        {
            ["object"] = "list", ["hasMore"] = false,
            ["data"] = new JsonArray(achados.Select(c => (JsonNode)new JsonObject { ["object"] = "customer", ["id"] = c.Id, ["cpfCnpj"] = c.CpfCnpj, ["email"] = c.Email, ["deleted"] = false }).ToArray()),
        });
    }

    private HttpResponseMessage CriarCliente(JsonNode corpo)
    {
        var id = $"cus_{Interlocked.Increment(ref _sequencia):D6}";
        Clientes.Add((id, corpo["cpfCnpj"]!.GetValue<string>(), corpo["email"]?.GetValue<string>() ?? string.Empty));
        return Ok(new JsonObject { ["object"] = "customer", ["id"] = id, ["name"] = corpo["name"]?.GetValue<string>(), ["cpfCnpj"] = corpo["cpfCnpj"]?.GetValue<string>() });
    }

    private HttpResponseMessage CriarCobranca(JsonNode corpo)
    {
        var id = $"pay_{Interlocked.Increment(ref _sequencia):D6}";
        var boleto = corpo["billingType"]!.GetValue<string>() == "BOLETO";
        return Ok(new JsonObject
        {
            ["object"] = "payment", ["id"] = id, ["customer"] = corpo["customer"]!.GetValue<string>(), ["status"] = "PENDING",
            ["billingType"] = corpo["billingType"]!.GetValue<string>(), ["value"] = corpo["value"]!.GetValue<decimal>(),
            ["dueDate"] = corpo["dueDate"]!.GetValue<string>(), ["externalReference"] = corpo["externalReference"]?.GetValue<string>(),
            ["invoiceUrl"] = $"https://sandbox.asaas.com/i/{id}",
            ["bankSlipUrl"] = boleto ? $"https://sandbox.asaas.com/b/pdf/{id}" : null,
        });
    }

    private HttpResponseMessage CriarChave(JsonNode corpo)
    {
        var chave = ($"key_{Interlocked.Increment(ref _sequencia):D6}", Guid.NewGuid().ToString(), corpo["type"]!.GetValue<string>(), "AWAITING_ACTIVATION");
        ChavesPix.Add(chave);
        return Ok(Chave(chave));
    }

    private static JsonObject Chave((string Id, string Chave, string Tipo, string Status) c)
        => new() { ["id"] = c.Id, ["key"] = c.Chave, ["type"] = c.Tipo, ["status"] = c.Status, ["dateCreated"] = "2026-12-18 10:00:00", ["canBeDeleted"] = true };

    private static HttpResponseMessage Ok(JsonNode corpo) => Resposta(HttpStatusCode.OK, corpo.ToJsonString());

    private static HttpResponseMessage Resposta(HttpStatusCode status, string corpo)
        => new(status) { Content = new StringContent(corpo, Encoding.UTF8, "application/json") };
}
