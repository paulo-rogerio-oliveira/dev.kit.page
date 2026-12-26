using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace DevKitPage.Infrastructure;

/// <summary>
/// O webhook do Asaas e a assinatura que ele mantém (assinaturas-e-leads, item 3). O pagamento confirmado ativa a conta pela MESMA
/// aprovação do aviso genérico (<see cref="AprovarAsync"/>), com a mesma idempotência por id do evento, e cria ou estende a
/// assinatura. No cartão, a cobrança de cada renovação vira uma compra própria: é a compra, e não o evento, que só é paga uma vez
/// (o <c>CONFIRMED</c> e o <c>RECEIVED</c> são dois eventos da mesma cobrança). Nada depende da ordem de chegada: cada evento acha a
/// compra pelo que ele traz e, faltando, pelo que o Asaas responde da assinatura.
/// </summary>
public sealed partial class Pagamentos
{
    public async Task<bool> ProcessarDoAsaasAsync(EventoDoAsaas recebido, CancellationToken ct)
    {
        // A consulta ao Asaas vem ANTES da transação: nenhuma trava do banco espera a rede.
        var evento = await CompletarAsync(recebido, ct);
        var tipo = evento.Event ?? string.Empty;
        return await RegistrarEventoAsync(evento.Id ?? string.Empty, tipo, agora => evento switch
        {
            { Payment: { } cobranca } => CobrancaAsync(tipo, cobranca, agora, ct),
            { Subscription: { } assinatura } => AssinaturaDoAsaasAsync(tipo, assinatura, agora, ct),
            { Checkout: { } checkout } => CheckoutDoAsaasAsync(tipo, checkout, agora, ct),
            _ => Task.FromResult<RegistroDeEmail?>(null),
        }, ct);
    }

    /// <summary>
    /// O evento de uma assinatura que ainda não se sabe de qual compra é: pergunta ao Asaas o <c>externalReference</c> e a sessão do
    /// checkout dela. O Asaas fora do ar, ou recusando a chave, sobe como erro — ele reenvia o evento que não teve 2xx, e a compra
    /// paga não se perde. Vale para toda cobrança, até a só criada: sem a consulta, ela seria ligada pelo cliente e pelo valor.
    /// </summary>
    private async Task<EventoDoAsaas> CompletarAsync(EventoDoAsaas evento, CancellationToken ct)
    {
        var id = Limpo(evento.Payment?.Subscription ?? evento.Subscription?.Id);
        var tratado = evento.Payment is not null
            || evento.Event is EventosDoAsaas.AssinaturaCriada or EventosDoAsaas.AssinaturaRemovida or EventosDoAsaas.AssinaturaInativada;
        if (id.Length == 0 || !tratado || !opcoesDoAsaas.Value.Configurado)
            return evento;
        var referencia = evento.Payment?.ExternalReference ?? evento.Subscription?.ExternalReference;
        var sessao = evento.Payment?.CheckoutSession ?? evento.Subscription?.CheckoutSession;
        if (await PelaCobranca(evento.Payment?.Id).AnyAsync(ct) || await OrigemAsync(id, referencia, sessao, ct) is not null)
            return evento;

        AssinaturaNoAsaas? lida;
        try
        {
            lida = await asaas.AssinaturaAsync(id, ct);
        }
        catch (ErroDoAsaas ex) when (ex.Definitivo)
        {
            log.LogWarning("A assinatura {Assinatura} do evento {Evento} não pôde ser consultada no Asaas ({Status}).", id, evento.Event, ex.Status);
            return evento;
        }

        return lida is null ? evento : evento with
        {
            Payment = evento.Payment is { } p ? p with { ExternalReference = lida.ReferenciaExterna ?? p.ExternalReference, CheckoutSession = lida.Checkout ?? p.CheckoutSession } : null,
            Subscription = evento.Subscription is { } s ? s with { ExternalReference = lida.ReferenciaExterna ?? s.ExternalReference, CheckoutSession = lida.Checkout ?? s.CheckoutSession } : null,
        };
    }

    private async Task<RegistroDeEmail?> CobrancaAsync(string tipo, CobrancaNoEventoDoAsaas cobranca, DateTime agora, CancellationToken ct)
    {
        var assinatura = Limpo(cobranca.Subscription);
        var compra = assinatura.Length > 0
            ? await CompraDaAssinaturaAsync(tipo, assinatura, cobranca, agora, ct)
            : await CompraDaCobrancaAsync(cobranca, ct);
        if (compra is null)
        {
            // Uma cobrança que não é desta API (a mesma conta Asaas usada por outro sistema), ou que ainda não muda nada aqui.
            log.LogInformation("Webhook do Asaas {Evento} da cobrança {Cobranca} sem compra a atualizar: ignorado.", tipo, cobranca.Id);
            return null;
        }

        if (compra.Forma == FormasDePagamentoV1.Cartao)
        {
            // A página do Asaas pode cadastrar outro cliente: o Pix de uma troca futura cobra de quem pagou.
            if (Limpo(cobranca.Customer) is { Length: > 0 } cliente)
                compra.ClienteExterno = Cortar(cliente, 100);
            if (Uri.TryCreate(cobranca.InvoiceUrl, UriKind.Absolute, out var fatura) && fatura.Scheme == Uri.UriSchemeHttps && cobranca.InvoiceUrl!.Length <= 500)
                compra.UrlDaFatura = cobranca.InvoiceUrl;
            // O cartão novo passa a valer antes de o pagamento estender o período: a renovação já é dele. Qualquer cobrança da assinatura
            // dele decide: a que cobrou na hora pode não ser a primeira que o Asaas avisou.
            if (Sinal(tipo) is { } sinal && await PaginaDaTrocaAsync(compra, ct) is { } pagina)
                await ConfirmarTrocaAsync(pagina, sinal, cobranca.CreditCard, agora, ct);
        }

        var antes = compra.Situacao;
        if (RegrasDosPagamentos.SituacaoDepoisDe(tipo, antes) is { } nova)
        {
            log.LogInformation("Compra {Compra}: {Antes} → {Depois} pelo {Evento}.", compra.Codigo, antes, nova, tipo);
            compra.Situacao = nova;
            compra.AtualizadaEmUtc = agora;
            if (nova == SituacoesDaCompraV1.Paga)
                return await PagarAsync(compra, cobranca, agora, ct);
            if (nova == SituacoesDaCompraV1.Estornada && antes == SituacoesDaCompraV1.Paga)
                await EstornarAsync(compra, agora, ct);
        }

        return EventosDoAsaas.NaoPassou(tipo) && compra.Situacao is SituacoesDaCompraV1.Pendente or SituacoesDaCompraV1.Vencida
            ? await AvisarCartaoRecusadoAsync(compra, agora, ct)
            : null;
    }

    /// <summary>
    /// O pagamento: a conta (nova, de teste ou individual) no plano comprado até o fim do período, a assinatura e o e-mail. A
    /// renovação paga com acesso conta do fim do período atual; sem acesso, do pagamento.
    /// </summary>
    private async Task<RegistroDeEmail?> PagarAsync(CompraDePagamento compra, CobrancaNoEventoDoAsaas cobranca, DateTime agora, CancellationToken ct)
    {
        compra.PagaEmUtc = agora;
        compra.RemocaoPedidaEmUtc = null;
        Assinatura? renovada = null;
        if (compra.AssinaturaId is { } id)
        {
            var dono = await db.Assinaturas.Where(a => a.Id == id).Select(a => a.UsuarioId).SingleAsync(ct);
            await DadosDaAssinatura.TrancarContaAsync(db, dono, ct);
            renovada = await db.Assinaturas.Include(a => a.Formas).SingleAsync(a => a.Id == id, ct);
        }

        var inicio = renovada is null ? (DateTime?)null
            : RegrasDaAssinatura.InicioDaRenovacao(renovada.PeriodoAteUtc, agora,
                RegrasDoPeriodoPago.Tolerancia(renovada.Situacao == SituacoesDaAssinaturaV1.Cancelada, licencas.Value.ToleranciaDoPagamentoDias));
        var aprovada = await AprovarAsync(new DadosDoAvisoV1(compra.Email, compra.Nome, compra.ClienteExterno, compra.Plano, compra.Periodicidade), agora, ct,
            renovada?.UsuarioId, inicio);
        compra.Ativacao = aprovada?.Ativada == true ? AtivacoesDaCompraV1.Ativada : AtivacoesDaCompraV1.SemAtivacao;
        if (aprovada is null)
            return null;
        if (renovada is not null)
        {
            await EstenderAsync(renovada, compra, aprovada, cobranca, agora, ct);
            return RegistrarAprovacao(aprovada);
        }

        // Só a compra nova é uma etapa do lead: a renovação não.
        _etapasDoEvento.Add(new AtoDoLead(compra.Email, EtapasDoLeadV1.Comprou));
        if (compra.Recorrente)
            await AssinarAsync(compra, aprovada, cobranca, agora, ct);
        return RegistrarAprovacao(aprovada);
    }

    /// <summary>
    /// A renovação paga: o período novo e a assinatura de volta a ativa. A cancelada continua cancelada — o pagamento que já estava a
    /// caminho soma o período, e só uma compra nova volta a assinar.
    /// </summary>
    private async Task EstenderAsync(Assinatura assinatura, CompraDePagamento compra, CompraAprovada aprovada, CobrancaNoEventoDoAsaas cobranca, DateTime agora, CancellationToken ct)
    {
        if (aprovada.PeriodoGravado)
            assinatura.PeriodoAteUtc = RegrasDaAssinatura.FimDoPeriodo(aprovada.Comprador, assinatura.Plano);
        assinatura.AtualizadaEmUtc = agora;
        if (assinatura.Situacao == SituacoesDaAssinaturaV1.Cancelada)
            RegrasDaAssinatura.EncerrarRenovacao(aprovada.Comprador, aprovada.Comprador.Empresa, assinatura.CanceladaEmUtc ?? agora);
        else
            assinatura.Situacao = SituacoesDaAssinaturaV1.Ativa;
        if (assinatura.FormaAtiva is { Forma: FormasDePagamentoV1.Cartao } cartao)
        {
            var outraForma = cartao.AssinaturaExterna != compra.AssinaturaExterna;
            if (!outraForma)
                GravarCartao(cartao, cobranca.CreditCard);
            // O período foi pago por outra forma, ou pela primeira cobrança do cartão novo, que pode ter vindo em outro dia: a próxima
            // vai para o fim novo.
            if (assinatura.Situacao == SituacoesDaAssinaturaV1.Ativa && (outraForma || await PrimeiraPagaDaTrocaAsync(compra, ct)))
            {
                cartao.AjustePedidoEmUtc = agora;
                _assinaturaAAcompanhar = assinatura.Id;
            }
        }

        await DadosDaAssinatura.EncerrarCobrancasAsync(db, assinatura.Id, compra.Id, agora, ct);
        // A página aberta de uma troca cobraria o período que acabou de ser pago: ela é refeita.
        if (await db.TrocasDeForma.AnyAsync(t => t.AssinaturaId == assinatura.Id && t.EncerradaEmUtc == null, ct))
            _assinaturaAAcompanhar = assinatura.Id;
    }

    /// <summary>
    /// A primeira cobrança paga do cartão que uma troca contratou, seja a da página ou outra: a ordem em que o Asaas avisa as cobranças
    /// não diz qual delas ele cobrou primeiro.
    /// </summary>
    private async Task<bool> PrimeiraPagaDaTrocaAsync(CompraDePagamento compra, CancellationToken ct)
        => await PaginaDaTrocaAsync(compra, ct) is not null
           && !await db.ComprasDePagamento.AnyAsync(c => c.AssinaturaExterna == compra.AssinaturaExterna && c.Codigo != compra.Codigo && c.PagaEmUtc != null, ct);

    /// <summary>
    /// A compra que contrata a assinatura, nova ou de volta: o plano, o valor e a forma passam a ser os dela. A forma anterior vai
    /// para o histórico e, se era um cartão, a rotina a remove no Asaas — duas assinaturas cobrariam em dobro. A compra no Pix que não
    /// mudou a conta (a de uma empresa) não vira assinatura; a do cartão vira, porque o Asaas vai cobrar de novo e a pessoa precisa
    /// poder cancelar.
    /// </summary>
    private async Task AssinarAsync(CompraDePagamento compra, CompraAprovada aprovada, CobrancaNoEventoDoAsaas cobranca, DateTime agora, CancellationToken ct)
    {
        if (!aprovada.PeriodoGravado && compra.Forma != FormasDePagamentoV1.Cartao)
            return;
        var comprador = aprovada.Comprador;
        var assinatura = comprador.Id == 0 ? null : await db.Assinaturas.Include(a => a.Formas).FirstOrDefaultAsync(a => a.UsuarioId == comprador.Id, ct);
        if (assinatura is null)
        {
            assinatura = new Assinatura { Usuario = comprador, CriadaEmUtc = agora };
            db.Assinaturas.Add(assinatura);
        }

        assinatura.Plano = compra.Plano;
        assinatura.Periodicidade = compra.Periodicidade;
        assinatura.Valor = compra.Valor;
        assinatura.ClienteExterno = compra.ClienteExterno;
        assinatura.Situacao = SituacoesDaAssinaturaV1.Ativa;
        assinatura.PeriodoAteUtc = aprovada.PeriodoGravado ? RegrasDaAssinatura.FimDoPeriodo(comprador, compra.Plano) : null;
        assinatura.CanceladaEmUtc = null;
        assinatura.CanceladaPor = string.Empty;
        assinatura.MotivoDoCancelamento = string.Empty;
        assinatura.AtualizadaEmUtc = agora;

        var forma = assinatura.FormaAtiva;
        if (forma is null || forma.Forma != compra.Forma || forma.AssinaturaExterna != compra.AssinaturaExterna)
        {
            if (forma is not null)
            {
                forma.FimEmUtc = agora;
                if (forma.AssinaturaExterna.Length > 0)
                    forma.RemocaoPedidaEmUtc = agora;
                // O índice único só aceita uma forma ativa: a anterior é encerrada no banco antes de a nova entrar.
                await db.SaveChangesAsync(ct);
            }

            forma = new FormaDaAssinatura { Forma = compra.Forma, AssinaturaExterna = compra.AssinaturaExterna, InicioEmUtc = agora };
            assinatura.Formas.Add(forma);
        }

        forma.Compra = compra.Codigo;
        GravarCartao(forma, cobranca.CreditCard);
        if (assinatura.Id > 0)
        {
            await DadosDaAssinatura.EncerrarCobrancasAsync(db, assinatura.Id, compra.Id, agora, ct);
            await EncerrarTrocaAsync(assinatura.Id, agora, ct);
        }
    }

    /// <summary>Só a bandeira e os quatro últimos dígitos, quando o evento os traz.</summary>
    private static void GravarCartao(FormaDaAssinatura forma, CartaoNoEventoDoAsaas? cartao)
    {
        if (forma.Forma != FormasDePagamentoV1.Cartao)
            return;
        if (RegrasDosPagamentos.FinalDoCartao(cartao?.CreditCardNumber) is { Length: > 0 } final)
            forma.FinalDoCartao = final;
        if (RegrasDosPagamentos.BandeiraDoCartao(cartao?.CreditCardBrand) is { Length: > 0 } bandeira)
            forma.BandeiraDoCartao = bandeira;
    }

    /// <summary>
    /// O estorno feito no painel do Asaas encerra o acesso daquela compra na hora e, se ela é da forma que renova hoje, cancela a
    /// assinatura: a rotina remove a do cartão no Asaas. O da compra que outra já substituiu só tira o período dela, e a assinatura
    /// segue. O de uma compra cujo período já passou não muda nada.
    /// </summary>
    private async Task EstornarAsync(CompraDePagamento compra, DateTime agora, CancellationToken ct)
    {
        var id = compra.AssinaturaId is { } daRenovacao
            ? await db.Assinaturas.Where(a => a.Id == daRenovacao).Select(a => (int?)a.UsuarioId).FirstOrDefaultAsync(ct)
            : await db.Usuarios.Where(u => u.Email == compra.Email || u.Login == compra.Email).Select(u => (int?)u.Id).FirstOrDefaultAsync(ct);
        if (id is null)
            return;
        await DadosDaAssinatura.TrancarContaAsync(db, id.Value, ct);
        var usuario = await db.Usuarios.Include(u => u.Empresa).SingleAsync(u => u.Id == id, ct);
        var assinatura = await db.Assinaturas.Include(a => a.Formas).FirstOrDefaultAsync(a => a.UsuarioId == id, ct);
        var pagas = await db.ComprasDePagamento.AsNoTracking()
            .Where(c => c.Email == compra.Email && c.PagaEmUtc != null && (c.Situacao == SituacoesDaCompraV1.Paga || c.Id == compra.Id)).ToListAsync(ct);
        var encerrou = RegrasDaAssinatura.Estornar(usuario, compra, pagas, agora);
        // A assinatura sem período é a do cartão numa conta de empresa: não há acesso a tirar, mas a próxima cobrança não pode vir.
        if (!encerrou && assinatura is not { PeriodoAteUtc: null })
            return;

        if (assinatura is not null)
        {
            if (assinatura.PeriodoAteUtc is not null)
                assinatura.PeriodoAteUtc = RegrasDaAssinatura.FimDoPeriodo(usuario, assinatura.Plano);
            // A cobrança em aberto é do período que acabou de mudar: a renovação gera outra, e as duas não podem ficar a pagar.
            await DadosDaAssinatura.EncerrarCobrancasAsync(db, assinatura.Id, compra.Id, agora, ct);
            // Trocar a forma não é comprar de novo: a compra que contratou é a da forma mais antiga da cadeia de trocas.
            var trocadas = RegrasDaTroca.FormasTrocadas(assinatura, await db.TrocasDeForma.AsNoTracking().Where(t => t.AssinaturaId == assinatura.Id && t.ParaFormaId != null).ToListAsync(ct));
            var contrato = (trocadas.Count > 0 ? trocadas[^1] : assinatura.FormaAtiva)?.Compra;
            var contratada = await db.ComprasDePagamento.Where(c => c.Codigo == contrato).Select(c => c.PagaEmUtc).FirstOrDefaultAsync(ct);
            if (assinatura.Situacao != SituacoesDaAssinaturaV1.Cancelada && RegrasDaAssinatura.DaFormaAtiva(assinatura, compra, contratada, trocadas))
            {
                RegrasDaAssinatura.Cancelar(assinatura, usuario, usuario.Empresa, agora, RegrasDaAssinatura.CanceladaPeloEstorno, string.Empty);
                CancelouNoLead(usuario);
                if (assinatura.FormaAtiva is { AssinaturaExterna.Length: > 0 } cartao)
                    cartao.RemocaoPedidaEmUtc = agora;
                await DadosDaAssinatura.RevogarLinksAsync(db, assinatura.Id, agora, ct);
                await EncerrarTrocaAsync(assinatura.Id, agora, ct);
            }
            else if (await db.TrocasDeForma.AnyAsync(t => t.AssinaturaId == assinatura.Id && t.EncerradaEmUtc == null, ct))
            {
                // O período mudou com a página do cartão aberta: ela é refeita com a data de agora.
                _assinaturaAAcompanhar = assinatura.Id;
            }
        }

        if (encerrou && assinatura is null or { Situacao: SituacoesDaAssinaturaV1.Cancelada })
        {
            RegrasDaAssinatura.EncerrarRenovacao(usuario, usuario.Empresa, agora);
            CancelouNoLead(usuario);
        }

        log.LogInformation("Estorno da compra {Compra}: o acesso do usuário {Usuario} vai até {Ate:O}.", compra.Codigo, usuario.Id, usuario.PagoAteUtc);
    }

    /// <summary>
    /// A renovação que não passou no cartão: um e-mail por período, com a fatura para pagar e a conta para trocar a forma. O mesmo
    /// cartão pode gerar mais de um evento (a recusa e, depois, o vencimento).
    /// </summary>
    private async Task<RegistroDeEmail?> AvisarCartaoRecusadoAsync(CompraDePagamento compra, DateTime agora, CancellationToken ct)
    {
        if (compra.Forma != FormasDePagamentoV1.Cartao || compra.AssinaturaId is not { } id)
            return null;
        var assinatura = await db.Assinaturas.Include(a => a.Usuario).Include(a => a.Formas).SingleAsync(a => a.Id == id, ct);
        if (assinatura.Situacao == SituacoesDaAssinaturaV1.Cancelada || assinatura.FormaAtiva?.AssinaturaExterna != compra.AssinaturaExterna)
            return null;
        var periodo = assinatura.PeriodoAteUtc ?? compra.CriadaEmUtc;
        if (await db.AvisosDaAssinatura.AnyAsync(a => a.AssinaturaId == id && a.PeriodoAteUtc == periodo && a.Tipo == TiposDeEmailV1.CartaoRecusado, ct))
            return null;
        db.AvisosDaAssinatura.Add(new AvisoDaAssinatura { AssinaturaId = id, PeriodoAteUtc = periodo, Tipo = TiposDeEmailV1.CartaoRecusado, CriadoEmUtc = agora });
        return envios.Registrar(assinatura.Usuario!, TiposDeEmailV1.CartaoRecusado);
    }

    /// <summary>
    /// <c>SUBSCRIPTION_*</c>: a criada liga a assinatura do Asaas à compra; a removida ou inativada fora daqui, no painel do Asaas,
    /// marca o cancelamento e avisa. A que esta API removeu já está cancelada, ou no histórico, e não faz nada.
    /// </summary>
    private async Task<RegistroDeEmail?> AssinaturaDoAsaasAsync(string tipo, AssinaturaNoEventoDoAsaas evento, DateTime agora, CancellationToken ct)
    {
        var id = Limpo(evento.Id);
        if (id.Length == 0)
            return null;
        if (tipo == EventosDoAsaas.AssinaturaCriada)
        {
            if (await LigarAFormaAsync(id, evento, agora, ct) is not { } contratou)
                log.LogInformation("Webhook do Asaas {Evento} da assinatura {Assinatura} sem compra correspondente: ignorado.", tipo, id);
            else
                await ConfirmarTrocaAsync(contratou, SinalDoCartaoNovo.Criado, null, agora, ct);
            return null;
        }

        if (tipo is not (EventosDoAsaas.AssinaturaRemovida or EventosDoAsaas.AssinaturaInativada))
            return null;

        var formas = db.FormasDaAssinatura.AsNoTracking().Where(f => f.AssinaturaExterna == id).OrderByDescending(f => f.Id)
            .Select(f => new { f.AssinaturaId, f.FimEmUtc, f.Assinatura!.UsuarioId });
        var forma = await formas.FirstOrDefaultAsync(ct);
        if (forma is null)
        {
            if (await LigarAFormaAsync(id, evento, agora, ct) is not { } origem)
                return null;
            await db.SaveChangesAsync(ct);
            forma = await formas.FirstOrDefaultAsync(ct);
            if (forma is null)
            {
                // Removida antes de o pagamento chegar: ele ainda vale pelo período, mas não contrata uma assinatura que não existe mais.
                origem.Recorrente = false;
                if (origem.TrocaId is not null)
                    await PerderCartaoNovoAsync(origem, agora, ct);
                return null;
            }
        }

        if (forma.FimEmUtc is not null)
            return null;
        await DadosDaAssinatura.TrancarContaAsync(db, forma.UsuarioId, ct);
        var assinatura = await db.Assinaturas.Include(a => a.Formas).Include(a => a.Usuario!.Empresa).SingleAsync(a => a.Id == forma.AssinaturaId, ct);
        if (assinatura.Situacao == SituacoesDaAssinaturaV1.Cancelada || assinatura.FormaAtiva?.AssinaturaExterna != id || await ConcluirNoPixAsync(assinatura, agora, ct))
            return null;
        await EncerrarTrocaAsync(assinatura.Id, agora, ct);
        RegrasDaAssinatura.Cancelar(assinatura, assinatura.Usuario!, assinatura.Usuario!.Empresa, agora, RegrasDaAssinatura.CanceladaNoAsaas, string.Empty);
        CancelouNoLead(assinatura.Usuario!);
        log.LogInformation("Assinatura {Assinatura} cancelada pelo {Evento} do Asaas ({Externa}).", assinatura.Id, tipo, id);
        return envios.Registrar(assinatura.Usuario!, TiposDeEmailV1.Cancelamento);
    }

    /// <summary>
    /// Liga a assinatura do Asaas à compra e à forma contratada por ela. O pagamento pode ter chegado antes, sem dizer a
    /// assinatura: a forma ganha o id agora — e a remoção, se já foi trocada por outra.
    /// </summary>
    private async Task<CompraDePagamento?> LigarAFormaAsync(string id, AssinaturaNoEventoDoAsaas evento, DateTime agora, CancellationToken ct)
    {
        var origem = await LigarAsync(id, evento.ExternalReference, evento.CheckoutSession, evento.Customer, evento.Value, ct);
        if (origem is not null && await db.FormasDaAssinatura.FirstOrDefaultAsync(
                f => f.Compra == origem.Codigo && f.Forma == FormasDePagamentoV1.Cartao && f.AssinaturaExterna == string.Empty, ct) is { } semId)
        {
            semId.AssinaturaExterna = id;
            if (semId.FimEmUtc is not null)
                semId.RemocaoPedidaEmUtc = agora;
            if (origem.TrocaId is not null)
                _assinaturaAAcompanhar = origem.AssinaturaId;
        }

        return origem;
    }

    /// <summary><c>CHECKOUT_*</c>: a página do cartão que expirou ou foi cancelada encerra a compra ainda pendente. O pago não ativa nada: quem ativa é a cobrança.</summary>
    private async Task<RegistroDeEmail?> CheckoutDoAsaasAsync(string tipo, CheckoutNoEventoDoAsaas checkout, DateTime agora, CancellationToken ct)
    {
        if (await TrancarAsync(await OrigemAsync(string.Empty, checkout.ExternalReference, checkout.Id, ct), ct) is not { } compra)
            return null;
        if (tipo == EventosDoAsaas.CheckoutPago && Limpo(checkout.Customer) is { Length: > 0 } cliente)
            compra.ClienteExterno = Cortar(cliente, 100);
        var nova = tipo switch
        {
            EventosDoAsaas.CheckoutExpirado => SituacoesDaCompraV1.Vencida,
            EventosDoAsaas.CheckoutCancelado => SituacoesDaCompraV1.Cancelada,
            _ => compra.Situacao,
        };
        if (compra.Situacao == SituacoesDaCompraV1.Pendente && nova != compra.Situacao)
        {
            compra.Situacao = nova;
            compra.AtualizadaEmUtc = agora;
        }

        if (tipo == EventosDoAsaas.CheckoutPago)
            await ConfirmarTrocaAsync(compra, SinalDoCartaoNovo.Contratado, null, agora, ct);
        else if (tipo is EventosDoAsaas.CheckoutExpirado or EventosDoAsaas.CheckoutCancelado)
            await LargarPaginaAsync(compra, tipo == EventosDoAsaas.CheckoutExpirado ? SituacoesDaTrocaV1.Expirada : SituacoesDaTrocaV1.Desistida, agora, ct);
        return null;
    }

    /// <summary>
    /// A compra de uma cobrança da assinatura: a que já a conhece; a que a contratou, na primeira cobrança; ou uma nova, quando é a
    /// renovação. A trava na compra que contratou decide a corrida de dois eventos da mesma cobrança.
    /// </summary>
    private async Task<CompraDePagamento?> CompraDaAssinaturaAsync(string tipo, string assinatura, CobrancaNoEventoDoAsaas cobranca, DateTime agora, CancellationToken ct)
    {
        var id = Limpo(cobranca.Id);
        if (id.Length == 0)
            return null;
        if (await PelaCobranca(id).FirstOrDefaultAsync(ct) is { } conhecida)
            return await TrancarAsync(conhecida, ct);
        if (await LigarAsync(assinatura, cobranca.ExternalReference, cobranca.CheckoutSession, cobranca.Customer, cobranca.Value, ct) is not { } origem)
            return null;
        if (await PelaCobranca(id).FirstOrDefaultAsync(ct) is { } doOutroEvento)
            return await TrancarAsync(doOutroEvento, ct);
        if (origem.CobrancaExterna.Length == 0)
        {
            origem.CobrancaExterna = Cortar(id, 100);
            return origem;
        }

        // A renovação só é gravada quando algo acontece com ela: o Asaas cria a cobrança seguinte semanas antes.
        if (!EventosDoAsaas.Paga(tipo) && !EventosDoAsaas.NaoPassou(tipo) && tipo != EventosDoAsaas.PagamentoEstornado)
            return null;
        var contrato = await db.FormasDaAssinatura.AsNoTracking().Where(f => f.AssinaturaExterna == assinatura).OrderByDescending(f => f.Id)
            .Select(f => new { f.AssinaturaId, f.Assinatura!.PeriodoAteUtc }).FirstOrDefaultAsync(ct);
        var renovacao = new CompraDePagamento
        {
            Codigo = RegrasDosPagamentos.NovoCodigo(), Gateway = origem.Gateway, Email = origem.Email, Nome = origem.Nome, Documento = origem.Documento,
            Telefone = origem.Telefone, Plano = origem.Plano, Periodicidade = origem.Periodicidade, Valor = cobranca.Value ?? origem.Valor, Forma = FormasDePagamentoV1.Cartao,
            ClienteExterno = origem.ClienteExterno, CobrancaExterna = Cortar(id, 100), AssinaturaExterna = assinatura, Recorrente = origem.Recorrente,
            // Sem a forma ainda, é a página de uma troca que espera: a cobrança é da assinatura que ela troca.
            AssinaturaId = contrato?.AssinaturaId ?? origem.AssinaturaId, RenovaDeUtc = contrato?.PeriodoAteUtc ?? origem.RenovaDeUtc,
            CriadaEmUtc = agora, AtualizadaEmUtc = agora,
        };
        db.ComprasDePagamento.Add(renovacao);
        return renovacao;
    }

    /// <summary>
    /// A compra que contratou a assinatura do Asaas, trancada e com o id dela gravado. O último recurso, quando o Asaas não diz a
    /// referência nem a sessão, é o cliente com uma compra no cartão do mesmo valor ainda sem assinatura.
    /// </summary>
    private async Task<CompraDePagamento?> LigarAsync(string assinatura, string? referencia, string? sessao, string? cliente, decimal? valor, CancellationToken ct)
    {
        var origem = await OrigemAsync(assinatura, referencia, sessao, ct);
        if (origem is null && Limpo(cliente) is { Length: > 0 } dono && valor is { } cobrado)
        {
            origem = await db.ComprasDePagamento.Where(c => c.ClienteExterno == dono && c.Valor == cobrado && c.CheckoutExterno != string.Empty && c.AssinaturaExterna == string.Empty)
                .OrderByDescending(c => c.Id).FirstOrDefaultAsync(ct);
            if (origem is not null)
                log.LogWarning("A assinatura {Assinatura} do Asaas foi ligada à compra {Compra} pelo cliente e pelo valor: ela não trouxe a referência.", assinatura, origem.Codigo);
        }

        origem = await TrancarAsync(origem, ct);
        if (origem is { AssinaturaExterna.Length: 0 })
            origem.AssinaturaExterna = Cortar(assinatura, 100);
        return origem;
    }

    private async Task<CompraDePagamento?> OrigemAsync(string assinatura, string? referencia, string? sessao, CancellationToken ct)
    {
        if (assinatura.Length > 0 && await db.ComprasDePagamento.Where(c => c.AssinaturaExterna == assinatura).OrderBy(c => c.Id).FirstOrDefaultAsync(ct) is { } pelaAssinatura)
            return pelaAssinatura;
        if (Limpo(referencia) is { Length: > 0 } codigo && await db.ComprasDePagamento.FirstOrDefaultAsync(c => c.Codigo == codigo, ct) is { } pelaReferencia)
            return pelaReferencia;
        return Limpo(sessao) is { Length: > 0 } checkout ? await db.ComprasDePagamento.FirstOrDefaultAsync(c => c.CheckoutExterno == checkout, ct) : null;
    }

    /// <summary>A compra da cobrança avulsa: pelo <c>externalReference</c> (o código) ou, sem ele, pelo id da cobrança.</summary>
    private async Task<CompraDePagamento?> CompraDaCobrancaAsync(CobrancaNoEventoDoAsaas cobranca, CancellationToken ct)
    {
        var referencia = Limpo(cobranca.ExternalReference);
        var compra = referencia.Length > 0 ? await db.ComprasDePagamento.FirstOrDefaultAsync(c => c.Codigo == referencia, ct) : null;
        return await TrancarAsync(compra ?? await PelaCobranca(cobranca.Id).FirstOrDefaultAsync(ct), ct);
    }

    private IQueryable<CompraDePagamento> PelaCobranca(string? id)
    {
        var limpo = Limpo(id);
        return db.ComprasDePagamento.Where(c => limpo != string.Empty && c.CobrancaExterna == limpo);
    }

    /// <summary>Tranca a compra e a relê: dois eventos da MESMA compra ao mesmo tempo passam um de cada vez, e só um a paga.</summary>
    private async Task<CompraDePagamento?> TrancarAsync(CompraDePagamento? compra, CancellationToken ct)
    {
        if (compra is null)
            return null;
        await db.ComprasDePagamento.Where(c => c.Id == compra.Id).ExecuteUpdateAsync(s => s.SetProperty(c => c.Situacao, c => c.Situacao), ct);
        await db.Entry(compra).ReloadAsync(ct);
        return compra;
    }

    private static string Limpo(string? texto) => (texto ?? string.Empty).Trim();
}
