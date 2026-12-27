using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Infrastructure;

/// <summary>
/// Os produtos e as Rules de cada usuário (new-sync, item 8). Toda consulta parte do dono. A versão é o token de concorrência de cada
/// linha, e o índice único dos vigentes decide entre duas criações do mesmo nome ou da mesma chave.
/// </summary>
public sealed class ProdutosDosUsuarios(DevKitPageDb db, TimeProvider relogio) : IProdutosDosUsuarios
{
    private const string SemProduto = "Produto não encontrado.";
    private const string SemRule = "Rule não encontrada neste produto.";

    private DateTime Agora => relogio.GetUtcNow().UtcDateTime;

    public async Task<IReadOnlyList<ProdutoDoUsuarioV1>> ListarAsync(int usuario, DateTimeOffset? desde, bool excluidos, CancellationToken ct, bool inativas = false)
    {
        var consulta = db.ProdutosDosUsuarios.AsNoTracking().Where(p => p.UsuarioId == usuario && (excluidos || p.ExcluidoEmUtc == null));
        if (desde is { } marco)
        {
            var corte = marco.UtcDateTime;
            consulta = consulta.Where(p => p.AlteradoEmUtc > corte || p.Rules.Any(r => r.AlteradaEmUtc > corte));
        }

        // O conteúdo das Rules não sai do banco na lista: a máquina baixa o detalhe do que mudou de versão.
        var produtos = await consulta.OrderBy(p => p.NomeNormalizado).ThenBy(p => p.Id).Select(p => new
        {
            Produto = p,
            Rules = p.Rules.Where(r => excluidos || (r.ExcluidaEmUtc == null && (inativas || r.Ativa))).OrderBy(r => r.Chave).ThenBy(r => r.Id).Select(r => new RuleDoProduto
            {
                Id = r.Id, Chave = r.Chave, Descricao = r.Descricao, Stack = r.Stack, Repositorio = r.Repositorio, Obrigatoria = r.Obrigatoria,
                SomenteComWorkItem = r.SomenteComWorkItem, InstrucaoDoAgente = r.InstrucaoDoAgente, Ativa = r.Ativa, Versao = r.Versao,
                AlteradaEmUtc = r.AlteradaEmUtc, ExcluidaEmUtc = r.ExcluidaEmUtc,
            }).ToList(),
        }).ToListAsync(ct);
        return produtos.Select(p => Leitura(p.Produto, p.Rules, comConteudo: false, inativas)).ToArray();
    }

    public async Task<ProdutoDoUsuarioV1?> ObterAsync(int usuario, long id, CancellationToken ct, bool inativas = false)
        => await db.ProdutosDosUsuarios.AsNoTracking().Include(p => p.Rules).FirstOrDefaultAsync(p => p.Id == id && p.UsuarioId == usuario, ct) is { } p
            ? Leitura(p, p.Rules.OrderBy(r => r.Chave, StringComparer.Ordinal).ThenBy(r => r.Id), comConteudo: true, inativas)
            : null;

    public async Task<ResultadoVersionado<ProdutoDoUsuarioV1>> CriarAsync(int usuario, EnvioDoProdutoV1 envio, CancellationToken ct)
    {
        if (await MesmoNomeAsync(usuario, envio.Nome, 0, ct) is { } existente)
            return existente;
        if (await db.ProdutosDosUsuarios.CountAsync(p => p.UsuarioId == usuario && p.ExcluidoEmUtc == null, ct) >= ProdutosV1.MaximoDeProdutos)
            return Falha(FalhaNaGestao.Recusada, $"O cadastro tem até {ProdutosV1.MaximoDeProdutos} produtos.");
        var agora = Agora;
        var produto = new ProdutoDoUsuario
        {
            UsuarioId = usuario, Nome = envio.Nome!.Trim(), NomeNormalizado = RegrasDosProdutos.NomeNormalizado(envio.Nome),
            Descricao = envio.Descricao?.Trim() ?? string.Empty, Versao = 1, CriadoEmUtc = agora, AlteradoEmUtc = agora,
        };
        db.ProdutosDosUsuarios.Add(produto);
        if (!await SalvarAsync(ct))
            return await MesmoNomeAsync(usuario, envio.Nome, 0, ct) ?? Falha(FalhaNaGestao.Conflito, "O cadastro mudou durante a gravação: envie de novo.");
        return new((await ObterAsync(usuario, produto.Id, ct))!, Novo: true);
    }

    public async Task<ResultadoVersionado<ProdutoDoUsuarioV1>> AlterarAsync(int usuario, long id, EnvioDoProdutoV1 envio, CancellationToken ct)
    {
        var produto = await VigenteAsync(usuario, id, ct);
        if (produto is null)
            return Falha(FalhaNaGestao.NaoEncontrado, SemProduto);
        if (produto.Versao != envio.Versao)
            return await ConflitoAsync(usuario, id, ct);
        if (await MesmoNomeAsync(usuario, envio.Nome, id, ct) is { } existente)
            return existente;
        produto.Nome = envio.Nome!.Trim();
        produto.NomeNormalizado = RegrasDosProdutos.NomeNormalizado(envio.Nome);
        produto.Descricao = envio.Descricao?.Trim() ?? produto.Descricao;
        produto.Versao++;
        produto.AlteradoEmUtc = Agora;
        if (!await SalvarAsync(ct))
            return await MesmoNomeAsync(usuario, envio.Nome, id, ct) ?? await ConflitoAsync(usuario, id, ct);
        return new(await ObterAsync(usuario, id, ct));
    }

    public async Task<ResultadoVersionado<ProdutoDoUsuarioV1>> ExcluirAsync(int usuario, long id, int versao, CancellationToken ct)
    {
        var produto = await db.ProdutosDosUsuarios.Include(p => p.Rules).FirstOrDefaultAsync(p => p.Id == id && p.UsuarioId == usuario && p.ExcluidoEmUtc == null, ct);
        if (produto is null)
            return Falha(FalhaNaGestao.NaoEncontrado, SemProduto);
        if (produto.Versao != versao)
            return await ConflitoAsync(usuario, id, ct);
        var agora = Agora;
        produto.ExcluidoEmUtc = produto.AlteradoEmUtc = agora;
        produto.Versao++;
        foreach (var rule in produto.Rules.Where(r => r.ExcluidaEmUtc is null))
            Marcar(rule, agora);
        if (!await SalvarAsync(ct))
            return await ConflitoAsync(usuario, id, ct);
        return new(await ObterAsync(usuario, id, ct));
    }

    public async Task<IReadOnlyList<ProjetoComProdutoV1>?> ProjetosAsync(EscopoDoDesign escopo, long id, CancellationToken ct)
    {
        var nome = await db.ProdutosDosUsuarios.Where(p => p.Id == id && p.UsuarioId == escopo.UsuarioId).Select(p => p.NomeNormalizado).FirstOrDefaultAsync(ct);
        if (nome is null)
            return null;
        return (await ProjetosPorProdutoAsync(escopo, ct))[nome].ToArray();
    }

    public async Task<IReadOnlyList<UsoDoProdutoV1>> UsosAsync(EscopoDoDesign escopo, CancellationToken ct)
    {
        var produtos = await db.ProdutosDosUsuarios.Where(p => p.UsuarioId == escopo.UsuarioId && p.ExcluidoEmUtc == null).OrderBy(p => p.Id)
            .Select(p => new { p.Id, p.NomeNormalizado }).ToListAsync(ct);
        if (produtos.Count == 0)
            return [];
        var projetos = await ProjetosPorProdutoAsync(escopo, ct);
        return produtos.Select(p => new UsoDoProdutoV1(p.Id, projetos[p.NomeNormalizado].ToArray())).ToArray();
    }

    /// <summary>
    /// Os projetos que o usuário vê, pelo nome normalizado de cada produto que citam. Os produtos do projeto ficam no documento dele
    /// (EnvioDeProjetoV1.Produtos): o banco descarta quem não tem nenhum, e o nome se compara aqui, porque o JSON grava o acento como escape.
    /// </summary>
    private async Task<ILookup<string, ProjetoComProdutoV1>> ProjetosPorProdutoAsync(EscopoDoDesign escopo, CancellationToken ct)
    {
        var candidatos = await db.ProjetosCompartilhados.AsNoTracking().Visiveis(escopo).Where(p => p.Documento.Contains("\"Produtos\":[\""))
            .OrderBy(p => p.Slug).Select(p => new { p.Id, p.Slug, p.Nome, p.Documento }).ToListAsync(ct);
        return candidatos
            .SelectMany(p => (JsonSerializer.Deserialize<EnvioDeProjetoV1>(p.Documento)?.Produtos ?? []).Select(RegrasDosProdutos.NomeNormalizado).Distinct()
                .Select(nome => (Nome: nome, Projeto: new ProjetoComProdutoV1(p.Id, p.Slug, p.Nome))))
            .ToLookup(x => x.Nome, x => x.Projeto);
    }

    public async Task<ResultadoVersionado<RuleDoProdutoV1>> CriarRuleAsync(int usuario, long produto, EnvioDaRuleDoProdutoV1 envio, CancellationToken ct)
    {
        if (await VigenteAsync(usuario, produto, ct) is null)
            return FalhaDaRule(FalhaNaGestao.NaoEncontrado, SemProduto);
        var rule = new RuleDoProduto { ProdutoId = produto, Versao = 1, AlteradaEmUtc = Agora };
        RegrasDosProdutos.Aplicar(rule, envio);
        if (await MesmaChaveAsync(produto, rule.Chave, ct) is { } existente)
            return existente;
        if (await db.RulesDosProdutos.CountAsync(r => r.ProdutoId == produto && r.ExcluidaEmUtc == null, ct) >= ProdutosV1.MaximoDeRules)
            return FalhaDaRule(FalhaNaGestao.Recusada, $"O produto tem até {ProdutosV1.MaximoDeRules} Rules.");
        db.RulesDosProdutos.Add(rule);
        if (!await SalvarAsync(ct))
            return await MesmaChaveAsync(produto, rule.Chave, ct) ?? FalhaDaRule(FalhaNaGestao.Conflito, "O produto mudou durante a gravação: releia e envie de novo.");
        return new(Leitura(rule, comConteudo: true), Novo: true);
    }

    public async Task<ResultadoVersionado<RuleDoProdutoV1>> AlterarRuleAsync(int usuario, long produto, long rule, EnvioDaRuleDoProdutoV1 envio, CancellationToken ct)
        => await MudarRuleAsync(usuario, produto, rule, envio.Versao ?? 0, r => RegrasDosProdutos.Aplicar(r, envio), ct);

    public async Task<ResultadoVersionado<RuleDoProdutoV1>> ExcluirRuleAsync(int usuario, long produto, long rule, int versao, CancellationToken ct)
        => await MudarRuleAsync(usuario, produto, rule, versao, r => Marcar(r, Agora), ct);

    private async Task<ResultadoVersionado<RuleDoProdutoV1>> MudarRuleAsync(int usuario, long produto, long id, int versao, Action<RuleDoProduto> mudar, CancellationToken ct)
    {
        IQueryable<RuleDoProduto> Vigente() => db.RulesDosProdutos.Where(r => r.Id == id && r.ProdutoId == produto && r.ExcluidaEmUtc == null
            && r.Produto!.UsuarioId == usuario && r.Produto.ExcluidoEmUtc == null);
        async Task<ResultadoVersionado<RuleDoProdutoV1>> Conflito()
            => await Vigente().AsNoTracking().FirstOrDefaultAsync(ct) is { } atual
                ? FalhaDaRule(FalhaNaGestao.Conflito, $"A Rule mudou (v{atual.Versao}): releia e envie de novo.", Leitura(atual, comConteudo: true))
                : FalhaDaRule(FalhaNaGestao.NaoEncontrado, SemRule);

        var rule = await Vigente().FirstOrDefaultAsync(ct);
        if (rule is null)
            return FalhaDaRule(FalhaNaGestao.NaoEncontrado, SemRule);
        if (rule.Versao != versao)
            return await Conflito();
        rule.Versao++;
        rule.AlteradaEmUtc = Agora;
        mudar(rule);
        return await SalvarAsync(ct) ? new(Leitura(rule, comConteudo: true)) : await Conflito();
    }

    /// <summary>A Rule excluída fica só com a marca e o que a identifica: o texto sai do banco.</summary>
    private static void Marcar(RuleDoProduto rule, DateTime agora)
    {
        rule.Conteudo = string.Empty;
        rule.ExcluidaEmUtc = rule.AlteradaEmUtc = agora;
    }

    private Task<ProdutoDoUsuario?> VigenteAsync(int usuario, long id, CancellationToken ct)
        => db.ProdutosDosUsuarios.FirstOrDefaultAsync(p => p.Id == id && p.UsuarioId == usuario && p.ExcluidoEmUtc == null, ct);

    private async Task<ResultadoVersionado<ProdutoDoUsuarioV1>?> MesmoNomeAsync(int usuario, string? nome, long menos, CancellationToken ct)
    {
        var normalizado = RegrasDosProdutos.NomeNormalizado(nome);
        var id = await db.ProdutosDosUsuarios.Where(p => p.UsuarioId == usuario && p.NomeNormalizado == normalizado && p.ExcluidoEmUtc == null && p.Id != menos)
            .Select(p => (long?)p.Id).FirstOrDefaultAsync(ct);
        return id is null ? null : Falha(FalhaNaGestao.Conflito, $"Você já tem o produto {nome!.Trim()}: altere o que existe.", await ObterAsync(usuario, id.Value, ct));
    }

    private async Task<ResultadoVersionado<RuleDoProdutoV1>?> MesmaChaveAsync(long produto, string chave, CancellationToken ct)
        => await db.RulesDosProdutos.AsNoTracking().FirstOrDefaultAsync(r => r.ProdutoId == produto && r.Chave == chave && r.ExcluidaEmUtc == null, ct) is { } atual
            ? FalhaDaRule(FalhaNaGestao.Conflito, atual.Ativa ? $"O produto já tem a Rule {chave}: altere a que existe."
                : $"O produto já tem a Rule {chave}, inativa no dev.kit.page: ative-a na página Produtos.", Leitura(atual, comConteudo: true))
            : null;

    private async Task<ResultadoVersionado<ProdutoDoUsuarioV1>> ConflitoAsync(int usuario, long id, CancellationToken ct)
        => await ObterAsync(usuario, id, ct) is { } atual
            ? Falha(FalhaNaGestao.Conflito, $"O produto mudou (v{atual.Versao}): releia e envie de novo.", atual)
            : Falha(FalhaNaGestao.NaoEncontrado, SemProduto);

    /// <summary>Grava; falso quando outra gravação passou na frente (a versão mudou, ou o nome ou a chave já existem).</summary>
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

    private static ResultadoVersionado<ProdutoDoUsuarioV1> Falha(FalhaNaGestao falha, string mensagem, ProdutoDoUsuarioV1? atual = null)
        => ResultadoVersionado<ProdutoDoUsuarioV1>.Falhou(falha, mensagem, atual);

    private static ResultadoVersionado<RuleDoProdutoV1> FalhaDaRule(FalhaNaGestao falha, string mensagem, RuleDoProdutoV1? atual = null)
        => ResultadoVersionado<RuleDoProdutoV1>.Falhou(falha, mensagem, atual);

    /// <summary>A Rule que entrou enquanto o produto saía aparece excluída com ele.</summary>
    private static ProdutoDoUsuarioV1 Leitura(ProdutoDoUsuario p, IEnumerable<RuleDoProduto> rules, bool comConteudo, bool inativas)
        => new(p.Id, p.Nome, p.Descricao, p.Versao, DevKitPageDb.Utc(p.AlteradoEmUtc), p.ExcluidoEmUtc is { } excluido ? DevKitPageDb.Utc(excluido) : null,
            rules.Select(r => Leitura(r, comConteudo, p.ExcluidoEmUtc ?? (r.Ativa || inativas ? null : r.AlteradaEmUtc))).ToArray());

    /// <param name="foraDesde">Quando ela deixou de valer para quem lê, sem ter sido excluída: com o produto, ou ao ser desativada.</param>
    private static RuleDoProdutoV1 Leitura(RuleDoProduto r, bool comConteudo, DateTime? foraDesde = null)
    {
        var excluida = r.ExcluidaEmUtc ?? foraDesde;
        return new(r.Id, r.Chave, r.Descricao, comConteudo && excluida is null ? r.Conteudo : null, r.Stack, r.Repositorio, r.Obrigatoria,
            r.SomenteComWorkItem, r.InstrucaoDoAgente, r.Versao, DevKitPageDb.Utc(r.AlteradaEmUtc), excluida is { } em ? DevKitPageDb.Utc(em) : null, r.Ativa);
    }
}
