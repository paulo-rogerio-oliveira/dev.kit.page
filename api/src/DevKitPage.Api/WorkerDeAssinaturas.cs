using DevKitPage.Core;
using Microsoft.Extensions.Options;

namespace DevKitPage.Api;

/// <summary>
/// A rotina da renovação (assinaturas-e-leads, item 3): os avisos do Pix, as assinaturas vencidas e as remoções pendentes no Asaas.
/// O que já foi feito está no banco: reiniciar a API não repete nem perde nada, só espera a volta seguinte.
/// </summary>
public sealed class WorkerDeAssinaturas(IServiceScopeFactory escopos, IOptions<OpcoesDaRenovacao> opcoes, ILogger<WorkerDeAssinaturas> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(Math.Clamp(opcoes.Value.IntervaloMinutos, 1, 60)));
        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                try
                {
                    await using var escopo = escopos.CreateAsyncScope();
                    await escopo.ServiceProvider.GetRequiredService<IAssinaturas>().ProcessarAsync(stoppingToken);
                }
                catch (Exception e) when (e is not OperationCanceledException)
                {
                    log.LogWarning("A volta da rotina das assinaturas falhou ({Tipo}); será retomada na próxima.", e.GetType().Name);
                }
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // A API está parando.
        }
    }
}
