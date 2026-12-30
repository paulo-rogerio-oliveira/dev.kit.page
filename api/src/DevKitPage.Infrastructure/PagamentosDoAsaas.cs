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
/// O checkout e o acompanhamento do Asaas (pagamento-asaas — docs/pagamentos-asaas.md). O cliente é criado ou reaproveitado pelo
/// CPF/CNPJ, e a cobrança Pix ou a página do cartão leva o código da compra no <c>externalReference</c>: o elo do webhook, que está
/// em <c>PagamentosDasAssinaturas.cs</c>.
/// </summary>
public sealed partial class Pagamentos
{
    public async Task<ConfiguracaoDoCheckoutV1> ConfiguracaoAsync(CancellationToken ct)
    {
        var asaasLigado = opcoesDoAsaas.Value.Configurado;
        // No simulado aparecem as mesmas formas da venda real; o checkout simulado não cobra nenhuma. (bugs-v9, item 3) As formas
        // são as do teto da configuração que o admin não tirou da venda.
        return new ConfiguracaoDoCheckoutV1(
            Simulado: !asaasLigado && string.IsNullOrWhiteSpace(opcoes.Value.UrlDoCheckout),
            Formas: (await venda.OfertaAsync(ct)).Formas,
            ExigeDocumento: asaasLigado);
    }

    public async Task<CompraV1?> CompraAsync(string codigo, CancellationToken ct)
    {
        if (await PeloCodigoAsync(codigo, ct) is not { } compra)
            return null;
        var pagaEm = compra.Situacao == SituacoesDaCompraV1.Paga ? compra.PagaEmUtc : null;
        return new CompraV1(
            compra.Codigo, compra.Situacao, compra.Forma, compra.Plano, compra.Periodicidade, compra.Valor,
            DevKitPageDb.Utc(compra.CriadaEmUtc), compra.PagaEmUtc is { } paga ? DevKitPageDb.Utc(paga) : null,
            compra.Vencimento is { } dia ? DateOnly.FromDateTime(dia) : null,
            // A fatura do Asaas mostra quem paga: a renovação, que abre sem login pelo link do e-mail, não a leva.
            compra.AssinaturaId is null ? Vazio(compra.UrlDaFatura) : null, Vazio(compra.PixCopiaECola),
            compra.LinhaDigitavel.Length > 0 ? new BoletoDaCompraV1(compra.LinhaDigitavel, Vazio(compra.UrlDoBoleto), compra.Vencimento is { } v ? DateOnly.FromDateTime(v) : null) : null,
            pagaEm is { } em && compra.Ativacao == AtivacoesDaCompraV1.Ativada ? AcessoDaCompra(compra, em) : null,
            pagaEm is null ? null : Vazio(compra.Ativacao),
            pagaEm is { } quando ? await SituacaoDoEmailAsync(compra, quando, ct) : null);
    }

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

    private async Task<ResultadoDoGateway<CheckoutCriadoV1>> CheckoutNoAsaasAsync(
        CheckoutV1 pedido, string plano, string periodicidade, decimal valor, OfertaDoSite oferta, CancellationToken ct)
    {
        var cfg = opcoesDoAsaas.Value;
        var forma = RegrasDosPagamentos.Forma(pedido.Forma);
        // A oferta já é o teto da configuração (FormasHabilitadas) menos o que o admin desligou (bugs-v9, item 3).
        if (forma is null || !oferta.VendeForma(forma))
            return FormaRecusada(oferta, forma);
        // O Asaas Checkout recusa o cliente sem endereço e sem telefone (bugs-v9, confirmado no sandbox): o cartão exige o CEP, o
        // número e o celular; o Pix, nenhum deles (o celular continua opcional nele). O formato do celular já foi conferido.
        EnderecoNoAsaas? endereco = null;
        if (forma == FormasDePagamentoV1.Cartao)
        {
            if (RegrasDosPagamentos.Cep(pedido.Cep) is not { } cep || RegrasDosPagamentos.NumeroDoEndereco(pedido.NumeroDoEndereco) is not { } numero)
                return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.Invalido, "Informe o CEP e o número do endereço de cobrança.",
                    CodigosDePagamentoV1.EnderecoInvalido);
            if (RegrasDosPagamentos.Telefone(pedido.Telefone).Digitos.Length == 0)
                return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.Invalido, "Informe o celular com DDD: o Asaas o exige no cartão.",
                    CodigosDePagamentoV1.TelefoneObrigatorio);
            endereco = new EnderecoNoAsaas(cep, numero);
        }

        // O Asaas devolve o comprador do cartão ao site: sem o endereço dele, a página do cartão não abre.
        if (forma == FormasDePagamentoV1.Cartao && !RegrasDoEmail.SiteValido(conta.Value.UrlDoSite))
        {
            log.LogError("Compra no cartão recusada: Conta:UrlDoSite não é uma URL http(s), e o Asaas Checkout exige os endereços de volta.");
            return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.NaoConfigurado,
                "O pagamento com cartão não está disponível agora. Use o Pix ou tente mais tarde.", CodigosDePagamentoV1.GatewayNaoConfigurado);
        }

        var documento = RegrasDosPagamentos.Documento(pedido.Documento)!;
        var email = RegrasDaConta.Email(pedido.Email);
        var nome = Cortar(pedido.Nome, ValidadorDeUsuario.TamanhoMaximoDoNome);
        var telefone = RegrasDosPagamentos.Telefone(pedido.Telefone).Digitos;
        var agora = relogio.GetUtcNow();
        var compra = new CompraDePagamento
        {
            Codigo = RegrasDosPagamentos.NovoCodigo(), Gateway = RegrasDosPagamentos.Asaas, Email = email, Nome = nome, Documento = documento,
            Telefone = telefone, Plano = plano, Periodicidade = periodicidade, Valor = valor, Forma = forma, Situacao = SituacoesDaCompraV1.Pendente, Recorrente = true,
            CriadaEmUtc = agora.UtcDateTime, AtualizadaEmUtc = agora.UtcDateTime,
        };

        PixDaCompraV1? pix = null;
        try
        {
            compra.ClienteExterno = (await ClienteAsync(nome, documento, email, telefone, endereco, ct)).Id;
            if (forma == FormasDePagamentoV1.Cartao)
                await AbrirCheckoutDoCartaoAsync(compra, agora, ct);
            else
                pix = await CobrancaPix.CriarAsync(asaas, compra, RegrasDosPagamentos.Vencimento(agora, cfg.DiasDeVencimento),
                    $"dev.kit — plano {RegrasDosPlanos.Titulo(plano)} ({periodicidade})", log, ct);
        }
        catch (ErroDoAsaas ex)
        {
            log.LogWarning("Checkout no Asaas recusado ({Status}): {Mensagem}", ex.Status, ex.Message);
            return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.Indisponivel,
                $"Não foi possível criar a cobrança agora. {ex.Message}", CodigosDePagamentoV1.GatewayIndisponivel);
        }

        db.ComprasDePagamento.Add(compra);
        await db.SaveChangesAsync(ct);
        log.LogInformation("Compra {Compra} criada no Asaas: {Cobranca}, {Forma}, plano {Plano} {Periodicidade}.",
            compra.Codigo, forma == FormasDePagamentoV1.Cartao ? compra.CheckoutExterno : compra.CobrancaExterna, forma, plano, periodicidade);
        return ResultadoDoGateway<CheckoutCriadoV1>.Ok(new CheckoutCriadoV1(
            compra.UrlDaFatura, Simulado: false, plano, periodicidade, valor, compra.Codigo, forma, pix));
    }

    /// <summary>A forma recusada: a que o site vende e está fora da oferta (o admin a desligou) é dita pelo nome, antes das que valem.</summary>
    private static ResultadoDoGateway<CheckoutCriadoV1> FormaRecusada(OfertaDoSite oferta, string? pedida = null)
    {
        var forma = RegrasDaVenda.NormalizarForma(pedida);
        var motivo = forma is not null && !oferta.VendeForma(forma) ? $"O {RegrasDaVenda.NomeDaForma(forma)} não está à venda no site agora. " : string.Empty;
        return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.Invalido,
            $"{motivo}Escolha a forma de pagamento: {string.Join(", ", oferta.Formas)}.", CodigosDePagamentoV1.FormaDesabilitada);
    }

    /// <summary>
    /// A página do cartão no Asaas Checkout, que contrata a assinatura: a primeira cobrança é hoje, e as outras o Asaas faz sozinho.
    /// O comprador digita o cartão lá; aqui só ficam o id da sessão e o endereço dela.
    /// </summary>
    private async Task AbrirCheckoutDoCartaoAsync(CompraDePagamento compra, DateTimeOffset agora, CancellationToken ct)
    {
        var site = conta.Value.UrlDoSite.Trim().TrimEnd('/');
        var comprar = $"{site}/comprar?plano={Uri.EscapeDataString($"{compra.Plano}-{compra.Periodicidade}")}";
        (compra.CheckoutExterno, compra.UrlDaFatura) = await PaginaDoCartao.AbrirAsync(
            asaas, opcoesDoAsaas.Value, compra, RegrasDosPagamentos.Hoje(agora), $"{site}/compra-concluida?compra={compra.Codigo}", comprar, comprar, ct);
    }

    /// <summary>
    /// O cliente do Asaas: o que já tem o CPF/CNPJ; senão o do e-mail, só quando o documento dele é o mesmo (não cobra outra
    /// pessoa com o e-mail repetido); senão um novo — o Asaas aceita clientes duplicados, e a busca evita criá-los. No cartão
    /// (<paramref name="endereco"/> não nulo), o novo já nasce com o endereço de cobrança, e o existente o recebe antes do
    /// checkout: sem ele, o Asaas Checkout recusa o cliente. A falha dessa atualização impede a compra, como a do checkout.
    /// </summary>
    private async Task<ClienteNoAsaas> ClienteAsync(string nome, string documento, string email, string telefone, EnderecoNoAsaas? endereco, CancellationToken ct)
    {
        var celular = telefone.Length > 0 ? telefone : null;
        var existente = await asaas.ClientePorDocumentoAsync(documento, ct);
        if (existente is null && await asaas.ClientePorEmailAsync(email, ct) is { } porEmail && RegrasDosPagamentos.Documento(porEmail.CpfCnpj) == documento)
            existente = porEmail;
        if (existente is not null)
        {
            await SemAvisosDoAsaasAsync(existente, email, ct);
            if (endereco is not null)
                await asaas.AtualizarEnderecoAsync(existente.Id, endereco, celular, ct);
            return existente;
        }

        return await asaas.CriarClienteAsync(new NovoClienteNoAsaas(nome, documento, email, celular, email, endereco), ct);
    }

    /// <summary>
    /// Desliga os avisos do Asaas no cliente que ESTA API criou antes de o cadastro os desligar (o <c>externalReference</c> é o
    /// e-mail dele): o de outro sistema da mesma conta Asaas não é tocado. Sem isto o comprador só recebe um e-mail a mais, e por
    /// isso a falha não impede a compra.
    /// </summary>
    private async Task SemAvisosDoAsaasAsync(ClienteNoAsaas cliente, string email, CancellationToken ct)
    {
        if (cliente.SemNotificacoes || !string.Equals(cliente.ReferenciaExterna, email, StringComparison.OrdinalIgnoreCase))
            return;
        try
        {
            await asaas.DesligarNotificacoesAsync(cliente.Id, ct);
        }
        catch (ErroDoAsaas ex)
        {
            log.LogWarning("Os avisos do Asaas do cliente {Cliente} não foram desligados ({Status}): {Mensagem}", cliente.Id, ex.Status, ex.Message);
        }
    }

    private static string? Vazio(string texto) => string.IsNullOrEmpty(texto) ? null : texto;
}

/// <summary>A página do cartão no Asaas Checkout, igual na compra e na troca da forma de pagamento: só mudam a primeira cobrança e a volta ao site.</summary>
internal static class PaginaDoCartao
{
    public static async Task<(string Id, string Url)> AbrirAsync(
        IGatewayAsaas asaas, OpcoesDoAsaas cfg, CompraDePagamento compra, DateOnly primeiraCobranca, string sucesso, string cancelada, string expirada, CancellationToken ct)
    {
        var titulo = RegrasDosPlanos.Titulo(compra.Plano);
        var checkout = await asaas.CriarCheckoutAsync(new NovoCheckoutNoAsaas(
            compra.ClienteExterno, $"dev.kit {titulo} {compra.Periodicidade}",
            $"Plano {titulo} do dev.kit, renovado {(compra.Periodicidade == PlanosV1.Anual ? "todo ano" : "todo mês")} no cartão.",
            compra.Valor, RegrasDosPagamentos.Ciclo(compra.Periodicidade), primeiraCobranca, compra.Codigo, RegrasDosPagamentos.MinutosDoCheckout(cfg),
            sucesso, cancelada, expirada), ct);
        return (checkout.Id, string.IsNullOrWhiteSpace(checkout.Link) ? RegrasDosPagamentos.UrlDoCheckout(cfg, checkout.Id) : checkout.Link);
    }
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
            // O endereço de cobrança só no cartão: no Pix os dois ficam nulos e não vão no corpo.
            postalCode = cliente.Endereco?.Cep, addressNumber = cliente.Endereco?.Numero,
            // Quem avisa da compra e da renovação é o site: sem isto, o Asaas manda os avisos dele ao mesmo e-mail.
            notificationDisabled = true,
        }, ct);
        return Cliente(criado) ?? throw new ErroDoAsaas(null, "O Asaas não devolveu o id do cliente criado.");
    }

    public Task DesligarNotificacoesAsync(string cliente, CancellationToken ct)
        => EnviarAsync<ClienteJson>(HttpMethod.Put, $"customers/{Uri.EscapeDataString(cliente)}", new { notificationDisabled = true }, ct);

    public Task AtualizarEnderecoAsync(string cliente, EnderecoNoAsaas endereco, string? celular, CancellationToken ct)
        => EnviarAsync<ClienteJson>(HttpMethod.Put, $"customers/{Uri.EscapeDataString(cliente)}",
            new { postalCode = endereco.Cep, addressNumber = endereco.Numero, mobilePhone = celular }, ct);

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

    public async Task<CobrancaNoAsaas?> CobrancaPorReferenciaAsync(string referencia, CancellationToken ct)
        => (await EnviarAsync<Lista<CobrancaJson>>(HttpMethod.Get, $"payments?externalReference={Uri.EscapeDataString(referencia)}&limit=10", null, ct))
            .Data?.Find(c => c.Deleted != true && !string.IsNullOrWhiteSpace(c.Id)) is { } achada ? Cobranca(achada) : null;

    public Task<bool> RemoverCobrancaAsync(string cobranca, CancellationToken ct) => RemoverAsync($"payments/{Uri.EscapeDataString(cobranca)}", ct);

    public async Task<CheckoutNoAsaas> CriarCheckoutAsync(NovoCheckoutNoAsaas checkout, CancellationToken ct)
    {
        var criado = await EnviarAsync<CheckoutJson>(HttpMethod.Post, "checkouts", new
        {
            billingTypes = new[] { "CREDIT_CARD" }, chargeTypes = new[] { "RECURRENT" }, minutesToExpire = checkout.Minutos,
            externalReference = checkout.ReferenciaExterna, customer = checkout.Cliente,
            callback = new { successUrl = checkout.UrlDeSucesso, cancelUrl = checkout.UrlDeCancelamento, expiredUrl = checkout.UrlDeExpiracao },
            items = new[] { new { name = checkout.Item, description = checkout.Descricao, quantity = 1, value = checkout.Valor } },
            subscription = new
            {
                cycle = checkout.Ciclo, nextDueDate = checkout.PrimeiraCobranca.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture),
            },
        }, ct);
        return string.IsNullOrWhiteSpace(criado.Id) ? throw new ErroDoAsaas(null, "O Asaas não devolveu o id do checkout.") : new CheckoutNoAsaas(criado.Id, criado.Link);
    }

    public async Task<bool> CancelarCheckoutAsync(string checkout, CancellationToken ct)
    {
        try
        {
            await EnviarAsync<CheckoutJson>(HttpMethod.Post, $"checkouts/{Uri.EscapeDataString(checkout)}/cancel", new { }, ct);
            return true;
        }
        catch (ErroDoAsaas ex) when (ex.Status == (int)HttpStatusCode.NotFound)
        {
            return false;
        }
    }

    public async Task<IReadOnlyList<CobrancaNoAsaas>> CobrancasDaAssinaturaAsync(string assinatura, CancellationToken ct)
        => (await EnviarAsync<Lista<CobrancaJson>>(HttpMethod.Get, $"payments?subscription={Uri.EscapeDataString(assinatura)}&limit=100", null, ct))
            .Data?.Where(c => c.Deleted != true && !string.IsNullOrWhiteSpace(c.Id)).Select(Cobranca).ToArray() ?? [];

    public Task AlterarProximaCobrancaAsync(string assinatura, DateOnly dia, CancellationToken ct)
        => EnviarAsync<AssinaturaJson>(HttpMethod.Put, $"subscriptions/{Uri.EscapeDataString(assinatura)}",
            new { nextDueDate = dia.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture) }, ct);

    public async Task<AssinaturaNoAsaas?> AssinaturaAsync(string assinatura, CancellationToken ct)
    {
        try
        {
            var lida = await EnviarAsync<AssinaturaJson>(HttpMethod.Get, $"subscriptions/{Uri.EscapeDataString(assinatura)}", null, ct);
            return string.IsNullOrWhiteSpace(lida.Id) ? null : new AssinaturaNoAsaas(lida.Id, lida.Customer, lida.Status, lida.Deleted == true,
                lida.ExternalReference, lida.CheckoutSession, RegrasDosPagamentos.DiaDoAsaas(lida.NextDueDate));
        }
        catch (ErroDoAsaas ex) when (ex.Status == (int)HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    public Task<bool> RemoverAssinaturaAsync(string assinatura, CancellationToken ct) => RemoverAsync($"subscriptions/{Uri.EscapeDataString(assinatura)}", ct);

    /// <summary>O que o Asaas não encontra já não cobra ninguém: repetir a remoção é inofensivo.</summary>
    private async Task<bool> RemoverAsync(string rota, CancellationToken ct)
    {
        try
        {
            return (await EnviarAsync<RemocaoJson>(HttpMethod.Delete, rota, null, ct)).Deleted == true
                ? true
                : throw new ErroDoAsaas(null, "O Asaas não confirmou a remoção.");
        }
        catch (ErroDoAsaas ex) when (ex.Status == (int)HttpStatusCode.NotFound)
        {
            return false;
        }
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
        => string.IsNullOrWhiteSpace(c.Id) ? null : new ClienteNoAsaas(c.Id, c.Name, c.Email, c.CpfCnpj, c.ExternalReference, c.NotificationDisabled == true);

    private static CobrancaNoAsaas Cobranca(CobrancaJson c)
        => string.IsNullOrWhiteSpace(c.Id)
            ? throw new ErroDoAsaas(null, "O Asaas não devolveu o id da cobrança.")
            : new CobrancaNoAsaas(c.Id, c.Status ?? string.Empty, c.InvoiceUrl, c.BankSlipUrl, RegrasDosPagamentos.DiaDoAsaas(c.DueDate));

    private static ChavePixNoAsaas? Chave(ChaveJson c)
        => string.IsNullOrWhiteSpace(c.Id) ? null : new ChavePixNoAsaas(c.Id, c.Key ?? string.Empty, c.Type ?? string.Empty, c.Status ?? string.Empty, RegrasDosPagamentos.DataDoAsaas(c.DateCreated));

    private sealed record Lista<T>(List<T>? Data);

    private sealed record ClienteJson(string? Id, string? Name, string? Email, string? CpfCnpj, bool? Deleted, string? ExternalReference, bool? NotificationDisabled);

    private sealed record CobrancaJson(string? Id, string? Status, string? InvoiceUrl, string? BankSlipUrl, string? DueDate, bool? Deleted);

    private sealed record CheckoutJson(string? Id, string? Link);

    private sealed record AssinaturaJson(
        string? Id, string? Customer, string? Status, bool? Deleted, string? ExternalReference, string? CheckoutSession, string? NextDueDate);

    private sealed record RemocaoJson(bool? Deleted);

    private sealed record PixJson(string? EncodedImage, string? Payload, string? ExpirationDate);


    private sealed record ChaveJson(string? Id, string? Key, string? Type, string? Status, string? DateCreated);

    private sealed record ErrosJson(List<ErroJson>? Errors);

    private sealed record ErroJson(string? Code, string? Description);
}

/// <summary>
/// O admin do gateway (pagamento-asaas): o ambiente configurado (sem a chave), as chaves Pix da conta (listar e criar a
/// aleatória — o Pix depende de uma chave ativa), as compras e a simulação do pagamento no sandbox.
/// </summary>
public sealed class GestaoDoAsaas(
    DevKitPageDb db, IGatewayAsaas asaas, IOptions<OpcoesDoAsaas> opcoes, IOptions<OpcoesDeLicenca> licencas, TimeProvider relogio, ILogger<GestaoDoAsaas> log) : IGestaoDoGateway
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

    public async Task<IReadOnlyList<AssinaturaDoAdminV1>> AssinaturasComPendenciaAsync(CancellationToken ct)
    {
        var agora = relogio.GetUtcNow().UtcDateTime;
        var assinaturas = await db.Assinaturas.AsNoTracking().Include(a => a.Usuario).Include(a => a.Formas)
            .Where(a => a.Situacao != SituacoesDaAssinaturaV1.Ativa || a.PeriodoAteUtc <= agora)
            .OrderBy(a => a.Situacao == SituacoesDaAssinaturaV1.Cancelada ? 1 : 0).ThenByDescending(a => a.AtualizadaEmUtc).ThenByDescending(a => a.Id)
            .Take(100).ToListAsync(ct);
        return assinaturas.Select(a => new AssinaturaDoAdminV1(
            a.UsuarioId, RegrasDoEmail.Destinatario(a.Usuario!), a.Usuario!.Nome,
            RegrasDaAssinatura.SituacaoAgora(a, agora, licencas.Value.ToleranciaDoPagamentoDias), a.Plano, a.Periodicidade, a.Valor, a.FormaAtiva?.Forma,
            a.PeriodoAteUtc is { } ate ? DevKitPageDb.Utc(ate) : null, a.CanceladaEmUtc is { } em ? DevKitPageDb.Utc(em) : null,
            a.CanceladaPor.Length > 0 ? a.CanceladaPor : null)).ToArray();
    }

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
        if (compra is null)
            return ResultadoDoGateway<SimulacaoDePagamentoV1>.Falhou(FalhaNoGateway.NaoEncontrado, "Compra não encontrada.");
        if (compra.CobrancaExterna.Length == 0)
            return ResultadoDoGateway<SimulacaoDePagamentoV1>.Falhou(FalhaNoGateway.Conflito,
                "Esta compra ainda não tem cobrança no Asaas: a do cartão nasce quando o comprador paga na página do Asaas, com um cartão de teste.");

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
