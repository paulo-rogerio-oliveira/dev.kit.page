namespace DevKitPage.Contracts.V1;

/// <summary>
/// Os códigos das recusas de login (US #425) — a extensão <c>codigo</c> do ProblemDetails, para o dev.kit mostrar a
/// mensagem PRÓPRIA de cada caso sem depender do texto.
/// </summary>
public static class CodigosDeRecusa
{
    /// <summary>O bloqueio temporário por falhas seguidas (423, com <c>bloqueadoAte</c>).</summary>
    public const string BloqueadoTemporario = "bloqueado-temporario";

    /// <summary>O gestor ou o admin bloqueou o usuário (423).</summary>
    public const string BloqueadoPeloAdmin = "bloqueado-pelo-admin";

    /// <summary>A empresa do dev não tem assento para ele (403).</summary>
    public const string SemAssento = "sem-assento";
}

/// <summary>A adesão do dev por código e e-mail (US #425): cria o usuário e manda o link de definir a senha.</summary>
/// <param name="Codigo">O código de adesão que o gestor entregou ao time.</param>
public sealed record AdesaoV1(string Codigo, string Email, string? Nome = null);

/// <summary>O que a adesão (ou o pedido de link) fez: a mensagem para quem pediu — o link vai por e-mail, nunca aqui.</summary>
public sealed record AdesaoFeitaV1(string Mensagem);

/// <summary>
/// O CADASTRO AVULSO de quem quer testar o dev.kit (new-direction, item 8: o download exige o login): nome e e-mail, sem
/// código de empresa. Cria a conta (papel dev, sem empresa) e manda por e-mail o link de definir a senha e o de baixar. A
/// resposta (<see cref="AdesaoFeitaV1"/>, 202) é a MESMA exista ou não o e-mail — a rota não serve para descobrir quem tem conta.
/// </summary>
/// <param name="Aceite">O aceite de receber o link e os avisos do teste (LGPD): sem ele, 400.</param>
/// <param name="Origem">(campo novo, assinaturas-e-leads) De onde a visita veio; opcional.</param>
public sealed record CadastroV1(string? Nome, string? Email, bool Aceite = false, OrigemDaVisitaV1? Origem = null);

/// <summary>O pedido de um link novo de definir a senha (o "esqueci a senha"): a resposta é a mesma exista ou não o e-mail.</summary>
public sealed record PedidoDeLinkV1(string Email);

/// <summary>A senha nova pelo link do e-mail (uso único, 24 h).</summary>
public sealed record DefinirSenhaV1(string Token, string NovaSenha);

/// <summary>A conta de quem está logado (<c>GET /api/conta</c>, a página <c>/conta</c>).</summary>
/// <param name="Individual">A empresa é de um assento, da compra individual: a página mostra "Gerenciar assinatura".</param>
/// <param name="AssinaturaAtiva">Falso depois do cancelamento: a licença renova só até o fim do período pago.</param>
/// <param name="UrlGerenciarAssinatura">O portal do gateway, só para a empresa individual.</param>
/// <param name="LoginObrigatorio">A política de login que vale para esta conta (a da empresa, ou a global).</param>
/// <param name="Plano">(campo novo, projeto sync) O plano do usuário (<see cref="PlanosV1.Todos"/>): o cartão Plano da Minha conta.</param>
/// <param name="Recursos">(campo novo, projeto sync) O que o plano libera (<see cref="PlanosV1.Recursos"/>); o admin tem todos.</param>
/// <param name="PagoAte">(campo novo, assinaturas-e-leads) O fim do período pago, sem a tolerância do atraso; nulo sem compra.</param>
/// <param name="ProPagoAte">(campo novo, assinaturas-e-leads) O fim do Pro comprado; nulo no Pro dado pelo admin e no Básico.</param>
/// <param name="Assinatura">(campo novo, assinaturas-e-leads) A assinatura do próprio usuário; nula em quem não tem uma.</param>
/// <param name="TesteAte">(campo novo, assinaturas-e-leads, item 7) O fim do teste grátis, também depois de ele passar; nulo fora da conta de teste.</param>
public sealed record ContaV1(
    string Login, string Nome, string Email, string Papel, string? Empresa, bool Individual, bool AssinaturaAtiva,
    string? UrlGerenciarAssinatura, bool LoginObrigatorio, string Plano = PlanosV1.Basico, IReadOnlyList<string>? Recursos = null,
    DateTimeOffset? PagoAte = null, DateTimeOffset? ProPagoAte = null, AssinaturaDaContaV1? Assinatura = null, DateTimeOffset? TesteAte = null);

/// <summary>A empresa vista pelo gestor (<c>/api/empresa</c>): os assentos por usuário e a política de login dela.</summary>
/// <param name="LoginObrigatorio">O que o gestor escolheu; nulo segue o padrão global.</param>
/// <param name="LoginObrigatorioEfetivo">O que vale de fato (a escolha, ou o padrão global).</param>
public sealed record EmpresaDoGestorV1(
    int Id, string Nome, string Plano, int Assentos, int AssentosOcupados, string CodigoDeAdesao, bool? LoginObrigatorio, bool LoginObrigatorioEfetivo);

/// <summary>Um usuário da empresa na lista do gestor.</summary>
public sealed record UsuarioDaEmpresaV1(int Id, string Login, string Nome, string Email, string Papel, bool Bloqueado, DateTimeOffset CriadoEm, DateTimeOffset? UltimoLogin = null);

/// <summary>A política de login da empresa: <c>true</c>/<c>false</c> sobrepõem o padrão global; nulo volta a ele.</summary>
public sealed record PoliticaDaEmpresaV1(bool? LoginObrigatorio);

/// <summary>O código de adesão novo (o antigo deixa de valer na hora).</summary>
public sealed record CodigoDeAdesaoV1(string CodigoDeAdesao);

/// <summary>Os tipos de licença assinada (US #425, fase 4).</summary>
public static class TiposDeLicenca
{
    /// <summary>Os 14 dias contados da primeira abertura.</summary>
    public const string Trial = "trial";

    /// <summary>A de quem assina: 30 dias, renovada pelo login.</summary>
    public const string Assinatura = "assinatura";
}

/// <summary>
/// Uma licença assinada (US #425): o <see cref="Conteudo"/> é o <c>license.dat</c> no formato <c>DKL2</c> —
/// <c>DKL2.&lt;payload base64url&gt;.&lt;assinatura Ed25519 base64url&gt;</c> —, que o dev.kit confere com a chave pública embutida.
/// </summary>
public sealed record LicencaV1(string Conteudo, string Tipo, DateTimeOffset EmitidaEm, DateTimeOffset ValidaAte);

/// <summary>O pedido de renovação: a licença que a máquina tem (para a janela de renovação), quando tem.</summary>
public sealed record RenovacaoV1(string? LicencaAtual = null);

/// <summary>Os tipos de aviso do gateway de pagamento que a API trata (o resto é aceito e ignorado).</summary>
public static class TiposDeAviso
{
    public const string PagamentoAprovado = "pagamento.aprovado";
    public const string AssinaturaCancelada = "assinatura.cancelada";
}

/// <summary>O aviso (webhook) do gateway: o id do evento é a chave da idempotência.</summary>
public sealed record AvisoDoGatewayV1(string Id, string Tipo, DadosDoAvisoV1? Dados);

/// <summary>Os dados do aviso: o comprador e a assinatura no gateway.</summary>
/// <param name="Periodicidade">(campo novo, assinaturas-e-leads) Uma de <see cref="PlanosV1.Periodicidades"/>; ausente, a mensal.</param>
public sealed record DadosDoAvisoV1(string? Email, string? Nome, string? Assinatura, string? Plano, string? Periodicidade = null);

/// <summary>
/// O pedido de checkout da página <c>/comprar</c>. Não há campo de preço: o valor é sempre o gravado pelo admin
/// (<see cref="PrecoDoPlanoV1"/>), e um preço vindo do cliente é ignorado.
/// </summary>
/// <param name="Plano">
/// Um de <see cref="PlanosV1.Todos"/> (com <see cref="Periodicidade"/>); o valor antigo do site (<c>individual-mensal</c>,
/// <c>individual-anual</c>) continua aceito como o Básico na periodicidade dele.
/// </param>
/// <param name="Periodicidade">(campo novo, projeto sync) Uma de <see cref="PlanosV1.Periodicidades"/>; ausente vale a mensal.</param>
/// <param name="Documento">
/// (campo novo, pagamento-asaas) O CPF ou o CNPJ do comprador, com ou sem pontuação — obrigatório e validado pelos dígitos
/// verificadores quando o gateway Asaas está configurado; no checkout simulado, opcional (validado se vier).
/// </param>
/// <param name="Telefone">
/// (campo novo, pagamento-asaas) O celular com DDD (10 ou 11 dígitos): opcional no Pix e no simulado; obrigatório no CARTÃO com o
/// Asaas configurado (bugs-v9), porque o Asaas Checkout recusa o cliente sem telefone.
/// </param>
/// <param name="Forma">
/// (campo novo, pagamento-asaas) Uma de <see cref="FormasDePagamentoV1.AVenda"/> — obrigatória com o Asaas configurado, e
/// habilitada em <c>Pagamentos:Asaas:Formas</c>; sem efeito no checkout simulado. O boleto é recusado nos dois.
/// </param>
/// <param name="Origem">(campo novo, assinaturas-e-leads) De onde a visita veio; opcional.</param>
/// <param name="Cep">
/// (campo novo, bugs-v9) O CEP do endereço de cobrança (8 dígitos, com ou sem hífen): obrigatório no CARTÃO com o Asaas
/// configurado, porque o Asaas Checkout recusa o cliente sem endereço; ignorado no Pix e no checkout simulado.
/// </param>
/// <param name="NumeroDoEndereco">
/// (campo novo, bugs-v9) O número do endereço de cobrança (até 10 caracteres, ex.: <c>1000</c> ou <c>S/N</c>), com o
/// <see cref="Cep"/>. Nenhum dado do cartão passa pela API: o cartão é digitado na página do Asaas.
/// </param>
public sealed record CheckoutV1(
    string Email, string? Nome, string Plano, string? Periodicidade = null, string? Documento = null, string? Telefone = null, string? Forma = null,
    OrigemDaVisitaV1? Origem = null, string? Cep = null, string? NumeroDoEndereco = null);

/// <summary>Para onde o site leva o comprador: o checkout do gateway, ou o simulado (sem gateway configurado).</summary>
/// <param name="Url">
/// O simulado (<c>/compra-concluida?simulado=1...</c>), a URL do gateway genérico ou, no Asaas: no CARTÃO, a página do Asaas
/// Checkout, que contrata a assinatura; no Pix, a fatura hospedada (<c>invoiceUrl</c>), o recurso de quem não viu o QR Code.
/// </param>
/// <param name="Plano">(campo novo, projeto sync) O plano cobrado.</param>
/// <param name="Periodicidade">(campo novo, projeto sync) A periodicidade cobrada.</param>
/// <param name="Valor">(campo novo, projeto sync) O preço gravado pelo admin no momento do checkout, em reais.</param>
/// <param name="Compra">(campo novo, pagamento-asaas) O código da compra para acompanhar em <c>GET /api/pagamentos/compras/{codigo}</c>.</param>
/// <param name="Forma">(campo novo, pagamento-asaas) A forma cobrada (<see cref="FormasDePagamentoV1"/>).</param>
/// <param name="Pix">(campo novo, pagamento-asaas) O QR Code e o copia-e-cola, na forma Pix; nulo se o Asaas não os devolveu (use a <see cref="Url"/>).</param>
/// <param name="Boleto">(campo novo, pagamento-asaas) Sempre nulo desde que o boleto saiu da venda; fica pelo site publicado antes.</param>
public sealed record CheckoutCriadoV1(
    string Url, bool Simulado, string? Plano = null, string? Periodicidade = null, decimal? Valor = null,
    string? Compra = null, string? Forma = null, PixDaCompraV1? Pix = null, BoletoDaCompraV1? Boleto = null);
