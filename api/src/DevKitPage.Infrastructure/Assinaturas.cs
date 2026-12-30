using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DevKitPage.Infrastructure;

/// <summary>
/// O que o webhook (<see cref="Pagamentos"/>), a conta e o serviço (<see cref="Assinaturas"/>) fazem igual com a assinatura no
/// banco. Quem escreve nela tranca antes a linha do USUÁRIO: o pagamento, o cancelamento e a rotina do mesmo assinante passam um de
/// cada vez.
/// </summary>
internal static class DadosDaAssinatura
{
    /// <summary>
    /// Uma escrita que não muda nada: no banco, tranca a linha até o fim da transação. O envio de versão de design também a usa,
    /// para contar o teto do usuário (<see cref="DesignDaEmpresa"/>).
    /// </summary>
    public static Task TrancarContaAsync(DevKitPageDb db, int usuarioId, CancellationToken ct)
        => db.Usuarios.Where(u => u.Id == usuarioId).ExecuteUpdateAsync(s => s.SetProperty(u => u.PagoAteUtc, u => u.PagoAteUtc), ct);

    /// <summary>
    /// Pede a remoção das cobranças Pix de renovação ainda em aberto, menos a <paramref name="menos"/>. As do cartão saem no Asaas
    /// com a assinatura delas.
    /// </summary>
    public static Task EncerrarCobrancasAsync(DevKitPageDb db, long assinaturaId, long menos, DateTime agora, CancellationToken ct)
        => db.ComprasDePagamento
            .Where(c => c.AssinaturaId == assinaturaId && c.Id != menos && c.Forma == FormasDePagamentoV1.Pix && c.RemocaoPedidaEmUtc == null
                && (c.Situacao == SituacoesDaCompraV1.Pendente || c.Situacao == SituacoesDaCompraV1.Vencida))
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.RemocaoPedidaEmUtc, agora), ct);

    public static Task RevogarLinksAsync(DevKitPageDb db, long assinaturaId, DateTime agora, CancellationToken ct)
        => db.LinksDeRenovacao.Where(l => l.AssinaturaId == assinaturaId && l.RevogadoEmUtc == null)
            .ExecuteUpdateAsync(s => s.SetProperty(l => l.RevogadoEmUtc, agora), ct);

    /// <summary>
    /// A cobrança em aberto do cartão que renova a assinatura hoje; nula quando a última foi paga, no Pix e na cancelada. A página de uma
    /// troca e o cartão anterior não contam.
    /// </summary>
    public static async Task<CompraDePagamento?> CobrancaDoCartaoAsync(DevKitPageDb db, Assinatura? assinatura, CancellationToken ct)
    {
        var cartao = assinatura?.FormaAtiva?.AssinaturaExterna ?? string.Empty;
        if (assinatura is null || cartao.Length == 0 || assinatura.Situacao == SituacoesDaAssinaturaV1.Cancelada)
            return null;
        var ultima = await db.ComprasDePagamento.AsNoTracking()
            .Where(c => c.AssinaturaId == assinatura.Id && c.AssinaturaExterna == cartao && c.CobrancaExterna != string.Empty).OrderByDescending(c => c.Id).FirstOrDefaultAsync(ct);
        return ultima is { Situacao: SituacoesDaCompraV1.Pendente or SituacoesDaCompraV1.Vencida } ? ultima : null;
    }

    /// <summary>
    /// A fatura a pagar na conta. O Asaas cria a cobrança do cartão antes do vencimento: ela só aparece quando o período acabou ou quando
    /// o cartão já foi recusado neste período.
    /// </summary>
    private static async Task<string?> FaturaEmAtrasoAsync(DevKitPageDb db, Assinatura assinatura, DateTime agora, CancellationToken ct)
        => assinatura.PeriodoAteUtc is { } fim
           && (fim <= agora || await db.AvisosDaAssinatura.AnyAsync(a => a.AssinaturaId == assinatura.Id && a.PeriodoAteUtc == fim && a.Tipo == TiposDeEmailV1.CartaoRecusado, ct))
           && await CobrancaDoCartaoAsync(db, assinatura, ct) is { UrlDaFatura.Length: > 0 } cobranca
            ? cobranca.UrlDaFatura
            : null;

    /// <summary>A assinatura do usuário como a conta a mostra; nula em quem não tem uma.</summary>
    public static async Task<AssinaturaDaContaV1?> ResumoAsync(
        DevKitPageDb db, int usuarioId, DateTimeOffset agora, int diasDeTolerancia, int diasDoAviso, CancellationToken ct)
    {
        var assinatura = await db.Assinaturas.AsNoTracking().Include(a => a.Formas).FirstOrDefaultAsync(a => a.UsuarioId == usuarioId, ct);
        if (assinatura?.FormaAtiva is not { } forma)
            return null;
        var situacao = RegrasDaAssinatura.SituacaoAgora(assinatura, agora.UtcDateTime, diasDeTolerancia);
        DateTime? enviada = null;
        DateOnly? proximo = null;
        if (forma.Forma == FormasDePagamentoV1.Pix && assinatura.PeriodoAteUtc is { } fim)
        {
            var enviados = await db.AvisosDaAssinatura.AsNoTracking().Where(a => a.AssinaturaId == assinatura.Id && a.PeriodoAteUtc == fim).ToListAsync(ct);
            enviada = enviados.Count > 0 ? enviados.Max(a => a.CriadoEmUtc) : null;
            var hoje = RegrasDosPagamentos.Hoje(agora);
            if (situacao == SituacoesDaAssinaturaV1.Ativa)
                proximo = RegrasDaAssinatura.Avisos(fim, diasDoAviso, diasDeTolerancia).Where(a => a.Dia >= hoje && enviados.TrueForAll(e => e.Tipo != a.Tipo))
                    .Select(a => (DateOnly?)a.Dia).FirstOrDefault();
        }

        return new AssinaturaDaContaV1(
            situacao, assinatura.Plano, assinatura.Periodicidade, assinatura.Valor, forma.Forma,
            assinatura.PeriodoAteUtc is { } ate ? DevKitPageDb.Utc(ate) : null,
            situacao == SituacoesDaAssinaturaV1.Ativa && assinatura.PeriodoAteUtc is { } vence ? DateOnly.FromDateTime(vence) : null,
            forma.FinalDoCartao.Length > 0 ? forma.FinalDoCartao : null,
            assinatura.CanceladaEmUtc is { } cancelada ? DevKitPageDb.Utc(cancelada) : null,
            enviada is { } em ? DevKitPageDb.Utc(em) : null, proximo,
            forma.BandeiraDoCartao.Length > 0 ? forma.BandeiraDoCartao : null,
            assinatura.Situacao == SituacoesDaAssinaturaV1.Cancelada ? null : await DadosDaTroca.AbertaAsync(db, assinatura, agora.UtcDateTime, ct),
            await FaturaEmAtrasoAsync(db, assinatura, agora.UtcDateTime, ct));
    }
}

/// <summary>A cobrança Pix avulsa no Asaas, igual na compra e na renovação.</summary>
internal static class CobrancaPix
{
    /// <summary>
    /// Cria a cobrança e grava o id e o copia e cola na compra (sem salvar). O QR Code vem numa chamada própria: sem ele, a cobrança
    /// vale e o retorno é nulo.
    /// </summary>
    public static async Task<PixDaCompraV1?> CriarAsync(IGatewayAsaas asaas, CompraDePagamento compra, DateOnly vencimento, string descricao, ILogger log, CancellationToken ct)
    {
        Gravar(compra, await asaas.CriarCobrancaAsync(new NovaCobrancaNoAsaas(
            compra.ClienteExterno, RegrasDosPagamentos.TipoDeCobranca(FormasDePagamentoV1.Pix), compra.Valor, vencimento, descricao, compra.Codigo), ct), vencimento);
        return await QrAsync(asaas, compra, log, ct);
    }

    public static void Gravar(CompraDePagamento compra, CobrancaNoAsaas cobranca, DateOnly vencimento)
    {
        compra.CobrancaExterna = cobranca.Id;
        compra.UrlDaFatura = cobranca.UrlDaFatura ?? string.Empty;
        compra.Vencimento = (cobranca.Vencimento ?? vencimento).ToDateTime(TimeOnly.MinValue);
    }

    public static async Task<PixDaCompraV1?> QrAsync(IGatewayAsaas asaas, CompraDePagamento compra, ILogger log, CancellationToken ct)
    {
        try
        {
            var qr = await asaas.PixAsync(compra.CobrancaExterna, ct);
            compra.PixCopiaECola = qr.CopiaECola;
            return new PixDaCompraV1(qr.ImagemBase64, qr.CopiaECola, qr.ExpiraEm);
        }
        catch (ErroDoAsaas ex)
        {
            log.LogWarning("O Asaas não devolveu o Pix da cobrança {Cobranca} ({Status}): {Mensagem}", compra.CobrancaExterna, ex.Status, ex.Message);
            return null;
        }
    }
}

/// <summary>
/// A assinatura pelo lado de quem assina e a rotina da renovação (assinaturas-e-leads, item 3 — docs/pagamentos-asaas.md). O estado
/// fica todo no banco: a API que cai no meio retoma na volta seguinte, e o que falta remover no Asaas é tentado até sair. A troca da
/// forma de pagamento está em <c>TrocasDaForma.cs</c>.
/// </summary>
public sealed partial class Assinaturas(
    DevKitPageDb db, IGatewayAsaas asaas, IEnviosDeEmail envios, TimeProvider relogio, IOptions<OpcoesDaRenovacao> renovacao, IOptions<OpcoesDeLicenca> licencas,
    IOptions<OpcoesDoAsaas> opcoesDoAsaas, IOptions<OpcoesDaConta> conta, ILogger<Assinaturas> log, IRegistroDeLeads leads) : IAssinaturas
{
    /// <summary>Quantas remoções no Asaas uma volta da rotina tenta: o resto fica para a próxima.</summary>
    private const int Lote = 50;

    private int Tolerancia => licencas.Value.ToleranciaDoPagamentoDias;

    private DateTime Agora => relogio.GetUtcNow().UtcDateTime;

    public async Task<ResultadoDoGateway<AssinaturaDaContaV1>> CancelarAsync(int usuarioId, string? motivo, CancellationToken ct)
    {
        var lida = await db.Assinaturas.AsNoTracking().Include(a => a.Formas).FirstOrDefaultAsync(a => a.UsuarioId == usuarioId, ct);
        if (lida?.FormaAtiva is not { } forma)
            return SemAssinatura<AssinaturaDaContaV1>();
        if (lida.Situacao == SituacoesDaAssinaturaV1.Cancelada)
            return await ResumoAsync(usuarioId, ct);

        // No cartão, primeiro o Asaas: enquanto ele não confirmar, o site não pode dizer que cancelou — a próxima cobrança viria.
        if (forma.Forma == FormasDePagamentoV1.Cartao)
        {
            if (forma.AssinaturaExterna.Length == 0)
                return Falha<AssinaturaDaContaV1>(FalhaNoGateway.Conflito, "O Asaas ainda está confirmando a sua assinatura no cartão. Tente cancelar de novo em alguns minutos.",
                    CodigosDaAssinaturaV1.EmConfirmacao);
            try
            {
                if (!await asaas.RemoverAssinaturaAsync(forma.AssinaturaExterna, ct))
                    log.LogWarning("A assinatura {Externa} já não existia no Asaas ao cancelar a {Assinatura}.", forma.AssinaturaExterna, lida.Id);
            }
            catch (ErroDoAsaas ex)
            {
                log.LogWarning("O Asaas não cancelou a assinatura {Externa} ({Status}): {Mensagem}", forma.AssinaturaExterna, ex.Status, ex.Message);
                return Falha<AssinaturaDaContaV1>(FalhaNoGateway.Indisponivel, $"A assinatura NÃO foi cancelada: o Asaas não confirmou. {ex.Message}",
                    CodigosDePagamentoV1.GatewayIndisponivel);
            }
        }

        // Daqui em diante sem o cancelamento do pedido: quem fechou a página já não é cobrado, e a gravação precisa terminar.
        ct = CancellationToken.None;
        RegistroDeEmail? envio = null;
        await using (var transacao = await db.Database.BeginTransactionAsync(ct))
        {
            var agora = Agora;
            // As compras antes da conta, na ordem do webhook: a ordem trocada dos dois travaria um no outro.
            await DadosDaAssinatura.EncerrarCobrancasAsync(db, lida.Id, 0, agora, ct);
            await DadosDaTroca.FecharPaginasAsync(db, lida.Id, agora, ct);
            await DadosDaAssinatura.RevogarLinksAsync(db, lida.Id, agora, ct);
            await DadosDaAssinatura.TrancarContaAsync(db, usuarioId, ct);
            var assinatura = await db.Assinaturas.Include(a => a.Formas).Include(a => a.Usuario!.Empresa).SingleAsync(a => a.Id == lida.Id, ct);
            var usuario = assinatura.Usuario!;
            // O aviso do Asaas sobre a remoção acima pode ter concluído uma troca para o Pix: quem pediu o cancelamento continua querendo-o.
            var ativa = assinatura.FormaAtiva?.Id;
            if (ativa != forma.Id && !await db.TrocasDeForma.AnyAsync(t => t.DaFormaId == forma.Id && t.ParaFormaId == ativa && t.Para == FormasDePagamentoV1.Pix, ct))
                return Falha<AssinaturaDaContaV1>(FalhaNoGateway.Conflito, "A sua assinatura acabou de mudar. Atualize a página e confira antes de cancelar.");

            // O aviso do Asaas sobre a remoção acima pode ter chegado primeiro: ele já mandou o e-mail, e falta dizer quem cancelou.
            var peloAviso = assinatura is { Situacao: SituacoesDaAssinaturaV1.Cancelada, CanceladaPor: RegrasDaAssinatura.CanceladaNoAsaas };
            if (peloAviso || assinatura.Situacao != SituacoesDaAssinaturaV1.Cancelada)
            {
                RegrasDaAssinatura.Cancelar(assinatura, usuario, usuario.Empresa, agora, Cortar(usuario.Login, 100), Cortar(motivo, RegrasDaAssinatura.TamanhoMaximoDoMotivo));
                if (!peloAviso)
                    envio = envios.Registrar(usuario, TiposDeEmailV1.Cancelamento);
            }

            await DadosDaTroca.EncerrarAsync(db, lida.Id, SituacoesDaTrocaV1.Substituida, agora, ct);
            await db.SaveChangesAsync(ct);
            await transacao.CommitAsync(ct);
        }

        log.LogInformation("Assinatura {Assinatura} cancelada pelo usuário {Usuario} ({Forma}).", lida.Id, usuarioId, forma.Forma);
        await leads.RegistrarDaContaAsync(usuarioId, EtapasDoLeadV1.Cancelou);
        if (envio is not null)
            await envios.EntregarAsync(envio);
        // A cobrança Pix em aberto sai agora; se o Asaas falhar, a rotina tenta de novo — o cancelamento não depende dela.
        await RemoverCobrancasAsync(lida.Id, ct);
        await RemoverAssinaturasAsync(lida.Id, ct);
        return await ResumoAsync(usuarioId, ct);
    }

    public async Task<ResultadoDoGateway<RenovacaoDoPlanoV1>> RenovarAsync(int usuarioId, CancellationToken ct)
    {
        var assinatura = await db.Assinaturas.AsNoTracking().Include(a => a.Formas).FirstOrDefaultAsync(a => a.UsuarioId == usuarioId, ct);
        return assinatura is null ? SemAssinatura<RenovacaoDoPlanoV1>() : await CobrarAsync(assinatura.Id, ct);
    }

    public async Task<(ResultadoDoGateway<RenovacaoDoPlanoV1>? Resultado, RecusaDaRenovacaoDoPlano Recusa)> AbrirAsync(string? token, CancellationToken ct)
    {
        var limpo = (token ?? string.Empty).Trim();
        if (limpo.Length is 0 or > 200)
            return (null, RecusaDaRenovacaoDoPlano.Invalido);
        var hash = ChaveDeMaquina.Hash(limpo);
        var link = await db.LinksDeRenovacao.AsNoTracking().Include(l => l.Assinatura!.Formas).FirstOrDefaultAsync(l => l.TokenHash == hash, ct);
        if (link?.Assinatura is not { } assinatura)
            return (null, RecusaDaRenovacaoDoPlano.Invalido);
        if (link.RevogadoEmUtc is not null || assinatura.Situacao == SituacoesDaAssinaturaV1.Cancelada)
            return (null, RecusaDaRenovacaoDoPlano.Cancelado);
        if (link.ExpiraEmUtc <= Agora)
            return (null, RecusaDaRenovacaoDoPlano.Vencido);
        // O período do link já foi pago (por ele, pela conta ou por uma compra nova): a página diz isso, e nada é cobrado.
        if (assinatura.PeriodoAteUtc is { } ate && ate > link.PeriodoAteUtc)
            return (ResultadoDoGateway<RenovacaoDoPlanoV1>.Ok(new RenovacaoDoPlanoV1(
                SituacoesDaRenovacaoV1.Paga, assinatura.Plano, assinatura.Periodicidade, assinatura.Valor, DateOnly.FromDateTime(ate))), RecusaDaRenovacaoDoPlano.Nenhuma);
        if (assinatura.FormaAtiva?.Forma != FormasDePagamentoV1.Pix)
            return (null, RecusaDaRenovacaoDoPlano.Cancelado);
        return (await CobrarAsync(assinatura.Id, ct), RecusaDaRenovacaoDoPlano.Nenhuma);
    }

    /// <summary>
    /// A cobrança Pix do período, uma só por mais que se abra. A compra é reservada no banco antes de a cobrança existir no Asaas, e
    /// só quem a tranca fala com ele: dois cliques ao mesmo tempo mostram a mesma, e a API que cai entre os dois passos reencontra a
    /// cobrança pelo código dela. A vencida é trocada por outra e removida.
    /// </summary>
    private async Task<ResultadoDoGateway<RenovacaoDoPlanoV1>> CobrarAsync(long assinaturaId, CancellationToken ct)
    {
        var agora = relogio.GetUtcNow();
        Assinatura assinatura;
        long compraId;
        var reservada = false;
        await using (var transacao = await db.Database.BeginTransactionAsync(ct))
        {
            await DadosDaAssinatura.TrancarContaAsync(db, await db.Assinaturas.Where(a => a.Id == assinaturaId).Select(a => a.UsuarioId).SingleAsync(ct), ct);
            assinatura = await db.Assinaturas.AsNoTracking().Include(a => a.Formas).Include(a => a.Usuario).SingleAsync(a => a.Id == assinaturaId, ct);
            if (Impedimento(assinatura) is { } impedimento)
                return impedimento;

            var periodo = assinatura.PeriodoAteUtc!.Value;
            var hoje = RegrasDosPagamentos.Hoje(agora).ToDateTime(TimeOnly.MinValue);
            var compra = await db.ComprasDePagamento
                .Where(c => c.AssinaturaId == assinaturaId && c.RenovaDeUtc == periodo && c.Forma == FormasDePagamentoV1.Pix && c.RemocaoPedidaEmUtc == null
                    && (c.Situacao == SituacoesDaCompraV1.Pendente || c.Situacao == SituacoesDaCompraV1.Vencida))
                .OrderByDescending(c => c.Id).FirstOrDefaultAsync(ct);
            if (compra is not null && (compra.Situacao == SituacoesDaCompraV1.Vencida || compra.Vencimento < hoje))
            {
                compra.RemocaoPedidaEmUtc = agora.UtcDateTime;
                compra = null;
            }

            if (compra is null)
            {
                compra = await NovaRenovacaoAsync(assinatura, agora.UtcDateTime, ct);
                db.ComprasDePagamento.Add(compra);
                reservada = true;
            }

            await db.SaveChangesAsync(ct);
            await transacao.CommitAsync(ct);
            compraId = compra.Id;
        }

        CompraDePagamento cobrada;
        PixDaCompraV1? pix;
        try
        {
            await using var transacao = await db.Database.BeginTransactionAsync(ct);
            await db.ComprasDePagamento.Where(c => c.Id == compraId).ExecuteUpdateAsync(s => s.SetProperty(c => c.Situacao, c => c.Situacao), ct);
            db.ChangeTracker.Clear();
            cobrada = await db.ComprasDePagamento.SingleAsync(c => c.Id == compraId, ct);
            if (cobrada.RemocaoPedidaEmUtc is not null || cobrada.Situacao != SituacoesDaCompraV1.Pendente)
                return Falha<RenovacaoDoPlanoV1>(FalhaNoGateway.Conflito, "A sua assinatura acabou de mudar. Abra a renovação de novo.");
            if (cobrada.CobrancaExterna.Length == 0)
            {
                // Até o fim do período pago, ou os dias de sempre quando ele está perto ou já passou.
                var vencimento = RegrasDosPagamentos.Vencimento(agora, opcoesDoAsaas.Value.DiasDeVencimento);
                if (DateOnly.FromDateTime(cobrada.RenovaDeUtc!.Value) is var fim && fim > vencimento)
                    vencimento = fim;
                if (!reservada && await asaas.CobrancaPorReferenciaAsync(cobrada.Codigo, ct) is { } orfa)
                {
                    CobrancaPix.Gravar(cobrada, orfa, vencimento);
                    pix = await CobrancaPix.QrAsync(asaas, cobrada, log, ct);
                }
                else
                {
                    pix = await CobrancaPix.CriarAsync(asaas, cobrada, vencimento,
                        $"dev.kit — renovação do plano {RegrasDosPlanos.Titulo(cobrada.Plano)} ({cobrada.Periodicidade})", log, ct);
                }

                log.LogInformation("Renovação {Compra} da assinatura {Assinatura}: cobrança {Cobranca}.", cobrada.Codigo, assinaturaId, cobrada.CobrancaExterna);
            }
            else
            {
                pix = await CobrancaPix.QrAsync(asaas, cobrada, log, ct);
            }

            // A cobrança já existe no Asaas: quem fechou a página não a deixa sem registro.
            await db.SaveChangesAsync(CancellationToken.None);
            await transacao.CommitAsync(CancellationToken.None);
        }
        catch (ErroDoAsaas ex)
        {
            log.LogWarning("A cobrança da renovação da assinatura {Assinatura} não foi criada ({Status}): {Mensagem}", assinaturaId, ex.Status, ex.Message);
            return Falha<RenovacaoDoPlanoV1>(FalhaNoGateway.Indisponivel, "Não foi possível gerar o Pix agora. Tente de novo em instantes.", CodigosDePagamentoV1.GatewayIndisponivel);
        }

        // Sem a imagem agora, o copia e cola guardado ainda paga.
        pix ??= cobrada.PixCopiaECola.Length > 0 ? new PixDaCompraV1(string.Empty, cobrada.PixCopiaECola, null) : null;
        if (pix is null)
            return Falha<RenovacaoDoPlanoV1>(FalhaNoGateway.Indisponivel, "Não foi possível gerar o Pix agora. Tente de novo em instantes.", CodigosDePagamentoV1.GatewayIndisponivel);
        return ResultadoDoGateway<RenovacaoDoPlanoV1>.Ok(new RenovacaoDoPlanoV1(
            SituacoesDaRenovacaoV1.Aberta, cobrada.Plano, cobrada.Periodicidade, cobrada.Valor, DateOnly.FromDateTime(cobrada.RenovaDeUtc!.Value),
            DateOnly.FromDateTime(RegrasDaAssinatura.NovoFim(assinatura.Usuario!, assinatura, agora.UtcDateTime, Tolerancia)),
            cobrada.Codigo, cobrada.Vencimento is { } vence ? DateOnly.FromDateTime(vence) : null, pix));
    }

    /// <summary>Por que esta assinatura não gera um Pix de renovação; nulo quando gera.</summary>
    private static ResultadoDoGateway<RenovacaoDoPlanoV1>? Impedimento(Assinatura assinatura)
    {
        if (assinatura.Situacao == SituacoesDaAssinaturaV1.Cancelada)
            return Falha<RenovacaoDoPlanoV1>(FalhaNoGateway.Conflito, "A sua assinatura foi cancelada. Para voltar, assine de novo.", CodigosDaAssinaturaV1.Cancelada);
        if (assinatura.FormaAtiva?.Forma != FormasDePagamentoV1.Pix)
            return Falha<RenovacaoDoPlanoV1>(FalhaNoGateway.Conflito, "A sua assinatura renova sozinha no cartão: não há Pix a pagar.", CodigosDaAssinaturaV1.RenovaNoCartao);
        if (assinatura.PeriodoAteUtc is null || assinatura.Usuario is not { BloqueadoPeloAdmin: false, LicencaRevogadaEmUtc: null })
            return Falha<RenovacaoDoPlanoV1>(FalhaNoGateway.Conflito, "O acesso desta conta está suspenso, e pagar não o devolve. Fale com o suporte do dev.kit.");
        return null;
    }

    /// <summary>A compra da renovação pelo valor CONTRATADO, com os dados de quem comprou, ainda sem a cobrança no Asaas.</summary>
    private async Task<CompraDePagamento> NovaRenovacaoAsync(Assinatura assinatura, DateTime agora, CancellationToken ct)
    {
        var contrato = assinatura.FormaAtiva!.Compra;
        var origem = await db.ComprasDePagamento.AsNoTracking().FirstOrDefaultAsync(c => c.Codigo == contrato, ct);
        var usuario = assinatura.Usuario!;
        return new CompraDePagamento
        {
            Codigo = RegrasDosPagamentos.NovoCodigo(), Gateway = RegrasDosPagamentos.Asaas, Email = origem?.Email ?? RegrasDoEmail.Destinatario(usuario),
            Nome = origem?.Nome ?? usuario.Nome, Documento = origem?.Documento ?? string.Empty, Telefone = origem?.Telefone ?? string.Empty,
            Plano = assinatura.Plano, Periodicidade = assinatura.Periodicidade, Valor = assinatura.Valor, Forma = FormasDePagamentoV1.Pix,
            ClienteExterno = assinatura.ClienteExterno, Recorrente = true, AssinaturaId = assinatura.Id, RenovaDeUtc = assinatura.PeriodoAteUtc,
            CriadaEmUtc = agora, AtualizadaEmUtc = agora,
        };
    }

    public async Task<int> ProcessarAsync(CancellationToken ct)
    {
        var avisos = await AvisarAsync(null, ct);

        var corte = Agora.AddDays(-Math.Max(0, Tolerancia));
        var vencidas = await db.Assinaturas.Where(a => a.Situacao == SituacoesDaAssinaturaV1.Ativa && a.PeriodoAteUtc != null && a.PeriodoAteUtc <= corte)
            .ExecuteUpdateAsync(s => s.SetProperty(a => a.Situacao, SituacoesDaAssinaturaV1.Vencida).SetProperty(a => a.AtualizadaEmUtc, Agora), ct);
        if (vencidas > 0)
            log.LogInformation("{Quantas} assinatura(s) venceram sem pagamento.", vencidas);

        await LimparNoAsaasAsync(null, ct);
        return avisos;
    }

    /// <summary>
    /// Os avisos do Pix que cabem agora. O aviso é gravado com o pedido do e-mail, na mesma transação e com um índice único por
    /// período: reiniciar a API não repete, e cair depois de gravar não perde — o reenvio dos e-mails o entrega.
    /// </summary>
    private async Task<int> AvisarAsync(long? assinaturaId, CancellationToken ct)
    {
        var agora = relogio.GetUtcNow();
        var dias = Math.Max(0, renovacao.Value.DiasDoAviso);
        var limite = agora.UtcDateTime.AddDays(dias + 1);
        var perto = await db.Assinaturas.AsNoTracking()
            .Where(a => (assinaturaId == null || a.Id == assinaturaId) && a.Situacao == SituacoesDaAssinaturaV1.Ativa && a.PeriodoAteUtc != null && a.PeriodoAteUtc <= limite
                && a.Formas.Any(f => f.FimEmUtc == null && f.Forma == FormasDePagamentoV1.Pix)
                && !a.Usuario!.BloqueadoPeloAdmin && a.Usuario.LicencaRevogadaEmUtc == null)
            .OrderBy(a => a.PeriodoAteUtc).Select(a => new { a.Id, a.UsuarioId, Fim = a.PeriodoAteUtc!.Value }).ToListAsync(ct);

        var pedidos = 0;
        foreach (var item in perto)
        {
            if (ct.IsCancellationRequested)
                break;
            if (RegrasDaAssinatura.AvisoDevido(item.Fim, agora, dias, Tolerancia) is not { } tipo
                || await db.AvisosDaAssinatura.AnyAsync(a => a.AssinaturaId == item.Id && a.PeriodoAteUtc == item.Fim && a.Tipo == tipo, ct))
                continue;
            if (await PedirAvisoAsync(item.Id, item.UsuarioId, item.Fim, tipo, ct))
                pedidos++;
        }

        return pedidos;
    }

    private async Task<bool> PedirAvisoAsync(long assinaturaId, int usuarioId, DateTime fim, string tipo, CancellationToken ct)
    {
        RegistroDeEmail envio;
        try
        {
            await using var transacao = await db.Database.BeginTransactionAsync(ct);
            await DadosDaAssinatura.TrancarContaAsync(db, usuarioId, ct);
            // Relida com a conta trancada: o pagamento ou o cancelamento que chegou agora vence o aviso.
            var usuario = await db.Assinaturas.Where(a => a.Id == assinaturaId && a.Situacao == SituacoesDaAssinaturaV1.Ativa && a.PeriodoAteUtc == fim)
                .Select(a => a.Usuario).SingleOrDefaultAsync(ct);
            if (usuario is null)
                return false;
            db.AvisosDaAssinatura.Add(new AvisoDaAssinatura { AssinaturaId = assinaturaId, PeriodoAteUtc = fim, Tipo = tipo, CriadoEmUtc = Agora });
            envio = envios.Registrar(usuario, tipo);
            await db.SaveChangesAsync(ct);
            await transacao.CommitAsync(ct);
        }
        catch (DbUpdateException)
        {
            db.ChangeTracker.Clear();
            // Outra instância pediu o mesmo aviso: o índice único decidiu. Outra falha do banco sobe, e a próxima volta tenta de novo.
            if (await db.AvisosDaAssinatura.AnyAsync(a => a.AssinaturaId == assinaturaId && a.PeriodoAteUtc == fim && a.Tipo == tipo, ct))
                return false;
            throw;
        }

        await envios.EntregarAsync(envio);
        return true;
    }

    /// <summary>
    /// As assinaturas do cartão que foram trocadas ou estornadas: enquanto existirem no Asaas, ele cobra. Tenta até conseguir, e as que
    /// mais falharam ficam por último, para não segurar as outras.
    /// </summary>
    private async Task RemoverAssinaturasAsync(long? assinaturaId, CancellationToken ct)
    {
        foreach (var forma in await db.FormasDaAssinatura.AsNoTracking()
            .Where(f => f.RemocaoPedidaEmUtc != null && f.AssinaturaExterna != string.Empty && (assinaturaId == null || f.AssinaturaId == assinaturaId))
            .OrderBy(f => f.TentativasDeRemocao).ThenBy(f => f.RemocaoPedidaEmUtc).Take(Lote).ToListAsync(ct))
        {
            try
            {
                await asaas.RemoverAssinaturaAsync(forma.AssinaturaExterna, ct);
                await db.FormasDaAssinatura.Where(f => f.Id == forma.Id).ExecuteUpdateAsync(
                    s => s.SetProperty(f => f.RemocaoPedidaEmUtc, (DateTime?)null).SetProperty(f => f.TentativasDeRemocao, 0).SetProperty(f => f.ErroDaRemocao, string.Empty), ct);
                log.LogInformation("Assinatura {Externa} removida no Asaas.", forma.AssinaturaExterna);
            }
            catch (ErroDoAsaas ex)
            {
                await GuardarErroAsync(forma.Id, ex, ct);
                log.LogError("A assinatura {Externa} ainda não foi removida no Asaas ({Status}): {Mensagem} Ela pode cobrar em dobro; nova tentativa na próxima volta.",
                    forma.AssinaturaExterna, ex.Status, ex.Message);
            }
        }
    }

    /// <summary>
    /// As cobranças Pix de renovação e as páginas do cartão que não valem mais (de uma assinatura, ou todas): saem do Asaas, e a compra
    /// fica cancelada.
    /// </summary>
    private async Task RemoverCobrancasAsync(long? assinaturaId, CancellationToken ct)
    {
        foreach (var compra in await db.ComprasDePagamento.AsNoTracking()
            .Where(c => c.RemocaoPedidaEmUtc != null && (assinaturaId == null || c.AssinaturaId == assinaturaId)).OrderBy(c => c.RemocaoPedidaEmUtc).Take(Lote).ToListAsync(ct))
        {
            try
            {
                if (compra is { TrocaId: not null, CobrancaExterna.Length: 0 })
                {
                    if (compra.CheckoutExterno.Length > 0)
                        await asaas.CancelarCheckoutAsync(compra.CheckoutExterno, ct);
                    await CancelarCompraAsync(compra.Id, ct);
                    continue;
                }

                // Sem o id, a API pode ter caído entre criar a cobrança e gravá-la: o código da compra a encontra.
                var cobranca = compra.CobrancaExterna.Length > 0 ? compra.CobrancaExterna : (await asaas.CobrancaPorReferenciaAsync(compra.Codigo, ct))?.Id;
                if (cobranca is not null)
                    await asaas.RemoverCobrancaAsync(cobranca, ct);
            }
            catch (ErroDoAsaas ex) when (!ex.Definitivo)
            {
                log.LogWarning("A cobrança {Cobranca} ainda não foi removida no Asaas ({Status}): {Mensagem}", compra.CobrancaExterna, ex.Status, ex.Message);
                continue;
            }
            catch (ErroDoAsaas ex)
            {
                // A que o Asaas não deixa remover (já paga, por exemplo) não é tentada para sempre: o webhook diz o que houve com ela.
                log.LogWarning("O Asaas recusou remover a cobrança {Cobranca} ({Status}): {Mensagem}", compra.CobrancaExterna, ex.Status, ex.Message);
                await db.ComprasDePagamento.Where(c => c.Id == compra.Id).ExecuteUpdateAsync(s => s.SetProperty(c => c.RemocaoPedidaEmUtc, (DateTime?)null), ct);
                continue;
            }

            await CancelarCompraAsync(compra.Id, ct);
        }
    }

    private async Task CancelarCompraAsync(long compraId, CancellationToken ct)
    {
        await db.ComprasDePagamento.Where(c => c.Id == compraId && (c.Situacao == SituacoesDaCompraV1.Pendente || c.Situacao == SituacoesDaCompraV1.Vencida))
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.Situacao, SituacoesDaCompraV1.Cancelada).SetProperty(c => c.AtualizadaEmUtc, Agora), ct);
        await db.ComprasDePagamento.Where(c => c.Id == compraId).ExecuteUpdateAsync(s => s.SetProperty(c => c.RemocaoPedidaEmUtc, (DateTime?)null), ct);
    }

    private async Task<ResultadoDoGateway<AssinaturaDaContaV1>> ResumoAsync(int usuarioId, CancellationToken ct)
        => ResultadoDoGateway<AssinaturaDaContaV1>.Ok(
            (await DadosDaAssinatura.ResumoAsync(db, usuarioId, relogio.GetUtcNow(), Tolerancia, Math.Max(0, renovacao.Value.DiasDoAviso), ct))!);

    private static ResultadoDoGateway<T> SemAssinatura<T>() where T : class
        => Falha<T>(FalhaNoGateway.NaoEncontrado, "Você não tem uma assinatura. A compra feita antes das assinaturas vale até o fim do período pago e não renova sozinha.",
            CodigosDaAssinaturaV1.SemAssinatura);

    private static ResultadoDoGateway<T> Falha<T>(FalhaNoGateway falha, string mensagem, string? codigo = null) where T : class
        => ResultadoDoGateway<T>.Falhou(falha, mensagem, codigo);

    private static string Cortar(string? texto, int tamanho)
    {
        var limpo = (texto ?? string.Empty).Trim();
        return limpo.Length <= tamanho ? limpo : limpo[..tamanho];
    }
}
