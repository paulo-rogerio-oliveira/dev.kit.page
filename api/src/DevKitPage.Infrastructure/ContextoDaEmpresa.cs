using System.Data;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Infrastructure;

/// <summary>
/// Adapta o contrato US556 ao armazenamento único US550/663. Não renomeia tabelas, não cria participação e não
/// substitui as regras do serviço de conhecimento. Versão esperada é conferida na mesma transação da gravação.
/// </summary>
public sealed class ContextoDaEmpresa(DevKitPageDb db, IConhecimentoDaEmpresa conhecimento) : IContextoDaEmpresa
{
    public async Task<ContextoCompostoV1> ComporAsync(EscopoDaEmpresa escopo, string? equipe, CancellationToken ct)
    {
        var normalizada = RegrasDoConhecimentoDaEmpresa.NormalizarTime(equipe);
        var itens = await conhecimento.ConvencoesAsync(escopo, normalizada, comSugestoes: true, ct);
        return new(itens.Select(Ler).ToArray(), normalizada, "");
    }

    public async Task<VisaoDoContextoV1> VisaoAsync(EscopoDaEmpresa escopo, CancellationToken ct)
        => new(escopo.EhAdmin ? Papeis.Admin : escopo.EhGestor ? Papeis.Gestor : Papeis.Dev,
            (await conhecimento.AuditoriaDeConvencoesAsync(escopo, ct)).Select(Ler).ToArray(),
            await conhecimento.EquipesAsync(escopo, ct), [], [], escopo.EhGestor || escopo.EhAdmin);

    public async Task<ResultadoDoContexto> GravarAsync(EscopoDaEmpresa escopo, GravacaoDeContextoV1 gravacao, CancellationToken ct)
    {
        var problema = RegrasDoContexto.Validar(gravacao);
        if (problema.Length > 0) return new(null, FalhaNaGestao.Recusada, problema);
        var nivel = RegrasDoContexto.Nivel(gravacao.Nivel);
        var origem = RegrasDoContexto.Origem(gravacao.Origem);
        var chave = origem == OrigensDeConvencao.Agente ? RegrasDoConhecimentoDaEmpresa.ChaveDoTema(gravacao.Chave)
            : gravacao.Chave!.Trim().ToLowerInvariant();
        var equipe = nivel == NiveisDeConvencao.Time ? RegrasDoConhecimentoDaEmpresa.NormalizarTime(gravacao.Equipe) : "";
        var dono = nivel == NiveisDeConvencao.Usuario ? escopo.UsuarioId : 0;
        var login = "";
        if (nivel == NiveisDeConvencao.Usuario && escopo.EhAdmin)
        {
            if (gravacao.UsuarioId is not { } usuario) return new(null, FalhaNaGestao.Recusada, "Escolha o usuário desta empresa.");
            login = await db.Usuarios.AsNoTracking().Where(u => u.Id == usuario && u.EmpresaId == escopo.EmpresaId)
                .Select(u => u.Login).FirstOrDefaultAsync(ct) ?? "";
            if (login.Length == 0) return new(null, FalhaNaGestao.NaoEncontrado, "Usuário não encontrado nesta empresa.");
            dono = usuario;
            if (origem == OrigensDeConvencao.Agente && dono != escopo.UsuarioId)
                return new(null, FalhaNaGestao.Recusada, "Sugestão de usuário é registrada pelo próprio usuário.");
        }
        var permitido = origem == OrigensDeConvencao.Agente
            ? RegrasDoConhecimentoDaEmpresa.PodeSugerir(escopo, nivel, dono)
            : RegrasDoConhecimentoDaEmpresa.PodeGravar(escopo, nivel, chave, dono);
        if (!permitido) return new(null, FalhaNaGestao.Proibida, "Sem permissão para gravar instrução nesta camada.");

        await using var transacao = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var linha = await db.ConvencoesDaEmpresa.AsNoTracking().FirstOrDefaultAsync(c => c.EmpresaId == escopo.EmpresaId
            && c.Nivel == nivel && c.Time == equipe && c.UsuarioId == dono && c.Chave == chave && c.Origem == origem, ct);
        if (gravacao.VersaoEsperada is { } esperada && linha?.Versao != esperada)
            return await ConflitoAsync(escopo, linha?.Id, ct);

        var resultado = origem == OrigensDeConvencao.Agente
            ? await conhecimento.SugerirAsync(escopo, new(nivel, chave, gravacao.Valor, equipe), ct)
            : await conhecimento.GravarConvencaoAsync(escopo, new(nivel, chave, gravacao.Valor, equipe, login), ct);
        if (resultado.Valor is not null) await transacao.CommitAsync(ct);
        return Converter(resultado);
    }

    public async Task<ResultadoDoContexto> ExcluirAsync(EscopoDaEmpresa escopo, long id, int? versaoEsperada, CancellationToken ct)
    {
        await using var transacao = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var item = await VisivelAsync(escopo, id, ct);
        if (item is null) return new(null, FalhaNaGestao.NaoEncontrado, "Contexto não encontrado.");
        if (versaoEsperada is { } esperada && esperada != item.Versao) return await ConflitoAsync(escopo, id, ct);
        ResultadoDaGestao<ConvencaoV1> resultado;
        if (item.Origem == OrigensDeConvencao.Agente)
            resultado = await conhecimento.DescartarAsync(escopo, id, ct);
        else
        {
            var linha = await db.ConvencoesDaEmpresa.AsNoTracking().SingleAsync(c => c.Id == id && c.EmpresaId == escopo.EmpresaId, ct);
            if (!RegrasDoConhecimentoDaEmpresa.PodeGravar(escopo, linha.Nivel, linha.Chave, linha.UsuarioId))
                return new(null, FalhaNaGestao.Proibida, "Sem permissão para excluir instrução nesta camada.");
            var login = escopo.EhAdmin && linha.UsuarioId > 0
                ? await db.Usuarios.Where(u => u.Id == linha.UsuarioId && u.EmpresaId == escopo.EmpresaId).Select(u => u.Login).FirstOrDefaultAsync(ct)
                : "";
            if (login is null) return new(null, FalhaNaGestao.NaoEncontrado, "Usuário não encontrado nesta empresa.");
            resultado = await conhecimento.GravarConvencaoAsync(escopo, item with { Valor = "", Usuario = login }, ct);
        }
        if (resultado.Valor is null) return Converter(resultado);
        await transacao.CommitAsync(ct);
        return new(Ler(item));
    }

    public async Task<ResultadoDoContexto> PromoverAsync(EscopoDaEmpresa escopo, long id, int? versaoEsperada, CancellationToken ct)
    {
        var resultado = await conhecimento.PromoverAsync(escopo, id, versaoEsperada, ct);
        return resultado.Falha == FalhaNaGestao.Conflito ? await ConflitoAsync(escopo, id, ct) : Converter(resultado);
    }

    private async Task<ConvencaoV1?> VisivelAsync(EscopoDaEmpresa escopo, long id, CancellationToken ct)
        => (await conhecimento.AuditoriaDeConvencoesAsync(escopo, ct)).FirstOrDefault(c => c.Id == id);

    private async Task<ResultadoDoContexto> ConflitoAsync(EscopoDaEmpresa escopo, long? id, CancellationToken ct)
        => new(null, FalhaNaGestao.Conflito, "O contexto mudou ou foi excluído. Releia antes de gravar.",
            id is { } valor && await VisivelAsync(escopo, valor, ct) is { } atual ? Ler(atual) : null);

    private static ResultadoDoContexto Converter(ResultadoDaGestao<ConvencaoV1> resultado)
        => new(resultado.Valor is { } item ? Ler(item) : null, resultado.Falha, resultado.Mensagem);

    private static ContextoV1 Ler(ConvencaoV1 item)
        => new(item.Id ?? 0, item.Nivel == NiveisDeConvencao.Time ? "equipe" : item.Nivel ?? "", item.Chave ?? "", item.Valor ?? "",
            item.Time ?? "", item.Usuario ?? "", item.Origem ?? OrigensDeConvencao.Usuario, item.Autor ?? "",
            item.AtualizadoEm ?? DateTimeOffset.MinValue, item.Versao ?? 1);
}
