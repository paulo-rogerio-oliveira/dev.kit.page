using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>Um e-mail a enviar: o destinatário, o assunto e o texto puro.</summary>
public sealed record MensagemDeEmail(string Para, string Assunto, string Texto);

/// <summary>
/// A entrega de UMA mensagem ao servidor SMTP (US #425), com o resultado: a falha não lança. Quem precisa mandar um e-mail usa o
/// <see cref="IEnviosDeEmail"/>, que registra e reenvia. Os testes usam um falso que guarda as mensagens.
/// </summary>
public interface IEnvioDeEmail
{
    Task<ResultadoDoEnvioDeEmail> EnviarAsync(MensagemDeEmail mensagem, CancellationToken ct);
}

/// <summary>
/// O catálogo da EMPRESA (US #425, fase 2). Toda operação recebe o <see cref="EscopoDaEmpresa"/> e o aplica aqui,
/// num ponto só: o item de outra empresa é <see cref="FalhaNaGestao.Proibida"/> (403), nunca uma lista vazia ou um
/// 404 que deixe sondar.
/// </summary>
public interface ICatalogoDaEmpresa
{
    /// <summary>Os itens da empresa (inclusive os retirados, marcados), com os assinantes de cada um.</summary>
    Task<IReadOnlyList<ItemDaEmpresaV1>> ListarAsync(EscopoDaEmpresa escopo, CancellationToken ct);

    /// <summary>Assinantes do item, somente para o gestor, em páginas de até 100 usuários.</summary>
    Task<ResultadoDaGestao<Pagina<AssinanteDoItemV1>>> AssinantesAsync(EscopoDaEmpresa escopo, long id, int pagina, int tamanho, CancellationToken ct);

    /// <summary>
    /// Publica o item JÁ validado (<see cref="RegrasDoCatalogoDaEmpresa.Validar"/>): o novo nasce na versão 1; o que já
    /// existe ganha versão nova só se o hash mudou; o retirado volta. Publicar por cima do item de outro autor é do
    /// gestor (ou do próprio autor).
    /// </summary>
    Task<ResultadoDaGestao<PublicacaoFeitaV1>> PublicarAsync(EscopoDaEmpresa escopo, PublicacaoV1 publicacao, CancellationToken ct);

    /// <summary>Retira o item: o autor ou o gestor da empresa; o dev que não é o autor recebe a recusa.</summary>
    Task<ResultadoDaGestao<ItemDaEmpresaV1>> RetirarAsync(EscopoDaEmpresa escopo, long id, CancellationToken ct);

    /// <summary>Assina o item — e as dependências dele que estão no catálogo da empresa.</summary>
    Task<ResultadoDaGestao<AssinaturaFeitaV1>> AssinarAsync(EscopoDaEmpresa escopo, long id, CancellationToken ct);

    /// <summary>Desiste da assinatura (as dependências ficam: outro item pode usá-las).</summary>
    Task<ResultadoDaGestao<AssinaturaFeitaV1>> DesistirAsync(EscopoDaEmpresa escopo, long id, CancellationToken ct);

    /// <summary>O que a sincronia do dev.kit de quem consulta grava: os itens assinados, com o conteúdo da versão atual.</summary>
    Task<IReadOnlyList<ItemAssinadoV1>> AssinadosAsync(EscopoDaEmpresa escopo, CancellationToken ct);
}

/// <summary>
/// A conta do dev (US #425, fase 3): a adesão por código e e-mail, o link de definir a senha e a conta de quem
/// está logado.
/// </summary>
public interface IContas
{
    /// <summary>
    /// Adere à empresa do código, JÁ validado (<see cref="RegrasDaConta.Validar(AdesaoV1?)"/>): cria o dev (o login é o
    /// e-mail) e manda o link. Código desconhecido é <see cref="FalhaNaGestao.NaoEncontrado"/>; e-mail de outra empresa
    /// e empresa sem assento, <see cref="FalhaNaGestao.Conflito"/>.
    /// </summary>
    Task<ResultadoDaGestao<AdesaoFeitaV1>> AderirAsync(AdesaoV1 adesao, CancellationToken ct);

    /// <summary>Manda um link novo ao e-mail, se ele existir — a resposta é a mesma de qualquer jeito.</summary>
    Task PedirLinkAsync(string email, CancellationToken ct);

    /// <summary>
    /// O cadastro avulso (new-direction, item 8), JÁ validado (<see cref="RegrasDaConta.Validar(CadastroV1?)"/>): cria o dev
    /// SEM empresa (o login é o e-mail) e manda o link de definir a senha e o de baixar. O e-mail que já existe recebe os
    /// links (menos o bloqueado pelo admin), e nada muda nele. A resposta é a mesma nos dois casos.
    /// </summary>
    Task<AdesaoFeitaV1> CadastrarAsync(CadastroV1 cadastro, CancellationToken ct);

    /// <summary>Define a senha pelo token do link (uso único, dentro da validade). Devolve o erro, ou vazio.</summary>
    Task<string> DefinirSenhaAsync(string token, string novaSenha, CancellationToken ct);

    /// <summary>A conta de quem está logado; nula quando o usuário não existe mais.</summary>
    Task<ContaV1?> ContaAsync(int usuarioId, CancellationToken ct);

    /// <summary>A política de login da empresa (ou a global, sem empresa ou sem escolha dela).</summary>
    Task<bool> LoginObrigatorioAsync(int? empresaId, CancellationToken ct);
}

/// <summary>
/// A empresa administrada pelo GESTOR (US #425, fase 3): os usuários dela (bloquear libera o assento), o código de
/// adesão novo e a política de login — tudo no <see cref="EscopoDaEmpresa"/>, como o catálogo.
/// </summary>
public interface IGestaoDaEmpresa
{
    Task<EmpresaDoGestorV1?> EmpresaAsync(EscopoDaEmpresa escopo, CancellationToken ct);

    Task<IReadOnlyList<UsuarioDaEmpresaV1>> UsuariosAsync(EscopoDaEmpresa escopo, CancellationToken ct);

    /// <summary>Bloqueia ou desbloqueia um usuário DA empresa; o de outra é <see cref="FalhaNaGestao.Proibida"/>.</summary>
    Task<ResultadoDaGestao<UsuarioDaEmpresaV1>> BloquearAsync(EscopoDaEmpresa escopo, int usuarioId, bool bloqueado, CancellationToken ct);

    /// <summary>Gera um código de adesão novo: o antigo deixa de valer na hora.</summary>
    Task<CodigoDeAdesaoV1> NovoCodigoAsync(EscopoDaEmpresa escopo, CancellationToken ct);

    /// <summary>Grava a política de login da empresa (nulo volta ao padrão global).</summary>
    Task<EmpresaDoGestorV1> DefinirPoliticaAsync(EscopoDaEmpresa escopo, bool? loginObrigatorio, CancellationToken ct);
}

/// <summary>
/// As licenças assinadas (US #425, fase 4): o trial pela impressão da máquina e a renovação pelo login. Sem a chave
/// privada configurada, <see cref="Disponivel"/> é falso e as rotas respondem 503.
/// </summary>
public interface ILicencas
{
    bool Disponivel { get; }

    /// <summary>
    /// O trial da máquina pela <paramref name="impressao"/>: contado do PRIMEIRO registro dela (reinstalar não reinicia),
    /// e gravado na máquina. Nulo sem impressão válida ou sem a chave.
    /// </summary>
    Task<LicencaV1?> TrialAsync(int maquinaId, string? impressao, CancellationToken ct);

    /// <summary>A licença de 30 dias para o usuário nesta máquina, ou a recusa (bloqueado, sem empresa, cancelada, cedo demais).</summary>
    Task<(LicencaV1? Licenca, RecusaDaRenovacao Recusa)> RenovarAsync(int usuarioId, int maquinaId, string? licencaAtual, CancellationToken ct);
}

/// <summary>A compra individual pelo gateway de pagamento (US #425, fase 5).</summary>
public interface IPagamentos
{
    /// <summary>
    /// Processa o aviso JÁ verificado (<see cref="RegrasDoGateway.Valida"/>): o pagamento aprovado cria a empresa de um
    /// assento e o usuário (e manda o link de definir a senha); o cancelamento corta a renovação. Falso quando o evento
    /// já tinha sido processado — o reenvio não duplica nada.
    /// </summary>
    Task<bool> ProcessarAsync(AvisoDoGatewayV1 aviso, CancellationToken ct);

    /// <summary>
    /// Para onde o comprador vai, com o plano, a periodicidade e o PREÇO GRAVADO pelo admin (projeto sync) — nunca um valor do
    /// cliente. Os do pedido chegam JÁ resolvidos (<see cref="RegrasDosPlanos.DoCheckout"/>). Com o Asaas configurado
    /// (pagamento-asaas), cria ou reaproveita o cliente, cria a cobrança Pix ou a página do cartão e grava a compra pendente; sem ele, o
    /// checkout do gateway genérico ou o SIMULADO, como antes. Sem o preço gravado, <see cref="FalhaNoGateway.Conflito"/>
    /// (<c>preco-indefinido</c>).
    /// </summary>
    Task<ResultadoDoGateway<CheckoutCriadoV1>> CheckoutAsync(CheckoutV1 pedido, string plano, string periodicidade, CancellationToken ct);

    /// <summary>
    /// O que a página de compra precisa saber: simulado ou não, as formas à venda (o teto da configuração menos as que o admin
    /// desligou, bugs-v9) e se o documento é exigido.
    /// </summary>
    Task<ConfiguracaoDoCheckoutV1> ConfiguracaoAsync(CancellationToken ct);

    /// <summary>A compra pelo código (pagamento-asaas), para a tela acompanhar; nula quando não existe.</summary>
    Task<CompraV1?> CompraAsync(string codigo, CancellationToken ct);

    /// <summary>
    /// Manda de novo o último e-mail da compra paga, ao endereço já gravado. Não diz o que fez: quem chama responde igual para
    /// qualquer código. Respeita <see cref="RegrasDosPagamentos.EsperaDoReenvioDoEmail"/> e
    /// <see cref="RegrasDosPagamentos.MaximoDeReenviosDoEmail"/>, e o que já está na fila não ganha outro envio.
    /// </summary>
    Task ReenviarEmailDaCompraAsync(string codigo, CancellationToken ct);

    /// <summary>
    /// Processa o webhook do Asaas JÁ conferido pelo token (<see cref="RegrasDosPagamentos.TokenDoWebhookValido"/>): o id do
    /// evento é gravado em <c>EventosDePagamento</c> na MESMA transação do efeito (o reenvio não duplica); o pagamento
    /// recebido ou confirmado ativa a compra pelo mesmo caminho do aviso genérico (a conta, a empresa individual e o plano) e cria
    /// ou estende a assinatura; o estorno encerra o acesso; a assinatura removida no Asaas é cancelada aqui; o vencimento e a remoção
    /// da cobrança só mudam a situação. Falso quando o evento já tinha sido processado.
    /// </summary>
    Task<bool> ProcessarDoAsaasAsync(EventoDoAsaas evento, CancellationToken ct);
}
