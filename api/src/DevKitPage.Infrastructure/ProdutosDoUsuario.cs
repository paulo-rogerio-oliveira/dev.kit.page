using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Infrastructure;

/// <summary>
/// Os produtos do usuário no banco (projeto login-sinc, item 1). O isolamento é o dono, em toda consulta: nem o gestor da empresa
/// nem o admin leem os de outra pessoa. A versão é a concorrência, como nos projetos (<see cref="ProjetosDaEmpresa"/>).
/// </summary>
public sealed class ProdutosDoUsuario(DevKitPageDb db, TimeProvider relogio) : IProdutosDoUsuario
{
    public async Task<IReadOnlyList<ProdutoV1>> ListarAsync(int usuarioId, DateTimeOffset? desde, CancellationToken ct)
    {
        var consulta = db.ProdutosDoUsuario.AsNoTracking().Where(p => p.UsuarioId == usuarioId);
        if (desde is { } marco)
        {
            var corte = marco.UtcDateTime;
            consulta = consulta.Where(p => p.AtualizadoEmUtc > corte);
        }
        else
        {
            consulta = consulta.Where(p => !p.Removido);
        }

        return (await consulta.OrderBy(p => p.Chave).ToListAsync(ct)).Select(Leitura).ToArray();
    }

    public async Task<ResultadoDoProduto> GravarAsync(int usuarioId, EnvioDeProdutoV1? envio, CancellationToken ct)
    {
        var problema = RegrasDosProdutos.Validar(envio, out var rules);
        if (problema.Length > 0)
            return new(null, Falha: FalhaNaGestao.Recusada, Mensagem: problema);

        var nome = envio!.Nome!.Trim();
        var chave = RegrasDosProdutos.Chave(nome);
        var produto = await db.ProdutosDoUsuario.FirstOrDefaultAsync(p => p.UsuarioId == usuarioId && p.Chave == chave, ct);
        // O removido só volta por quem o cria de novo (sem versão): a máquina atrasada, com a versão antiga, recebe o conflito.
        var novo = produto is null || (produto.Removido && envio.Versao is null);
        if (novo && (envio.Removido || (produto is null && envio.Versao > 0)))
            return new(null, Falha: FalhaNaGestao.NaoEncontrado, Mensagem: $"O produto {nome} não existe nesta conta.");
        if (!novo && envio.Versao != produto!.Versao)
            return Conflito(produto, envio.Versao is null
                ? $"O produto {nome} já existe (v{produto.Versao}): leia-o e envie com a versão."
                : $"O produto {nome} mudou (v{produto.Versao}, você leu a v{envio.Versao}): releia e envie de novo.");

        var agora = relogio.GetUtcNow().UtcDateTime;
        if (produto is null)
        {
            produto = new ProdutoDoUsuario { UsuarioId = usuarioId, Chave = chave, CriadoEmUtc = agora };
            db.ProdutosDoUsuario.Add(produto);
        }

        produto.Nome = nome;
        produto.Rules = JsonSerializer.Serialize(rules);
        produto.Removido = envio.Removido;
        produto.Versao++;
        produto.AtualizadoEmUtc = agora;
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Duas máquinas ao mesmo tempo: o índice único (ou a versão) decide, e a perdedora relê.
            db.ChangeTracker.Clear();
            var atual = await db.ProdutosDoUsuario.AsNoTracking().FirstOrDefaultAsync(p => p.UsuarioId == usuarioId && p.Chave == chave, ct);
            if (atual is null)
                throw; // não foi corrida: o erro do banco segue como erro
            return Conflito(atual, $"O produto {nome} acabou de ser gravado por outra máquina: releia e envie de novo.");
        }

        return new(Leitura(produto), novo);
    }

    private static ResultadoDoProduto Conflito(ProdutoDoUsuario atual, string mensagem)
        => new(Leitura(atual), Falha: FalhaNaGestao.Conflito, Mensagem: mensagem);

    private static ProdutoV1 Leitura(ProdutoDoUsuario p)
        => new(p.Id, p.Nome, JsonSerializer.Deserialize<RuleDoProdutoV1[]>(p.Rules) ?? [], p.Versao, DevKitPageDb.Utc(p.AtualizadoEmUtc), p.Removido);
}
