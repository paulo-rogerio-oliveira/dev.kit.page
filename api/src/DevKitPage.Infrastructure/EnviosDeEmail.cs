using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography.X509Certificates;
using System.Text.RegularExpressions;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using MailKit;
using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using MimeKit;
using MimeKit.Utils;
using MailAddress = System.Net.Mail.MailAddress;

namespace DevKitPage.Infrastructure;

/// <summary>
/// Os e-mails da API (projeto assinaturas-e-leads, item 1), com o registro na tabela <c>EnviosDeEmail</c>. Duas regras seguram
/// a entrega:
/// <list type="bullet">
/// <item>nada se perde: o envio é gravado com a operação que o pediu, e uma tentativa interrompida volta à fila quando a
/// reserva dela vence;</item>
/// <item>nada se repete: só quem trocou a <see cref="RegistroDeEmail.Reserva"/> envia, e o enviado nunca volta à fila.</item>
/// </list>
/// O token do link só existe na mensagem: cada tentativa cria um link novo, e os anteriores deixam de valer quando ela SAI —
/// uma falha do SMTP não tira de ninguém o link que já chegou.
/// </summary>
public sealed class EnviosDeEmail(
    DevKitPageDb db, IEnvioDeEmail smtp, IOptions<OpcoesDeEmail> opcoes, IOptions<OpcoesDaConta> conta, TimeProvider relogio,
    ILogger<EnviosDeEmail> log, IOptions<OpcoesDaRenovacao> renovacao, IOptions<OpcoesDeLicenca> licencas, IRegistroDeLeads leads,
    IHostEnvironment? ambiente = null) : IEnviosDeEmail
{
    /// <summary>Quantos envios uma volta do worker tenta: o resto fica para a próxima.</summary>
    private const int Lote = 20;

    private DateTime Agora => relogio.GetUtcNow().UtcDateTime;

    public RegistroDeEmail Registrar(Usuario usuario, string tipo) => Registrar(usuario, tipo, RegrasDoEmail.Destinatario(usuario));

    private RegistroDeEmail Registrar(Usuario usuario, string tipo, string destinatario)
    {
        var agora = Agora;
        var registro = new RegistroDeEmail
        {
            Usuario = usuario, Destinatario = destinatario, Tipo = tipo, Reserva = NovaReserva(), CriadoEmUtc = agora,
            // Nasce reservado para quem o criou: o worker só o pega se a primeira tentativa não terminar.
            ProximaTentativaEmUtc = agora + RegrasDoEmail.DuracaoDaReserva,
        };
        db.EnviosDeEmail.Add(registro);
        return registro;
    }

    public Task EntregarAsync(RegistroDeEmail registro) => TentarAsync(registro.Id, registro.Reserva);

    public async Task<int> ReenviarPendentesAsync(CancellationToken ct)
    {
        await EncerrarAsync(ct);
        // Sem a configuração completa nenhuma tentativa daria certo: os envios esperam, sem gastar as tentativas deles.
        if (!Configuracao.Pronta)
            return 0;

        var agora = Agora;
        var fila = await NaHora(agora).AsNoTracking().OrderBy(r => r.ProximaTentativaEmUtc).ThenBy(r => r.Id).Take(Lote)
            .Select(r => new { r.Id, r.Reserva }).ToListAsync(ct);
        var enviados = 0;
        foreach (var item in fila)
        {
            // A API parando não começa outro; o que está em andamento termina (EntregarAsync não recebe o cancelamento).
            if (ct.IsCancellationRequested)
                break;
            if (await ReservarAsync(item.Id, item.Reserva, ct) is { } reserva && await TentarAsync(item.Id, reserva))
                enviados++;
        }

        return enviados;
    }

    public async Task<EstadoDoEmailV1> EstadoAsync(string? situacao, int pagina, int tamanho, CancellationToken ct)
    {
        pagina = Math.Max(1, pagina);
        tamanho = Math.Clamp(tamanho, 1, 200);
        var envios = db.EnviosDeEmail.AsNoTracking();
        var ultimoTeste = await envios.Where(r => r.Tipo == TiposDeEmailV1.Teste).OrderByDescending(r => r.Id).FirstOrDefaultAsync(ct);
        var falhas = await envios.CountAsync(
            r => r.Situacao == SituacoesDoEmailV1.Falhou && r.ProximaTentativaEmUtc == null && r.Tipo != TiposDeEmailV1.Teste, ct);

        if (!string.IsNullOrEmpty(situacao))
            envios = envios.Where(r => r.Situacao == situacao);
        var total = await envios.CountAsync(ct);
        var linhas = await envios.OrderByDescending(r => r.Id).Skip((pagina - 1) * tamanho).Take(tamanho).ToListAsync(ct);
        return new EstadoDoEmailV1(Configuracao, ultimoTeste is null ? null : Resumo(ultimoTeste), falhas,
            new Pagina<EnvioDeEmailV1>(linhas.Select(Resumo).ToArray(), total, pagina, tamanho));
    }

    public async Task<ResultadoDaGestao<EnvioDeEmailV1>> TestarAsync(int usuarioId, string? para, CancellationToken ct)
    {
        var admin = await db.Usuarios.FirstOrDefaultAsync(u => u.Id == usuarioId, ct);
        if (admin is null)
            return Falha(FalhaNaGestao.NaoEncontrado, "Usuário não encontrado.");
        // O e-mail do próprio admin prevalece; o informado só serve a quem não tem um (o admin semeado).
        var proprio = RegrasDaConta.Email(RegrasDoEmail.Destinatario(admin));
        var destino = ValidadorDeDemonstracao.EmailValido(proprio) ? proprio : RegrasDaConta.Email(para);
        if (destino.Length > ValidadorDeDemonstracao.TamanhoMaximoDoEmail || !ValidadorDeDemonstracao.EmailValido(destino))
            return Falha(FalhaNaGestao.Recusada, "O seu usuário não tem e-mail: informe um endereço válido para receber o teste.");

        var registro = Registrar(admin, TiposDeEmailV1.Teste, destino);
        await db.SaveChangesAsync(ct);
        await EntregarAsync(registro);
        return new(await ResumoAsync(registro.Id));
    }

    public async Task<ResultadoDaGestao<EnvioDeEmailV1>> ReenviarAsync(long id, CancellationToken ct)
    {
        var registro = await db.EnviosDeEmail.AsNoTracking().FirstOrDefaultAsync(r => r.Id == id, ct);
        if (registro is null)
            return Falha(FalhaNaGestao.NaoEncontrado, "Envio não encontrado.");
        if (registro.Tipo == TiposDeEmailV1.Teste)
            return Falha(FalhaNaGestao.Conflito, "O e-mail de teste não é reenviado: faça um teste novo.");
        if (registro.Situacao == SituacoesDoEmailV1.Enviado)
            return Falha(FalhaNaGestao.Conflito, "Este e-mail já foi enviado.");
        if (registro.Situacao == SituacoesDoEmailV1.Pendente && registro.ProximaTentativaEmUtc > Agora)
            return Falha(FalhaNaGestao.Conflito, "Este envio está em andamento. Atualize a lista em instantes.");
        if (await MaisNovos(registro).AnyAsync(ct))
            return Falha(FalhaNaGestao.Conflito, "Há um envio mais novo do mesmo tipo para este usuário: reenvie o mais novo.");
        if (await ReservarAsync(registro.Id, registro.Reserva, ct) is not { } reserva)
            return Falha(FalhaNaGestao.Conflito, "Este envio está em andamento. Atualize a lista em instantes.");

        await TentarAsync(id, reserva);
        return new(await ResumoAsync(id));
    }

    private ConfiguracaoDoEmailV1 Configuracao => RegrasDoEmail.Configuracao(opcoes.Value, conta.Value);

    /// <summary>Os envios cuja hora de tentar (ou cuja reserva abandonada) já chegou.</summary>
    private IQueryable<RegistroDeEmail> NaHora(DateTime agora)
        => db.EnviosDeEmail.Where(r => r.Situacao != SituacoesDoEmailV1.Enviado && r.ProximaTentativaEmUtc != null && r.ProximaTentativaEmUtc <= agora);

    private IQueryable<RegistroDeEmail> MaisNovos(RegistroDeEmail registro)
        => db.EnviosDeEmail.Where(n => n.UsuarioId == registro.UsuarioId && n.Tipo == registro.Tipo && n.Id > registro.Id);

    /// <summary>
    /// Tira da fila o que não será mais tentado: o que tem um pedido mais novo do mesmo tipo (a pessoa receberia dois links, e o
    /// primeiro morto), o que passou do prazo e o que chegou ao teto com a última tentativa interrompida.
    /// </summary>
    private async Task EncerrarAsync(CancellationToken ct)
    {
        var agora = Agora;
        var limite = agora - RegrasDoEmail.PrazoDoReenvio;
        await NaHora(agora).Where(r => db.EnviosDeEmail.Any(n => n.UsuarioId == r.UsuarioId && n.Tipo == r.Tipo && n.Id > r.Id))
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.Situacao, SituacoesDoEmailV1.Falhou).SetProperty(r => r.ProximaTentativaEmUtc, (DateTime?)null)
                .SetProperty(r => r.UltimoErro, "Substituído por um pedido mais novo do mesmo e-mail."), ct);
        var encerrados = NaHora(agora).Where(r => r.Tentativas >= RegrasDoEmail.MaximoDeTentativas || r.CriadoEmUtc < limite || r.Tipo == TiposDeEmailV1.Teste);
        // O que a API parada deixou no meio nunca registrou a falha: ela só é conhecida aqui.
        var semRegistro = await encerrados.AsNoTracking().Where(r => r.Tipo == TiposDeEmailV1.Cadastro && r.UltimoErro == "").ToListAsync(ct);
        await encerrados
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.Situacao, SituacoesDoEmailV1.Falhou).SetProperty(r => r.ProximaTentativaEmUtc, (DateTime?)null)
                .SetProperty(r => r.UltimoErro, r => r.UltimoErro == "" ? "A API parou antes de concluir o envio, e o prazo para tentar de novo acabou." : r.UltimoErro), ct);
        foreach (var registro in semRegistro)
            await RegistrarNoLeadAsync(registro, EtapasDoLeadV1.EmailFalhou);
    }

    /// <summary>Reserva o envio se ninguém o reservou desde a leitura; nulo quando outra instância (ou o admin) chegou antes.</summary>
    private async Task<string?> ReservarAsync(long id, string lida, CancellationToken ct)
    {
        var reserva = NovaReserva();
        var fim = Agora + RegrasDoEmail.DuracaoDaReserva;
        return await db.EnviosDeEmail.Where(r => r.Id == id && r.Reserva == lida && r.Situacao != SituacoesDoEmailV1.Enviado)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.Reserva, reserva).SetProperty(r => r.Situacao, SituacoesDoEmailV1.Pendente)
                .SetProperty(r => r.ProximaTentativaEmUtc, fim), ct) == 1 ? reserva : null;
    }

    /// <summary>
    /// Uma tentativa, por quem tem a reserva; verdadeiro quando o e-mail saiu. Sem cancelamento de propósito: interromper
    /// depois de o servidor aceitar faria o e-mail sair de novo.
    /// </summary>
    private async Task<bool> TentarAsync(long id, string reserva)
    {
        try
        {
            var inicio = Agora;
            // A tentativa conta ANTES de enviar: a que derruba o processo também gasta o teto.
            if (await Minha(id, reserva).ExecuteUpdateAsync(
                    s => s.SetProperty(r => r.Tentativas, r => r.Tentativas + 1).SetProperty(r => r.UltimaTentativaEmUtc, inicio)) != 1)
                return false;
            var registro = await db.EnviosDeEmail.AsNoTracking().Include(r => r.Usuario).SingleAsync(r => r.Id == id);

            var (resultado, link, download) = await EnviarAsync(registro, inicio);
            var fim = Agora;
            if (resultado.Enviado)
            {
                await Minha(id, reserva).ExecuteUpdateAsync(s => s.SetProperty(r => r.Situacao, SituacoesDoEmailV1.Enviado)
                    .SetProperty(r => r.EnviadoEmUtc, fim).SetProperty(r => r.UltimoErro, string.Empty).SetProperty(r => r.ProximaTentativaEmUtc, (DateTime?)null));
                await RegistrarNoLeadAsync(registro, EtapasDoLeadV1.EmailEnviado);
                // Uso único também entre links: o que saiu invalida os ANTERIORES (nunca um mais novo, de um pedido simultâneo).
                if (link is not null)
                    await db.LinksDeSenha.Where(l => l.UsuarioId == registro.UsuarioId && l.Id < link.Id && l.UsadoEmUtc == null)
                        .ExecuteUpdateAsync(s => s.SetProperty(l => l.UsadoEmUtc, fim));
                if (download is not null)
                {
                    await db.LinksDeDownload.Where(l => l.Id == download.Id).ExecuteUpdateAsync(s => s.SetProperty(l => l.EnviadoEmUtc, fim));
                    await db.LinksDeDownload.Where(l => l.UsuarioId == registro.UsuarioId && l.Id < download.Id && l.SubstituidoEmUtc == null)
                        .ExecuteUpdateAsync(s => s.SetProperty(l => l.SubstituidoEmUtc, fim));
                }

                return true;
            }

            var proxima = resultado.Definitiva || registro.Tipo == TiposDeEmailV1.Teste ? null : RegrasDoEmail.ProximaTentativa(registro.Tentativas, fim);
            var erro = resultado.Erro.Length <= RegrasDoEmail.TamanhoMaximoDoErro ? resultado.Erro : resultado.Erro[..RegrasDoEmail.TamanhoMaximoDoErro];
            await Minha(id, reserva).ExecuteUpdateAsync(s => s.SetProperty(r => r.Situacao, SituacoesDoEmailV1.Falhou)
                .SetProperty(r => r.UltimoErro, erro).SetProperty(r => r.ProximaTentativaEmUtc, proxima));
            log.LogWarning("O envio de e-mail {Envio} ({Tipo}) falhou na tentativa {Tentativa}: {Erro} Próxima tentativa: {Proxima:O}.",
                id, registro.Tipo, registro.Tentativas, erro, proxima);
            await RegistrarNoLeadAsync(registro, EtapasDoLeadV1.EmailFalhou);
        }
        catch (Exception ex)
        {
            // O banco falhou no meio: a operação que pediu o e-mail conclui, e a reserva vencida devolve o envio ao worker. Só o
            // tipo da exceção vai ao log, e o que ficou no contexto não contamina o próximo envio.
            db.ChangeTracker.Clear();
            log.LogError("O envio de e-mail {Envio} não foi concluído ({Erro}); volta à fila quando a reserva vencer.", id, ex.GetType().Name);
        }

        return false;
    }

    /// <summary>O lead só acompanha o e-mail do teste; os outros não são uma etapa dele.</summary>
    private Task RegistrarNoLeadAsync(RegistroDeEmail registro, string etapa)
        => registro.Tipo == TiposDeEmailV1.Cadastro ? leads.RegistrarAsync(new AtoDoLead(registro.Destinatario, etapa)) : Task.CompletedTask;

    private async Task<(ResultadoDoEnvioDeEmail Resultado, LinkDeSenha? Link, LinkDeDownload? Download)> EnviarAsync(RegistroDeEmail registro, DateTime agora)
    {
        if (registro.Tipo == TiposDeEmailV1.Teste)
            return (await smtp.EnviarAsync(RegrasDoEmail.Teste(registro.Destinatario), CancellationToken.None), null, null);

        var usuario = registro.Usuario!;
        if (registro.Tipo == TiposDeEmailV1.CompraSemAtivacao)
            return (await smtp.EnviarAsync(RegrasDoEmail.CompraSemAtivacao(usuario), CancellationToken.None), null, null);
        if (registro.Tipo is TiposDeEmailV1.Cancelamento or TiposDeEmailV1.CartaoRecusado or TiposDeEmailV1.FormaTrocada)
            return (await EnviarDaAssinaturaAsync(registro.Tipo, usuario, agora), null, null);
        if (usuario.BloqueadoPeloAdmin)
            return (ResultadoDoEnvioDeEmail.Falhou("A conta foi bloqueada pelo admin: o link não é enviado.", definitiva: true), null, null);
        // Conferido a cada tentativa: quem definiu a senha enquanto o e-mail esperava recebe a confirmação, e não outro link.
        if (registro.Tipo == TiposDeEmailV1.Compra && RegrasDaConta.TemSenha(usuario))
            return (await smtp.EnviarAsync(RegrasDoEmail.CompraConfirmada(usuario, agora), CancellationToken.None), null, null);
        // Em Development o link relativo serve ao log; fora dele, um e-mail com link que não abre é pior que a falha visível.
        if (!RegrasDoEmail.SiteValido(conta.Value.UrlDoSite) && ambiente?.IsDevelopment() != true)
            return (ResultadoDoEnvioDeEmail.Falhou("Conta:UrlDoSite não configurada: o link do e-mail não abriria."), null, null);

        if (TiposDeEmailV1.Renovacoes.Contains(registro.Tipo))
            return (await EnviarRenovacaoAsync(registro.Tipo, usuario, agora), null, null);

        var (token, hash) = RegrasDaConta.TokenDoLink();
        var expira = agora.AddHours(conta.Value.HorasDoLink);
        var link = new LinkDeSenha { UsuarioId = usuario.Id, TokenHash = hash, CriadoEmUtc = agora, ExpiraEmUtc = expira };
        db.LinksDeSenha.Add(link);
        // O e-mail do cadastro leva também o link do download, com um token próprio: um não serve no lugar do outro.
        var tokenDoDownload = string.Empty;
        LinkDeDownload? download = null;
        if (registro.Tipo == TiposDeEmailV1.Cadastro)
        {
            (tokenDoDownload, var hashDoDownload) = RegrasDaConta.TokenDoLink();
            download = new LinkDeDownload { UsuarioId = usuario.Id, TokenHash = hashDoDownload, CriadoEmUtc = agora, ExpiraEmUtc = expira };
            db.LinksDeDownload.Add(download);
        }

        await db.SaveChangesAsync();
        return (await smtp.EnviarAsync(RegrasDoEmail.ComLink(registro.Tipo, usuario, conta.Value, token, agora, tokenDoDownload), CancellationToken.None), link, download);
    }

    /// <summary>
    /// O aviso da renovação do Pix. Conferido a cada tentativa: quem pagou ou cancelou enquanto o e-mail esperava não o recebe. Cada
    /// tentativa leva um token novo, e os anteriores do mesmo período continuam valendo — todos abrem a mesma cobrança.
    /// </summary>
    private async Task<ResultadoDoEnvioDeEmail> EnviarRenovacaoAsync(string tipo, Usuario usuario, DateTime agora)
    {
        var assinatura = await db.Assinaturas.AsNoTracking().Include(a => a.Formas).FirstOrDefaultAsync(a => a.UsuarioId == usuario.Id);
        if (assinatura is not { Situacao: SituacoesDaAssinaturaV1.Ativa, PeriodoAteUtc: { } fim, FormaAtiva.Forma: FormasDePagamentoV1.Pix }
            || !await db.AvisosDaAssinatura.AnyAsync(a => a.AssinaturaId == assinatura.Id && a.PeriodoAteUtc == fim && a.Tipo == tipo))
            return ResultadoDoEnvioDeEmail.Falhou("A assinatura foi renovada, cancelada ou venceu: o aviso não é mais enviado.", definitiva: true);

        var (token, hash) = RegrasDaConta.TokenDoLink();
        db.LinksDeRenovacao.Add(new LinkDeRenovacao
        {
            AssinaturaId = assinatura.Id, TokenHash = hash, PeriodoAteUtc = fim, CriadoEmUtc = agora, ExpiraEmUtc = agora.AddDays(renovacao.Value.ValidadeDoLinkDias),
        });
        await db.SaveChangesAsync();
        return await smtp.EnviarAsync(
            RegrasDoEmail.Renovacao(tipo, usuario, assinatura, conta.Value, token, licencas.Value.ToleranciaDoPagamentoDias), CancellationToken.None);
    }

    /// <summary>O cancelamento, a forma trocada e o cartão recusado: sem token. O que deixou de ser verdade enquanto o e-mail esperava não sai.</summary>
    private async Task<ResultadoDoEnvioDeEmail> EnviarDaAssinaturaAsync(string tipo, Usuario usuario, DateTime agora)
    {
        var assinatura = await db.Assinaturas.AsNoTracking().Include(a => a.Formas).FirstOrDefaultAsync(a => a.UsuarioId == usuario.Id);
        var cancelada = assinatura?.Situacao == SituacoesDaAssinaturaV1.Cancelada;
        if (tipo == TiposDeEmailV1.Cancelamento)
            return cancelada
                ? await smtp.EnviarAsync(RegrasDoEmail.AssinaturaCancelada(usuario, assinatura!, agora), CancellationToken.None)
                : ResultadoDoEnvioDeEmail.Falhou("A assinatura voltou a valer: o aviso do cancelamento não é mais enviado.", definitiva: true);

        if (tipo == TiposDeEmailV1.FormaTrocada)
            return assinatura?.FormaAtiva is not null && !cancelada
                ? await smtp.EnviarAsync(RegrasDoEmail.FormaTrocada(usuario, assinatura, conta.Value, agora), CancellationToken.None)
                : ResultadoDoEnvioDeEmail.Falhou("A assinatura foi cancelada: o aviso da troca não é mais enviado.", definitiva: true);

        return await DadosDaAssinatura.CobrancaDoCartaoAsync(db, assinatura, CancellationToken.None) is { } recusada
            ? await smtp.EnviarAsync(RegrasDoEmail.CartaoRecusado(usuario, assinatura!, conta.Value, recusada.UrlDaFatura, licencas.Value.ToleranciaDoPagamentoDias), CancellationToken.None)
            : ResultadoDoEnvioDeEmail.Falhou("A renovação foi paga ou cancelada: o aviso do cartão não é mais enviado.", definitiva: true);
    }

    private IQueryable<RegistroDeEmail> Minha(long id, string reserva)
        => db.EnviosDeEmail.Where(r => r.Id == id && r.Reserva == reserva && r.Situacao != SituacoesDoEmailV1.Enviado);

    private static string NovaReserva() => Guid.NewGuid().ToString("N");

    private static ResultadoDaGestao<EnvioDeEmailV1> Falha(FalhaNaGestao falha, string mensagem) => ResultadoDaGestao<EnvioDeEmailV1>.Falhou(falha, mensagem);

    private async Task<EnvioDeEmailV1> ResumoAsync(long id) => Resumo(await db.EnviosDeEmail.AsNoTracking().SingleAsync(r => r.Id == id));

    private static EnvioDeEmailV1 Resumo(RegistroDeEmail r)
        => new(r.Id, r.Destinatario, r.Tipo, r.Situacao, r.Tentativas, r.UltimoErro.Length > 0 ? r.UltimoErro : null, DevKitPageDb.Utc(r.CriadoEmUtc),
            Utc(r.UltimaTentativaEmUtc), Utc(r.ProximaTentativaEmUtc), Utc(r.EnviadoEmUtc));

    private static DateTimeOffset? Utc(DateTime? data) => data is { } d ? DevKitPageDb.Utc(d) : null;
}

/// <summary>O expurgo dos envios além de <see cref="OpcoesDeEmail.RetencaoDias"/>, na volta do expurgo diário.</summary>
public sealed class ExpurgoDeEmails(DevKitPageDb db, IOptions<OpcoesDeEmail> opcoes, TimeProvider relogio) : IExpurgoDeEmails
{
    public Task<int> ExpurgarAsync(CancellationToken ct)
    {
        // Nunca abaixo do prazo do reenvio: o expurgo não apaga o que ainda está na fila.
        var corte = relogio.GetUtcNow().UtcDateTime.AddDays(-Math.Max(RegrasDoEmail.PrazoDoReenvio.Days + 1, opcoes.Value.RetencaoDias));
        return db.EnviosDeEmail.Where(r => r.CriadoEmUtc < corte).ExecuteDeleteAsync(ct);
    }
}

/// <summary>
/// A entrega por SMTP (US #425). Sem <see cref="OpcoesDeEmail.Host"/> nada sai: em Development a mensagem inteira vai para o log
/// — o ambiente local vê o link sem um servidor de e-mail —, e fora dele o log não leva o link, o token nem o destinatário.
/// A conexão é por TLS direto ou STARTTLS (<see cref="RegrasDoEmail.Seguranca"/>), e o certificado do servidor tem de ser válido.
/// </summary>
public sealed partial class EnvioDeEmail(IOptions<OpcoesDeEmail> opcoes, ILogger<EnvioDeEmail> log, IHostEnvironment? ambiente = null) : IEnvioDeEmail
{
    /// <summary>Quanto esperar pela resposta ao QUIT, depois de a mensagem já ter sido aceita.</summary>
    private static readonly TimeSpan LimiteDaDespedida = TimeSpan.FromSeconds(2);

    /// <summary>As raízes em que o teste confia no lugar das do sistema; nulo em produção. O certificado continua sendo conferido.</summary>
    internal X509Certificate2Collection? RaizesDeTeste { get; init; }

    public async Task<ResultadoDoEnvioDeEmail> EnviarAsync(MensagemDeEmail mensagem, CancellationToken ct)
    {
        var cfg = opcoes.Value;
        if (string.IsNullOrWhiteSpace(cfg.Host))
        {
            if (ambiente?.IsDevelopment() == true)
                log.LogWarning("E-mail não enviado (Email:Host não configurado) para {Para}: {Assunto}\n{Texto}", mensagem.Para, mensagem.Assunto, mensagem.Texto);
            else
                log.LogWarning("E-mail não enviado (Email:Host não configurado): {Assunto}", mensagem.Assunto);
            return ResultadoDoEnvioDeEmail.Falhou("Email:Host não configurado: nenhum e-mail sai.");
        }

        // A configuração incompleta é dita antes de conectar: a recusa do servidor não diria qual setting falta.
        if (RegrasDoEmail.FaltasDoSmtp(cfg) is { Count: > 0 } faltas)
            return ResultadoDoEnvioDeEmail.Falhou(string.Join(" ", faltas));
        if (!MailAddress.TryCreate(mensagem.Para, out var para))
            return ResultadoDoEnvioDeEmail.Falhou("O endereço do destinatário não é válido.", definitiva: true);

        var limite = RegrasDoEmail.TempoLimite(cfg);
        using var prazo = CancellationTokenSource.CreateLinkedTokenSource(ct);
        prazo.CancelAfter(limite);
        try
        {
            using var smtp = new ClienteSmtp(RaizesDeTeste);
            using var carta = Carta(new MailAddress(cfg.Remetente), para, mensagem);
            // O WaitAsync faz o limite valer também no que não olha o cancelamento (a resolução do nome). O envio abandonado não sai
            // depois: ele já está cancelado, e o Dispose derruba a conexão.
            if (await EntregarAsync(smtp, cfg, carta, prazo.Token).WaitAsync(prazo.Token) is { } falha)
                return falha;
            await DespedirAsync(smtp);
            return ResultadoDoEnvioDeEmail.Ok;
        }
        catch (Exception) when (prazo.IsCancellationRequested && !ct.IsCancellationRequested)
        {
            return ResultadoDoEnvioDeEmail.Falhou($"O servidor SMTP não respondeu em {limite.TotalSeconds:0} s.");
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return Falha(ex);
        }
    }

    /// <summary>Conecta, entra e manda; nulo quando o servidor aceitou a mensagem.</summary>
    private static async Task<ResultadoDoEnvioDeEmail?> EntregarAsync(SmtpClient smtp, OpcoesDeEmail cfg, MimeMessage carta, CancellationToken ct)
    {
        try
        {
            await smtp.ConnectAsync(cfg.Host.Trim(), cfg.Porta, RegrasDoEmail.Seguranca(cfg) switch
            {
                SegurancaDoSmtp.TlsDireto => SecureSocketOptions.SslOnConnect,
                SegurancaDoSmtp.StartTls => SecureSocketOptions.StartTls,
                _ => SecureSocketOptions.None,
            }, ct);
        }
        catch (NotSupportedException)
        {
            return ResultadoDoEnvioDeEmail.Falhou("O servidor SMTP não oferece STARTTLS nesta porta: o e-mail não é enviado sem conexão segura.");
        }

        // O servidor que não oferece login recebe a mensagem sem ele; se o exigir, recusa com o motivo.
        if (!string.IsNullOrWhiteSpace(cfg.Usuario) && smtp.Capabilities.Contains(SmtpCapability.Authentication))
        {
            try
            {
                await smtp.AuthenticateAsync(new NetworkCredential(cfg.Usuario, cfg.Senha), ct);
            }
            catch (NotSupportedException)
            {
                return ResultadoDoEnvioDeEmail.Falhou("O servidor SMTP não aceita login com usuário e senha.");
            }
        }

        await smtp.SendAsync(carta, ct);
        return null;
    }

    /// <summary>O QUIT. A mensagem já foi aceita: nada daqui vira falha, que faria o e-mail sair de novo.</summary>
    private static async Task DespedirAsync(SmtpClient smtp)
    {
        try
        {
            using var limite = new CancellationTokenSource(LimiteDaDespedida);
            await smtp.DisconnectAsync(true, limite.Token).WaitAsync(limite.Token);
        }
        catch (Exception)
        {
            // O Dispose fecha a conexão.
        }
    }

    private static MimeMessage Carta(MailAddress de, MailAddress para, MensagemDeEmail mensagem)
    {
        var carta = new MimeMessage
        {
            Subject = mensagem.Assunto, Body = new TextPart("plain") { Text = mensagem.Texto },
            // Com o domínio do remetente: o padrão levaria o nome da máquina.
            MessageId = MimeUtils.GenerateMessageId(de.Host),
        };
        carta.From.Add(new MailboxAddress(de.DisplayName, de.Address));
        carta.To.Add(new MailboxAddress(para.DisplayName, para.Address));
        return carta;
    }

    /// <summary>
    /// O motivo da falha numa frase nossa, com o código do SMTP. A mensagem da exceção não passa adiante: ela traz a resposta
    /// do servidor e o nome do host, e pode trazer o usuário.
    /// </summary>
    private static ResultadoDoEnvioDeEmail Falha(Exception ex)
    {
        for (var causa = ex; causa is not null; causa = causa.InnerException)
        {
            if (causa is SocketException rede)
                return ResultadoDoEnvioDeEmail.Falhou($"Não foi possível conectar ao servidor SMTP ({rede.SocketErrorCode}).");
            if (causa is SslHandshakeException or System.Security.Authentication.AuthenticationException)
                return ResultadoDoEnvioDeEmail.Falhou("A conexão segura (TLS) com o servidor SMTP falhou: confira a porta e o certificado do servidor.");
        }

        var (codigo, resposta, etapa) = ex switch
        {
            SmtpCommandException recusa => ((int)recusa.StatusCode, recusa.ResponseText, recusa.ErrorCode),
            SmtpServiceNotAuthenticatedException semLogin => ((int)semLogin.StatusCode, semLogin.ResponseText, SmtpErrorCode.UnexpectedStatusCode),
            AuthenticationException { InnerException: SmtpCommandException login } => ((int)login.StatusCode, login.ResponseText, login.ErrorCode),
            _ => (0, null, SmtpErrorCode.UnexpectedStatusCode),
        };
        if (codigo == 0 && ex is not AuthenticationException)
            return ResultadoDoEnvioDeEmail.Falhou($"O envio pelo servidor SMTP falhou ({ex.GetType().Name}).");
        var estendido = CodigoEstendido().Match(resposta ?? string.Empty);
        var detalhe = codigo == 0 ? "sem código" : estendido.Success ? $"{codigo} {estendido.Value}" : $"{codigo}";
        if (ex is AuthenticationException || codigo is 454 or 530 or 534 or 535 or 538)
            return ResultadoDoEnvioDeEmail.Falhou($"O servidor SMTP recusou o usuário ou a senha, ou exige conexão segura ({detalhe}).");
        // Só a recusa DO DESTINATÁRIO com 5xx é definitiva: as outras (senha, remetente, cota) o admin ou o tempo resolvem.
        return etapa switch
        {
            SmtpErrorCode.RecipientNotAccepted when codigo >= 500
                => ResultadoDoEnvioDeEmail.Falhou($"O servidor SMTP recusou o destinatário ({detalhe}): a caixa não existe ou não recebe.", definitiva: true),
            SmtpErrorCode.RecipientNotAccepted => ResultadoDoEnvioDeEmail.Falhou($"O servidor SMTP não aceitou o destinatário agora ({detalhe})."),
            SmtpErrorCode.SenderNotAccepted when codigo >= 500
                => ResultadoDoEnvioDeEmail.Falhou($"O servidor SMTP recusou o remetente ({detalhe}): confira a app setting Email__Remetente."),
            _ => ResultadoDoEnvioDeEmail.Falhou($"O servidor SMTP recusou o envio ({detalhe})."),
        };
    }

    /// <summary>O código estendido do SMTP (RFC 3463), como 5.7.8: diz a causa sem trazer o texto do servidor.</summary>
    [GeneratedRegex(@"\b[245]\.\d{1,3}\.\d{1,3}\b(?!\.)")]
    private static partial Regex CodigoEstendido();

    /// <summary>
    /// O cliente do MailKit, que só aceita o certificado sem nenhum erro (a cadeia, o nome e a validade). A revogação não é
    /// consultada, como no HttpClient do .NET: a lista fora do ar pararia o envio.
    /// </summary>
    private sealed class ClienteSmtp : SmtpClient
    {
        private readonly X509Certificate2Collection? _raizes;

        public ClienteSmtp(X509Certificate2Collection? raizes)
        {
            _raizes = raizes;
            CheckCertificateRevocation = false;
        }

        protected override SslClientAuthenticationOptions GetSslClientAuthenticationOptions(string host, RemoteCertificateValidationCallback conferir)
        {
            var opcoes = base.GetSslClientAuthenticationOptions(host, conferir);
            if (_raizes is not null)
            {
                opcoes.CertificateChainPolicy = new X509ChainPolicy { TrustMode = X509ChainTrustMode.CustomRootTrust, RevocationMode = X509RevocationMode.NoCheck };
                opcoes.CertificateChainPolicy.CustomTrustStore.AddRange(_raizes);
            }

            return opcoes;
        }
    }
}
