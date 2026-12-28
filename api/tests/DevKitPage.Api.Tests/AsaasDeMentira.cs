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

    /// <summary>O endereço de cobrança de cada cliente, pelo id: o do POST e o do PUT <c>customers</c> (bugs-v9).</summary>
    public Dictionary<string, (string Cep, string Numero)> Enderecos { get; } = [];

    /// <summary>Os clientes com o <c>mobilePhone</c> (do POST ou do PUT <c>customers</c>), pelo id (bugs-v9).</summary>
    public HashSet<string> ComCelular { get; } = [];

    /// <summary>
    /// Quando ligado, o <c>POST /v3/checkouts</c> recusa (400) o cliente sem <c>postalCode</c> e <c>addressNumber</c> ou sem
    /// <c>mobilePhone</c>, com as descrições que o sandbox devolveu no diagnóstico do bugs-v9 (28/12/2026).
    /// </summary>
    public bool ExigeEnderecoNoCheckout { get; set; }

    /// <summary>As cobranças criadas aqui, pelo id: o corpo que o Asaas devolveu. A removida sai.</summary>
    public Dictionary<string, JsonObject> Cobrancas { get; } = [];

    /// <summary>As assinaturas que existem no Asaas, pelo id; a removida sai, e a segunda remoção é 404.</summary>
    public Dictionary<string, JsonObject> Assinaturas { get; } = [];

    /// <summary>As páginas do cartão, pelo id, com a situação: <c>ACTIVE</c>, <c>CANCELED</c> ou a que o teste puser.</summary>
    public Dictionary<string, string> Paginas { get; } = [];

    /// <summary>Uma cobrança que o Asaas gerou da assinatura (GET /v3/payments?subscription=).</summary>
    public void Gerar(string id, string assinatura, DateOnly vencimento, string status = "PENDING")
    {
        lock (_pedidos)
            Cobrancas[id] = new JsonObject
            {
                ["object"] = "payment", ["id"] = id, ["customer"] = "cus_000001", ["subscription"] = assinatura, ["status"] = status, ["billingType"] = "CREDIT_CARD",
                ["value"] = 100m, ["dueDate"] = vencimento.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture), ["externalReference"] = null,
            };
    }

    /// <summary>Quando definido, falha só os pedidos que ele aponta (o status), com o <see cref="CorpoDaFalha"/>.</summary>
    public Func<Pedido, HttpStatusCode?>? FalhaEm { get; set; }

    /// <summary>
    /// A assinatura que o comprador contrata na página do cartão, no formato de docs.asaas.com/reference/retrieve-a-single-subscription.
    /// </summary>
    public void Contratar(string id, string cliente, decimal valor, string? referencia = null, string? checkout = null, string proxima = "2027-01-23") => Assinaturas[id] = new JsonObject
    {
        ["object"] = "subscription", ["id"] = id, ["dateCreated"] = "2026-12-23", ["customer"] = cliente, ["paymentLink"] = null, ["billingType"] = "CREDIT_CARD",
        ["cycle"] = "MONTHLY", ["value"] = valor, ["nextDueDate"] = proxima, ["endDate"] = null, ["description"] = "dev.kit Pro mensal", ["status"] = "ACTIVE",
        ["discount"] = new JsonObject { ["value"] = 0, ["limitDate"] = null, ["dueDateLimitDays"] = 0, ["type"] = "FIXED" },
        ["fine"] = new JsonObject { ["value"] = 0, ["type"] = "FIXED" }, ["interest"] = new JsonObject { ["value"] = 0, ["type"] = "PERCENTAGE" },
        ["deleted"] = false, ["maxPayments"] = null, ["externalReference"] = referencia, ["checkoutSession"] = checkout, ["split"] = null,
    };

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
        if (FalhaEm?.Invoke(pedido) is { } soEsta)
            return Resposta(soEsta, CorpoDaFalha);

        var partes = rota.Split('/');
        return (pedido.Metodo, partes) switch
        {
            ("GET", ["customers"]) => ListarClientes(request.RequestUri),
            ("POST", ["customers"]) => CriarCliente(pedido.Json!),
            ("PUT", ["customers", var id]) => AlterarCliente(id, pedido.Json!),
            ("POST", ["payments"]) => CriarCobranca(pedido.Json!),
            ("GET", ["payments"]) => ListarCobrancas(request.RequestUri),
            ("DELETE", ["payments", var id]) => Remover(Cobrancas, id),
            ("POST", ["checkouts"]) => CriarCheckout(pedido.Json!),
            ("POST", ["checkouts", var id, "cancel"]) => CancelarPagina(id),
            ("PUT", ["subscriptions", var id]) => AlterarAssinatura(id, pedido.Json!),
            ("GET", ["subscriptions", var id]) => Achar(Assinaturas, id) is { } assinatura ? Ok(assinatura) : NaoAchado(),
            ("DELETE", ["subscriptions", var id]) => RemoverAssinatura(id),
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
        GuardarEndereco(id, corpo);
        return Ok(new JsonObject { ["object"] = "customer", ["id"] = id, ["name"] = corpo["name"]?.GetValue<string>(), ["cpfCnpj"] = corpo["cpfCnpj"]?.GetValue<string>() });
    }

    /// <summary>O PUT só muda o que vem no corpo (docs.asaas.com/reference/update-existing-customer) e devolve o cliente.</summary>
    private HttpResponseMessage AlterarCliente(string id, JsonNode corpo)
    {
        GuardarEndereco(id, corpo);
        var alterado = new JsonObject { ["object"] = "customer", ["id"] = id };
        foreach (var campo in corpo.AsObject())
            alterado[campo.Key] = campo.Value?.DeepClone();
        return Ok(alterado);
    }

    private void GuardarEndereco(string id, JsonNode corpo)
    {
        lock (_pedidos)
        {
            if (corpo["postalCode"]?.GetValue<string>() is { Length: > 0 } cep && corpo["addressNumber"]?.GetValue<string>() is { Length: > 0 } numero)
                Enderecos[id] = (cep, numero);
            if (corpo["mobilePhone"]?.GetValue<string>() is { Length: > 0 })
                ComCelular.Add(id);
        }
    }

    private HttpResponseMessage CriarCobranca(JsonNode corpo)
    {
        var id = $"pay_{Interlocked.Increment(ref _sequencia):D6}";
        var boleto = corpo["billingType"]!.GetValue<string>() == "BOLETO";
        var criada = new JsonObject
        {
            ["object"] = "payment", ["id"] = id, ["customer"] = corpo["customer"]!.GetValue<string>(), ["status"] = "PENDING",
            ["billingType"] = corpo["billingType"]!.GetValue<string>(), ["value"] = corpo["value"]!.GetValue<decimal>(),
            ["dueDate"] = corpo["dueDate"]!.GetValue<string>(), ["externalReference"] = corpo["externalReference"]?.GetValue<string>(),
            ["invoiceUrl"] = $"https://sandbox.asaas.com/i/{id}",
            ["bankSlipUrl"] = boleto ? $"https://sandbox.asaas.com/b/pdf/{id}" : null,
        };
        lock (_pedidos)
            Cobrancas[id] = criada;
        return Ok(criada);
    }

    private HttpResponseMessage ListarCobrancas(Uri url)
    {
        var query = System.Web.HttpUtility.ParseQueryString(url.Query);
        var (referencia, assinatura) = (query["externalReference"], query["subscription"]);
        JsonNode[] achadas;
        lock (_pedidos)
            achadas = Cobrancas.Values.Where(c => assinatura is null
                ? c["externalReference"]?.GetValue<string>() == referencia
                : c["subscription"]?.GetValue<string>() == assinatura).Select(c => c.DeepClone()).ToArray();
        return Ok(new JsonObject { ["object"] = "list", ["hasMore"] = false, ["totalCount"] = achadas.Length, ["limit"] = 10, ["offset"] = 0, ["data"] = new JsonArray(achadas) });
    }

    /// <summary>A página do cartão, no formato de docs.asaas.com/reference/create-new-checkout.</summary>
    private HttpResponseMessage CriarCheckout(JsonNode corpo)
    {
        var cliente = corpo["customer"]?.GetValue<string>() ?? string.Empty;
        var erros = new JsonArray();
        lock (_pedidos)
        {
            if (ExigeEnderecoNoCheckout && !ComCelular.Contains(cliente))
                erros.Add(new JsonObject { ["code"] = "invalid_object", ["description"] = "O campo phone deve existir para o customer informado." });
            if (ExigeEnderecoNoCheckout && !Enderecos.ContainsKey(cliente))
            {
                erros.Add(new JsonObject { ["code"] = "invalid_object", ["description"] = "O campo addressNumber deve existir para o customer informado." });
                erros.Add(new JsonObject { ["code"] = "invalid_object", ["description"] = "O campo postalCode deve existir para o customer informado." });
            }
        }
        if (erros.Count > 0)
            return Resposta(HttpStatusCode.BadRequest, new JsonObject { ["errors"] = erros }.ToJsonString());
        var id =$"5bfa8bd6-0000-4000-8000-{Interlocked.Increment(ref _sequencia):D12}";
        lock (_pedidos)
            Paginas[id] = "ACTIVE";
        return Ok(new JsonObject
        {
            ["id"] = id, ["link"] = $"https://sandbox.asaas.com/checkoutSession/show?id={id}", ["status"] = "ACTIVE",
            ["minutesToExpire"] = corpo["minutesToExpire"]!.GetValue<int>(), ["billingTypes"] = corpo["billingTypes"]!.DeepClone(),
            ["chargeTypes"] = corpo["chargeTypes"]!.DeepClone(), ["callback"] = corpo["callback"]!.DeepClone(), ["items"] = corpo["items"]!.DeepClone(),
            ["subscription"] = corpo["subscription"]!.DeepClone(), ["externalReference"] = corpo["externalReference"]!.GetValue<string>(),
        });
    }

    private HttpResponseMessage CancelarPagina(string id)
    {
        lock (_pedidos)
        {
            if (!Paginas.TryGetValue(id, out var situacao))
                return NaoAchado();
            if (situacao != "ACTIVE")
                return Resposta(HttpStatusCode.BadRequest, """{"errors":[{"code":"invalid_action","description":"O checkout não está ativo."}]}""");
            Paginas[id] = "CANCELED";
            return Ok(new JsonObject { ["id"] = id, ["status"] = "CANCELED" });
        }
    }

    private HttpResponseMessage AlterarAssinatura(string id, JsonNode corpo)
    {
        lock (_pedidos)
        {
            if (!Assinaturas.TryGetValue(id, out var assinatura))
                return NaoAchado();
            assinatura["nextDueDate"] = corpo["nextDueDate"]!.GetValue<string>();
            return Ok(assinatura);
        }
    }

    private JsonObject? Achar(Dictionary<string, JsonObject> onde, string id)
    {
        lock (_pedidos)
            return onde.GetValueOrDefault(id);
    }

    private HttpResponseMessage Remover(Dictionary<string, JsonObject> onde, string id)
    {
        lock (_pedidos)
            return onde.Remove(id) ? Ok(new JsonObject { ["deleted"] = true, ["id"] = id }) : NaoAchado();
    }

    /// <summary>Com a assinatura saem as cobranças pendentes e vencidas dela (docs.asaas.com/reference/remove-subscription).</summary>
    private HttpResponseMessage RemoverAssinatura(string id)
    {
        lock (_pedidos)
            foreach (var cobranca in Cobrancas.Where(c => c.Value["subscription"]?.GetValue<string>() == id && c.Value["status"]!.GetValue<string>() is "PENDING" or "OVERDUE").Select(c => c.Key).ToArray())
                Cobrancas.Remove(cobranca);
        return Remover(Assinaturas, id);
    }

    private static HttpResponseMessage NaoAchado() => Resposta(HttpStatusCode.NotFound, """{"errors":[{"code":"not_found","description":"Não encontrado."}]}""");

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
