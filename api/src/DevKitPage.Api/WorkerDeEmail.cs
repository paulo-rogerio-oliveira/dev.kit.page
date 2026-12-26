using DevKitPage.Core;

namespace DevKitPage.Api;

/// <summary>O reenvio dos e-mails que falharam, ou que a API anterior deixou pela metade (assinaturas-e-leads, item 1).</summary>
public sealed class WorkerDeEmail(IServiceScopeFactory escopos, ILogger<WorkerDeEmail> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(30));
        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                try
                {
                    await using var escopo = escopos.CreateAsyncScope();
                    await escopo.ServiceProvider.GetRequiredService<IEnviosDeEmail>().ReenviarPendentesAsync(stoppingToken);
                }
                catch (Exception e) when (e is not OperationCanceledException)
                {
                    log.LogWarning("A volta do reenvio de e-mails falhou ({Tipo}); será retomada na próxima.", e.GetType().Name);
                }
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // A API está parando.
        }
    }
}
