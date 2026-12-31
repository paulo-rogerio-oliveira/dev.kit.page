using System.Globalization;
using System.Threading.RateLimiting;
using DevKitPage.Core;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace DevKitPage.Api;

/// <summary>
/// A proteção da rota PÚBLICA do formulário: o limite de pedidos por IP do cliente. Atrás do proxy
/// do Azure Container Apps todo visitante chega com o IP do proxy — dividiriam uma cota só —, então o
/// <c>X-Forwarded-For</c> é aplicado ANTES do limitador, aceito só dos proxies de
/// <see cref="OpcoesDoProxy.RedesConfiaveis"/> (de qualquer outro, o cabeçalho é ignorado: um
/// visitante não escolhe o próprio IP para fugir da cota).
/// </summary>
public static class LimiteDeTaxa
{
    /// <summary>A política do formulário de demonstração.</summary>
    public const string PoliticaDoFormulario = "Formulario";

    /// <summary>
    /// A política das rotas que COLETAM ou cadastram (US #381): a exportação dos colaboradores e do
    /// grupo de erro, e a criação de empresa e de gestor. Por USUÁRIO do token (todos chegam
    /// autenticados), com <see cref="OpcoesDoPainel.ExportacoesPorMinuto"/>.
    /// </summary>
    public const string PoliticaDaExportacao = "Exportacao";

    /// <summary>
    /// A política dos downloads (US #425): o zip do dev.kit (com login desde o new-direction, item 8) e o do catálogo
    /// básico (anônimo), por IP do cliente, com <see cref="OpcoesDeAtualizacao.DownloadsPorHora"/> numa janela de uma hora.
    /// </summary>
    public const string PoliticaDoDownload = "Download";

    /// <summary>
    /// A política das escritas anônimas da conta (US #425): a adesão por código, o pedido do link de senha, a
    /// definição da senha e o checkout — por IP do cliente, com <see cref="OpcoesDaConta.LimitePorMinuto"/>.
    /// </summary>
    public const string PoliticaDaConta = "Conta";

    /// <summary>
    /// A política do envio de relatos (US #602): por USUÁRIO do token, com <see cref="OpcoesDosRelatos.EnviosPorHora"/>
    /// numa janela de uma hora. O 429 não perde o relato: o dev.kit o mantém na fila e tenta de novo depois.
    /// </summary>
    public const string PoliticaDosRelatos = "Relatos";

    /// <summary>
    /// A política do envio de versões de design (US #669): por USUÁRIO do token, com <see cref="OpcoesDoDesign.EnviosPorMinuto"/>.
    /// A migração do dev.kit sobe centenas de versões: o 429 só a espaça, a fila tenta de novo.
    /// </summary>
    public const string PoliticaDoDesign = "Design";

    /// <summary>
    /// A política dos envios do controle remoto (heartbeat e retrato): por USUÁRIO do token, com
    /// <see cref="OpcoesDoRemoto.EnviosPorMinuto"/>. O 429 só atrasa o próximo heartbeat: a máquina não some do site antes
    /// de <c>RemotoV1.SegundosAteDesconectar</c>.
    /// </summary>
    public const string PoliticaDoRemoto = "Remoto";

    /// <summary>
    /// A política dos pedidos de provisão (criar, repetir, remover): por USUÁRIO do token, com
    /// <see cref="OpcoesDaProvisao.PedidosPorHora"/> numa janela de uma hora. Cada pedido mexe em recurso pago no Azure.
    /// </summary>
    public const string PoliticaDaProvisao = "Provisao";

    /// <summary>
    /// A política das escritas da conversa remota (o comando do site, a SAS, o recebimento e a resposta do dev.kit): por
    /// USUÁRIO do token, com <see cref="OpcoesDoRemoto.EnviosDaConversaPorMinuto"/>, separada da do heartbeat — o site
    /// insistindo não derruba o heartbeat da máquina. O custo (cada comando pode abrir um turno) é o outro limite, por hora e
    /// no SQL (<see cref="OpcoesDoRemoto.ComandosPorHora"/>).
    /// </summary>
    public const string PoliticaDaConversa = "Conversa";

    /// <summary>
    /// A política das falas do chat do dev.kit (<c>POST /api/remoto/conversa/falas</c>): por USUÁRIO do token, com
    /// <see cref="OpcoesDoRemoto.FalasPorMinuto"/>, separada da <see cref="PoliticaDaConversa"/> — o espelho do chat do desktop
    /// não tira a vez do comando do site. O 429 não perde a fala: o dev.kit a reenvia com o mesmo id.
    /// </summary>
    public const string PoliticaDasFalas = "Falas";

    public static IServiceCollection AdicionarLimiteDeTaxa(this IServiceCollection servicos, IConfiguration configuracao)
    {
        servicos.Configure<OpcoesDoProxy>(configuracao.GetSection(OpcoesDoProxy.Secao));
        servicos.Configure<OpcoesDoPainel>(configuracao.GetSection(OpcoesDoPainel.Secao));
        servicos.AddOptions<ForwardedHeadersOptions>().Configure<IOptions<OpcoesDoProxy>>((encaminhados, proxy) =>
        {
            encaminhados.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            foreach (var rede in proxy.Value.RedesConfiaveis.Where(r => !string.IsNullOrWhiteSpace(r)))
                encaminhados.KnownIPNetworks.Add(System.Net.IPNetwork.Parse(rede.Trim()));
        });

        servicos.AddRateLimiter(limites =>
        {
            limites.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            limites.AddPolicy(PoliticaDoFormulario, http =>
            {
                var porMinuto = Math.Max(1, http.RequestServices.GetRequiredService<IOptions<OpcoesDeDemonstracao>>().Value.LimitePorMinuto);
                return RateLimitPartition.GetFixedWindowLimiter(IpDoCliente(http), _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = porMinuto,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0,
                });
            });
            limites.AddPolicy(PoliticaDaExportacao, http =>
            {
                var porMinuto = Math.Max(1, http.RequestServices.GetRequiredService<IOptions<OpcoesDoPainel>>().Value.ExportacoesPorMinuto);
                var usuario = Seguranca.UsuarioId(http.User)?.ToString(CultureInfo.InvariantCulture) ?? IpDoCliente(http);
                return RateLimitPartition.GetFixedWindowLimiter("usuario:" + usuario, _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = porMinuto,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0,
                });
            });
            limites.AddPolicy(PoliticaDoDownload, http =>
            {
                var porHora = Math.Max(1, http.RequestServices.GetRequiredService<IOptions<OpcoesDeAtualizacao>>().Value.DownloadsPorHora);
                return RateLimitPartition.GetFixedWindowLimiter("download:" + IpDoCliente(http), _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = porHora,
                    Window = TimeSpan.FromHours(1),
                    QueueLimit = 0,
                });
            });
            limites.AddPolicy(PoliticaDaConta, http =>
            {
                var porMinuto = Math.Max(1, http.RequestServices.GetRequiredService<IOptions<OpcoesDaConta>>().Value.LimitePorMinuto);
                return RateLimitPartition.GetFixedWindowLimiter("conta:" + IpDoCliente(http), _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = porMinuto,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0,
                });
            });
            limites.AddPolicy(PoliticaDosRelatos, http =>
            {
                var porHora = Math.Max(1, http.RequestServices.GetRequiredService<IOptions<OpcoesDosRelatos>>().Value.EnviosPorHora);
                var usuario = Seguranca.UsuarioId(http.User)?.ToString(CultureInfo.InvariantCulture) ?? IpDoCliente(http);
                return RateLimitPartition.GetFixedWindowLimiter("relatos:" + usuario, _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = porHora,
                    Window = TimeSpan.FromHours(1),
                    QueueLimit = 0,
                });
            });
            limites.AddPolicy(PoliticaDoDesign, http =>
            {
                var porMinuto = Math.Max(1, http.RequestServices.GetRequiredService<IOptions<OpcoesDoDesign>>().Value.EnviosPorMinuto);
                var usuario = Seguranca.UsuarioId(http.User)?.ToString(CultureInfo.InvariantCulture) ?? IpDoCliente(http);
                return RateLimitPartition.GetFixedWindowLimiter("design:" + usuario, _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = porMinuto,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0,
                });
            });
            limites.AddPolicy(PoliticaDoRemoto, http =>
            {
                var porMinuto = Math.Max(1, http.RequestServices.GetRequiredService<IOptions<OpcoesDoRemoto>>().Value.EnviosPorMinuto);
                var usuario = Seguranca.UsuarioId(http.User)?.ToString(CultureInfo.InvariantCulture) ?? IpDoCliente(http);
                return RateLimitPartition.GetFixedWindowLimiter("remoto:" + usuario, _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = porMinuto,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0,
                });
            });
            limites.AddPolicy(PoliticaDaProvisao, http =>
            {
                var porHora = Math.Max(1, http.RequestServices.GetRequiredService<IOptions<OpcoesDaProvisao>>().Value.PedidosPorHora);
                var usuario = Seguranca.UsuarioId(http.User)?.ToString(CultureInfo.InvariantCulture) ?? IpDoCliente(http);
                return RateLimitPartition.GetFixedWindowLimiter("provisao:" + usuario, _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = porHora,
                    Window = TimeSpan.FromHours(1),
                    QueueLimit = 0,
                });
            });
            limites.AddPolicy(PoliticaDaConversa, http =>
            {
                var porMinuto = Math.Max(1, http.RequestServices.GetRequiredService<IOptions<OpcoesDoRemoto>>().Value.EnviosDaConversaPorMinuto);
                var usuario = Seguranca.UsuarioId(http.User)?.ToString(CultureInfo.InvariantCulture) ?? IpDoCliente(http);
                return RateLimitPartition.GetFixedWindowLimiter("conversa:" + usuario, _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = porMinuto,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0,
                });
            });
            limites.AddPolicy(PoliticaDasFalas, http =>
            {
                var porMinuto = Math.Max(1, http.RequestServices.GetRequiredService<IOptions<OpcoesDoRemoto>>().Value.FalasPorMinuto);
                var usuario = Seguranca.UsuarioId(http.User)?.ToString(CultureInfo.InvariantCulture) ?? IpDoCliente(http);
                return RateLimitPartition.GetFixedWindowLimiter("falas:" + usuario, _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = porMinuto,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0,
                });
            });
            limites.OnRejected = async (contexto, ct) =>
            {
                if (contexto.Lease.TryGetMetadata(MetadataName.RetryAfter, out var espera))
                    contexto.HttpContext.Response.Headers.RetryAfter = ((int)Math.Ceiling(espera.TotalSeconds)).ToString(CultureInfo.InvariantCulture);
                await Results.Problem("Muitos pedidos deste endereço. Tente de novo em um minuto.", statusCode: StatusCodes.Status429TooManyRequests)
                    .ExecuteAsync(contexto.HttpContext);
            };
        });
        return servicos;
    }

    /// <summary>O IP do cliente — o do <c>X-Forwarded-For</c> quando o proxy é confiável (o <c>UseForwardedHeaders</c> já o aplicou).</summary>
    public static string IpDoCliente(HttpContext http) => http.Connection.RemoteIpAddress?.ToString() ?? "desconhecido";
}
