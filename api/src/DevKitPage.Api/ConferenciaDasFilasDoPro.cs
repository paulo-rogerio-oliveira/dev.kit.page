using DevKitPage.Core;

namespace DevKitPage.Api;

/// <summary>
/// A conferência das filas do Pro comprado (assinaturas-e-leads, item 10): pede a que falhou na hora da compra, a que a API
/// anterior deixou de pedir ao cair e a de quem comprou antes desta versão.
/// </summary>
public sealed class ConferenciaDasFilasDoPro(IServiceScopeFactory escopos, ILogger<ConferenciaDasFilasDoPro> log) : BackgroundService
{
    /// <summary>A espera antes da primeira volta: a subida não divide o banco com ela.</summary>
    public static readonly TimeSpan EsperaInicial = TimeSpan.FromMinutes(1);

    public static readonly TimeSpan Intervalo = TimeSpan.FromMinutes(5);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.Delay(EsperaInicial, stoppingToken);
            using var timer = new PeriodicTimer(Intervalo);
            do
            {
                await ConferirAsync(stoppingToken);
            }
            while (await timer.WaitForNextTickAsync(stoppingToken));
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // A API está parando.
        }
    }

    /// <summary>Uma volta, num escopo próprio; a falha fica no log e a próxima volta tenta de novo.</summary>
    public async Task ConferirAsync(CancellationToken ct)
    {
        try
        {
            await using var escopo = escopos.CreateAsyncScope();
            var pedidas = await escopo.ServiceProvider.GetRequiredService<IFilasDoPro>().ConferirAsync(ct);
            if (pedidas > 0)
                log.LogInformation("Conferência das filas do Pro: {Pedidas} pedida(s).", pedidas);
        }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            log.LogError(e, "A conferência das filas do Pro falhou; tenta de novo na próxima volta.");
        }
    }
}
