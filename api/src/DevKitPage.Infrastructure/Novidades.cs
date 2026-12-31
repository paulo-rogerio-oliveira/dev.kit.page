using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Infrastructure;

/// <summary>
/// As novidades por versão no banco (termos, item 4). A situação vem das releases (<see cref="IReleasesDoDevKit.PublicadasAsync"/>): o
/// que é visto publicado fica gravado na leitura, sem mexer na revisão do cadastro — quem está editando não perde a edição por isso.
/// </summary>
public sealed class Novidades(DevKitPageDb db, IReleasesDoDevKit releases, TimeProvider relogio) : INovidades
{
    /// <summary>A tabela, para a API saber se o script do Azure SQL já rodou.</summary>
    public const string Tabela = "Novidades";

    /// <summary>Quanto a leitura espera o GitHub: passado isso, responde com o que já está gravado.</summary>
    private static readonly TimeSpan EsperaDoGitHub = TimeSpan.FromSeconds(5);

    private const string SemNovidade = "Novidade não encontrada.";

    private DateTime Agora => relogio.GetUtcNow().UtcDateTime;

    public async Task<IReadOnlyList<NovidadeV1>> ListarAsync(CancellationToken ct)
        => (await LerAsync(ct)).Select(n => Leitura(n.Novidade, n.Situacao)).ToArray();

    public async Task<IReadOnlyList<NovidadePublicaV1>> PublicasAsync(CancellationToken ct)
        // A situação sai de TODAS: a versão em produção que ainda é rascunho não devolve o "em produção" à anterior.
        => (await LerAsync(ct)).Where(n => n.Novidade.NoSite).Select(n => new NovidadePublicaV1(
            n.Novidade.Versao, n.Novidade.Titulo, n.Situacao == NovidadesV1.VaiSair ? Previsao(n.Novidade) : null, Itens(n.Novidade), n.Situacao,
            SaiuEm(n.Novidade))).ToArray();

    public async Task<ResultadoVersionado<NovidadeV1>> CriarAsync(EnvioDaNovidadeV1 envio, string autor, CancellationToken ct)
    {
        var novidade = new Novidade();
        Aplicar(novidade, envio, autor);
        if (await MesmaVersaoAsync(novidade.Versao, 0, ct) is { } existente)
            return existente;
        db.Novidades.Add(novidade);
        if (!await SalvarAsync(ct))
            return await MesmaVersaoAsync(novidade.Versao, 0, ct) ?? Falha(FalhaNaGestao.Conflito, "O cadastro mudou durante a gravação: envie de novo.");
        return new(await ObterAsync(novidade.Id, ct), Novo: true);
    }

    public async Task<ResultadoVersionado<NovidadeV1>> AlterarAsync(int id, EnvioDaNovidadeV1 envio, string autor, CancellationToken ct)
    {
        // Antes de decidir se o número pode mudar: a versão pode ter saído depois de a tela ser aberta.
        if (await ObterAsync(id, ct) is not { } atual)
            return Falha(FalhaNaGestao.NaoEncontrado, SemNovidade);
        if (atual.Revisao != envio.Revisao)
            return await ConflitoAsync(id, ct);
        var novidade = await db.Novidades.FirstOrDefaultAsync(n => n.Id == id, ct);
        if (novidade is null || novidade.Revisao != envio.Revisao)
            return await ConflitoAsync(id, ct);

        var anterior = novidade.Versao;
        Aplicar(novidade, envio, autor);
        if (novidade.Versao != anterior)
        {
            if (novidade.SaiuEmUtc is not null)
                return Falha(FalhaNaGestao.Recusada, $"versao: a {anterior} já saiu, e o número dela não muda. Crie outra versão.");
            if (await MesmaVersaoAsync(novidade.Versao, id, ct) is { } existente)
                return existente;
            // O que se aprendeu era do número anterior: grava o vazio mesmo que uma leitura o tenha marcado agora.
            db.Entry(novidade).Property(n => n.SaiuEmUtc).IsModified = true;
            db.Entry(novidade).Property(n => n.Superada).IsModified = true;
        }

        if (!await SalvarAsync(ct))
            return await MesmaVersaoAsync(novidade.Versao, id, ct) ?? await ConflitoAsync(id, ct);
        return new(await ObterAsync(id, ct));
    }

    public async Task<ResultadoVersionado<NovidadeV1>> ExcluirAsync(int id, int revisao, CancellationToken ct)
    {
        if (await ObterAsync(id, ct) is not { } atual)
            return Falha(FalhaNaGestao.NaoEncontrado, SemNovidade);
        if (atual.Revisao != revisao)
            return await ConflitoAsync(id, ct);
        // Num comando só: a alteração que entrou entre a leitura e aqui muda a revisão, e nada é apagado.
        return await db.Novidades.Where(n => n.Id == id && n.Revisao == revisao).ExecuteDeleteAsync(ct) > 0 ? new(atual) : await ConflitoAsync(id, ct);
    }

    /// <summary>Todas, com a situação, depois de conferir o que saiu.</summary>
    private async Task<IReadOnlyList<(Novidade Novidade, string Situacao)>> LerAsync(CancellationToken ct)
    {
        var novidades = await db.Novidades.AsNoTracking().ToListAsync(ct);
        if (novidades.Count > 0 && await PublicadasAsync(ct) is { } publicadas)
        {
            foreach (var novidade in novidades.Where(n => RegrasDasNovidades.Aprender(n, publicadas, Agora)))
            {
                // A versão no filtro: o número que mudou no meio-tempo não recebe a data do anterior. A data que outra leitura já gravou fica.
                await db.Novidades.Where(n => n.Id == novidade.Id && n.Versao == novidade.Versao).ExecuteUpdateAsync(s => s
                    .SetProperty(n => n.SaiuEmUtc, n => n.SaiuEmUtc ?? novidade.SaiuEmUtc)
                    .SetProperty(n => n.Superada, n => n.Superada || novidade.Superada), ct);
            }
        }

        return RegrasDasNovidades.ComSituacao(novidades);
    }

    /// <summary>As versões publicadas, ou nulo quando o GitHub não responde a tempo: a página não espera por ele.</summary>
    private async Task<IReadOnlyList<VersaoPublicada>?> PublicadasAsync(CancellationToken ct)
    {
        using var espera = CancellationTokenSource.CreateLinkedTokenSource(ct);
        espera.CancelAfter(EsperaDoGitHub);
        try
        {
            return await releases.PublicadasAsync(espera.Token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return null;
        }
    }

    private async Task<NovidadeV1?> ObterAsync(int id, CancellationToken ct) => (await ListarAsync(ct)).FirstOrDefault(n => n.Id == id);

    private async Task<ResultadoVersionado<NovidadeV1>?> MesmaVersaoAsync(string versao, int menos, CancellationToken ct)
        => (await ListarAsync(ct)).FirstOrDefault(n => n.Versao == versao && n.Id != menos) is { } existente
            ? Falha(FalhaNaGestao.Conflito, $"A versão {versao} já tem novidade: altere a que existe.", existente)
            : null;

    private async Task<ResultadoVersionado<NovidadeV1>> ConflitoAsync(int id, CancellationToken ct)
        => await ObterAsync(id, ct) is { } atual
            ? Falha(FalhaNaGestao.Conflito, $"A versão {atual.Versao} foi alterada por {atual.AlteradaPor} enquanto você editava: releia e envie de novo.", atual)
            : Falha(FalhaNaGestao.NaoEncontrado, SemNovidade);

    /// <summary>O envio validado na novidade, com quem gravou, quando e a revisão seguinte.</summary>
    private void Aplicar(Novidade novidade, EnvioDaNovidadeV1 envio, string autor)
    {
        novidade.Versao = NumeroDaVersao.Ler(envio.Versao)!.Value.ToString();
        novidade.Titulo = envio.Titulo!.Trim();
        novidade.Previsao = envio.Previsao?.Trim() ?? string.Empty;
        novidade.Itens = JsonSerializer.Serialize((envio.Itens ?? []).Select(i => new ItemDaNovidadeV1(i!.Tipo, i.Texto!.Trim())));
        novidade.NoSite = envio.NoSite;
        novidade.Revisao++;
        novidade.AlteradaEmUtc = Agora;
        novidade.AlteradaPor = autor.Length <= 100 ? autor : autor[..100];
    }

    /// <summary>Grava; falso quando outra gravação passou na frente (a revisão mudou, ou a versão já existe).</summary>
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

    private static ResultadoVersionado<NovidadeV1> Falha(FalhaNaGestao falha, string mensagem, NovidadeV1? atual = null)
        => ResultadoVersionado<NovidadeV1>.Falhou(falha, mensagem, atual);

    private static NovidadeV1 Leitura(Novidade n, string situacao)
        => new(n.Id, n.Versao, n.Titulo, Previsao(n), Itens(n), n.NoSite, situacao, SaiuEm(n), n.Revisao, DevKitPageDb.Utc(n.AlteradaEmUtc), n.AlteradaPor);

    private static string? Previsao(Novidade n) => n.Previsao.Length > 0 ? n.Previsao : null;

    private static DateTimeOffset? SaiuEm(Novidade n) => n.SaiuEmUtc is { } em ? DevKitPageDb.Utc(em) : null;

    private static IReadOnlyList<ItemDaNovidadeV1> Itens(Novidade n) => JsonSerializer.Deserialize<ItemDaNovidadeV1[]>(n.Itens) ?? [];
}
