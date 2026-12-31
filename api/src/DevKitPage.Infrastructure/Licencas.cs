using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DevKitPage.Infrastructure;

/// <summary>
/// As licenças assinadas (US #425, fase 4). A chave privada Ed25519 vem da configuração (<see cref="OpcoesDeLicenca.ChavePrivada"/>, a app setting <c>Licencas__ChavePrivada</c>)
/// e só existe aqui; cada emissão fica em <c>LicencasEmitidas</c>. O trial é da IMPRESSÃO da máquina, e não do id
/// anônimo: reinstalar o dev.kit (que gera um id novo) não ganha outros 14 dias.
/// </summary>
public sealed class Licencas(DevKitPageDb db, IOptions<OpcoesDeLicenca> opcoes, TimeProvider relogio, ILogger<Licencas> log) : ILicencas
{
    public bool Disponivel => Semente() is not null;

    public async Task<LicencaV1?> TrialAsync(int maquinaId, string? impressao, CancellationToken ct)
    {
        if (RegrasDeLicenca.Impressao(impressao) is not { } chave)
            return null;
        var maquina = await db.Maquinas.FirstAsync(m => m.Id == maquinaId, ct);
        maquina.Impressao = chave;

        // O PRIMEIRO registro da impressão vale para sempre: é ele que reinstalar não reinicia.
        var trial = await db.TrialsDeMaquina.FirstOrDefaultAsync(t => t.Impressao == chave, ct);
        if (trial is null)
        {
            trial = new TrialDeMaquina { Impressao = chave, IniciadoEmUtc = relogio.GetUtcNow().UtcDateTime };
            db.TrialsDeMaquina.Add(trial);
        }

        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Dois registros da mesma impressão ao mesmo tempo: o índice único guarda o primeiro, e ele vale.
            db.Entry(trial).State = EntityState.Detached;
            trial = await db.TrialsDeMaquina.AsNoTracking().FirstAsync(t => t.Impressao == chave, ct);
        }

        var inicio = DevKitPageDb.Utc(trial.IniciadoEmUtc);
        return await EmitirAsync(maquina, null, TiposDeLicenca.Trial, inicio.AddDays(Math.Max(1, opcoes.Value.TrialDias)), ct);
    }

    public async Task<(LicencaV1? Licenca, RecusaDaRenovacao Recusa)> RenovarAsync(int usuarioId, int maquinaId, string? licencaAtual, CancellationToken ct)
    {
        var usuario = await db.Usuarios.Include(u => u.Empresa).FirstAsync(u => u.Id == usuarioId, ct);
        var maquina = await db.Maquinas.FirstAsync(m => m.Id == maquinaId, ct);
        var agora = relogio.GetUtcNow();

        // A licença apresentada só conta se for nossa e DESTA máquina: a de outra não abre a janela de ninguém.
        var atual = Semente() is { } semente ? LicencaAssinada.Ler(licencaAtual, Ed25519.ChavePublica(semente)) : null;
        if (atual is not null && !string.Equals(atual.Maquina, maquina.MaquinaId, StringComparison.Ordinal))
            atual = null;

        var diasDoTeste = opcoes.Value.TrialDias;
        var tolerancia = opcoes.Value.ToleranciaDoPagamentoDias;
        var recusa = RegrasDeLicenca.Avaliar(usuario, usuario.Empresa, atual, agora, opcoes.Value.RenovaAPartirDoDia, diasDoTeste, tolerancia);
        if (recusa == RecusaDaRenovacao.Nenhuma && !await Assentos.DentroAsync(db, usuario, ct))
            recusa = RecusaDaRenovacao.SemAssento;
        if (recusa != RecusaDaRenovacao.Nenhuma)
        {
            log.LogInformation("Renovação recusada: usuário {Usuario}, máquina {Maquina}, licença apresentada até {Atual:O}, recusa {Recusa}.",
                usuario.Login, maquina.MaquinaId, atual?.ValidaAte, recusa);
            return (null, recusa);
        }

        // A validade do admin (US #687) é o TETO da licença emitida: os 30 dias de sempre, sem passar dela — e, para quem
        // comprou, sem passar do fim do período pago com a tolerância; no teste (sem empresa), do fim do teste.
        var validaAte = RegrasDeLicenca.ValidadeEmitida(RegrasDeLicenca.Licenca(usuario, usuario.Empresa, diasDoTeste, tolerancia), agora, opcoes.Value.ValidadeDias);
        var licenca = await EmitirAsync(maquina, usuario, TiposDeLicenca.Assinatura, validaAte, ct);
        log.LogInformation("Licença renovada: usuário {Usuario}, máquina {Maquina}, prazo antes {Antes:O}, prazo depois {Depois:O}.",
            usuario.Login, maquina.MaquinaId, atual?.ValidaAte, validaAte);
        return (licenca, RecusaDaRenovacao.Nenhuma);
    }

    private async Task<LicencaV1?> EmitirAsync(Maquina maquina, Usuario? usuario, string tipo, DateTimeOffset validaAte, CancellationToken ct)
    {
        if (Semente() is not { } semente)
        {
            await db.SaveChangesAsync(ct);
            return null;
        }

        var agora = relogio.GetUtcNow();
        var conteudo = new ConteudoDaLicenca(LicencaAssinada.VersaoDoFormato, tipo, maquina.MaquinaId, usuario?.Login, agora, validaAte);
        db.LicencasEmitidas.Add(new LicencaEmitida
        {
            MaquinaId = maquina.Id, UsuarioId = usuario?.Id, Tipo = tipo, EmitidaEmUtc = agora.UtcDateTime, ValidaAteUtc = validaAte.UtcDateTime,
        });
        await db.SaveChangesAsync(ct);
        return new LicencaV1(LicencaAssinada.Emitir(conteudo, semente), tipo, agora, validaAte);
    }

    /// <summary>A semente de 32 bytes da configuração; nula (com o log) quando falta ou é inválida.</summary>
    private byte[]? Semente()
    {
        var texto = opcoes.Value.ChavePrivada;
        if (string.IsNullOrWhiteSpace(texto))
            return null;
        try
        {
            var bytes = Convert.FromBase64String(texto.Trim());
            if (bytes.Length == Ed25519.TamanhoDaChave)
                return bytes;
        }
        catch (FormatException)
        {
        }

        log.LogError("Licencas:ChavePrivada não é uma semente Ed25519 de {Bytes} bytes em base64.", Ed25519.TamanhoDaChave);
        return null;
    }
}

/// <summary>
/// A compra individual pelo gateway (US #425, fase 5). O aviso chega JÁ verificado pela API; aqui ficam a idempotência
/// (o id do evento, gravado na MESMA transação do efeito) e o efeito: o pagamento ativa o plano comprado — na conta que já
/// existe ou numa nova, com a empresa de um assento — e grava até quando ele vale; o do Pro pede a fila do controle remoto
/// (<see cref="IFilasDoPro"/>); o cancelamento marca a empresa — a renovação para. O checkout e o webhook do Asaas (pagamento-asaas)
/// moram em <c>PagamentosDoAsaas.cs</c>, e usam a mesma idempotência e a mesma aprovação.
/// </summary>
public sealed partial class Pagamentos(
    DevKitPageDb db, IEnviosDeEmail envios, Microsoft.AspNetCore.Identity.IPasswordHasher<Usuario> hasher, IOptions<OpcoesDePagamento> opcoes, TimeProvider relogio,
    ILogger<Pagamentos> log, IPlanos planos, IGatewayAsaas asaas, IOptions<OpcoesDoAsaas> opcoesDoAsaas, IOptions<OpcoesDaConta> conta, IOptions<OpcoesDeLicenca> licencas,
    IFilasDoPro filas, IRegistroDeLeads leads, IAssinaturas assinaturas, IVendaNoSite venda)
    : IPagamentos
{
    public Task<bool> ProcessarAsync(AvisoDoGatewayV1 aviso, CancellationToken ct)
        => RegistrarEventoAsync(aviso.Id, aviso.Tipo, async agora =>
        {
            switch (aviso.Tipo)
            {
                case TiposDeAviso.PagamentoAprovado:
                    var aprovada = await AprovarAsync(aviso.Dados, agora, ct);
                    if (aprovada is not null)
                        _etapasDoEvento.Add(new AtoDoLead(aviso.Dados?.Email ?? string.Empty, EtapasDoLeadV1.Comprou));
                    return RegistrarAprovacao(aprovada);
                case TiposDeAviso.AssinaturaCancelada:
                    await CancelarAsync(aviso.Dados, agora, ct);
                    break;
            }

            return null;
        }, ct);

    /// <summary>
    /// A idempotência dos avisos dos gateways: o id do evento é gravado na MESMA transação do <paramref name="efeito"/> (o índice
    /// único decide a corrida de dois reenvios). O e-mail que o efeito pede é REGISTRADO na mesma transação — o gateway não repete
    /// o evento já gravado, então a API que cair depois do commit ainda tem o que enviar — e sai só depois dela. Falso quando o
    /// evento já tinha sido processado.
    /// </summary>
    private async Task<bool> RegistrarEventoAsync(string id, string tipo, Func<DateTime, Task<RegistroDeEmail?>> efeito, CancellationToken ct)
    {
        var eventoId = id.Trim();
        if (await db.EventosDePagamento.AnyAsync(e => e.EventoId == eventoId, ct))
            return false;

        await using var transacao = await db.Database.BeginTransactionAsync(ct);
        var agora = relogio.GetUtcNow().UtcDateTime;
        db.EventosDePagamento.Add(new EventoDePagamento { EventoId = eventoId, Tipo = Cortar(tipo, 50), RecebidoEmUtc = agora });
        RegistroDeEmail? envio;
        _aprovadaNoEvento = null;
        _etapasDoEvento.Clear();
        _outrosEnvios.Clear();
        _assinaturaAAcompanhar = null;

        try
        {
            envio = await efeito(agora);
            await db.SaveChangesAsync(ct);
            await transacao.CommitAsync(ct);
        }
        catch (DbUpdateException)
        {
            await transacao.RollbackAsync(ct);
            db.ChangeTracker.Clear();
            // O mesmo aviso em dois pedidos ao mesmo tempo: o índice único do evento decide, e o segundo não faz nada.
            if (await db.EventosDePagamento.AnyAsync(e => e.EventoId == eventoId, ct))
                return false;
            // Qualquer outra falha sobe (500): o gateway só reenvia o que não teve 2xx, e um "já processado" falso perderia a compra paga.
            throw;
        }

        // O lead só anda com o que foi mesmo gravado, e a falha dele não desfaz a compra.
        foreach (var etapa in _etapasDoEvento)
            await leads.RegistrarAsync(etapa);
        // O e-mail sai DEPOIS do commit: um aviso que falhou não manda link para uma conta que não existe.
        if (envio is not null)
            await envios.EntregarAsync(envio);
        foreach (var outro in _outrosEnvios)
            await envios.EntregarAsync(outro);
        // A fila do controle remoto também, e depois dele: ela não segura o e-mail, e a falha dela não desfaz a compra. Sem o
        // cancelamento do pedido: o gateway que desistiu de esperar não reenvia o evento já gravado.
        if (_aprovadaNoEvento is { Ativada: true, Plano: PlanosV1.Pro } doPro)
            await filas.PedirAsync(doPro.Comprador.Id, CancellationToken.None);
        // O cartão antigo sai do Asaas agora, sem esperar a rotina: até lá, ele pode cobrar. O que falhar fica para ela.
        if (_assinaturaAAcompanhar is { } daTroca)
            await assinaturas.AcompanharAsync(daTroca);
        return true;
    }

    public async Task<ResultadoDoGateway<CheckoutCriadoV1>> CheckoutAsync(CheckoutV1 pedido, string plano, string periodicidade, CancellationToken ct)
    {
        // O documento e o telefone, quando vêm, são conferidos em qualquer modo; o Asaas os exige (o documento) a seguir.
        if (ValidarDadosDeCobranca(pedido, exigir: opcoesDoAsaas.Value.Configurado) is { } recusa)
            return recusa;

        // O boleto saiu da venda (assinaturas-e-leads, item 3), também no simulado: quem o pede precisa escolher outra forma.
        var oferta = await venda.OfertaAsync(ct);
        if (RegrasDosPagamentos.Forma(pedido.Forma) == FormasDePagamentoV1.Boleto)
            return FormaRecusada(oferta);

        // (bugs-v9, item 3) O plano e a forma que o admin tirou da venda recusam a COMPRA NOVA, mesmo pedidos por uma tela antiga
        // ou direto à API. A forma informada é conferida em qualquer modo; a ausente, só com o Asaas (que a exige, a seguir).
        // Quem já assina não passa por aqui: a renovação, a troca da forma e o acesso continuam.
        if (!oferta.VendePlano(plano))
            return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.Conflito,
                $"O plano {RegrasDosPlanos.Titulo(plano)} não está à venda no site agora. Escolha o {string.Join(" ou o ", oferta.Planos.Select(RegrasDosPlanos.Titulo))}.",
                VendaNoSiteV1.CodigoPlanoForaDaVenda);
        if (!string.IsNullOrWhiteSpace(pedido.Forma) && (RegrasDosPagamentos.Forma(pedido.Forma) is not { } informada || !oferta.VendeForma(informada)))
            return FormaRecusada(oferta, pedido.Forma);

        // O preço é SEMPRE o gravado pelo admin agora (projeto sync): a compra nova paga o de hoje e o contrata, e a renovação da
        // assinatura continua no valor contratado.
        if (await planos.PrecoAsync(plano, periodicidade, ct) is not { } preco)
            return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.Conflito, "O preço deste plano ainda não foi definido. Tente de novo mais tarde.",
                PlanosV1.CodigoPrecoIndefinido);
        if (opcoesDoAsaas.Value.Configurado)
            return await CheckoutNoAsaasAsync(pedido, plano, periodicidade, preco.Valor, oferta, ct);

        var valor = preco.Valor.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture);
        var url = opcoes.Value.UrlDoCheckout;
        if (string.IsNullOrWhiteSpace(url))
            return ResultadoDoGateway<CheckoutCriadoV1>.Ok(new CheckoutCriadoV1(
                $"/compra-concluida?simulado=1&plano={Uri.EscapeDataString(plano)}&periodicidade={Uri.EscapeDataString(periodicidade)}",
                Simulado: true, plano, periodicidade, preco.Valor));
        return ResultadoDoGateway<CheckoutCriadoV1>.Ok(new CheckoutCriadoV1(
            url.Replace("{email}", Uri.EscapeDataString(RegrasDaConta.Email(pedido.Email)), StringComparison.Ordinal)
               .Replace("{plano}", Uri.EscapeDataString(plano), StringComparison.Ordinal)
               .Replace("{periodicidade}", Uri.EscapeDataString(periodicidade), StringComparison.Ordinal)
               .Replace("{valor}", valor, StringComparison.Ordinal),
            Simulado: false, plano, periodicidade, preco.Valor));
    }

    /// <summary>O comprador de um pagamento aprovado, se o acesso dele foi ativado (senão, o suporte trata) e o plano que ele comprou.</summary>
    /// <param name="PeriodoGravado">O período foi somado à conta; falso na de empresa e na de administração.</param>
    private sealed record CompraAprovada(Usuario Comprador, bool Ativada, string Plano, bool PeriodoGravado = true);

    /// <summary>A compra, ou a renovação, que o evento em curso aprovou: é dela que sai o pedido da fila depois do commit.</summary>
    private CompraAprovada? _aprovadaNoEvento;

    /// <summary>O que o evento em curso mudou no lead do comprador: registrado depois do commit.</summary>
    private readonly List<AtoDoLead> _etapasDoEvento = [];

    private void CancelouNoLead(Usuario usuario) => _etapasDoEvento.Add(new AtoDoLead(RegrasDoEmail.Destinatario(usuario), EtapasDoLeadV1.Cancelou));

    /// <summary>
    /// O que vem depois de toda aprovação, a do aviso genérico e a do Asaas: o e-mail, no contexto, gravado com a compra; e a
    /// aprovação guardada para o pedido da fila, que só sai depois do commit.
    /// </summary>
    private RegistroDeEmail? RegistrarAprovacao(CompraAprovada? aprovada)
    {
        _aprovadaNoEvento = aprovada;
        return aprovada is null ? null : envios.Registrar(aprovada.Comprador, aprovada.Ativada ? TiposDeEmailV1.Compra : TiposDeEmailV1.CompraSemAtivacao);
    }

    /// <summary>
    /// O pagamento aprovado: o plano comprado e o fim do período (<see cref="RegrasDoPeriodoPago.Aplicar"/>) na conta do e-mail. O
    /// comprador novo ganha a conta e a empresa INDIVIDUAL (um assento); a conta de teste ganha a empresa; a individual é
    /// reativada. A conta de uma empresa do plano empresarial, ou de administração, não muda. A bloqueada e a revogada guardam o
    /// período pago, mas só o admin devolve o acesso. Nulo sem um e-mail válido.
    /// </summary>
    /// <param name="usuarioId">O dono da assinatura, na renovação: a conta é a dele, mesmo que o e-mail tenha mudado.</param>
    /// <param name="inicio">De quando o período conta, na renovação; nulo, de agora.</param>
    private async Task<CompraAprovada?> AprovarAsync(DadosDoAvisoV1? dados, DateTime agora, CancellationToken ct, int? usuarioId = null, DateTime? inicio = null)
    {
        var email = RegrasDaConta.Email(dados?.Email);
        if (!ValidadorDeDemonstracao.EmailValido(email))
        {
            log.LogWarning("Aviso de pagamento sem um e-mail válido: ignorado.");
            return null;
        }

        var (plano, periodicidade) = RegrasDosPlanos.DaCompra(dados?.Plano, dados?.Periodicidade);
        var id = usuarioId ?? await db.Usuarios.Where(u => u.Email == email || u.Login == email).Select(u => (int?)u.Id).FirstOrDefaultAsync(ct);
        if (id is null)
        {
            var nome = (dados?.Nome ?? string.Empty).Trim();
            var novo = new Usuario
            {
                Login = email, Email = email, Nome = Cortar(nome, ValidadorDeUsuario.TamanhoMaximoDoNome), Papel = Papeis.Dev, CriadoEmUtc = agora,
            };
            // Uma senha que ninguém conhece: a conta abre pelo link do e-mail.
            novo.SenhaHash = hasher.HashPassword(novo, GeradorDeSenha.Temporaria() + Guid.NewGuid().ToString("N"));
            RegrasDoPeriodoPago.Aplicar(novo, null, plano, periodicidade, agora, []);
            novo.Empresa = await EmpresaIndividualAsync(nome.Length > 0 ? nome : email, dados, agora, ct);
            db.Usuarios.Add(novo);
            return new CompraAprovada(novo, Ativada: true, plano);
        }

        // Tranca a linha ANTES de ler: dois pagamentos do mesmo comprador ao mesmo tempo somam os dois períodos.
        await DadosDaAssinatura.TrancarContaAsync(db, id.Value, ct);
        var existente = await db.Usuarios.Include(u => u.Empresa).SingleAsync(u => u.Id == id, ct);
        if (existente.EhAdmin || existente.Papel == Papeis.Admin || existente.Empresa is { Individual: false })
        {
            log.LogWarning("Pagamento de uma conta de empresa ou de administração ({Usuario}): nada foi ativado, o suporte trata.", existente.Id);
            return new CompraAprovada(existente, Ativada: false, plano, PeriodoGravado: false);
        }

        // Só quem comprou antes de o período ser gravado precisa das compras dele: o que resta delas é somado.
        IReadOnlyList<CompraDePagamento> anteriores = existente.PagoAteUtc is not null ? []
            : await db.ComprasDePagamento.AsNoTracking()
                .Where(c => c.Email == email && c.Situacao == SituacoesDaCompraV1.Paga && c.PagaEmUtc != null && c.Ativacao == string.Empty).ToListAsync(ct);
        RegrasDoPeriodoPago.Aplicar(existente, existente.Empresa, plano, periodicidade, agora, anteriores, inicio);
        if (existente.Empresa is { } propria)
        {
            propria.AssinaturaCanceladaEmUtc = null;
            propria.AssinaturaExterna = Cortar(dados?.Assinatura, 100);
        }
        else
        {
            existente.Empresa = await EmpresaIndividualAsync(existente.Nome.Length > 0 ? existente.Nome : email, dados, agora, ct);
        }

        var comAcesso = !existente.BloqueadoPeloAdmin && existente.LicencaRevogadaEmUtc is null;
        if (!comAcesso)
            log.LogWarning("Pagamento da conta {Usuario}, bloqueada ou com a licença revogada: o período foi gravado, e o acesso depende do admin.", existente.Id);
        return new CompraAprovada(existente, comAcesso, plano);
    }

    /// <summary>A empresa de um assento de quem compra para si, acrescentada ao contexto.</summary>
    private async Task<Empresa> EmpresaIndividualAsync(string nome, DadosDoAvisoV1? dados, DateTime agora, CancellationToken ct)
    {
        var codigo = CodigoDeAdesao.Gerar();
        while (await db.Empresas.AnyAsync(e => e.CodigoDeAdesao == codigo, ct))
            codigo = CodigoDeAdesao.Gerar();
        var empresa = new Empresa
        {
            Nome = Cortar(nome, ValidadorDeEmpresa.TamanhoMaximoDoNome),
            Plano = Cortar(string.IsNullOrWhiteSpace(dados?.Plano) ? "Individual" : dados.Plano, ValidadorDeEmpresa.TamanhoMaximoDoPlano),
            Assentos = 1,
            CodigoDeAdesao = codigo,
            CriadaEmUtc = agora,
            Individual = true,
            AssinaturaExterna = Cortar(dados?.Assinatura, 100),
        };
        db.Empresas.Add(empresa);
        return empresa;
    }

    private async Task CancelarAsync(DadosDoAvisoV1? dados, DateTime agora, CancellationToken ct)
    {
        var assinatura = (dados?.Assinatura ?? string.Empty).Trim();
        if (assinatura.Length == 0)
            return;
        foreach (var empresa in await db.Empresas.Where(e => e.AssinaturaExterna == assinatura).ToListAsync(ct))
        {
            empresa.AssinaturaCanceladaEmUtc ??= agora;
            // A mesma regra da assinatura do Asaas: o acesso vai até o fim do período pago, sem a tolerância do atraso.
            if (empresa.Individual)
                foreach (var usuario in await db.Usuarios.Where(u => u.EmpresaId == empresa.Id).ToListAsync(ct))
                {
                    usuario.RenovacaoEncerrada = true;
                    CancelouNoLead(usuario);
                }
        }
    }

    private static string Cortar(string? texto, int tamanho)
    {
        var limpo = (texto ?? string.Empty).Trim();
        return limpo.Length <= tamanho ? limpo : limpo[..tamanho];
    }
}
