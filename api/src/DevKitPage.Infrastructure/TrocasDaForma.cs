using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace DevKitPage.Infrastructure;

/// <summary>
/// O que o webhook (<see cref="Pagamentos"/>) e o serviço (<see cref="Assinaturas"/>) fazem igual com a troca da forma de pagamento.
/// Quem chama já trancou a conta (<see cref="DadosDaAssinatura.TrancarContaAsync"/>) e abriu a transação.
/// </summary>
internal static class DadosDaTroca
{
    /// <summary>
    /// Pede o fechamento das páginas do cartão ainda abertas desta assinatura. A que já contratou um cartão fica: ela é a compra de uma
    /// forma, e não uma página à espera.
    /// </summary>
    public static Task FecharPaginasAsync(DevKitPageDb db, long assinaturaId, DateTime agora, CancellationToken ct)
        => db.ComprasDePagamento
            .Where(c => c.AssinaturaId == assinaturaId && c.TrocaId != null && c.AssinaturaExterna == string.Empty && c.CobrancaExterna == string.Empty
                && c.RemocaoPedidaEmUtc == null && c.Situacao == SituacoesDaCompraV1.Pendente
                && !db.FormasDaAssinatura.Any(f => f.Compra == c.Codigo && f.Forma == FormasDePagamentoV1.Cartao))
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.RemocaoPedidaEmUtc, agora), ct);

    /// <summary>
    /// Encerra a troca aberta, se houver, sem mudar a forma (e sem salvar): as páginas do cartão são fechadas, e a assinatura que uma
    /// delas já criou no Asaas sai de lá.
    /// </summary>
    public static async Task<bool> EncerrarAsync(DevKitPageDb db, long assinaturaId, string situacao, DateTime agora, CancellationToken ct)
    {
        await FecharPaginasAsync(db, assinaturaId, agora, ct);
        if (await db.TrocasDeForma.FirstOrDefaultAsync(t => t.AssinaturaId == assinaturaId && t.EncerradaEmUtc == null, ct) is not { } aberta)
            return false;
        if (await PaginaAsync(db, aberta, ct) is { AssinaturaExterna.Length: > 0 } pagina)
            Descartar(db, assinaturaId, pagina, agora);
        Encerrar(aberta, situacao, agora);
        return true;
    }

    public static void Encerrar(TrocaDeForma troca, string situacao, DateTime agora)
    {
        troca.Situacao = situacao;
        troca.EncerradaEmUtc = agora;
    }

    /// <summary>
    /// O cartão contratado numa página que não vale mais: entra no histórico já encerrado, e a rotina o remove do Asaas antes de ele
    /// cobrar. Sem o id ainda, o aviso da assinatura o traz.
    /// </summary>
    public static void Descartar(DevKitPageDb db, long assinaturaId, CompraDePagamento pagina, DateTime agora)
        => db.FormasDaAssinatura.Add(new FormaDaAssinatura
        {
            AssinaturaId = assinaturaId, Forma = FormasDePagamentoV1.Cartao, AssinaturaExterna = pagina.AssinaturaExterna, Compra = pagina.Codigo,
            InicioEmUtc = agora, FimEmUtc = agora, RemocaoPedidaEmUtc = pagina.AssinaturaExterna.Length > 0 ? agora : null,
        });

    /// <summary>
    /// A forma nova passa a valer. A antiga vai para o histórico e, se era um cartão que ainda existe no Asaas, a rotina o remove. O
    /// plano, o valor, a periodicidade e o fim do período não são tocados. Devolve o e-mail a entregar depois do commit.
    /// </summary>
    /// <param name="pagina">A compra da página em que o cartão novo foi contratado; nula na ida para o Pix.</param>
    public static async Task<RegistroDeEmail> ConcluirAsync(
        DevKitPageDb db, IEnviosDeEmail envios, TrocaDeForma troca, Assinatura assinatura, CompraDePagamento? pagina, DateTime agora, CancellationToken ct)
    {
        var antiga = assinatura.FormaAtiva!;
        antiga.FimEmUtc = agora;
        antiga.AjustePedidoEmUtc = null;
        // Na ida para o Pix, o cartão já saiu do Asaas: é o que deixou a troca concluir.
        if (pagina is not null && antiga.AssinaturaExterna.Length > 0)
            antiga.RemocaoPedidaEmUtc = agora;
        // O índice único só aceita uma forma ativa: a anterior é encerrada no banco antes de a nova entrar.
        await db.SaveChangesAsync(ct);

        // O Pix guarda a compra da forma anterior: é dela que a renovação copia os dados de quem paga.
        var nova = new FormaDaAssinatura
        {
            Forma = troca.Para, AssinaturaExterna = pagina?.AssinaturaExterna ?? string.Empty, Compra = pagina?.Codigo ?? antiga.Compra, InicioEmUtc = agora,
        };
        if (pagina is not null)
        {
            nova.BandeiraDoCartao = troca.BandeiraDoCartao;
            nova.FinalDoCartao = troca.FinalDoCartao;
            // O período foi pago depois de a página abrir: a primeira cobrança dela cairia num período já pago.
            if (assinatura.PeriodoAteUtc > pagina.RenovaDeUtc)
                nova.AjustePedidoEmUtc = agora;
        }

        assinatura.Formas.Add(nova);
        if (pagina is { ClienteExterno.Length: > 0 })
            assinatura.ClienteExterno = pagina.ClienteExterno;
        assinatura.AtualizadaEmUtc = agora;
        await db.SaveChangesAsync(ct);

        troca.ParaFormaId = nova.Id;
        Encerrar(troca, SituacoesDaTrocaV1.Concluida, agora);
        // Os avisos deste período eram da forma antiga: os da nova saem de novo, e o do Pix que já cabe sai na hora.
        var fim = assinatura.PeriodoAteUtc;
        await db.AvisosDaAssinatura.Where(a => a.AssinaturaId == assinatura.Id && a.PeriodoAteUtc == fim).ExecuteDeleteAsync(ct);
        if (pagina is not null)
        {
            await DadosDaAssinatura.EncerrarCobrancasAsync(db, assinatura.Id, pagina.Id, agora, ct);
            await FecharPaginasAsync(db, assinatura.Id, agora, ct);
        }

        return envios.Registrar(assinatura.Usuario!, TiposDeEmailV1.FormaTrocada);
    }

    /// <summary>A compra da página que vale agora; nula na ida para o Pix.</summary>
    public static async Task<CompraDePagamento?> PaginaAsync(DevKitPageDb db, TrocaDeForma troca, CancellationToken ct)
        => troca.Compra.Length == 0 ? null : await db.ComprasDePagamento.FirstOrDefaultAsync(c => c.Codigo == troca.Compra, ct);

    /// <summary>A troca em andamento como a conta a mostra; nula quando não há, ou quando a página dela já venceu.</summary>
    public static async Task<TrocaDaFormaV1?> AbertaAsync(DevKitPageDb db, Assinatura assinatura, DateTime agora, CancellationToken ct)
        => await db.TrocasDeForma.AsNoTracking().FirstOrDefaultAsync(t => t.AssinaturaId == assinatura.Id && t.EncerradaEmUtc == null, ct) is { } troca
           && await ResumoAsync(db, troca, assinatura.Valor, agora, ct) is { Situacao: SituacoesDaTrocaV1.Aberta } aberta
            ? aberta
            : null;

    public static async Task<TrocaDaFormaV1> ResumoAsync(DevKitPageDb db, TrocaDeForma troca, decimal valor, DateTime agora, CancellationToken ct)
    {
        var pagina = await PaginaAsync(db, troca, ct);
        var situacao = RegrasDaTroca.SituacaoAgora(troca, pagina, agora);
        // Concluída a página, o endereço dela não serve mais: falta só o resultado da cobrança.
        var url = situacao == SituacoesDaTrocaV1.Aberta && pagina is { CheckoutExterno.Length: > 0 } && !RegrasDaTroca.Informado(troca, pagina) ? pagina.UrlDaFatura : null;
        return new TrocaDaFormaV1(
            situacao, troca.De, troca.Para, valor, DevKitPageDb.Utc(troca.IniciadaEmUtc), pagina?.Vencimento is { } dia ? DateOnly.FromDateTime(dia) : null, url,
            url is not null && troca.ExpiraEmUtc is { } expira ? DevKitPageDb.Utc(expira) : null,
            troca.EncerradaEmUtc is { } fim ? DevKitPageDb.Utc(fim) : null);
    }
}

/// <summary>
/// A troca da forma de pagamento (assinaturas-e-leads, item 11 — docs/pagamentos-asaas.md). Nada é cobrado na troca, e sempre há uma
/// forma só: para o Pix, o cartão sai do Asaas antes de qualquer gravação; para o cartão, a forma antiga vale até o webhook confirmar o
/// novo. O que falta fazer no Asaas fica no banco, e a rotina repete até conseguir.
/// </summary>
public sealed partial class Assinaturas
{
    public async Task<ResultadoDoGateway<AssinaturaDaContaV1>> TrocarAsync(int usuarioId, string? forma, CancellationToken ct)
    {
        var cfg = opcoesDoAsaas.Value;
        var para = RegrasDosPagamentos.Forma(forma);
        if (para is null || !FormasDePagamentoV1.AVenda.Contains(para) || (cfg.Configurado && !RegrasDosPagamentos.FormasHabilitadas(cfg).Contains(para)))
            return Falha<AssinaturaDaContaV1>(FalhaNoGateway.Invalido, "Escolha a nova forma de pagamento: cartão ou Pix.", CodigosDePagamentoV1.FormaDesabilitada);

        var lida = await db.Assinaturas.AsNoTracking().Include(a => a.Formas).Include(a => a.Usuario).FirstOrDefaultAsync(a => a.UsuarioId == usuarioId, ct);
        if (lida?.FormaAtiva is not { } atual)
            return SemAssinatura<AssinaturaDaContaV1>();
        if (NaoTroca(lida, para) is { } impedimento)
            return impedimento;
        if (!cfg.Configurado || (para == FormasDePagamentoV1.Cartao && !RegrasDoEmail.SiteValido(conta.Value.UrlDoSite)))
        {
            log.LogError("Troca da forma de pagamento recusada: falta Pagamentos:Asaas ou uma Conta:UrlDoSite http(s) para a volta da página do cartão.");
            return Falha<AssinaturaDaContaV1>(FalhaNoGateway.NaoConfigurado, "A troca da forma de pagamento não está disponível agora. Tente mais tarde.",
                CodigosDePagamentoV1.GatewayNaoConfigurado);
        }

        // A rede antes da transação: nenhuma trava do banco espera o Asaas.
        if (atual.Forma == FormasDePagamentoV1.Cartao && await CobrancaSemResultadoAsync(lida, atual, ct) is { } semResultado)
            return semResultado;

        TrocaDeForma troca;
        CompraDePagamento? pagina = null;
        await using (var transacao = await db.Database.BeginTransactionAsync(ct))
        {
            var agora = relogio.GetUtcNow();
            // As compras antes da conta, na ordem do webhook.
            await DadosDaTroca.FecharPaginasAsync(db, lida.Id, agora.UtcDateTime, ct);
            await DadosDaAssinatura.TrancarContaAsync(db, usuarioId, ct);
            var assinatura = await db.Assinaturas.Include(a => a.Formas).Include(a => a.Usuario).SingleAsync(a => a.Id == lida.Id, ct);
            if (assinatura.FormaAtiva?.Id != atual.Id || assinatura.PeriodoAteUtc != lida.PeriodoAteUtc)
                return Falha<AssinaturaDaContaV1>(FalhaNoGateway.Conflito, "A sua assinatura acabou de mudar. Atualize a página e confira antes de trocar.");
            if ((NaoTroca(assinatura, para) ?? await TrocaSemResultadoAsync(assinatura.Id, ct)) is { } mudou)
                return mudou;

            if (await DadosDaTroca.EncerrarAsync(db, assinatura.Id, SituacoesDaTrocaV1.Substituida, agora.UtcDateTime, ct))
                await db.SaveChangesAsync(ct);
            troca = new TrocaDeForma
            {
                AssinaturaId = assinatura.Id, De = atual.Forma, Para = para, DaFormaId = atual.Id, PedidaPor = Cortar(assinatura.Usuario!.Login, 100),
                PeriodoAteUtc = assinatura.PeriodoAteUtc!.Value, IniciadaEmUtc = agora.UtcDateTime,
            };
            db.TrocasDeForma.Add(troca);
            await db.SaveChangesAsync(ct);
            if (para == FormasDePagamentoV1.Cartao)
                pagina = await NovaPaginaAsync(troca, assinatura, agora, ct);
            await db.SaveChangesAsync(ct);
            await transacao.CommitAsync(ct);
        }

        // Daqui em diante sem o cancelamento do pedido: quem fechou a página não deixa a troca pela metade.
        db.ChangeTracker.Clear();
        log.LogInformation("Troca {Troca} da assinatura {Assinatura}: {De} para {Para}, pedida pelo usuário {Usuario}.", troca.Id, lida.Id, troca.De, para, usuarioId);
        var erro = pagina is null ? await TrocarParaPixAsync(troca, atual) : await AbrirPaginaAsync(pagina.Id);
        if (erro is not null)
        {
            log.LogWarning("A troca {Troca} não foi feita ({Status}): {Mensagem}", troca.Id, erro.Status, erro.Message);
            await EncerrarSozinhaAsync(troca.Id, SituacoesDaTrocaV1.Falhou);
        }

        await AcompanharAsync(lida.Id);
        return erro is null
            ? await ResumoAsync(usuarioId, CancellationToken.None)
            : Falha<AssinaturaDaContaV1>(FalhaNoGateway.Indisponivel, $"A forma de pagamento NÃO foi trocada: o Asaas não confirmou, e a atual continua valendo. {erro.Message}",
                CodigosDePagamentoV1.GatewayIndisponivel);
    }

    public async Task<ResultadoDoGateway<TrocaDaFormaV1>> TrocaAsync(int usuarioId, CancellationToken ct)
    {
        if (await db.Assinaturas.AsNoTracking().FirstOrDefaultAsync(a => a.UsuarioId == usuarioId, ct) is not { } assinatura)
            return SemAssinatura<TrocaDaFormaV1>();
        return await db.TrocasDeForma.AsNoTracking().Where(t => t.AssinaturaId == assinatura.Id).OrderByDescending(t => t.Id).FirstOrDefaultAsync(ct) is { } ultima
            ? ResultadoDoGateway<TrocaDaFormaV1>.Ok(await DadosDaTroca.ResumoAsync(db, ultima, assinatura.Valor, Agora, ct))
            : Falha<TrocaDaFormaV1>(FalhaNoGateway.NaoEncontrado, "Esta assinatura nunca trocou a forma de pagamento.", CodigosDaAssinaturaV1.SemTroca);
    }

    public async Task<ResultadoDoGateway<AssinaturaDaContaV1>> DesistirDaTrocaAsync(int usuarioId, CancellationToken ct)
    {
        var id = await db.Assinaturas.Where(a => a.UsuarioId == usuarioId).Select(a => (long?)a.Id).FirstOrDefaultAsync(ct);
        if (id is not { } assinaturaId)
            return SemAssinatura<AssinaturaDaContaV1>();
        bool desistiu;
        await using (var transacao = await db.Database.BeginTransactionAsync(ct))
        {
            await DadosDaTroca.FecharPaginasAsync(db, assinaturaId, Agora, ct);
            await DadosDaAssinatura.TrancarContaAsync(db, usuarioId, ct);
            if (await TrocaSemResultadoAsync(assinaturaId, ct) is { } semResultado)
                return semResultado;
            desistiu = await DadosDaTroca.EncerrarAsync(db, assinaturaId, SituacoesDaTrocaV1.Desistida, Agora, ct);
            await db.SaveChangesAsync(ct);
            await transacao.CommitAsync(ct);
        }

        if (desistiu)
            await AcompanharAsync(assinaturaId);
        return await ResumoAsync(usuarioId, CancellationToken.None);
    }

    public async Task AcompanharAsync(long assinaturaId)
    {
        var ct = CancellationToken.None;
        // O que já foi gravado vale: a falha daqui, qualquer que seja, fica para a rotina.
        try
        {
            db.ChangeTracker.Clear();
            await LimparNoAsaasAsync(assinaturaId, ct);
            await AvisarAsync(assinaturaId, ct);
        }
        catch (Exception ex)
        {
            log.LogError("O acompanhamento da assinatura {Assinatura} parou ({Erro}): a rotina continua.", assinaturaId, ex.GetType().Name);
        }
        finally
        {
            db.ChangeTracker.Clear();
        }
    }

    public async Task<TrocasDoAdminV1> TrocasAsync(CancellationToken ct)
    {
        var formas = await db.FormasDaAssinatura.AsNoTracking()
            .Where(f => f.AssinaturaExterna != string.Empty && (f.RemocaoPedidaEmUtc != null || f.AjustePedidoEmUtc != null))
            .Select(f => new { f.AssinaturaExterna, f.Assinatura!.Usuario!.Login, f.RemocaoPedidaEmUtc, f.AjustePedidoEmUtc, f.TentativasDeRemocao, f.ErroDaRemocao }).ToListAsync(ct);
        var compras = await db.ComprasDePagamento.AsNoTracking().Where(c => c.RemocaoPedidaEmUtc != null)
            .Select(c => new { c.CobrancaExterna, c.CheckoutExterno, c.TrocaId, c.Email, c.RemocaoPedidaEmUtc }).ToListAsync(ct);
        var pendencias = formas.Select(f => new PendenciaDaTrocaV1(
                f.RemocaoPedidaEmUtc is null ? PendenciasDaTrocaV1.AcertarData : PendenciasDaTrocaV1.EncerrarCartao, f.Login, f.AssinaturaExterna,
                DevKitPageDb.Utc((f.RemocaoPedidaEmUtc ?? f.AjustePedidoEmUtc)!.Value), f.TentativasDeRemocao, f.ErroDaRemocao.Length > 0 ? f.ErroDaRemocao : null))
            .Concat(compras.Select(c => new PendenciaDaTrocaV1(
                c.TrocaId is null ? PendenciasDaTrocaV1.RemoverPix : PendenciasDaTrocaV1.FecharPagina, c.Email, c.TrocaId is null ? c.CobrancaExterna : c.CheckoutExterno,
                DevKitPageDb.Utc(c.RemocaoPedidaEmUtc!.Value))))
            .OrderBy(p => p.Desde).ToArray();

        var trocas = await db.TrocasDeForma.AsNoTracking().OrderByDescending(t => t.Id).Take(100)
            .Select(t => new { t.Id, t.Assinatura!.Usuario!.Login, t.PedidaPor, t.De, t.Para, t.Situacao, t.IniciadaEmUtc, t.EncerradaEmUtc }).ToListAsync(ct);
        return new TrocasDoAdminV1(pendencias, trocas.Select(t => new TrocaDoAdminV1(
            t.Id, t.Login, t.PedidaPor, t.De, t.Para, t.Situacao, DevKitPageDb.Utc(t.IniciadaEmUtc), t.EncerradaEmUtc is { } fim ? DevKitPageDb.Utc(fim) : null)).ToArray());
    }

    /// <summary>Por que esta assinatura não troca para a forma pedida; nulo quando troca.</summary>
    private static ResultadoDoGateway<AssinaturaDaContaV1>? NaoTroca(Assinatura assinatura, string para)
    {
        if (assinatura.Situacao == SituacoesDaAssinaturaV1.Cancelada)
            return Falha<AssinaturaDaContaV1>(FalhaNoGateway.Conflito, "A sua assinatura foi cancelada. Para voltar, assine de novo e escolha a forma de pagamento.",
                CodigosDaAssinaturaV1.Cancelada);
        if (assinatura.PeriodoAteUtc is null || assinatura.Usuario is not { BloqueadoPeloAdmin: false, LicencaRevogadaEmUtc: null })
            return Falha<AssinaturaDaContaV1>(FalhaNoGateway.Conflito, "O acesso desta conta está suspenso, e trocar a forma de pagamento não o devolve. Fale com o suporte do dev.kit.");
        return assinatura.FormaAtiva switch
        {
            { Forma: FormasDePagamentoV1.Pix } when para == FormasDePagamentoV1.Pix
                => Falha<AssinaturaDaContaV1>(FalhaNoGateway.Conflito, "A sua assinatura já renova pelo Pix.", CodigosDaAssinaturaV1.MesmaForma),
            { Forma: FormasDePagamentoV1.Cartao, AssinaturaExterna.Length: 0 }
                => Falha<AssinaturaDaContaV1>(FalhaNoGateway.Conflito, "O Asaas ainda está confirmando a sua assinatura no cartão. Tente trocar de novo em alguns minutos.",
                    CodigosDaAssinaturaV1.EmConfirmacao),
            _ => null,
        };
    }

    /// <summary>
    /// A cobrança do cartão atual que ainda não tem resultado: trocar com ela no meio cobraria o período pelas duas formas. O Asaas que
    /// não responde também recusa a troca — sem a resposta, não dá para saber.
    /// </summary>
    private async Task<ResultadoDoGateway<AssinaturaDaContaV1>?> CobrancaSemResultadoAsync(Assinatura assinatura, FormaDaAssinatura cartao, CancellationToken ct)
    {
        IReadOnlyList<CobrancaNoAsaas> cobrancas;
        try
        {
            cobrancas = await asaas.CobrancasDaAssinaturaAsync(cartao.AssinaturaExterna, ct);
        }
        catch (ErroDoAsaas ex)
        {
            log.LogWarning("As cobranças da assinatura {Externa} não foram lidas no Asaas ({Status}): {Mensagem}", cartao.AssinaturaExterna, ex.Status, ex.Message);
            return Falha<AssinaturaDaContaV1>(FalhaNoGateway.Indisponivel, $"A forma de pagamento NÃO foi trocada: o Asaas não respondeu, e a atual continua valendo. {ex.Message}",
                CodigosDePagamentoV1.GatewayIndisponivel);
        }

        var registradas = await PagasAsync(cobrancas, ct);
        var recusada = await db.AvisosDaAssinatura.AnyAsync(
            a => a.AssinaturaId == assinatura.Id && a.PeriodoAteUtc == assinatura.PeriodoAteUtc && a.Tipo == TiposDeEmailV1.CartaoRecusado, ct);
        var hoje = RegrasDosPagamentos.Hoje(relogio.GetUtcNow());
        return cobrancas.Any(c => RegrasDaTroca.EmProcessamento(c, hoje, registradas.Contains(c.Id), recusada)) ? EmProcessamento() : null;
    }

    /// <summary>Destas cobranças do Asaas, as que já estão pagas aqui.</summary>
    private Task<List<string>> PagasAsync(IReadOnlyList<CobrancaNoAsaas> cobrancas, CancellationToken ct)
    {
        var ids = cobrancas.Select(c => c.Id).ToArray();
        return db.ComprasDePagamento.Where(c => ids.Contains(c.CobrancaExterna) && c.PagaEmUtc != null).Select(c => c.CobrancaExterna).ToListAsync(ct);
    }

    /// <summary>A troca aberta que já não dá para largar: o cartão novo foi digitado e falta o resultado, ou a ida para o Pix espera o Asaas.</summary>
    private async Task<ResultadoDoGateway<AssinaturaDaContaV1>?> TrocaSemResultadoAsync(long assinaturaId, CancellationToken ct)
    {
        if (await db.TrocasDeForma.AsNoTracking().FirstOrDefaultAsync(t => t.AssinaturaId == assinaturaId && t.EncerradaEmUtc == null, ct) is not { } aberta)
            return null;
        if (aberta.Para == FormasDePagamentoV1.Pix)
            return Falha<AssinaturaDaContaV1>(FalhaNoGateway.Conflito, "A troca para o Pix está sendo confirmada. Atualize a página em alguns minutos.",
                CodigosDaAssinaturaV1.EmConfirmacao);
        return await DadosDaTroca.PaginaAsync(db, aberta, ct) is { } pagina && RegrasDaTroca.Informado(aberta, pagina) ? EmProcessamento() : null;
    }

    private static ResultadoDoGateway<AssinaturaDaContaV1> EmProcessamento()
        => Falha<AssinaturaDaContaV1>(FalhaNoGateway.Conflito,
            "Há uma cobrança no cartão em processamento, e trocar agora poderia cobrar o mesmo período duas vezes. Tente de novo quando ela terminar.",
            CodigosDaAssinaturaV1.CobrancaEmProcessamento);

    /// <summary>
    /// A compra da página do cartão novo, pelo valor contratado, acrescentada ao contexto e ligada à troca. A primeira cobrança é no
    /// fim do período pago; em atraso, hoje.
    /// </summary>
    private async Task<CompraDePagamento> NovaPaginaAsync(TrocaDeForma troca, Assinatura assinatura, DateTimeOffset agora, CancellationToken ct)
    {
        var pagina = await NovaRenovacaoAsync(assinatura, agora.UtcDateTime, ct);
        pagina.Forma = FormasDePagamentoV1.Cartao;
        pagina.TrocaId = troca.Id;
        pagina.Vencimento = RegrasDaTroca.PrimeiraCobranca(assinatura.PeriodoAteUtc!.Value, agora).ToDateTime(TimeOnly.MinValue);
        db.ComprasDePagamento.Add(pagina);
        troca.Compra = pagina.Codigo;
        troca.PeriodoAteUtc = assinatura.PeriodoAteUtc.Value;
        troca.ExpiraEmUtc = null;
        troca.CartaoInformadoEmUtc = null;
        troca.BandeiraDoCartao = troca.FinalDoCartao = string.Empty;
        return pagina;
    }

    /// <summary>A ida para o Pix: primeiro o Asaas encerra o cartão, com o que ele tem a cobrar; só então o Pix vale. Devolve o erro dele.</summary>
    private async Task<ErroDoAsaas?> TrocarParaPixAsync(TrocaDeForma troca, FormaDaAssinatura cartao)
    {
        try
        {
            if (!await asaas.RemoverAssinaturaAsync(cartao.AssinaturaExterna, CancellationToken.None))
                log.LogWarning("A assinatura {Externa} já não existia no Asaas ao trocar para o Pix.", cartao.AssinaturaExterna);
        }
        catch (ErroDoAsaas ex)
        {
            return ex;
        }

        await ConcluirAsync(troca.Id);
        return null;
    }

    /// <summary>
    /// A troca que se conclui sem um evento do Asaas: o Pix, com o cartão já fora de lá, ou o cartão novo que passou do prazo sem recusa.
    /// O aviso pode ter chegado antes e decidido.
    /// </summary>
    private async Task ConcluirAsync(long trocaId)
    {
        var ct = CancellationToken.None;
        RegistroDeEmail envio;
        await using (var transacao = await db.Database.BeginTransactionAsync(ct))
        {
            // A página antes da conta, na ordem do webhook.
            await db.ComprasDePagamento.Where(c => c.TrocaId == trocaId).ExecuteUpdateAsync(s => s.SetProperty(c => c.Situacao, c => c.Situacao), ct);
            var dono = await db.TrocasDeForma.Where(t => t.Id == trocaId).Select(t => t.Assinatura!.UsuarioId).SingleAsync(ct);
            await DadosDaAssinatura.TrancarContaAsync(db, dono, ct);
            db.ChangeTracker.Clear();
            var troca = await db.TrocasDeForma.Include(t => t.Assinatura!.Formas).Include(t => t.Assinatura!.Usuario).SingleAsync(t => t.Id == trocaId, ct);
            if (troca.EncerradaEmUtc is not null || troca.Assinatura!.FormaAtiva?.Id != troca.DaFormaId)
                return;
            envio = await DadosDaTroca.ConcluirAsync(db, envios, troca, troca.Assinatura, await DadosDaTroca.PaginaAsync(db, troca, ct), Agora, ct);
            await db.SaveChangesAsync(ct);
            await transacao.CommitAsync(ct);
        }

        log.LogInformation("Troca {Troca} concluída pela API: a forma nova passou a valer.", trocaId);
        await envios.EntregarAsync(envio);
    }

    /// <summary>
    /// Abre no Asaas a página da compra reservada. Se a troca mudou enquanto ele respondia, a página que acabou de nascer é fechada.
    /// Devolve o erro dele.
    /// </summary>
    private async Task<ErroDoAsaas?> AbrirPaginaAsync(long compraId)
    {
        var ct = CancellationToken.None;
        var compra = await db.ComprasDePagamento.AsNoTracking().SingleAsync(c => c.Id == compraId, ct);
        var volta = conta.Value.UrlDoSite.Trim().TrimEnd('/') + "/conta?troca=";
        string checkout, url;
        try
        {
            (checkout, url) = await PaginaDoCartao.AbrirAsync(
                asaas, opcoesDoAsaas.Value, compra, DateOnly.FromDateTime(compra.Vencimento!.Value), volta + "confirmando", volta + "cancelada", volta + "expirada", ct);
        }
        catch (ErroDoAsaas ex)
        {
            return ex;
        }

        await using var transacao = await db.Database.BeginTransactionAsync(ct);
        await db.ComprasDePagamento.Where(c => c.Id == compraId)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.CheckoutExterno, checkout).SetProperty(c => c.UrlDaFatura, url), ct);
        var expira = Agora.AddMinutes(RegrasDosPagamentos.MinutosDoCheckout(opcoesDoAsaas.Value));
        if (await db.TrocasDeForma.Where(t => t.Id == compra.TrocaId && t.EncerradaEmUtc == null && t.Compra == compra.Codigo)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.ExpiraEmUtc, expira), ct) == 0)
            await db.ComprasDePagamento.Where(c => c.Id == compraId).ExecuteUpdateAsync(s => s.SetProperty(c => c.RemocaoPedidaEmUtc, Agora), ct);
        await transacao.CommitAsync(ct);
        return null;
    }

    /// <summary>Encerra uma troca ainda aberta que não vai se concluir; a forma atual continua.</summary>
    private async Task EncerrarSozinhaAsync(long trocaId, string situacao)
    {
        var ct = CancellationToken.None;
        await using var transacao = await db.Database.BeginTransactionAsync(ct);
        // A página antes da troca, na ordem do webhook: a que contratou um cartão neste instante não é encerrada.
        var final = situacao == SituacoesDaTrocaV1.Expirada ? SituacoesDaCompraV1.Vencida : SituacoesDaCompraV1.Cancelada;
        await db.ComprasDePagamento.Where(c => c.TrocaId == trocaId && c.AssinaturaExterna == string.Empty && c.Situacao == SituacoesDaCompraV1.Pendente)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.Situacao, final).SetProperty(c => c.AtualizadaEmUtc, Agora), ct);
        await db.TrocasDeForma
            .Where(t => t.Id == trocaId && t.EncerradaEmUtc == null && !db.ComprasDePagamento.Any(c => c.Codigo == t.Compra && c.AssinaturaExterna != string.Empty))
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.Situacao, situacao).SetProperty(t => t.EncerradaEmUtc, Agora), ct);
        await transacao.CommitAsync(ct);
    }

    /// <summary>O que falta fazer no Asaas, de uma assinatura ou de todas: as trocas abertas, o que remover e a data a acertar.</summary>
    private async Task LimparNoAsaasAsync(long? assinaturaId, CancellationToken ct)
    {
        if (!opcoesDoAsaas.Value.Configurado)
            return;
        await SeguirTrocasAsync(assinaturaId, ct);
        await RemoverAssinaturasAsync(assinaturaId, ct);
        await RemoverCobrancasAsync(assinaturaId, ct);
        await AcertarDatasAsync(assinaturaId, ct);
    }

    /// <summary>
    /// As trocas em andamento: a página vencida encerra a troca; a de um período que já foi pago é refeita com a data nova; e o que a
    /// API deixou no meio, ao cair, é retomado.
    /// </summary>
    private async Task SeguirTrocasAsync(long? assinaturaId, CancellationToken ct)
    {
        var agora = Agora;
        foreach (var troca in await db.TrocasDeForma.AsNoTracking().Include(t => t.Assinatura)
            .Where(t => t.EncerradaEmUtc == null && (assinaturaId == null || t.AssinaturaId == assinaturaId)).OrderBy(t => t.Id).Take(Lote).ToListAsync(ct))
        {
            if (troca.Para == FormasDePagamentoV1.Pix)
            {
                if (troca.IniciadaEmUtc <= agora - RegrasDaTroca.PrazoDoPix)
                    await RetomarPixAsync(troca, ct);
                continue;
            }

            if (await db.ComprasDePagamento.AsNoTracking().FirstOrDefaultAsync(c => c.Codigo == troca.Compra, ct) is not { } pagina)
            {
                await EncerrarSozinhaAsync(troca.Id, SituacoesDaTrocaV1.Falhou);
                continue;
            }

            // Com o cartão contratado, quem decide é o webhook; sem recusa no prazo, o que só cobra no futuro vale.
            if (pagina.AssinaturaExterna.Length > 0)
            {
                if (RegrasDaTroca.PassouSemRecusa(troca, pagina, agora))
                    await ConcluirAsync(troca.Id);
                continue;
            }

            if (troca.CartaoInformadoEmUtc is null && troca.PeriodoAteUtc != troca.Assinatura!.PeriodoAteUtc)
                await RefazerPaginaAsync(troca, ct);
            else if (pagina.CheckoutExterno.Length > 0 ? troca.ExpiraEmUtc + RegrasDaTroca.FolgaDaPagina <= agora : troca.IniciadaEmUtc <= agora - RegrasDaTroca.PrazoDaResposta)
                await EncerrarSozinhaAsync(troca.Id, SituacoesDaTrocaV1.Expirada);
            else if (pagina.CheckoutExterno.Length == 0 && pagina.CriadaEmUtc <= agora - RegrasDaTroca.PrazoDoPix && await AbrirPaginaAsync(pagina.Id) is { } erro)
                log.LogWarning("A página da troca {Troca} ainda não foi aberta no Asaas ({Status}): {Mensagem}", troca.Id, erro.Status, erro.Message);
        }
    }

    /// <summary>A ida para o Pix que parou no meio: o Asaas diz se o cartão saiu. Se saiu, o Pix vale; se não, o cartão continua.</summary>
    private async Task RetomarPixAsync(TrocaDeForma troca, CancellationToken ct)
    {
        try
        {
            var cartao = await db.FormasDaAssinatura.Where(f => f.Id == troca.DaFormaId).Select(f => f.AssinaturaExterna).FirstOrDefaultAsync(ct) ?? string.Empty;
            if (cartao.Length > 0 && await asaas.AssinaturaAsync(cartao, ct) is null or { Removida: true })
                await ConcluirAsync(troca.Id);
            // A forma já é outra, ou o cartão continua no Asaas: a que ainda estiver aberta não aconteceu.
            await EncerrarSozinhaAsync(troca.Id, SituacoesDaTrocaV1.Falhou);
        }
        catch (ErroDoAsaas ex)
        {
            log.LogWarning("A troca {Troca} para o Pix ainda não foi conferida no Asaas ({Status}): {Mensagem}", troca.Id, ex.Status, ex.Message);
        }
    }

    /// <summary>O período foi pago com a página aberta: ela é fechada, e outra, com a primeira cobrança no fim novo, toma o lugar na mesma troca.</summary>
    private async Task RefazerPaginaAsync(TrocaDeForma lida, CancellationToken ct)
    {
        CompraDePagamento nova;
        await using (var transacao = await db.Database.BeginTransactionAsync(ct))
        {
            await DadosDaTroca.FecharPaginasAsync(db, lida.AssinaturaId, Agora, ct);
            await DadosDaAssinatura.TrancarContaAsync(db, lida.Assinatura!.UsuarioId, ct);
            db.ChangeTracker.Clear();
            var troca = await db.TrocasDeForma.Include(t => t.Assinatura!.Formas).Include(t => t.Assinatura!.Usuario).SingleAsync(t => t.Id == lida.Id, ct);
            if (troca.EncerradaEmUtc is not null || troca.CartaoInformadoEmUtc is not null || troca.Compra != lida.Compra || troca.Assinatura!.PeriodoAteUtc == troca.PeriodoAteUtc
                || await db.ComprasDePagamento.AnyAsync(c => c.Codigo == troca.Compra && c.AssinaturaExterna != string.Empty, ct))
                return;
            if (NaoTroca(troca.Assinatura, troca.Para) is not null)
            {
                DadosDaTroca.Encerrar(troca, SituacoesDaTrocaV1.Substituida, Agora);
                await db.SaveChangesAsync(ct);
                await transacao.CommitAsync(ct);
                return;
            }

            nova = await NovaPaginaAsync(troca, troca.Assinatura, relogio.GetUtcNow(), ct);
            await db.SaveChangesAsync(ct);
            await transacao.CommitAsync(ct);
        }

        log.LogInformation("Troca {Troca}: o período foi pago com a página do cartão aberta, e ela é refeita para {Dia:yyyy-MM-dd}.", lida.Id, nova.Vencimento);
        if (await AbrirPaginaAsync(nova.Id) is { } erro)
            log.LogWarning("A página da troca {Troca} ainda não foi refeita no Asaas ({Status}): {Mensagem}", lida.Id, erro.Status, erro.Message);
    }

    /// <summary>
    /// O cartão ativo cuja próxima cobrança não está no fim do período pago (outra forma o pagou, ou o cartão novo pagou o atraso): a
    /// cobrança já gerada fora do dia, a vencer ou vencida, é removida, e a próxima vai para o fim. Tenta até conseguir.
    /// </summary>
    private async Task AcertarDatasAsync(long? assinaturaId, CancellationToken ct)
    {
        var hoje = RegrasDosPagamentos.Hoje(relogio.GetUtcNow());
        foreach (var forma in await db.FormasDaAssinatura.AsNoTracking().Include(f => f.Assinatura)
            .Where(f => f.AjustePedidoEmUtc != null && f.AssinaturaExterna != string.Empty && (assinaturaId == null || f.AssinaturaId == assinaturaId))
            .OrderBy(f => f.TentativasDeRemocao).ThenBy(f => f.AjustePedidoEmUtc).Take(Lote).ToListAsync(ct))
        {
            try
            {
                if (forma is { FimEmUtc: null, Assinatura: { Situacao: not SituacoesDaAssinaturaV1.Cancelada, PeriodoAteUtc: { } ate } } && DateOnly.FromDateTime(ate) is var fim && fim > hoje
                    && await asaas.AssinaturaAsync(forma.AssinaturaExterna, ct) is { Removida: false } noAsaas)
                {
                    var pendentes = (await asaas.CobrancasDaAssinaturaAsync(forma.AssinaturaExterna, ct))
                        .Where(c => c.Status is SituacoesNoAsaas.Pendente or SituacoesNoAsaas.Vencida).ToArray();
                    // A que o webhook já disse paga não é removida, mesmo que a lista do Asaas ainda a mostre pendente.
                    var pagas = await PagasAsync(pendentes, ct);
                    pendentes = [.. pendentes.Where(c => !pagas.Contains(c.Id))];
                    var noDia = pendentes.Any(c => c.Vencimento == fim);
                    foreach (var fora in pendentes.Where(c => c.Vencimento < fim || !noDia))
                        await asaas.RemoverCobrancaAsync(fora.Id, ct);
                    if (!noDia && noAsaas.ProximaCobranca != fim)
                        await asaas.AlterarProximaCobrancaAsync(forma.AssinaturaExterna, fim, ct);
                    log.LogInformation("A próxima cobrança da assinatura {Externa} é em {Fim:yyyy-MM-dd}.", forma.AssinaturaExterna, fim);
                }

                // Só o pedido que foi atendido: outro pagamento, no meio, pediu de novo.
                await db.FormasDaAssinatura.Where(f => f.Id == forma.Id && f.AjustePedidoEmUtc == forma.AjustePedidoEmUtc).ExecuteUpdateAsync(
                    s => s.SetProperty(f => f.AjustePedidoEmUtc, (DateTime?)null).SetProperty(f => f.TentativasDeRemocao, 0).SetProperty(f => f.ErroDaRemocao, string.Empty), ct);
            }
            catch (ErroDoAsaas ex)
            {
                await GuardarErroAsync(forma.Id, ex, ct);
                log.LogError("A próxima cobrança da assinatura {Externa} ainda não foi acertada no Asaas ({Status}): {Mensagem} Ela pode cobrar um período já pago; nova tentativa na próxima volta.",
                    forma.AssinaturaExterna, ex.Status, ex.Message);
            }
        }
    }

    /// <summary>A pendência que o admin vê: quantas vezes falhou e a última recusa.</summary>
    private Task GuardarErroAsync(long formaId, ErroDoAsaas erro, CancellationToken ct)
    {
        var mensagem = Cortar(erro.Status is { } status ? $"{status}: {erro.Message}" : erro.Message, 300);
        return db.FormasDaAssinatura.Where(f => f.Id == formaId)
            .ExecuteUpdateAsync(s => s.SetProperty(f => f.TentativasDeRemocao, f => f.TentativasDeRemocao + 1).SetProperty(f => f.ErroDaRemocao, mensagem), ct);
    }
}
