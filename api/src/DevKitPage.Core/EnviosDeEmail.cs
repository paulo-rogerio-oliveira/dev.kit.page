using System.Net.Mail;
using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// Um e-mail que a API tem de entregar (projeto assinaturas-e-leads, item 1), gravado na MESMA transação da operação que o
/// pediu. Não guarda o corpo nem o token do link: a nova tentativa monta a mensagem pelo <see cref="Tipo"/>, com um link novo.
/// </summary>
public sealed class RegistroDeEmail
{
    public long Id { get; set; }
    public int UsuarioId { get; set; }
    public Usuario? Usuario { get; set; }
    public string Destinatario { get; set; } = string.Empty;

    /// <summary>Um de <see cref="TiposDeEmailV1"/>.</summary>
    public string Tipo { get; set; } = string.Empty;

    /// <summary>Uma de <see cref="SituacoesDoEmailV1"/>.</summary>
    public string Situacao { get; set; } = SituacoesDoEmailV1.Pendente;

    public int Tentativas { get; set; }

    /// <summary>O motivo da última falha, sem valor de configuração nem link.</summary>
    public string UltimoErro { get; set; } = string.Empty;

    /// <summary>De quem é a tentativa em andamento: só quem trocou este valor envia e grava o resultado.</summary>
    public string Reserva { get; set; } = string.Empty;

    public DateTime CriadoEmUtc { get; set; }
    public DateTime? UltimaTentativaEmUtc { get; set; }

    /// <summary>
    /// Quando o worker pode pegar o envio; nula quando não há mais o que tentar. Durante uma tentativa é o fim da reserva: a
    /// API que caiu no meio não perde o envio.
    /// </summary>
    public DateTime? ProximaTentativaEmUtc { get; set; }

    public DateTime? EnviadoEmUtc { get; set; }
}

/// <summary>
/// O resultado de uma entrega ao servidor SMTP. O <paramref name="Erro"/> é uma frase nossa: nunca traz a resposta crua do
/// servidor, um valor da configuração ou o link.
/// </summary>
/// <param name="Definitiva">Tentar de novo não resolve (o destinatário não existe).</param>
public sealed record ResultadoDoEnvioDeEmail(bool Enviado, string Erro = "", bool Definitiva = false)
{
    public static readonly ResultadoDoEnvioDeEmail Ok = new(true);

    public static ResultadoDoEnvioDeEmail Falhou(string erro, bool definitiva = false) => new(false, erro, definitiva);
}

/// <summary>
/// Os e-mails da API: o registro, a entrega na hora, o reenvio das falhas e a administração. Quem precisa mandar um e-mail
/// chama <see cref="Registrar"/>, salva junto com a sua operação e, depois do commit, <see cref="EntregarAsync"/>.
/// </summary>
public interface IEnviosDeEmail
{
    /// <summary>Acrescenta o envio ao contexto SEM salvar: ele é gravado com a operação de quem chamou, ou não é.</summary>
    RegistroDeEmail Registrar(Usuario usuario, string tipo);

    /// <summary>
    /// A primeira tentativa, depois de salvo. Nunca lança: a falha fica no registro e o reenvio é do worker, para a operação
    /// que pediu o e-mail concluir. Não recebe o cancelamento do pedido — cancelar no meio deixaria sem saber se saiu.
    /// </summary>
    Task EntregarAsync(RegistroDeEmail registro);

    /// <summary>Uma volta do worker: encerra o que venceu e tenta de novo o que está na hora. Devolve quantos saíram.</summary>
    Task<int> ReenviarPendentesAsync(CancellationToken ct);

    /// <summary>O estado para o admin, com os envios mais novos primeiro (de uma situação, quando informada).</summary>
    Task<EstadoDoEmailV1> EstadoAsync(string? situacao, int pagina, int tamanho, CancellationToken ct);

    /// <summary>Manda o e-mail de teste ao próprio admin e devolve o resultado (o envio com a situação e o motivo).</summary>
    Task<ResultadoDaGestao<EnvioDeEmailV1>> TestarAsync(int usuarioId, string? para, CancellationToken ct);

    /// <summary>O admin tenta agora um envio que falhou; o que já saiu, ou tem um pedido mais novo, é conflito.</summary>
    Task<ResultadoDaGestao<EnvioDeEmailV1>> ReenviarAsync(long id, CancellationToken ct);
}

/// <summary>O expurgo dos envios de e-mail além da retenção (LGPD: o destinatário não fica guardado para sempre).</summary>
public interface IExpurgoDeEmails
{
    /// <summary>Apaga os envios anteriores ao corte e devolve quantos.</summary>
    Task<int> ExpurgarAsync(CancellationToken ct);
}

/// <summary>Como a conexão com o servidor SMTP é cifrada.</summary>
public enum SegurancaDoSmtp
{
    /// <summary>Sem cifrar: só quando a configuração pede (<c>Email:Ssl=false</c>).</summary>
    Nenhuma,

    /// <summary>Abre em claro e cifra antes do login; o servidor que não oferece é uma falha, nunca um envio em claro.</summary>
    StartTls,

    /// <summary>TLS desde o primeiro byte.</summary>
    TlsDireto,
}

/// <summary>As regras do envio: a configuração que falta, a espera entre as tentativas e o texto de cada tipo.</summary>
public static class RegrasDoEmail
{
    public const int TamanhoMaximoDoErro = 300;

    /// <summary>A espera depois de cada falha temporária: cresce, e o fim da lista é o teto (7 tentativas, ~17 h).</summary>
    private static readonly TimeSpan[] Esperas =
    [
        TimeSpan.FromMinutes(1), TimeSpan.FromMinutes(5), TimeSpan.FromMinutes(15), TimeSpan.FromHours(1), TimeSpan.FromHours(4), TimeSpan.FromHours(12),
    ];

    public static int MaximoDeTentativas => Esperas.Length + 1;

    /// <summary>
    /// Até quando a API tenta sozinha, contado do pedido: configurar o SMTP semanas depois não dispara e-mails velhos (o admin
    /// ainda reenvia um a um).
    /// </summary>
    public static readonly TimeSpan PrazoDoReenvio = TimeSpan.FromHours(72);

    /// <summary>Por quanto tempo uma tentativa é só de quem a reservou — folgado sobre o tempo limite do SMTP.</summary>
    public static readonly TimeSpan DuracaoDaReserva = TimeSpan.FromMinutes(5);

    /// <summary>O tempo limite do SMTP, sempre menor que a reserva.</summary>
    public static TimeSpan TempoLimite(OpcoesDeEmail opcoes) => TimeSpan.FromSeconds(Math.Clamp(opcoes.TempoLimiteSegundos, 1, 60));

    /// <summary>Quando tentar de novo depois de <paramref name="tentativas"/> feitas; nulo no teto.</summary>
    public static DateTime? ProximaTentativa(int tentativas, DateTime agora)
        => tentativas >= 1 && tentativas <= Esperas.Length ? agora + Esperas[tentativas - 1] : null;

    /// <summary>O site é uma URL absoluta http(s)? Sem isto o link do e-mail sai relativo e não abre.</summary>
    public static bool SiteValido(string? urlDoSite)
        => Uri.TryCreate((urlDoSite ?? string.Empty).Trim(), UriKind.Absolute, out var url) && (url.Scheme == Uri.UriSchemeHttps || url.Scheme == Uri.UriSchemeHttp);

    /// <summary>A cifra da conexão: o <c>Email:TlsDireto</c> (ou, sem ele, a porta) decide o TLS direto; nas outras, o <c>Email:Ssl</c>.</summary>
    public static SegurancaDoSmtp Seguranca(OpcoesDeEmail opcoes)
        => opcoes.TlsDireto ?? opcoes.Porta == OpcoesDeEmail.PortaDoTlsDireto ? SegurancaDoSmtp.TlsDireto
            : opcoes.Ssl ? SegurancaDoSmtp.StartTls : SegurancaDoSmtp.Nenhuma;

    /// <summary>
    /// O que falta para o servidor SMTP aceitar a mensagem, só com os nomes das settings. Sem usuário não é falta: há servidor que
    /// não pede login. O remetente padrão é: o domínio não é de quem publica, e o servidor o recusaria.
    /// </summary>
    public static IReadOnlyList<string> FaltasDoSmtp(OpcoesDeEmail email)
    {
        var faltas = new List<string>();
        if (string.IsNullOrWhiteSpace(email.Host))
            faltas.Add("Email:Host não configurado (a app setting Email__Host): nenhum e-mail sai.");
        if (!string.IsNullOrWhiteSpace(email.Usuario) && string.IsNullOrWhiteSpace(email.Senha))
            faltas.Add("Email:Senha não configurada (a app setting Email__Senha): há um usuário sem a senha dele.");
        if (string.IsNullOrWhiteSpace(email.Remetente) || EhORemetentePadrao(email.Remetente))
            faltas.Add("Email:Remetente não configurado (a app setting Email__Remetente): informe um endereço que o servidor SMTP aceite.");
        else if (!MailAddress.TryCreate(email.Remetente, out _))
            faltas.Add("Email:Remetente não é um endereço válido (a app setting Email__Remetente).");
        return faltas;
    }

    /// <summary>O endereço do padrão, com qualquer nome de exibição.</summary>
    private static bool EhORemetentePadrao(string remetente)
        => MailAddress.TryCreate(remetente, out var informado)
            && string.Equals(informado.Address, new MailAddress(OpcoesDeEmail.RemetentePadrao).Address, StringComparison.OrdinalIgnoreCase);

    /// <summary>O que está configurado e o que falta, sem nenhum valor.</summary>
    public static ConfiguracaoDoEmailV1 Configuracao(OpcoesDeEmail email, OpcoesDaConta conta)
    {
        var servidor = !string.IsNullOrWhiteSpace(email.Host);
        var remetente = MailAddress.TryCreate(email.Remetente, out _) && !EhORemetentePadrao(email.Remetente);
        var credenciais = !string.IsNullOrWhiteSpace(email.Usuario) && !string.IsNullOrWhiteSpace(email.Senha);
        var site = SiteValido(conta.UrlDoSite);
        var faltas = new List<string>(FaltasDoSmtp(email));
        if (!site)
            faltas.Add("Conta:UrlDoSite ausente ou não é uma URL http(s) (a app setting Conta__UrlDoSite): o link do e-mail não abriria.");
        return new ConfiguracaoDoEmailV1(faltas.Count == 0, servidor, credenciais, remetente, site, faltas);
    }

    /// <summary>O e-mail do usuário: o cadastrado ou, sem ele, o login (o dev que aderiu entra com o e-mail).</summary>
    public static string Destinatario(Usuario usuario) => usuario.Email.Length > 0 ? usuario.Email : usuario.Login;

    /// <summary>A mensagem de teste do admin: sem link.</summary>
    public static MensagemDeEmail Teste(string para)
        => new(para, "E-mail de teste do dev.kit", """
            Olá!

            Este é o e-mail de teste do dev.kit, pedido na administração do site. Se ele chegou, o envio está funcionando.
            """);

    /// <summary>A confirmação da compra para quem já tem senha: o plano e a validade, sem link (assinaturas-e-leads, item 2).</summary>
    public static MensagemDeEmail CompraConfirmada(Usuario usuario, DateTime agora)
        => new(Destinatario(usuario), "Pagamento aprovado: o seu plano do dev.kit está ativo", $"""
            {Saudacao(usuario)}

            {CompraAprovada(usuario, agora)}

            Entre com o login {usuario.Login} e a sua senha de sempre. No dev.kit já aberto, o plano novo vale na próxima renovação da sessão; para usar já, saia e entre de novo.
            """);

    /// <summary>A compra paga de uma conta que ela não muda (a de uma empresa, por exemplo): o suporte trata.</summary>
    public static MensagemDeEmail CompraSemAtivacao(Usuario usuario)
        => new(Destinatario(usuario), "Pagamento aprovado: o suporte do dev.kit vai tratar a sua compra", $"""
            {Saudacao(usuario)}

            O pagamento da sua compra do dev.kit foi aprovado, mas a sua conta não pode ser ativada automaticamente: ela é de uma empresa, é de administração ou está com o acesso suspenso. O acesso da sua conta continua como estava.

            O suporte do dev.kit já vê a sua compra e vai tratar com você por este e-mail. Você não precisa pagar de novo.
            """);

    /// <summary>
    /// O aviso da renovação do Pix (assinaturas-e-leads, item 3), com o link que abre a cobrança sem login. As datas vão escritas:
    /// a nova tentativa de um aviso pode sair dias depois dele.
    /// </summary>
    public static MensagemDeEmail Renovacao(string tipo, Usuario usuario, Assinatura assinatura, OpcoesDaConta conta, string token, int diasDeTolerancia)
    {
        var plano = RegrasDosPlanos.Titulo(assinatura.Plano);
        var fim = assinatura.PeriodoAteUtc!.Value;
        var dia = RegrasDaAssinatura.Dia(fim);
        var corte = RegrasDaAssinatura.Dia(RegrasDoPeriodoPago.ComTolerancia(fim, diasDeTolerancia));
        var (assunto, situacao) = tipo switch
        {
            TiposDeEmailV1.RenovacaoAntes => ($"Renove o seu plano {plano} do dev.kit até {dia}", $"O seu plano {plano} do dev.kit está pago até {dia}."),
            TiposDeEmailV1.RenovacaoNoVencimento => ($"O seu plano {plano} do dev.kit vence em {dia}",
                $"O período pago do seu plano {plano} do dev.kit termina em {dia}." + (diasDeTolerancia > 0 ? $" Sem o pagamento, o acesso para depois de {corte}." : string.Empty)),
            TiposDeEmailV1.RenovacaoNoFim => ($"Último aviso: o seu acesso ao plano {plano} do dev.kit termina em {corte}",
                $"O período pago do seu plano {plano} do dev.kit terminou em {dia}, e o acesso para depois de {corte}."),
            _ => throw new ArgumentOutOfRangeException(nameof(tipo), tipo, "Tipo de aviso sem mensagem."),
        };
        return new MensagemDeEmail(Destinatario(usuario), assunto, $"""
            {Saudacao(usuario)}

            {situacao}

            Para renovar por {RegrasDaAssinatura.Reais(assinatura.Valor)} {RegrasDaAssinatura.PorPeriodo(assinatura.Periodicidade)}, abra o link abaixo e pague com Pix. Não precisa entrar na conta:

            {RegrasDaAssinatura.Link(conta.UrlDoSite, token)}

            Pagando antes do fim do período, você não perde nenhum dia. Para trocar a forma de pagamento ou cancelar, entre na sua conta em {Pagina(conta, "conta")}.
            Se você já pagou, ignore este e-mail.
            """);
    }

    /// <summary>O cartão que não passou na renovação: pagar a fatura (a página do Asaas) ou trocar a forma, na conta.</summary>
    public static MensagemDeEmail CartaoRecusado(Usuario usuario, Assinatura assinatura, OpcoesDaConta conta, string urlDaFatura, int diasDeTolerancia)
    {
        var plano = RegrasDosPlanos.Titulo(assinatura.Plano);
        var corte = assinatura.PeriodoAteUtc is { } fim
            ? $" O acesso continua até {RegrasDaAssinatura.Dia(RegrasDoPeriodoPago.ComTolerancia(fim, diasDeTolerancia))}; sem o pagamento, ele para depois disso."
            : string.Empty;
        var pagar = urlDaFatura.Length > 0 ? $"Para pagar esta renovação agora, abra a fatura no Asaas:\n\n{urlDaFatura}\n\n" : string.Empty;
        return new MensagemDeEmail(Destinatario(usuario), $"O cartão do seu plano {plano} do dev.kit não foi cobrado", $"""
            {Saudacao(usuario)}

            A renovação do seu plano {plano} do dev.kit, de {RegrasDaAssinatura.Reais(assinatura.Valor)}, não passou no cartão.{corte}

            {pagar}Para trocar o cartão ou a forma de pagamento, entre na sua conta: {Pagina(conta, "conta")}
            Se você já pagou, ignore este e-mail.
            """);
    }

    /// <summary>A assinatura cancelada: até quando vai o acesso, e que não haverá outra cobrança.</summary>
    public static MensagemDeEmail AssinaturaCancelada(Usuario usuario, Assinatura assinatura, DateTime agora)
    {
        var plano = RegrasDosPlanos.Titulo(assinatura.Plano);
        var acesso = assinatura.PeriodoAteUtc switch
        {
            { } fim when fim > agora => $"O seu acesso continua até {RegrasDaAssinatura.Dia(fim)}, o fim do período pago.",
            { } fim => $"O período pago terminou em {RegrasDaAssinatura.Dia(fim)}.",
            _ => "O acesso da sua conta não muda.",
        };
        return new MensagemDeEmail(Destinatario(usuario), "A sua assinatura do dev.kit foi cancelada", $"""
            {Saudacao(usuario)}

            A assinatura do plano {plano} do dev.kit foi cancelada, e não haverá outra cobrança. {acesso}

            Para voltar, é só assinar de novo no site. Se não foi você quem cancelou, troque a senha da sua conta.
            """);
    }

    /// <summary>A forma de pagamento trocada (assinaturas-e-leads, item 11): o que passa a valer, e que o plano e o valor não mudaram.</summary>
    public static MensagemDeEmail FormaTrocada(Usuario usuario, Assinatura assinatura, OpcoesDaConta conta, DateTime agora)
    {
        var plano = RegrasDosPlanos.Titulo(assinatura.Plano);
        var forma = assinatura.FormaAtiva!;
        var pix = forma.Forma == FormasDePagamentoV1.Pix;
        var cartao = string.Join(' ', new[] { "cartão", forma.BandeiraDoCartao, forma.FinalDoCartao.Length > 0 ? $"final {forma.FinalDoCartao}" : string.Empty }.Where(p => p.Length > 0));
        var proxima = assinatura.PeriodoAteUtc switch
        {
            { } fim when fim > agora && pix => $"O período pago vai até {RegrasDaAssinatura.Dia(fim)}. Antes disso, mandamos por e-mail o link para renovar com Pix. Nada foi cobrado na troca.",
            { } fim when fim > agora => $"A próxima cobrança é em {RegrasDaAssinatura.Dia(fim)}, no cartão novo.",
            { } fim when pix => $"O período pago terminou em {RegrasDaAssinatura.Dia(fim)}. Para renovar com Pix, entre na sua conta e use Renovar agora: {Pagina(conta, "conta")}",
            _ => "O período em aberto é cobrado no cartão novo.",
        };
        return new MensagemDeEmail(Destinatario(usuario), "A forma de pagamento da sua assinatura do dev.kit foi trocada", $"""
            {Saudacao(usuario)}

            A assinatura do plano {plano} do dev.kit agora renova por {(pix ? "Pix" : cartao)}. O plano e o valor, de {RegrasDaAssinatura.Reais(assinatura.Valor)} {RegrasDaAssinatura.PorPeriodo(assinatura.Periodicidade)}, são os mesmos.

            {proxima}

            Se não foi você quem trocou, troque a senha da sua conta e fale com o suporte do dev.kit.
            """);
    }

    private static string Pagina(OpcoesDaConta conta, string rota) => $"{(conta.UrlDoSite ?? string.Empty).TrimEnd('/')}/{rota}";

    private static string Saudacao(Usuario usuario) => $"Olá{(usuario.Nome.Length > 0 ? ", " + usuario.Nome : string.Empty)}!";

    private static string CompraAprovada(Usuario usuario, DateTime agora) => $"O seu pagamento foi aprovado. {RegrasDoPeriodoPago.Descrever(usuario, agora)}".TrimEnd();

    /// <summary>
    /// A mensagem que leva o link de definir a senha; a do cadastro leva também o de baixar, com o token dele, e a da compra, o
    /// plano e a validade.
    /// </summary>
    public static MensagemDeEmail ComLink(string tipo, Usuario usuario, OpcoesDaConta conta, string token, DateTime agora, string tokenDoDownload = "")
    {
        var link = RegrasDaConta.Link(conta.UrlDoSite, token);
        var saudacao = Saudacao(usuario) + (tipo == TiposDeEmailV1.Compra ? $"\n\n{CompraAprovada(usuario, agora)}" : string.Empty);
        var texto = tipo == TiposDeEmailV1.Cadastro
            ? $"""
            {saudacao}

            Abra este e-mail no computador em que vai usar o dev.kit.

            1. Defina a sua senha (o link vale {conta.HorasDoLink} horas e pode ser usado uma vez só; se você já tem senha, pode ignorá-lo):

            {link}

            2. Baixe o dev.kit pelo botão da página que este link abre (ele vale {conta.HorasDoLink} horas, só para você):

            {RegrasDaConta.LinkDoDownload(conta.UrlDoSite, tokenDoDownload)}

            Depois de instalar, entre no dev.kit com o login {usuario.Login} e a sua senha. São 14 dias grátis, no Windows.
            Se você não pediu isto, ignore este e-mail.
            """
            : $"""
            {saudacao}

            Para definir a sua senha do dev.kit, abra o link abaixo. Ele vale {conta.HorasDoLink} horas e pode ser usado uma vez só:

            {link}

            Depois, entre no dev.kit com o login {usuario.Login}. Se você não pediu isto, ignore este e-mail.
            """;
        return new MensagemDeEmail(Destinatario(usuario), Assunto(tipo), texto);
    }

    private static string Assunto(string tipo) => tipo switch
    {
        TiposDeEmailV1.Adesao => "Defina a sua senha do dev.kit",
        TiposDeEmailV1.Cadastro => "Seu acesso ao teste do dev.kit",
        TiposDeEmailV1.Link => "Link para definir a sua senha do dev.kit",
        TiposDeEmailV1.Compra => "Bem-vindo ao dev.kit: defina a sua senha",
        _ => throw new ArgumentOutOfRangeException(nameof(tipo), tipo, "Tipo de e-mail sem mensagem."),
    };
}
