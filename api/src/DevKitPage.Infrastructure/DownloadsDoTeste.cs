using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DevKitPage.Infrastructure;

/// <summary>O download do teste pelo link do e-mail (assinaturas-e-leads, item 4), sobre a tabela <c>LinksDeDownload</c>.</summary>
public sealed class DownloadsDoTeste(
    DevKitPageDb db, IEnviosDeEmail envios, IOptions<OpcoesDaConta> conta, TimeProvider relogio, ILogger<DownloadsDoTeste> log, IRegistroDeLeads leads) : IDownloadsDoTeste
{
    private DateTime Agora => relogio.GetUtcNow().UtcDateTime;

    private int Limite => conta.Value.DownloadsDoLink;

    public async Task<bool> SoPeloLinkAsync(int usuarioId, CancellationToken ct)
        => await db.Usuarios.AsNoTracking().Include(u => u.Empresa).FirstOrDefaultAsync(u => u.Id == usuarioId, ct) is not { } usuario
           || RegrasDoDownload.ContaDeTeste(usuario, usuario.Empresa);

    public async Task<(LinkDeDownload? Link, RecusaDoLink Recusa)> ConferirAsync(string? token, CancellationToken ct)
    {
        var link = await LinkAsync(token, ct);
        var recusa = RegrasDoDownload.Avaliar(link, Agora, Limite);
        return (recusa == RecusaDoLink.Nenhuma ? link : null, recusa);
    }

    public async Task<(LinkDeDownloadV1? Link, RecusaDoLink Recusa)> AbrirAsync(string? token, CancellationToken ct)
    {
        var (link, recusa) = await ConferirAsync(token, ct);
        if (link is null)
            return (null, recusa);
        var agora = Agora;
        await db.LinksDeDownload.Where(l => l.Id == link.Id && l.AbertoEmUtc == null)
            .ExecuteUpdateAsync(s => s.SetProperty(l => l.AbertoEmUtc, agora), ct);
        await leads.RegistrarDaContaAsync(link.UsuarioId, EtapasDoLeadV1.AbriuLink);
        return (new LinkDeDownloadV1(DevKitPageDb.Utc(link.ExpiraEmUtc), Limite - link.Downloads), recusa);
    }

    public async Task<RecusaDoLink> ConsumirAsync(long linkId, CancellationToken ct)
    {
        var agora = Agora;
        var limite = Limite;
        if (await db.LinksDeDownload
                .Where(l => l.Id == linkId && l.SubstituidoEmUtc == null && l.ExpiraEmUtc > agora && l.Downloads < limite && !l.Usuario!.BloqueadoPeloAdmin)
                .ExecuteUpdateAsync(s => s.SetProperty(l => l.Downloads, l => l.Downloads + 1), ct) == 1)
            return RecusaDoLink.Nenhuma;
        // Valia na conferência e deixou de valer: relê para dizer o motivo certo.
        return RegrasDoDownload.Avaliar(await db.LinksDeDownload.AsNoTracking().Include(l => l.Usuario).FirstOrDefaultAsync(l => l.Id == linkId, ct), agora, limite);
    }

    public async Task ConcluirAsync(long linkId)
    {
        try
        {
            var agora = Agora;
            await db.LinksDeDownload.Where(l => l.Id == linkId && l.BaixadoEmUtc == null)
                .ExecuteUpdateAsync(s => s.SetProperty(l => l.BaixadoEmUtc, agora));
            await leads.RegistrarDaContaAsync(await db.LinksDeDownload.Where(l => l.Id == linkId).Select(l => l.UsuarioId).SingleAsync(), EtapasDoLeadV1.Baixou);
        }
        catch (Exception ex)
        {
            log.LogError("O download pelo link {Link} terminou e não foi registrado ({Erro}).", linkId, ex.GetType().Name);
        }
    }

    public async Task ReenviarAsync(string? token, CancellationToken ct)
    {
        // O dono é relido COM rastreamento: o link é lido sem ele, e o envio gravaria a conta como nova.
        if (await LinkAsync(token, ct) is { } link
            && await db.Usuarios.FirstOrDefaultAsync(u => u.Id == link.UsuarioId, ct) is { BloqueadoPeloAdmin: false } dono
            && ValidadorDeDemonstracao.EmailValido(RegrasDoEmail.Destinatario(dono)))
            await EnviarAsync(dono, ct);
    }

    public async Task<ResultadoDaGestao<EnvioDoLinkV1>> EnviarAsync(int usuarioId, CancellationToken ct)
    {
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Id == usuarioId, ct);
        if (usuario is null)
            return ResultadoDaGestao<EnvioDoLinkV1>.Falhou(FalhaNaGestao.NaoEncontrado, "Usuário não encontrado.");
        var destino = RegrasDoEmail.Destinatario(usuario);
        if (!ValidadorDeDemonstracao.EmailValido(destino))
            return ResultadoDaGestao<EnvioDoLinkV1>.Falhou(FalhaNaGestao.Conflito, "A sua conta não tem e-mail para receber o link. Fale com o administrador.");

        var id = await EnviarAsync(usuario, ct);
        var envio = await db.EnviosDeEmail.AsNoTracking().SingleAsync(e => e.Id == id, ct);
        if (envio.Situacao == SituacoesDoEmailV1.Enviado)
            return new(new EnvioDoLinkV1(RegrasDaConta.CadastroFeito(destino, conta.Value.HorasDoLink), Enviado: true));
        return new(new EnvioDoLinkV1(
            envio.ProximaTentativaEmUtc is null
                ? $"Não foi possível enviar o e-mail para {destino}. Fale com o suporte."
                : $"O e-mail para {destino} não saiu agora. Vamos tentar de novo em instantes.",
            Enviado: false));
    }

    /// <summary>O e-mail do cadastro leva os dois links (a senha e o download): é o mesmo que vai a quem pede outro.</summary>
    private async Task<long> EnviarAsync(Usuario usuario, CancellationToken ct)
    {
        var envio = envios.Registrar(usuario, TiposDeEmailV1.Cadastro);
        await db.SaveChangesAsync(ct);
        await envios.EntregarAsync(envio);
        return envio.Id;
    }

    private Task<LinkDeDownload?> LinkAsync(string? token, CancellationToken ct)
    {
        var hash = ChaveDeMaquina.Hash((token ?? string.Empty).Trim());
        return db.LinksDeDownload.AsNoTracking().Include(l => l.Usuario).FirstOrDefaultAsync(l => l.TokenHash == hash, ct);
    }
}
