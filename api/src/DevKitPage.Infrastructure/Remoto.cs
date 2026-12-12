using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace DevKitPage.Infrastructure;

/// <summary>
/// O controle remoto no banco: uma <see cref="MaquinaRemota"/> por (usuário, máquina). Toda consulta filtra pelo usuário
/// do token — a máquina de outro usuário não aparece nem com o id certo. O primeiro envio de duas chamadas ao mesmo tempo
/// é decidido pelo índice único: o perdedor relê e grava por cima. A máquina listada diz se o serviço dela tem o vínculo do
/// client credentials (<see cref="IClientesDaMaquina"/>).
/// </summary>
public sealed class Remoto(DevKitPageDb db, TimeProvider relogio, IClientesDaMaquina clientes) : IRemoto
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task<HeartbeatRecebidoV1> RegistrarHeartbeatAsync(int usuarioId, HeartbeatV1 heartbeat, CancellationToken ct)
    {
        var agora = relogio.GetUtcNow().UtcDateTime;
        await GravarAsync(usuarioId, heartbeat.MaquinaId, agora, maquina =>
        {
            maquina.Nome = heartbeat.Nome?.Trim() ?? string.Empty;
            maquina.VersaoDevKit = heartbeat.VersaoDevKit?.Trim() ?? string.Empty;
            maquina.Origem = RegrasDoRemoto.Normalizar(heartbeat.Origem);
            maquina.AppAberto = heartbeat.AppAberto;
            var estado = RegrasDoRemoto.Normalizar(heartbeat.EstadoDoAgente);
            maquina.EstadoDoAgente = estado.Length == 0 ? RemotoV1.AgenteParado : estado;
            maquina.TurnoEmAndamento = heartbeat.TurnoEmAndamento;
            maquina.UltimoHeartbeatEmUtc = agora;
            return true;
        }, ct);
        return new HeartbeatRecebidoV1(heartbeat.MaquinaId, DevKitPageDb.Utc(agora), RemotoV1.IntervaloDoHeartbeatSegundos, RemotoV1.RecursosDaApi);
    }

    public async Task<RetratoRecebidoV1> GravarRetratoAsync(int usuarioId, RetratoV1 retrato, CancellationToken ct)
    {
        var agora = relogio.GetUtcNow().UtcDateTime;
        // Relógio adiantado não pode congelar o Board até chegar a data enviada pelo desktop.
        var gerado = retrato.GeradoEm.UtcDateTime < agora ? retrato.GeradoEm.UtcDateTime : agora;
        var documento = JsonSerializer.Serialize(retrato with { GeradoEm = DevKitPageDb.Utc(gerado) }, Json);
        var aplicado = await GravarRetratoOrdenadoAsync(usuarioId, retrato.MaquinaId, agora, gerado, documento, ct);
        return new RetratoRecebidoV1(retrato.MaquinaId, DevKitPageDb.Utc(agora), aplicado);
    }

    private async Task<bool> GravarRetratoOrdenadoAsync(int usuarioId, string maquinaId, DateTime agora, DateTime gerado,
        string documento, CancellationToken ct)
    {
        // A condição participa do UPDATE: um envio atrasado não vence outro mais novo entre a leitura e o SaveChanges.
        // O contrato atual permite substituir o mesmo carimbo; só o estritamente mais velho é ignorado.
        Task<int> AtualizarAsync() => db.MaquinasRemotas
            .Where(m => m.UsuarioId == usuarioId && m.MaquinaId == maquinaId
                && (m.RetratoGeradoEmUtc == null || m.RetratoGeradoEmUtc <= gerado || m.RetratoGeradoEmUtc > agora))
            .ExecuteUpdateAsync(m => m
                .SetProperty(x => x.Retrato, documento)
                .SetProperty(x => x.RetratoGeradoEmUtc, gerado)
                .SetProperty(x => x.RetratoRecebidoEmUtc, agora)
                .SetProperty(x => x.AtualizadaEmUtc, agora), ct);

        if (await AtualizarAsync() > 0) return true;
        if (await db.MaquinasRemotas.AnyAsync(m => m.UsuarioId == usuarioId && m.MaquinaId == maquinaId, ct))
            return await AtualizarAsync() > 0; // também cobre o primeiro insert de outra chamada nesse intervalo

        db.MaquinasRemotas.Add(new MaquinaRemota
        {
            UsuarioId = usuarioId, MaquinaId = maquinaId, CriadaEmUtc = agora, AtualizadaEmUtc = agora,
            EstadoDoAgente = RemotoV1.AgenteParado, Retrato = documento, RetratoGeradoEmUtc = gerado,
            RetratoRecebidoEmUtc = agora,
        });
        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateException)
        {
            db.ChangeTracker.Clear();
            if (await AtualizarAsync() > 0) return true;
            if (await db.MaquinasRemotas.AnyAsync(m => m.UsuarioId == usuarioId && m.MaquinaId == maquinaId, ct)) return false;
            throw; // outra falha de banco não vira um retrato ignorado
        }
    }

    public async Task<IReadOnlyList<MaquinaRemotaV1>> MaquinasAsync(int usuarioId, CancellationToken ct)
    {
        var agora = relogio.GetUtcNow().UtcDateTime;
        var maquinas = await db.MaquinasRemotas.AsNoTracking().Where(m => m.UsuarioId == usuarioId).ToListAsync(ct);
        var vinculadas = await clientes.VinculadasAsync(usuarioId, ct);
        return maquinas.Select(m => Leitura(m, agora, vinculadas))
            .OrderByDescending(m => m.Conectada).ThenByDescending(m => m.UltimoHeartbeatEm).ThenBy(m => m.MaquinaId, StringComparer.Ordinal)
            .ToArray();
    }

    public async Task<RetratoDaMaquinaV1?> RetratoAsync(int usuarioId, string maquinaId, CancellationToken ct)
    {
        var maquina = await db.MaquinasRemotas.AsNoTracking().FirstOrDefaultAsync(m => m.UsuarioId == usuarioId && m.MaquinaId == maquinaId, ct);
        if (maquina is null || maquina.Retrato.Length == 0 || maquina.RetratoRecebidoEmUtc is not { } recebido)
            return null;
        var retrato = JsonSerializer.Deserialize<RetratoV1>(maquina.Retrato, Json)!;
        return new RetratoDaMaquinaV1(Leitura(maquina, relogio.GetUtcNow().UtcDateTime, await clientes.VinculadasAsync(usuarioId, ct)), retrato, DevKitPageDb.Utc(recebido));
    }

    /// <summary>
    /// Cria a máquina no primeiro envio e aplica <paramref name="alterar"/>; o falso dele não grava nada. A corrida do
    /// primeiro envio (dois inserts) cai no índice único: limpa o rastreador e repete UMA vez, já como atualização.
    /// </summary>
    private async Task<bool> GravarAsync(int usuarioId, string maquinaId, DateTime agora, Func<MaquinaRemota, bool> alterar, CancellationToken ct)
    {
        for (var tentativa = 1; ; tentativa++)
        {
            var maquina = await db.MaquinasRemotas.FirstOrDefaultAsync(m => m.UsuarioId == usuarioId && m.MaquinaId == maquinaId, ct);
            if (maquina is null)
            {
                maquina = new MaquinaRemota { UsuarioId = usuarioId, MaquinaId = maquinaId, CriadaEmUtc = agora, EstadoDoAgente = RemotoV1.AgenteParado };
                db.MaquinasRemotas.Add(maquina);
            }

            if (!alterar(maquina))
            {
                db.ChangeTracker.Clear();
                return false;
            }
            maquina.AtualizadaEmUtc = agora;
            try
            {
                await db.SaveChangesAsync(ct);
                return true;
            }
            catch (DbUpdateException) when (tentativa == 1)
            {
                db.ChangeTracker.Clear();
            }
        }
    }

    private static MaquinaRemotaV1 Leitura(MaquinaRemota m, DateTime agora, IReadOnlySet<string> vinculadas)
        => new(m.MaquinaId, m.Nome, m.VersaoDevKit, m.Origem, m.AppAberto, m.EstadoDoAgente, m.TurnoEmAndamento,
            m.UltimoHeartbeatEmUtc is { } ultimo && (agora - ultimo).TotalSeconds <= RemotoV1.SegundosAteDesconectar,
            m.UltimoHeartbeatEmUtc is { } hb ? DevKitPageDb.Utc(hb) : null,
            m.RetratoGeradoEmUtc is { } gerado ? DevKitPageDb.Utc(gerado) : null,
            vinculadas.Contains(m.MaquinaId));
}

/// <summary>
/// A retenção do controle remoto (<see cref="OpcoesDoRemoto.RetencaoDias"/>): pelo último contato da máquina, e o catálogo
/// pelo último recebimento — o da máquina que saiu não fica órfão por mais que o prazo. Os jti das asserções do client
/// credentials saem quando a asserção vence.
/// </summary>
public sealed class ExpurgoDoRemoto(DevKitPageDb db, TimeProvider relogio, IOptions<OpcoesDoRemoto> opcoes) : IExpurgoDoRemoto
{
    public async Task<int> ExpurgarAsync(CancellationToken ct)
    {
        var agora = relogio.GetUtcNow().UtcDateTime;
        var corte = agora.AddDays(-Math.Max(1, opcoes.Value.RetencaoDias));
        await db.CatalogosRemotos.Where(c => c.RecebidoEmUtc < corte).ExecuteDeleteAsync(ct);
        // Os jti das asserções vencidas não barram mais nada: a asserção já não seria aceita.
        await db.AssercoesDoCliente.Where(a => a.ExpiraEmUtc < agora).ExecuteDeleteAsync(ct);
        return await db.MaquinasRemotas.Where(m => m.AtualizadaEmUtc < corte).ExecuteDeleteAsync(ct);
    }
}
