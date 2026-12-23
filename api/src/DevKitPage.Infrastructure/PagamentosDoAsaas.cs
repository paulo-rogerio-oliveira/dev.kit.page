using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DevKitPage.Infrastructure;

/// <summary>
/// O checkout, o acompanhamento e o webhook do Asaas (pagamento-asaas — docs/pagamentos-asaas.md). O cliente é criado ou
/// reaproveitado pelo CPF/CNPJ, a cobrança leva o código da compra no <c>externalReference</c> e o pagamento confirmado ativa a
/// conta pela MESMA aprovação do aviso genérico (<see cref="AprovarAsync"/>), com a mesma idempotência por id do evento.
/// </summary>
public sealed partial class Pagamentos
{
    public ConfiguracaoDoCheckoutV1 Configuracao()
    {
        var asaasLigado = opcoesDoAsaas.Value.Configurado;
        // No simulado as três formas aparecem (a tela do e2e é a mesma da real); o checkout simulado ignora a forma.
        return new ConfiguracaoDoCheckoutV1(
            Simulado: !asaasLigado && string.IsNullOrWhiteSpace(opcoes.Value.UrlDoCheckout),
            Formas: asaasLigado ? RegrasDosPagamentos.FormasHabilitadas(opcoesDoAsaas.Value) : FormasDePagamentoV1.Todas,
            ExigeDocumento: asaasLigado);
    }

    public async Task<CompraV1?> CompraAsync(string codigo, CancellationToken ct)
    {
        var chave = (codigo ?? string.Empty).Trim().ToLowerInvariant();
        if (chave.Length != 32 || !chave.All(char.IsAsciiHexDigitLower))
            return null;
        var compra = await db.ComprasDePagamento.AsNoTracking().FirstOrDefaultAsync(c => c.Codigo == chave, ct);
        return compra is null ? null : new CompraV1(
            compra.Codigo, compra.Situacao, compra.Forma, compra.Plano, compra.Periodicidade, compra.Valor,
            DevKitPageDb.Utc(compra.CriadaEmUtc), compra.PagaEmUtc is { } paga ? DevKitPageDb.Utc(paga) : null,
            compra.Vencimento is { } dia ? DateOnly.FromDateTime(dia) : null,
            Vazio(compra.UrlDaFatura), Vazio(compra.PixCopiaECola),
            compra.LinhaDigitavel.Length > 0 ? new BoletoDaCompraV1(compra.LinhaDigitavel, Vazio(compra.UrlDoBoleto), compra.Vencimento is { } v ? DateOnly.FromDateTime(v) : null) : null);
    }

    public Task<bool> ProcessarDoAsaasAsync(EventoDoAsaas evento, CancellationToken ct)
        => RegistrarEventoAsync(evento.Id ?? string.Empty, evento.Event ?? string.Empty, async agora =>
        {
            if (evento.Payment is not { } cobranca)
                return null;
            var compra = await CompraDaCobrancaAsync(cobranca, ct);
            if (compra is null)
            {
                // Uma cobrança que não é desta API (a mesma conta Asaas usada por outro sistema): registrada e ignorada.
                log.LogInformation("Webhook do Asaas {Evento} da cobrança {Cobranca} sem compra correspondente: ignorado.", evento.Event, cobranca.Id);
                return null;
            }

            // Tranca a compra e a relê: o CONFIRMED e o RECEIVED ao mesmo tempo são eventos diferentes da MESMA compra, e só um a paga.
            await db.ComprasDePagamento.Where(c => c.Id == compra.Id).ExecuteUpdateAsync(s => s.SetProperty(c => c.Situacao, c => c.Situacao), ct);
            await db.Entry(compra).ReloadAsync(ct);
            if (RegrasDosPagamentos.SituacaoDepoisDe(evento.Event ?? string.Empty, compra.Situacao) is not { } nova)
                return null;
            log.LogInformation("Compra {Compra}: {Antes} → {Depois} pelo {Evento}.", compra.Codigo, compra.Situacao, nova, evento.Event);
            compra.Situacao = nova;
            compra.AtualizadaEmUtc = agora;
            if (nova != SituacoesDaCompraV1.Paga)
                return null;

            compra.PagaEmUtc = agora;
            // O caminho de sempre: a conta (nova, de teste ou individual) no plano comprado até o fim do período, e o e-mail.
            var aprovada = await AprovarAsync(new DadosDoAvisoV1(compra.Email, compra.Nome, compra.ClienteExterno, compra.Plano, compra.Periodicidade), agora, ct);
            compra.Ativacao = aprovada?.Ativada == true ? AtivacoesDaCompraV1.Ativada : AtivacoesDaCompraV1.SemAtivacao;
            return aprovada;
        }, ct);

    /// <summary>O CPF/CNPJ (exigido com o Asaas, conferido se vier) e o telefone opcional; nula quando estão em ordem.</summary>
    private static ResultadoDoGateway<CheckoutCriadoV1>? ValidarDadosDeCobranca(CheckoutV1 pedido, bool exigir)
    {
        if ((exigir || !string.IsNullOrWhiteSpace(pedido.Documento)) && RegrasDosPagamentos.Documento(pedido.Documento) is null)
            return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.Invalido, "Informe um CPF ou CNPJ válido.", CodigosDePagamentoV1.DocumentoInvalido);
        if (!RegrasDosPagamentos.Telefone(pedido.Telefone).Valido)
            return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.Invalido, "Informe o celular com DDD (10 ou 11 dígitos), ou deixe-o em branco.");
        if (exigir && string.IsNullOrWhiteSpace(pedido.Nome))
            return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.Invalido, "Informe o nome de quem paga.");
        return null;
    }

    private async Task<ResultadoDoGateway<CheckoutCriadoV1>> CheckoutNoAsaasAsync(CheckoutV1 pedido, string plano, string periodicidade, decimal valor, CancellationToken ct)
    {
        var cfg = opcoesDoAsaas.Value;
        var forma = RegrasDosPagamentos.Forma(pedido.Forma);
        if (forma is null || !RegrasDosPagamentos.FormasHabilitadas(cfg).Contains(forma))
            return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.Invalido,
                $"Escolha a forma de pagamento: {string.Join(", ", RegrasDosPagamentos.FormasHabilitadas(cfg))}.", CodigosDePagamentoV1.FormaDesabilitada);

        var documento = RegrasDosPagamentos.Documento(pedido.Documento)!;
        var email = RegrasDaConta.Email(pedido.Email);
        var nome = Cortar(pedido.Nome, ValidadorDeUsuario.TamanhoMaximoDoNome);
        var telefone = RegrasDosPagamentos.Telefone(pedido.Telefone).Digitos;
        var agora = relogio.GetUtcNow();
        var compra = new CompraDePagamento
        {
            Codigo = RegrasDosPagamentos.NovoCodigo(), Gateway = RegrasDosPagamentos.Asaas, Email = email, Nome = nome, Documento = documento,
            Telefone = telefone, Plano = plano, Periodicidade = periodicidade, Valor = valor, Forma = forma, Situacao = SituacoesDaCompraV1.Pendente,
            CriadaEmUtc = agora.UtcDateTime, AtualizadaEmUtc = agora.UtcDateTime,
        };

        CobrancaNoAsaas cobranca;
        try
        {
            var cliente = await ClienteAsync(nome, documento, email, telefone, ct);
            compra.ClienteExterno = cliente.Id;
            cobranca = await asaas.CriarCobrancaAsync(new NovaCobrancaNoAsaas(
                cliente.Id, RegrasDosPagamentos.TipoDeCobranca(forma), valor, RegrasDosPagamentos.Vencimento(agora, cfg.DiasDeVencimento),
                $"dev.kit — plano {RegrasDosPlanos.Titulo(plano)} ({periodicidade})", compra.Codigo), ct);
        }
        catch (ErroDoAsaas ex)
        {
            log.LogWarning("Checkout no Asaas recusado ({Status}): {Mensagem}", ex.Status, ex.Message);
            return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.Indisponivel,
                $"Não foi possível criar a cobrança agora. {ex.Message}", CodigosDePagamentoV1.GatewayIndisponivel);
        }

        compra.CobrancaExterna = cobranca.Id;
        compra.UrlDaFatura = cobranca.UrlDaFatura ?? string.Empty;
        compra.UrlDoBoleto = cobranca.UrlDoBoleto ?? string.Empty;
        compra.Vencimento = cobranca.Vencimento?.ToDateTime(TimeOnly.MinValue);

        // O QR Code e a linha digitável vêm em chamadas próprias; sem elas, a fatura hospedada (invoiceUrl) mostra os dois.
        PixDaCompraV1? pix = null;
        BoletoDaCompraV1? boleto = null;
        try
        {
            if (forma == FormasDePagamentoV1.Pix)
            {
                var qr = await asaas.PixAsync(cobranca.Id, ct);
                compra.PixCopiaECola = qr.CopiaECola;
                pix = new PixDaCompraV1(qr.ImagemBase64, qr.CopiaECola, qr.ExpiraEm);
            }
            else if (forma == FormasDePagamentoV1.Boleto)
            {
                compra.LinhaDigitavel = await asaas.LinhaDigitavelAsync(cobranca.Id, ct);
                boleto = new BoletoDaCompraV1(compra.LinhaDigitavel, Vazio(compra.UrlDoBoleto), cobranca.Vencimento);
            }
        }
        catch (ErroDoAsaas ex)
        {
            log.LogWarning("Cobrança {Cobranca} criada, mas o Asaas não devolveu o {Forma} ({Status}): {Mensagem}. A fatura hospedada fica de recurso.",
                cobranca.Id, forma, ex.Status, ex.Message);
        }

        db.ComprasDePagamento.Add(compra);
        await db.SaveChangesAsync(ct);
        log.LogInformation("Compra {Compra} criada no Asaas: cobrança {Cobranca}, {Forma}, plano {Plano} {Periodicidade}.",
            compra.Codigo, cobranca.Id, forma, plano, periodicidade);
        return ResultadoDoGateway<CheckoutCriadoV1>.Ok(new CheckoutCriadoV1(
            compra.UrlDaFatura, Simulado: false, plano, periodicidade, valor, compra.Codigo, forma, pix, boleto));
    }

    /// <summary>
    /// O cliente do Asaas: o que já tem o CPF/CNPJ; senão o do e-mail, só quando o documento dele é o mesmo (não cobra outra
    /// pessoa com o e-mail repetido); senão um novo — o Asaas aceita clientes duplicados, e a busca evita criá-los.
    /// </summary>
    private async Task<ClienteNoAsaas> ClienteAsync(string nome, string documento, string email, string telefone, CancellationToken ct)
    {
        if (await asaas.ClientePorDocumentoAsync(documento, ct) is { } porDocumento)
            return porDocumento;
        if (await asaas.ClientePorEmailAsync(email, ct) is { } porEmail && RegrasDosPagamentos.Documento(porEmail.CpfCnpj) == documento)
            return porEmail;
        return await asaas.CriarClienteAsync(new NovoClienteNoAsaas(nome, documento, email, telefone.Length > 0 ? telefone : null, email), ct);
    }

    /// <summary>A compra da cobrança do webhook: pelo <c>externalReference</c> (o código) ou, sem ele, pelo id da cobrança.</summary>
    private async Task<CompraDePagamento?> CompraDaCobrancaAsync(CobrancaNoEventoDoAsaas cobranca, CancellationToken ct)
    {
        var referencia = (cobranca.ExternalReference ?? string.Empty).Trim();
        if (referencia.Length > 0 && await db.ComprasDePagamento.FirstOrDefaultAsync(c => c.Codigo == referencia, ct) is { } pelaReferencia)
            return pelaReferencia;
        var id = (cobranca.Id ?? string.Empty).Trim();
        return id.Length == 0 ? null : await db.ComprasDePagamento.FirstOrDefaultAsync(c => c.CobrancaExterna == id, ct);
    }

    private static string? Vazio(string texto) => string.IsNullOrEmpty(texto) ? null : texto;
}

/// <summary>
/// O cliente HTTP tipado do Asaas (API v3 — docs.asaas.com/reference): a URL base das opções (sandbox ou produção), o header
/// <c>access_token</c> e o <c>User-Agent</c> em cada chamada, o tempo máximo e os erros do Asaas traduzidos em
/// <see cref="ErroDoAsaas"/> com a mensagem dele — e nunca a chave. Os loggers do HttpClient são removidos na composição: a URL
/// da busca de cliente leva o CPF/CNPJ e o e-mail.
/// </summary>
public sealed class ClienteDoAsaas(HttpClient http, IOptions<OpcoesDoAsaas> opcoes, ILogger<ClienteDoAsaas> log) : IGatewayAsaas
{
    /// <summary>O nome do HttpClient: o teste troca o handler por este nome (nenhum teste sai para a rede).</summary>
    public const string NomeDoCliente = "asaas";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };

    /// <summary>O tempo máximo de cada chamada, das opções (entre 5 e 120 s).</summary>
    public static void Configurar(IServiceProvider servicos, HttpClient cliente)
        => cliente.Timeout = TimeSpan.FromSeconds(Math.Clamp(servicos.GetRequiredService<IOptions<OpcoesDoAsaas>>().Value.TimeoutSegundos, 5, 120));

    public async Task<ClienteNoAsaas?> ClientePorDocumentoAsync(string cpfCnpj, CancellationToken ct)
        => Primeiro(await EnviarAsync<Lista<ClienteJson>>(HttpMethod.Get, $"customers?cpfCnpj={Uri.EscapeDataString(cpfCnpj)}&limit=10", null, ct));

    public async Task<ClienteNoAsaas?> ClientePorEmailAsync(string email, CancellationToken ct)
        => Primeiro(await EnviarAsync<Lista<ClienteJson>>(HttpMethod.Get, $"customers?email={Uri.EscapeDataString(email)}&limit=10", null, ct));

    public async Task<ClienteNoAsaas> CriarClienteAsync(NovoClienteNoAsaas cliente, CancellationToken ct)
    {
        var criado = await EnviarAsync<ClienteJson>(HttpMethod.Post, "customers", new
        {
            name = cliente.Nome, cpfCnpj = cliente.CpfCnpj, email = cliente.Email, mobilePhone = cliente.Celular, externalReference = cliente.ReferenciaExterna,
        }, ct);
        return Cliente(criado) ?? throw new ErroDoAsaas(null, "O Asaas não devolveu o id do cliente criado.");
    }

    public async Task<CobrancaNoAsaas> CriarCobrancaAsync(NovaCobrancaNoAsaas cobranca, CancellationToken ct)
        => Cobranca(await EnviarAsync<CobrancaJson>(HttpMethod.Post, "payments", new
        {
            customer = cobranca.Cliente, billingType = cobranca.TipoDeCobranca, value = cobranca.Valor,
            dueDate = cobranca.Vencimento.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture),
            description = cobranca.Descricao, externalReference = cobranca.ReferenciaExterna,
        }, ct));

    public async Task<PixNoAsaas> PixAsync(string cobranca, CancellationToken ct)
    {
        var pix = await EnviarAsync<PixJson>(HttpMethod.Get, $"payments/{Uri.EscapeDataString(cobranca)}/pixQrCode", null, ct);
        if (string.IsNullOrEmpty(pix.EncodedImage) || string.IsNullOrEmpty(pix.Payload))
            throw new ErroDoAsaas(null, "O Asaas não devolveu o QR Code Pix (confira se a conta tem uma chave Pix ativa).");
        return new PixNoAsaas(pix.EncodedImage, pix.Payload, RegrasDosPagamentos.DataDoAsaas(pix.ExpirationDate));
    }

    public async Task<string> LinhaDigitavelAsync(string cobranca, CancellationToken ct)
    {
        var linha = await EnviarAsync<LinhaJson>(HttpMethod.Get, $"payments/{Uri.EscapeDataString(cobranca)}/identificationField", null, ct);
        return string.IsNullOrEmpty(linha.IdentificationField)
            ? throw new ErroDoAsaas(null, "O Asaas não devolveu a linha digitável do boleto.")
            : linha.IdentificationField;
    }

    public async Task<IReadOnlyList<ChavePixNoAsaas>> ChavesPixAsync(CancellationToken ct)
        => (await EnviarAsync<Lista<ChaveJson>>(HttpMethod.Get, "pix/addressKeys?limit=100", null, ct)).Data?.Select(Chave).OfType<ChavePixNoAsaas>().ToArray() ?? [];

    public async Task<ChavePixNoAsaas> CriarChavePixAleatoriaAsync(CancellationToken ct)
        => Chave(await EnviarAsync<ChaveJson>(HttpMethod.Post, "pix/addressKeys", new { type = "EVP" }, ct))
           ?? throw new ErroDoAsaas(null, "O Asaas não devolveu a chave Pix criada.");

    public async Task<CobrancaNoAsaas> ConfirmarNoSandboxAsync(string cobranca, CancellationToken ct)
        => Cobranca(await EnviarAsync<CobrancaJson>(HttpMethod.Post, $"sandbox/payment/{Uri.EscapeDataString(cobranca)}/confirm", null, ct));

    private async Task<T> EnviarAsync<T>(HttpMethod metodo, string rota, object? corpo, CancellationToken ct) where T : class
    {
        var cfg = opcoes.Value;
        if (!cfg.Configurado)
            throw new ErroDoAsaas(null, "O Asaas não está configurado (Pagamentos:Asaas:ApiKey).");
        if (!Uri.TryCreate(cfg.BaseUrl.TrimEnd('/') + "/" + rota, UriKind.Absolute, out var url) || url.Scheme != Uri.UriSchemeHttps && !url.IsLoopback)
            throw new ErroDoAsaas(null, "Pagamentos:Asaas:BaseUrl não é uma URL https válida.");

        using var pedido = new HttpRequestMessage(metodo, url);
        pedido.Headers.TryAddWithoutValidation("access_token", cfg.ApiKey.Trim());
        pedido.Headers.TryAddWithoutValidation("User-Agent", string.IsNullOrWhiteSpace(cfg.UserAgent) ? "dev.kit.page" : cfg.UserAgent);
        pedido.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (corpo is not null)
            pedido.Content = JsonContent.Create(corpo, options: Json);

        HttpResponseMessage resposta;
        try
        {
            resposta = await http.SendAsync(pedido, ct);
        }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new ErroDoAsaas(null, "O Asaas não respondeu a tempo. Tente de novo em instantes.");
        }
        catch (HttpRequestException ex)
        {
            log.LogWarning("Falha de rede ao chamar o Asaas ({Metodo} {Caminho}): {Erro}", metodo, url.AbsolutePath, ex.Message);
            throw new ErroDoAsaas(null, "Não foi possível falar com o Asaas agora. Tente de novo em instantes.");
        }

        using (resposta)
        {
            var texto = await resposta.Content.ReadAsStringAsync(ct);
            if (!resposta.IsSuccessStatusCode)
            {
                var mensagem = Sem(cfg.ApiKey, Mensagem(resposta.StatusCode, texto));
                log.LogWarning("O Asaas recusou {Metodo} {Caminho}: {Status} {Mensagem}", metodo, url.AbsolutePath, (int)resposta.StatusCode, mensagem);
                throw new ErroDoAsaas((int)resposta.StatusCode, mensagem);
            }

            try
            {
                return JsonSerializer.Deserialize<T>(texto, Json) ?? throw new ErroDoAsaas((int)resposta.StatusCode, "O Asaas devolveu uma resposta vazia.");
            }
            catch (JsonException)
            {
                throw new ErroDoAsaas((int)resposta.StatusCode, "O Asaas devolveu uma resposta que não é JSON.");
            }
        }
    }

    /// <summary>A mensagem da recusa: a do 401 diz o que conferir; as outras, as <c>errors[].description</c> do Asaas.</summary>
    private static string Mensagem(HttpStatusCode status, string corpo)
    {
        if (status == HttpStatusCode.Unauthorized)
            return "O Asaas recusou a chave de API (401) — confira Pagamentos:Asaas:ApiKey e se ela é do mesmo ambiente da BaseUrl (sandbox ou produção).";
        string? descricao = null;
        try
        {
            descricao = string.Join(" ", JsonSerializer.Deserialize<ErrosJson>(corpo, Json)?.Errors?.Select(e => e.Description).Where(d => !string.IsNullOrWhiteSpace(d)) ?? []);
        }
        catch (JsonException)
        {
        }

        var texto = $"O Asaas recusou o pedido ({(int)status})" + (string.IsNullOrWhiteSpace(descricao) ? "." : $": {descricao}");
        return texto.Length <= 500 ? texto : texto[..500];
    }

    /// <summary>A defesa final: a chave nunca sai numa mensagem, mesmo que o corpo do Asaas a ecoe.</summary>
    private static string Sem(string chave, string texto)
        => string.IsNullOrWhiteSpace(chave) ? texto : texto.Replace(chave.Trim(), "***", StringComparison.Ordinal);

    private static ClienteNoAsaas? Primeiro(Lista<ClienteJson> lista)
        => lista.Data?.Where(c => c.Deleted != true).Select(Cliente).FirstOrDefault(c => c is not null);

    private static ClienteNoAsaas? Cliente(ClienteJson c)
        => string.IsNullOrWhiteSpace(c.Id) ? null : new ClienteNoAsaas(c.Id, c.Name, c.Email, c.CpfCnpj);

    private static CobrancaNoAsaas Cobranca(CobrancaJson c)
        => string.IsNullOrWhiteSpace(c.Id)
            ? throw new ErroDoAsaas(null, "O Asaas não devolveu o id da cobrança.")
            : new CobrancaNoAsaas(c.Id, c.Status ?? string.Empty, c.InvoiceUrl, c.BankSlipUrl, RegrasDosPagamentos.DiaDoAsaas(c.DueDate));

    private static ChavePixNoAsaas? Chave(ChaveJson c)
        => string.IsNullOrWhiteSpace(c.Id) ? null : new ChavePixNoAsaas(c.Id, c.Key ?? string.Empty, c.Type ?? string.Empty, c.Status ?? string.Empty, RegrasDosPagamentos.DataDoAsaas(c.DateCreated));

    private sealed record Lista<T>(List<T>? Data);

    private sealed record ClienteJson(string? Id, string? Name, string? Email, string? CpfCnpj, bool? Deleted);

    private sealed record CobrancaJson(string? Id, string? Status, string? InvoiceUrl, string? BankSlipUrl, string? DueDate);

    private sealed record PixJson(string? EncodedImage, string? Payload, string? ExpirationDate);

    private sealed record LinhaJson(string? IdentificationField, string? NossoNumero, string? BarCode);

    private sealed record ChaveJson(string? Id, string? Key, string? Type, string? Status, string? DateCreated);

    private sealed record ErrosJson(List<ErroJson>? Errors);

    private sealed record ErroJson(string? Code, string? Description);
}

/// <summary>
/// O admin do gateway (pagamento-asaas): o ambiente configurado (sem a chave), as chaves Pix da conta (listar e criar a
/// aleatória — o Pix depende de uma chave ativa), as compras e a simulação do pagamento no sandbox.
/// </summary>
public sealed class GestaoDoAsaas(DevKitPageDb db, IGatewayAsaas asaas, IOptions<OpcoesDoAsaas> opcoes, ILogger<GestaoDoAsaas> log) : IGestaoDoGateway
{
    public AmbienteDoGatewayV1 Ambiente()
    {
        var cfg = opcoes.Value;
        return new AmbienteDoGatewayV1(RegrasDosPagamentos.Asaas, RegrasDosPagamentos.Modo(cfg), cfg.BaseUrl, cfg.Configurado,
            !string.IsNullOrWhiteSpace(cfg.TokenDoWebhook), RegrasDosPagamentos.FormasHabilitadas(cfg), Math.Max(1, cfg.DiasDeVencimento), RegrasDosPagamentos.RotaDoWebhook);
    }

    public Task<ResultadoDoGateway<ChavesPixV1>> ChavesPixAsync(CancellationToken ct)
        => NoAsaasAsync(async () => new ChavesPixV1((await asaas.ChavesPixAsync(ct)).Select(Chave).ToArray()));

    public Task<ResultadoDoGateway<ChavePixV1>> CriarChavePixAsync(CancellationToken ct)
        => NoAsaasAsync(async () =>
        {
            var chave = Chave(await asaas.CriarChavePixAleatoriaAsync(ct));
            log.LogInformation("Chave Pix aleatória criada no Asaas: {Id} ({Situacao}).", chave.Id, chave.Situacao);
            return chave;
        });

    public async Task<IReadOnlyList<CompraDoAdminV1>> ComprasAsync(CancellationToken ct)
        => (await db.ComprasDePagamento.AsNoTracking().OrderByDescending(c => c.Id).Take(100).ToListAsync(ct)).Select(Resumo).ToArray();

    internal static CompraDoAdminV1 Resumo(CompraDePagamento c)
        => new(c.Codigo, c.Email, c.Nome, c.Plano, c.Periodicidade, c.Valor, c.Forma, c.Situacao, c.CobrancaExterna,
            DevKitPageDb.Utc(c.CriadaEmUtc), c.PagaEmUtc is { } paga ? DevKitPageDb.Utc(paga) : null, c.Ativacao.Length > 0 ? c.Ativacao : null);

    public async Task<ResultadoDoGateway<SimulacaoDePagamentoV1>> SimularPagamentoAsync(string codigo, CancellationToken ct)
    {
        if (!opcoes.Value.Configurado)
            return NaoConfigurado<SimulacaoDePagamentoV1>();
        if (RegrasDosPagamentos.Modo(opcoes.Value) != ModosDoGatewayV1.Sandbox)
            return ResultadoDoGateway<SimulacaoDePagamentoV1>.Falhou(FalhaNoGateway.Conflito,
                "A simulação de pagamento só existe no sandbox do Asaas: em produção, o pagamento é real.", CodigosDePagamentoV1.ApenasSandbox);

        var chave = (codigo ?? string.Empty).Trim().ToLowerInvariant();
        var compra = await db.ComprasDePagamento.AsNoTracking().FirstOrDefaultAsync(c => c.Codigo == chave, ct);
        if (compra is null || compra.CobrancaExterna.Length == 0)
            return ResultadoDoGateway<SimulacaoDePagamentoV1>.Falhou(FalhaNoGateway.NaoEncontrado, "Compra não encontrada.");

        return await NoAsaasAsync(async () =>
        {
            var cobranca = await asaas.ConfirmarNoSandboxAsync(compra.CobrancaExterna, ct);
            log.LogInformation("Pagamento simulado no sandbox: compra {Compra}, cobrança {Cobranca}, situação {Situacao}.", compra.Codigo, cobranca.Id, cobranca.Status);
            return new SimulacaoDePagamentoV1(compra.Codigo, cobranca.Id, cobranca.Status);
        });
    }

    private async Task<ResultadoDoGateway<T>> NoAsaasAsync<T>(Func<Task<T>> acao) where T : class
    {
        if (!opcoes.Value.Configurado)
            return NaoConfigurado<T>();
        try
        {
            return ResultadoDoGateway<T>.Ok(await acao());
        }
        catch (ErroDoAsaas ex)
        {
            return ResultadoDoGateway<T>.Falhou(FalhaNoGateway.Indisponivel, ex.Message, CodigosDePagamentoV1.GatewayIndisponivel);
        }
    }

    private static ResultadoDoGateway<T> NaoConfigurado<T>() where T : class
        => ResultadoDoGateway<T>.Falhou(FalhaNoGateway.NaoConfigurado,
            "O Asaas não está configurado: cadastre Pagamentos:Asaas:ApiKey (segredo) e a BaseUrl do ambiente.", CodigosDePagamentoV1.GatewayNaoConfigurado);

    private static ChavePixV1 Chave(ChavePixNoAsaas c) => new(c.Id, c.Chave, c.Tipo, c.Status, c.CriadaEm);
}
