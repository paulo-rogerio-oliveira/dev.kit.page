using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Infrastructure;

/// <summary>
/// O estado e a execução dos projetos (new-sync, item 8). A visibilidade é a mesma consulta do projeto
/// (<see cref="ConsultaDosProjetos.Visiveis"/>). A versão é o token de concorrência de cada linha, e a chave primária é o projeto: de
/// duas gravações ao mesmo tempo, inclusive as primeiras, o banco aceita uma, e a outra recebe o que ficou gravado.
/// </summary>
public sealed class EstadoDosProjetos(DevKitPageDb db, TimeProvider relogio) : IEstadoDosProjetos
{
    private const string NaoEncontrado = "Projeto não encontrado.";

    private sealed record ProjetoVisivel(string Nome, string Papel);

    public async Task<EstadoDoProjetoV1?> LerAsync(EscopoDoDesign escopo, long projeto, CancellationToken ct)
        => await VisivelAsync(escopo, projeto, ct) is null ? null : await EstadoAsync(projeto, ct);

    public async Task<ResultadoVersionado<EstadoDoProjetoV1>> GravarAsync(EscopoDoDesign escopo, long projeto, EnvioDoEstadoV1 envio, CancellationToken ct)
    {
        if (await RecusaAsync<EstadoDoProjetoV1>(escopo, projeto, ct) is { } recusa)
            return recusa;
        var plano = await PlanoAsync(projeto, ct);
        if ((envio.Itens ?? []).Select(i => i.Numero).Except(plano.Select(i => i.Numero)).ToArray() is { Length: > 0 } fora)
            return ResultadoVersionado<EstadoDoProjetoV1>.Falhou(FalhaNaGestao.Recusada,
                $"itens: o plano gravado não tem o item {string.Join(", ", fora)}. Envie o plano antes do estado.");

        var gravado = await db.EstadosDosProjetos.SingleOrDefaultAsync(e => e.ProjetoId == projeto, ct);
        if ((envio.Versao ?? 0) != (gravado?.Versao ?? 0))
            return await ConflitoDoEstadoAsync(projeto, ct);
        if (gravado is null)
            db.EstadosDosProjetos.Add(gravado = new EstadoDoProjeto { ProjetoId = projeto });
        gravado.Documento = JsonSerializer.Serialize(new EstadoGravado(RegrasDoEstadoDoProjeto.Mesclar(Conteudo(gravado, plano), envio), plano));
        gravado.Versao++;
        gravado.AtualizadoPorId = escopo.UsuarioId;
        gravado.AtualizadoEmUtc = relogio.GetUtcNow().UtcDateTime;
        if (!await SalvarAsync(ct))
            return await VisivelAsync(escopo, projeto, ct) is null
                ? ResultadoVersionado<EstadoDoProjetoV1>.Falhou(FalhaNaGestao.NaoEncontrado, NaoEncontrado)
                : await ConflitoDoEstadoAsync(projeto, ct);
        return new(await EstadoAsync(projeto, ct));
    }

    public async Task<ResultadoVersionado<ExecucaoDoProjetoV1>> AssumirAsync(EscopoDoDesign escopo, long projeto, PedidoDeExecucaoV1 pedido, CancellationToken ct)
    {
        if (await RecusaAsync<ExecucaoDoProjetoV1>(escopo, projeto, ct) is { } recusa)
            return recusa;
        return await TrocarAsync(escopo, projeto, pedido.Versao, pedido.MaquinaId, pedido.Apelido.Trim(), ct);
    }

    public async Task<ResultadoVersionado<ExecucaoDoProjetoV1>> LiberarAsync(EscopoDoDesign escopo, long projeto, int versao, CancellationToken ct)
    {
        if (await RecusaAsync<ExecucaoDoProjetoV1>(escopo, projeto, ct) is { } recusa)
            return recusa;
        return await TrocarAsync(escopo, projeto, versao, string.Empty, string.Empty, ct);
    }

    private async Task<ResultadoVersionado<ExecucaoDoProjetoV1>> TrocarAsync(EscopoDoDesign escopo, long projeto, int versao, string maquina,
        string apelido, CancellationToken ct)
    {
        var gravada = await db.ExecucoesDosProjetos.SingleOrDefaultAsync(e => e.ProjetoId == projeto, ct);
        if (versao != (gravada?.Versao ?? 0))
            return await ConflitoDaExecucaoAsync(projeto, maquina, ct);
        if ((gravada?.MaquinaId ?? string.Empty) == maquina && (gravada?.Apelido ?? string.Empty) == apelido)
            return new(await ExecucaoAsync(projeto, ct));
        var mudouDeMaquina = gravada?.MaquinaId != maquina;
        if (gravada is null)
            db.ExecucoesDosProjetos.Add(gravada = new ExecucaoDoProjeto { ProjetoId = projeto });
        gravada.MaquinaId = maquina;
        gravada.Apelido = apelido;
        gravada.Versao++;
        gravada.UsuarioId = escopo.UsuarioId;
        if (mudouDeMaquina)
            gravada.DesdeEmUtc = relogio.GetUtcNow().UtcDateTime;
        if (!await SalvarAsync(ct))
            return await VisivelAsync(escopo, projeto, ct) is null
                ? ResultadoVersionado<ExecucaoDoProjetoV1>.Falhou(FalhaNaGestao.NaoEncontrado, NaoEncontrado)
                : await ConflitoDaExecucaoAsync(projeto, maquina, ct);
        return new(await ExecucaoAsync(projeto, ct));
    }

    /// <summary>O conflito com quem está com a execução; para a máquina que já está com ela, o pedido repetido é aceito.</summary>
    private async Task<ResultadoVersionado<ExecucaoDoProjetoV1>> ConflitoDaExecucaoAsync(long projeto, string maquina, CancellationToken ct)
    {
        var atual = await ExecucaoAsync(projeto, ct);
        if (atual.MaquinaId == maquina)
            return new(atual);
        return ResultadoVersionado<ExecucaoDoProjetoV1>.Falhou(FalhaNaGestao.Conflito, atual.MaquinaId.Length == 0
            ? $"A execução do projeto mudou (v{atual.Versao}) e está livre: releia e peça de novo."
            : $"A execução do projeto está com a máquina {atual.Apelido} (v{atual.Versao}). Para trazê-la, releia e peça com essa versão.", atual);
    }

    private async Task<ResultadoVersionado<EstadoDoProjetoV1>> ConflitoDoEstadoAsync(long projeto, CancellationToken ct)
    {
        var atual = await EstadoAsync(projeto, ct);
        return ResultadoVersionado<EstadoDoProjetoV1>.Falhou(FalhaNaGestao.Conflito,
            $"O estado do projeto mudou (v{atual.Versao}): releia e envie de novo.", atual);
    }

    /// <summary>Grava; falso quando outra gravação passou na frente (a versão mudou, ou a linha do projeto nasceu ou sumiu).</summary>
    private async Task<bool> SalvarAsync(CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateException ex) when (ex is DbUpdateConcurrencyException || ErrosDoBanco.ViolaIntegridade(ex))
        {
            db.ChangeTracker.Clear();
            return false;
        }
    }

    /// <summary>A recusa de quem não pode gravar: 404 sem acesso, 403 para o leitor; nula quando pode.</summary>
    private async Task<ResultadoVersionado<T>?> RecusaAsync<T>(EscopoDoDesign escopo, long projeto, CancellationToken ct) where T : class
    {
        if (await VisivelAsync(escopo, projeto, ct) is not { } visivel)
            return ResultadoVersionado<T>.Falhou(FalhaNaGestao.NaoEncontrado, NaoEncontrado);
        return RegrasDeAcesso.PodeEditar(visivel.Papel) ? null : ResultadoVersionado<T>.Falhou(FalhaNaGestao.Proibida,
            $"Gravar o estado ou assumir a execução do projeto {visivel.Nome} exige editor ou dono; o seu papel é {visivel.Papel}.");
    }

    private async Task<ProjetoVisivel?> VisivelAsync(EscopoDoDesign escopo, long projeto, CancellationToken ct)
    {
        var eu = escopo.UsuarioId;
        var achado = await db.ProjetosCompartilhados.AsNoTracking().Visiveis(escopo).Where(p => p.Id == projeto)
            .Select(p => new { p.Nome, p.DonoId, p.EmpresaId, Concedido = p.Acessos.Where(a => a.UsuarioId == eu).Select(a => a.Papel).FirstOrDefault() })
            .FirstOrDefaultAsync(ct);
        return achado is null ? null : new(achado.Nome, RegrasDoDesign.PapelNoProjeto(escopo, achado.DonoId, achado.EmpresaId, achado.Concedido));
    }

    private async Task<EstadoDoProjetoV1> EstadoAsync(long projeto, CancellationToken ct)
    {
        var gravado = await db.EstadosDosProjetos.AsNoTracking().SingleOrDefaultAsync(e => e.ProjetoId == projeto, ct);
        var conteudo = gravado is null ? null : Conteudo(gravado, await PlanoAsync(projeto, ct));
        return new(projeto, gravado?.Versao ?? 0, conteudo?.Bases ?? [], conteudo?.Priorizado ?? false, conteudo?.Fase ?? string.Empty,
            conteudo?.PullRequests ?? [], conteudo?.Itens ?? [], await ExecucaoAsync(projeto, ct),
            gravado is null ? null : DevKitPageDb.Utc(gravado.AtualizadoEmUtc));
    }

    private async Task<ExecucaoDoProjetoV1> ExecucaoAsync(long projeto, CancellationToken ct)
    {
        var gravada = await db.ExecucoesDosProjetos.AsNoTracking().SingleOrDefaultAsync(e => e.ProjetoId == projeto, ct);
        if (gravada is null || gravada.MaquinaId.Length == 0)
            return new(string.Empty, string.Empty, gravada?.Versao ?? 0);
        var quem = await db.Usuarios.AsNoTracking().Where(u => u.Id == gravada.UsuarioId).Select(u => new { u.Nome, u.Login }).FirstOrDefaultAsync(ct);
        return new(gravada.MaquinaId, gravada.Apelido, gravada.Versao, DevKitPageDb.Utc(gravada.DesdeEmUtc),
            quem is null ? string.Empty : quem.Nome.Length > 0 ? quem.Nome : quem.Login);
    }

    private async Task<IReadOnlyList<IdentidadeDoItem>> PlanoAsync(long projeto, CancellationToken ct)
        => await db.ItensDeProjetoCompartilhado.AsNoTracking().Where(i => i.ProjetoId == projeto).OrderBy(i => i.Numero)
            .Select(i => new IdentidadeDoItem(i.Numero, i.Titulo, i.WorkItemId)).ToListAsync(ct);

    private static EnvioDoEstadoV1? Conteudo(EstadoDoProjeto gravado, IReadOnlyList<IdentidadeDoItem> plano)
        => gravado.Documento.Length == 0 ? null
            : RegrasDoEstadoDoProjeto.NoPlanoAtual(JsonSerializer.Deserialize<EstadoGravado>(gravado.Documento)!, plano);
}
