namespace DevKitPage.Contracts.V1;

/// <summary>O que cada envio de e-mail da API é (projeto assinaturas-e-leads, item 1): a rota que o pediu.</summary>
public static class TiposDeEmailV1
{
    /// <summary><c>POST /api/conta/adesao</c>: o dev que entra na empresa pelo código.</summary>
    public const string Adesao = "adesao";

    /// <summary>
    /// <c>POST /api/conta/cadastro</c>: quem quer testar — o link da senha e o de baixar. É também o e-mail de quem pede outro
    /// link de download (<c>POST /api/versoes/link</c> e <c>/link/reenviar</c>).
    /// </summary>
    public const string Cadastro = "cadastro";

    /// <summary><c>POST /api/conta/link</c>: o link novo de definir a senha.</summary>
    public const string Link = "link";

    /// <summary>O pagamento aprovado: o plano e a validade, com o link da senha só para quem ainda não tem uma.</summary>
    public const string Compra = "compra";

    /// <summary>O pagamento aprovado que não ativou a conta (a de uma empresa, por exemplo): o suporte vai tratar. Sem link.</summary>
    public const string CompraSemAtivacao = "compra-suporte";

    /// <summary>A renovação do Pix, dias antes do vencimento (assinaturas-e-leads, item 3): o link que abre a cobrança sem login.</summary>
    public const string RenovacaoAntes = "renovacao-antes";

    /// <summary>A renovação do Pix no dia do vencimento, com o link.</summary>
    public const string RenovacaoNoVencimento = "renovacao-vencimento";

    /// <summary>A renovação do Pix no último dia da tolerância, com o link.</summary>
    public const string RenovacaoNoFim = "renovacao-fim";

    /// <summary>O cartão que não foi cobrado na renovação: pagar a fatura ou trocar a forma.</summary>
    public const string CartaoRecusado = "cartao-recusado";

    /// <summary>A assinatura cancelada: até quando vai o acesso. Sem link.</summary>
    public const string Cancelamento = "cancelamento";

    /// <summary>A forma de pagamento trocada (assinaturas-e-leads, item 11): a nova forma, o valor e a próxima cobrança. Sem link de pagamento.</summary>
    public const string FormaTrocada = "forma-trocada";

    /// <summary>Os três avisos da renovação do Pix, na ordem.</summary>
    public static readonly IReadOnlyList<string> Renovacoes = [RenovacaoAntes, RenovacaoNoVencimento, RenovacaoNoFim];

    /// <summary>O teste do admin: não leva link e não é reenviado.</summary>
    public const string Teste = "teste";
}

/// <summary>A situação de um envio de e-mail.</summary>
public static class SituacoesDoEmailV1
{
    /// <summary>Registrado e ainda sem resultado: na fila ou com uma tentativa em andamento.</summary>
    public const string Pendente = "pendente";

    /// <summary>O servidor SMTP aceitou a mensagem. Nunca é tentado de novo.</summary>
    public const string Enviado = "enviado";

    /// <summary>A última tentativa falhou: com <see cref="EnvioDeEmailV1.ProximaTentativaEm"/>, ainda será reenviado sozinho.</summary>
    public const string Falhou = "falhou";

    public static readonly IReadOnlyList<string> Todas = [Pendente, Enviado, Falhou];
}

/// <summary>
/// O que está configurado para o envio, SEM os valores: só se cada parte existe e, em <paramref name="Faltas"/>, o que
/// impede o envio (o mesmo texto do <c>/health</c>).
/// </summary>
/// <param name="Credenciais">O usuário e a senha do SMTP; falso também quando o servidor é usado sem autenticação.</param>
public sealed record ConfiguracaoDoEmailV1(bool Pronta, bool Servidor, bool Credenciais, bool Remetente, bool Site, IReadOnlyList<string> Faltas);

/// <summary>Um envio registrado. O corpo e o link não são guardados, e por isso não aparecem aqui.</summary>
/// <param name="ProximaTentativaEm">Quando a API tenta de novo sozinha; nula quando não tenta mais.</param>
public sealed record EnvioDeEmailV1(
    long Id, string Para, string Tipo, string Situacao, int Tentativas, string? Erro,
    DateTimeOffset CriadoEm, DateTimeOffset? UltimaTentativaEm, DateTimeOffset? ProximaTentativaEm, DateTimeOffset? EnviadoEm);

/// <summary><c>GET /api/admin/email</c>: a configuração, o último teste, quantas falhas não serão mais tentadas e os envios.</summary>
public sealed record EstadoDoEmailV1(ConfiguracaoDoEmailV1 Configuracao, EnvioDeEmailV1? UltimoTeste, int FalhasSemNovaTentativa, Pagina<EnvioDeEmailV1> Envios);

/// <summary>
/// <c>POST /api/admin/email/teste</c>. O teste vai para o e-mail do próprio admin; <paramref name="Para"/> só vale para o
/// admin sem e-mail cadastrado (o semeado entra com o login <c>admin</c>).
/// </summary>
public sealed record TesteDeEmailV1(string? Para = null);
