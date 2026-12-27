using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace DevKitPage.Infrastructure;

/// <summary>
/// A troca da forma de pagamento pelo lado do webhook (assinaturas-e-leads, item 11). A documentação do Asaas não diz qual evento chega
/// primeiro numa página com a primeira cobrança no futuro. A página concluída e a cobrança paga concluem a troca; a recusa a encerra, e a
/// forma antiga continua; o que só diz que o cartão foi criado espera um deles — ou o prazo sem recusa, que a rotina confere.
/// </summary>
public sealed partial class Pagamentos
{
    /// <summary>Os e-mails que o evento pediu além do principal: entregues depois do commit.</summary>
    private readonly List<RegistroDeEmail> _outrosEnvios = [];

    /// <summary>A assinatura com algo a fazer no Asaas por causa da troca: acompanhada depois do commit.</summary>
    private long? _assinaturaAAcompanhar;

    /// <summary>O que o evento da cobrança diz do cartão novo; nulo no que não diz nada (a removida, a estornada).</summary>
    private static SinalDoCartaoNovo? Sinal(string tipo) => tipo switch
    {
        _ when EventosDoAsaas.Paga(tipo) => SinalDoCartaoNovo.Pago,
        _ when EventosDoAsaas.NaoPassou(tipo) => SinalDoCartaoNovo.Recusado,
        EventosDoAsaas.PagamentoRemovido or EventosDoAsaas.PagamentoEstornado => null,
        _ => SinalDoCartaoNovo.Criado,
    };

    /// <summary>
    /// O cartão contratado na página de uma troca: ele passa a valer, espera o resultado, ou sai do Asaas. Só o
    /// primeiro evento que decide conta; os seguintes completam o id da assinatura e o final do cartão.
    /// </summary>
    private async Task ConfirmarTrocaAsync(CompraDePagamento pagina, SinalDoCartaoNovo sinal, CartaoNoEventoDoAsaas? cartao, DateTime agora, CancellationToken ct)
    {
        if (pagina is not { TrocaId: { } trocaId, AssinaturaId: { } id })
            return;
        var assinatura = await TrancarAssinaturaAsync(id, ct);
        if (assinatura.Formas.Find(f => f.Compra == pagina.Codigo && f.Forma == FormasDePagamentoV1.Cartao) is { } decidida)
        {
            if (decidida.AssinaturaExterna.Length == 0 && pagina.AssinaturaExterna.Length > 0)
            {
                decidida.AssinaturaExterna = pagina.AssinaturaExterna;
                if (decidida.FimEmUtc is not null)
                    decidida.RemocaoPedidaEmUtc = agora;
                _assinaturaAAcompanhar = id;
            }

            GravarCartao(decidida, cartao);
            return;
        }

        var troca = await db.TrocasDeForma.SingleAsync(t => t.Id == trocaId, ct);
        var ultima = !await db.TrocasDeForma.AnyAsync(t => t.AssinaturaId == id && t.Id > trocaId, ct);
        var naHora = RegrasDaTroca.CobraNaHora(pagina);
        var passo = RegrasDaTroca.Decidir(troca, assinatura, ultima, naHora, sinal);
        log.LogInformation("Troca {Troca} da assinatura {Assinatura}: {Passo} ({Sinal}).", trocaId, id, passo, sinal);
        if (passo != PassoDaTroca.Descartar)
            GuardarCartao(troca, cartao);
        if (passo == PassoDaTroca.Esperar)
        {
            // A que expirou aqui enquanto o aviso não vinha volta a esperar.
            troca.Situacao = SituacoesDaTrocaV1.Aberta;
            troca.EncerradaEmUtc = null;
            troca.CartaoInformadoEmUtc ??= agora;
            return;
        }

        _assinaturaAAcompanhar = id;
        if (passo == PassoDaTroca.Concluir)
        {
            _outrosEnvios.Add(await DadosDaTroca.ConcluirAsync(db, envios, troca, assinatura, pagina, agora, ct));
            return;
        }

        if (passo == PassoDaTroca.Recusar)
            DadosDaTroca.Encerrar(troca, SituacoesDaTrocaV1.Recusada, agora);
        DadosDaTroca.Descartar(db, id, pagina, agora);
    }

    /// <summary>A página da troca que contratou esta assinatura do Asaas; nula na que veio de uma compra.</summary>
    private async Task<CompraDePagamento?> PaginaDaTrocaAsync(CompraDePagamento compra, CancellationToken ct)
        => compra.TrocaId is not null ? compra
            : compra.AssinaturaExterna.Length == 0 ? null
            : await db.ComprasDePagamento.FirstOrDefaultAsync(c => c.AssinaturaExterna == compra.AssinaturaExterna && c.TrocaId != null, ct);

    private static void GuardarCartao(TrocaDeForma troca, CartaoNoEventoDoAsaas? cartao)
    {
        if (RegrasDosPagamentos.FinalDoCartao(cartao?.CreditCardNumber) is { Length: > 0 } final)
            troca.FinalDoCartao = final;
        if (RegrasDosPagamentos.BandeiraDoCartao(cartao?.CreditCardBrand) is { Length: > 0 } bandeira)
            troca.BandeiraDoCartao = bandeira;
    }

    /// <summary>A página do cartão que venceu ou foi cancelada: a troca que ainda a esperava termina, e a forma atual continua.</summary>
    private async Task LargarPaginaAsync(CompraDePagamento pagina, string situacao, DateTime agora, CancellationToken ct)
    {
        if (pagina is not { TrocaId: { } trocaId, AssinaturaId: { } id, AssinaturaExterna.Length: 0 })
            return;
        await TrancarAssinaturaAsync(id, ct);
        if (await db.TrocasDeForma.SingleAsync(t => t.Id == trocaId, ct) is { EncerradaEmUtc: null, CartaoInformadoEmUtc: null } troca && troca.Compra == pagina.Codigo)
            DadosDaTroca.Encerrar(troca, situacao, agora);
    }

    /// <summary>O cartão novo saiu do Asaas antes de valer: a página não contrata mais nada, e a troca não aconteceu.</summary>
    private async Task PerderCartaoNovoAsync(CompraDePagamento pagina, DateTime agora, CancellationToken ct)
    {
        var id = pagina.AssinaturaId!.Value;
        await TrancarAssinaturaAsync(id, ct);
        if (await db.TrocasDeForma.SingleAsync(t => t.Id == pagina.TrocaId, ct) is { EncerradaEmUtc: null } troca)
        {
            DadosDaTroca.Encerrar(troca, SituacoesDaTrocaV1.Falhou, agora);
            await DadosDaTroca.FecharPaginasAsync(db, id, agora, ct);
        }

        DadosDaTroca.Descartar(db, id, pagina, agora);
        _assinaturaAAcompanhar = id;
    }

    /// <summary>
    /// O cartão ativo saiu do Asaas porque o assinante pediu o Pix, e o aviso chegou antes da resposta — ou no lugar dela, quando o
    /// Asaas removeu e não respondeu: é a troca que se conclui, e não um cancelamento.
    /// </summary>
    private async Task<bool> ConcluirNoPixAsync(Assinatura assinatura, DateTime agora, CancellationToken ct)
    {
        var ultima = await db.TrocasDeForma.Where(t => t.AssinaturaId == assinatura.Id).OrderByDescending(t => t.Id).FirstOrDefaultAsync(ct);
        if (ultima is not { Para: FormasDePagamentoV1.Pix } || ultima.DaFormaId != assinatura.FormaAtiva!.Id
            || !(ultima.EncerradaEmUtc is null || (ultima.Situacao == SituacoesDaTrocaV1.Falhou && ultima.IniciadaEmUtc > agora - RegrasDaTroca.PrazoDaResposta)))
            return false;
        _outrosEnvios.Add(await DadosDaTroca.ConcluirAsync(db, envios, ultima, assinatura, null, agora, ct));
        _assinaturaAAcompanhar = assinatura.Id;
        log.LogInformation("Troca {Troca} concluída pelo aviso do Asaas: a assinatura {Assinatura} renova pelo Pix.", ultima.Id, assinatura.Id);
        return true;
    }

    /// <summary>A assinatura deixou de ser a que a troca aberta mudaria (outra compra, o estorno, o fim no painel do Asaas).</summary>
    private async Task EncerrarTrocaAsync(long assinaturaId, DateTime agora, CancellationToken ct)
    {
        if (await DadosDaTroca.EncerrarAsync(db, assinaturaId, SituacoesDaTrocaV1.Substituida, agora, ct))
            _assinaturaAAcompanhar = assinaturaId;
    }

    private async Task<Assinatura> TrancarAssinaturaAsync(long id, CancellationToken ct)
    {
        await DadosDaAssinatura.TrancarContaAsync(db, await db.Assinaturas.Where(a => a.Id == id).Select(a => a.UsuarioId).SingleAsync(ct), ct);
        return await db.Assinaturas.Include(a => a.Formas).Include(a => a.Usuario!.Empresa).SingleAsync(a => a.Id == id, ct);
    }
}
