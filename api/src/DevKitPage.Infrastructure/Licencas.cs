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
        var recusa = RegrasDeLicenca.Avaliar(usuario, usuario.Empresa, atual, agora, opcoes.Value.RenovaAPartirDoDia, diasDoTeste);
        if (recusa == RecusaDaRenovacao.Nenhuma && !await Assentos.DentroAsync(db, usuario, ct))
            recusa = RecusaDaRenovacao.SemAssento;
        if (recusa != RecusaDaRenovacao.Nenhuma)
        {
            log.LogInformation("Renovação recusada: usuário {Usuario}, máquina {Maquina}, licença apresentada até {Atual:O}, recusa {Recusa}.",
                usuario.Login, maquina.MaquinaId, atual?.ValidaAte, recusa);
            return (null, recusa);
        }

        // A validade do admin (US #687) é o TETO da licença emitida: os 30 dias de sempre, sem passar dela — e, para o
        // usuário do teste (sem empresa), sem passar do fim do teste.
        var validaAte = RegrasDeLicenca.ValidadeEmitida(RegrasDeLicenca.Licenca(usuario, usuario.Empresa, diasDoTeste), agora, opcoes.Value.ValidadeDias);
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
/// (o id do evento, gravado na MESMA transação do efeito) e o efeito: o pagamento cria a empresa de um assento e o
/// usuário; o cancelamento marca a empresa — a renovação para. O checkout e o webhook do Asaas (pagamento-asaas) moram em
/// <c>PagamentosDoAsaas.cs</c>, e usam a mesma idempotência e a mesma aprovação.
/// </summary>
public sealed partial class Pagamentos(
    DevKitPageDb db, IEnviosDeEmail envios, Microsoft.AspNetCore.Identity.IPasswordHasher<Usuario> hasher, IOptions<OpcoesDePagamento> opcoes, TimeProvider relogio,
    ILogger<Pagamentos> log, IPlanos planos, IGatewayAsaas asaas, IOptions<OpcoesDoAsaas> opcoesDoAsaas)
    : IPagamentos
{
    public Task<bool> ProcessarAsync(AvisoDoGatewayV1 aviso, CancellationToken ct)
        => RegistrarEventoAsync(aviso.Id, aviso.Tipo, async agora =>
        {
            switch (aviso.Tipo)
            {
                case TiposDeAviso.PagamentoAprovado:
                    return await AprovarAsync(aviso.Dados, agora, ct);
                case TiposDeAviso.AssinaturaCancelada:
                    await CancelarAsync(aviso.Dados, agora, ct);
                    break;
            }

            return null;
        }, ct);

    /// <summary>
    /// A idempotência dos avisos dos gateways: o id do evento é gravado na MESMA transação do <paramref name="efeito"/> (o índice
    /// único decide a corrida de dois reenvios). O e-mail do usuário criado é REGISTRADO na mesma transação — o gateway não repete
    /// o evento já gravado, então a API que cair depois do commit ainda tem o que enviar — e sai só depois dela. Falso quando o
    /// evento já tinha sido processado.
    /// </summary>
    private async Task<bool> RegistrarEventoAsync(string id, string tipo, Func<DateTime, Task<Usuario?>> efeito, CancellationToken ct)
    {
        var eventoId = id.Trim();
        if (await db.EventosDePagamento.AnyAsync(e => e.EventoId == eventoId, ct))
            return false;

        await using var transacao = await db.Database.BeginTransactionAsync(ct);
        var agora = relogio.GetUtcNow().UtcDateTime;
        db.EventosDePagamento.Add(new EventoDePagamento { EventoId = eventoId, Tipo = Cortar(tipo, 50), RecebidoEmUtc = agora });
        var novo = await efeito(agora);
        var envio = novo is null ? null : envios.Registrar(novo, TiposDeEmailV1.Compra);

        try
        {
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

        // O e-mail sai DEPOIS do commit: um aviso que falhou não manda link para uma conta que não existe.
        if (envio is not null)
            await envios.EntregarAsync(envio);
        return true;
    }

    public async Task<ResultadoDoGateway<CheckoutCriadoV1>> CheckoutAsync(CheckoutV1 pedido, string plano, string periodicidade, CancellationToken ct)
    {
        // O documento e o telefone, quando vêm, são conferidos em qualquer modo; o Asaas os exige (o documento) a seguir.
        if (ValidarDadosDeCobranca(pedido, exigir: opcoesDoAsaas.Value.Configurado) is { } recusa)
            return recusa;

        // O preço é SEMPRE o gravado pelo admin agora (projeto sync): a compra nova e a próxima renovação pagam o de hoje, e a
        // cobrança já feita (o aviso do gateway, EventosDePagamento) não é tocada.
        if (await planos.PrecoAsync(plano, periodicidade, ct) is not { } preco)
            return ResultadoDoGateway<CheckoutCriadoV1>.Falhou(FalhaNoGateway.Conflito, "O preço deste plano ainda não foi definido. Tente de novo mais tarde.",
                PlanosV1.CodigoPrecoIndefinido);
        if (opcoesDoAsaas.Value.Configurado)
            return await CheckoutNoAsaasAsync(pedido, plano, periodicidade, preco.Valor, ct);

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

    /// <summary>
    /// O pagamento aprovado: a empresa INDIVIDUAL (um assento) e o dev dela. O comprador que já tem conta numa empresa
    /// individual só a reativa; o e-mail de uma empresa do plano empresarial não ganha outra (registrado no log).
    /// </summary>
    private async Task<Usuario?> AprovarAsync(DadosDoAvisoV1? dados, DateTime agora, CancellationToken ct)
    {
        var email = RegrasDaConta.Email(dados?.Email);
        if (!ValidadorDeDemonstracao.EmailValido(email))
        {
            log.LogWarning("Aviso de pagamento sem um e-mail válido: ignorado.");
            return null;
        }

        var existente = await db.Usuarios.Include(u => u.Empresa).FirstOrDefaultAsync(u => u.Email == email || u.Login == email, ct);
        if (existente is not null)
        {
            if (existente.Empresa is { Individual: true } propria)
            {
                propria.AssinaturaCanceladaEmUtc = null;
                propria.AssinaturaExterna = Cortar(dados?.Assinatura, 100);
                // A recompra só SOBE o plano, e só quando o aviso o nomeia (basico, pro): o valor antigo individual-* e o aviso sem
                // plano não mexem no atual, e o pagamento nunca rebaixa quem o admin passou ao Pro (rebaixar é do admin).
                if (RegrasDosPlanos.DaRecompra(dados?.Plano, existente.Plano) is { } comprado && existente.Plano != comprado)
                {
                    existente.Plano = comprado;
                    existente.PlanoAlteradoEmUtc = agora;
                    existente.PlanoAlteradoPor = AutorDaCompra;
                }
            }
            else
            {
                log.LogWarning("Pagamento de um e-mail que já é de uma empresa do plano empresarial: nenhuma conta nova.");
            }

            return null;
        }

        var codigo = CodigoDeAdesao.Gerar();
        while (await db.Empresas.AnyAsync(e => e.CodigoDeAdesao == codigo, ct))
            codigo = CodigoDeAdesao.Gerar();
        var nome = (dados?.Nome ?? string.Empty).Trim();
        var empresa = new Empresa
        {
            Nome = Cortar(nome.Length > 0 ? nome : email, ValidadorDeEmpresa.TamanhoMaximoDoNome),
            Plano = Cortar(string.IsNullOrWhiteSpace(dados?.Plano) ? "Individual" : dados.Plano, ValidadorDeEmpresa.TamanhoMaximoDoPlano),
            Assentos = 1,
            CodigoDeAdesao = codigo,
            CriadaEmUtc = agora,
            Individual = true,
            AssinaturaExterna = Cortar(dados?.Assinatura, 100),
        };
        var usuario = new Usuario
        {
            Login = email, Email = email, Nome = Cortar(nome, ValidadorDeUsuario.TamanhoMaximoDoNome), Papel = Papeis.Dev, Empresa = empresa, CriadoEmUtc = agora,
            // O plano comprado (projeto sync): o do aviso quando é um conhecido (basico, pro); senão, o Básico, o padrão.
            Plano = RegrasDosPlanos.DaCompra(dados?.Plano),
        };
        // Uma senha que ninguém conhece: a conta abre pelo link do e-mail.
        usuario.SenhaHash = hasher.HashPassword(usuario, GeradorDeSenha.Temporaria() + Guid.NewGuid().ToString("N"));
        db.Empresas.Add(empresa);
        db.Usuarios.Add(usuario);
        return usuario;
    }

    private async Task CancelarAsync(DadosDoAvisoV1? dados, DateTime agora, CancellationToken ct)
    {
        var assinatura = (dados?.Assinatura ?? string.Empty).Trim();
        if (assinatura.Length == 0)
            return;
        foreach (var empresa in await db.Empresas.Where(e => e.AssinaturaExterna == assinatura).ToListAsync(ct))
            empresa.AssinaturaCanceladaEmUtc ??= agora;
    }

    /// <summary>O autor da troca de plano feita pelo aviso de pagamento (a auditoria do <c>PlanoAlteradoPor</c>).</summary>
    public const string AutorDaCompra = "pagamento";

    private static string Cortar(string? texto, int tamanho)
    {
        var limpo = (texto ?? string.Empty).Trim();
        return limpo.Length <= tamanho ? limpo : limpo[..tamanho];
    }
}
