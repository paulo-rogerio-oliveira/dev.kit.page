using System.Linq.Expressions;
using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Infrastructure;

/// <summary>
/// O CI dos repositórios no banco (projeto funcionamento-workflow, item 3). O isolamento é o espaço do <see cref="EscopoDoDesign"/>
/// em TODA consulta e gravação: a empresa do token ou, sem empresa, o próprio usuário. A condição de cada gravação participa do
/// UPDATE, como no retrato: a leitura atrasada e o ajuste com a versão velha perdem também quando chegam ao mesmo tempo.
/// </summary>
public sealed class CiDosRepositorios(DevKitPageDb db, TimeProvider relogio) : ICiDosRepositorios
{
    /// <summary>A tabela, para a API saber se o script do Azure SQL já rodou (<see cref="EsquemaDoBanco.TemATabela"/>).</summary>
    public const string Tabela = "CiDosRepositorios";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task<IReadOnlyList<CiDoRepositorioV1>> ListarAsync(EscopoDoDesign escopo, string? repositorio, CancellationToken ct)
    {
        var espaco = RegrasDeCompartilhamento.EspacoDe(escopo);
        var chave = DesignV1.ChaveDoRepositorio(repositorio);
        var linhas = await ComAutores().Where(c => c.Espaco == espaco && (chave == string.Empty || c.Chave == chave))
            .OrderBy(c => c.Chave).ToListAsync(ct);
        return linhas.Select(Ler).ToArray();
    }

    public async Task<LeituraDoCiRecebidaV1> GravarLeituraAsync(EscopoDoDesign escopo, EnvioDaLeituraDoCiV1 leitura, CancellationToken ct)
    {
        var agora = relogio.GetUtcNow().UtcDateTime;
        // O relógio adiantado de uma máquina não pode segurar a leitura das outras até a data chegar.
        var lida = leitura.LidaEm.UtcDateTime < agora ? leitura.LidaEm.UtcDateTime : agora;
        var conteudo = JsonSerializer.Serialize(RegrasDoCi.Conteudo(leitura), Json);
        var nova = Nova(escopo, leitura.Repositorio);
        nova.Leitura = conteudo;
        nova.LidaEmUtc = lida;
        nova.LeituraRecebidaEmUtc = agora;
        nova.LeituraAutorId = escopo.UsuarioId;

        var aplicada = await GravarAsync(nova, c => c.LidaEmUtc == null || c.LidaEmUtc <= lida,
            linhas => linhas.ExecuteUpdateAsync(c => c
                .SetProperty(x => x.Leitura, conteudo)
                .SetProperty(x => x.LidaEmUtc, lida)
                .SetProperty(x => x.LeituraRecebidaEmUtc, agora)
                .SetProperty(x => x.LeituraAutorId, escopo.UsuarioId), ct), ct);
        return new(aplicada, Ler(await AtualAsync(nova, ct)));
    }

    public async Task<ResultadoDoAjusteDoCi> GravarAjusteAsync(EscopoDoDesign escopo, EnvioDoAjusteDoCiV1 ajuste, CancellationToken ct)
    {
        var agora = relogio.GetUtcNow().UtcDateTime;
        var esperada = ajuste.VersaoEsperada ?? 0;
        var conteudo = JsonSerializer.Serialize(RegrasDoCi.Conteudo(ajuste), Json);
        var nova = Nova(escopo, ajuste.Repositorio);
        nova.Ajuste = conteudo;
        nova.AjusteVersao = 1;
        nova.AjusteAutorId = escopo.UsuarioId;
        nova.AjustadoEmUtc = agora;

        // A versão esperada de um ajuste que não existe não cria linha: quem ajusta leu outra coisa.
        var gravado = esperada > 0 && !await DaChave(nova).AnyAsync(ct)
            ? false
            : await GravarAsync(nova, c => c.AjusteVersao == esperada,
                linhas => linhas.ExecuteUpdateAsync(c => c
                    .SetProperty(x => x.Ajuste, conteudo)
                    .SetProperty(x => x.AjusteVersao, esperada + 1)
                    .SetProperty(x => x.AjusteAutorId, escopo.UsuarioId)
                    .SetProperty(x => x.AjustadoEmUtc, agora), ct), ct);
        if (await ComAutores().FirstOrDefaultAsync(c => c.Espaco == nova.Espaco && c.Chave == nova.Chave, ct) is not { } atual)
            return new(false, RegrasDoCi.Compor(nova.Chave, null, null));

        // A resposta se perdeu e o dev.kit reenviou: é o mesmo ajuste, e não um segundo.
        var reenvio = atual.AjusteVersao == esperada + 1 && atual.AjusteAutorId == escopo.UsuarioId && atual.Ajuste == conteudo;
        return new(gravado || reenvio, Ler(atual));
    }

    /// <summary>
    /// Atualiza a linha do repositório que cumpre a <paramref name="condicao"/>, ou a cria. A corrida do primeiro envio cai no
    /// índice único: quem perdeu tenta a atualização de novo, sobre a linha do outro. Falso é a linha que existe e não a cumpre.
    /// </summary>
    private async Task<bool> GravarAsync(CiDoRepositorio nova, Expression<Func<CiDoRepositorio, bool>> condicao,
        Func<IQueryable<CiDoRepositorio>, Task<int>> atualizar, CancellationToken ct)
    {
        if (await atualizar(DaChave(nova).Where(condicao)) > 0)
            return true;
        if (await DaChave(nova).AnyAsync(ct))
            return await atualizar(DaChave(nova).Where(condicao)) > 0; // cobre o primeiro insert de outra chamada nesse intervalo

        db.CiDosRepositorios.Add(nova);
        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateException)
        {
            db.ChangeTracker.Clear();
            if (await atualizar(DaChave(nova).Where(condicao)) > 0)
                return true;
            if (await DaChave(nova).AnyAsync(ct))
                return false;
            throw; // outra falha do banco não vira conflito
        }
    }

    private static CiDoRepositorio Nova(EscopoDoDesign escopo, string repositorio) => new()
    {
        Espaco = RegrasDeCompartilhamento.EspacoDe(escopo), EmpresaId = escopo.EmpresaId, Chave = DesignV1.ChaveDoRepositorio(repositorio),
    };

    private IQueryable<CiDoRepositorio> DaChave(CiDoRepositorio linha)
        => db.CiDosRepositorios.Where(c => c.Espaco == linha.Espaco && c.Chave == linha.Chave);

    private IQueryable<CiDoRepositorio> ComAutores() => db.CiDosRepositorios.AsNoTracking().Include(c => c.LeituraAutor).Include(c => c.AjusteAutor);

    private Task<CiDoRepositorio> AtualAsync(CiDoRepositorio linha, CancellationToken ct)
        => ComAutores().FirstAsync(c => c.Espaco == linha.Espaco && c.Chave == linha.Chave, ct);

    private static CiDoRepositorioV1 Ler(CiDoRepositorio c)
    {
        LeituraDoCiV1? leitura = null;
        if (c.Leitura is not null && JsonSerializer.Deserialize<ConteudoDaLeituraDoCi>(c.Leitura, Json) is { } lido
            && c.LidaEmUtc is { } lidaEm && c.LeituraRecebidaEmUtc is { } recebidaEm)
            leitura = new(lido.Origem, lido.Workflows, lido.RegressaoCompleta, DevKitPageDb.Utc(lidaEm), lido.Mudancas, Nome(c.LeituraAutor), DevKitPageDb.Utc(recebidaEm));
        AjusteDoCiV1? ajuste = null;
        if (c.Ajuste is not null && JsonSerializer.Deserialize<ConteudoDoAjusteDoCi>(c.Ajuste, Json) is { } ajustado && c.AjustadoEmUtc is { } ajustadoEm)
            ajuste = new(ajustado.Modo, ajustado.Workflows, ajustado.RegressaoCompleta, c.AjusteVersao, Nome(c.AjusteAutor), DevKitPageDb.Utc(ajustadoEm));
        return RegrasDoCi.Compor(c.Chave, leitura, ajuste);
    }

    private static string Nome(Usuario? usuario) => usuario is null ? string.Empty : usuario.Nome.Length > 0 ? usuario.Nome : usuario.Login;
}
