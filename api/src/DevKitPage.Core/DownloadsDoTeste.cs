using DevKitPage.Contracts.V1;

namespace DevKitPage.Core;

/// <summary>
/// O link de baixar o dev.kit que vai no e-mail do teste (assinaturas-e-leads, item 4). Só o hash do token fica no banco. As
/// datas são o que aconteceu com o link — saiu, foi aberto, foi baixado —, e a que não aconteceu fica nula.
/// </summary>
public sealed class LinkDeDownload
{
    public long Id { get; set; }
    public int UsuarioId { get; set; }
    public Usuario? Usuario { get; set; }
    public string TokenHash { get; set; } = string.Empty;
    public DateTime CriadoEmUtc { get; set; }
    public DateTime ExpiraEmUtc { get; set; }

    /// <summary>Quando o servidor SMTP aceitou o e-mail com este link.</summary>
    public DateTime? EnviadoEmUtc { get; set; }

    /// <summary>A primeira vez que a página do link foi aberta: não consome o link.</summary>
    public DateTime? AbertoEmUtc { get; set; }

    /// <summary>Quantos downloads o link já COMEÇOU; o teto é <see cref="OpcoesDaConta.DownloadsDoLink"/>.</summary>
    public int Downloads { get; set; }

    /// <summary>O primeiro download que chegou ao fim; o interrompido só conta em <see cref="Downloads"/>.</summary>
    public DateTime? BaixadoEmUtc { get; set; }

    /// <summary>Quando um link mais novo da mesma conta saiu: daí em diante este não vale.</summary>
    public DateTime? SubstituidoEmUtc { get; set; }
}

/// <summary>Por que o link não baixa.</summary>
public enum RecusaDoLink
{
    Nenhuma,

    /// <summary>O token não é de um link de download (adulterado, de outro tipo) ou a conta não pode baixar — sem dizer qual.</summary>
    Invalido,
    Vencido,
    Esgotado,
}

/// <summary>
/// O download do teste de 14 dias pelo link do e-mail. O link nasce e sai com o e-mail do cadastro
/// (<see cref="IEnviosDeEmail"/>); aqui ficam a conferência, o consumo e o pedido de outro link.
/// </summary>
public interface IDownloadsDoTeste
{
    /// <summary>Esta conta só baixa pelo link do e-mail? Lido do banco a cada pedido: a mudança na conta vale na hora.</summary>
    Task<bool> SoPeloLinkAsync(int usuarioId, CancellationToken ct);

    /// <summary>Confere o token sem mudar nada; o link só vem quando pode baixar.</summary>
    Task<(LinkDeDownload? Link, RecusaDoLink Recusa)> ConferirAsync(string? token, CancellationToken ct);

    /// <summary>A página do link foi aberta: confere e registra a primeira abertura, sem consumir.</summary>
    Task<(LinkDeDownloadV1? Link, RecusaDoLink Recusa)> AbrirAsync(string? token, CancellationToken ct);

    /// <summary>Gasta um dos downloads do link, se ele ainda vale (decidido no banco: pedidos simultâneos não passam do teto).</summary>
    Task<RecusaDoLink> ConsumirAsync(long linkId, CancellationToken ct);

    /// <summary>O pacote chegou ao fim. Nunca lança: a resposta já foi inteira.</summary>
    Task ConcluirAsync(long linkId);

    /// <summary>Manda outro link ao dono do token (mesmo vencido ou esgotado). O token desconhecido não faz nada, e quem chama não sabe.</summary>
    Task ReenviarAsync(string? token, CancellationToken ct);

    /// <summary>Manda o link ao e-mail da própria conta, dizendo se ele saiu.</summary>
    Task<ResultadoDaGestao<EnvioDoLinkV1>> EnviarAsync(int usuarioId, CancellationToken ct);
}

/// <summary>As regras puras do download do teste.</summary>
public static class RegrasDoDownload
{
    /// <summary>
    /// A conta do teste: sem empresa, com a licença dos 14 dias (<see cref="RegrasDeLicenca.Licenca"/>: sem outro tipo e sem "sem
    /// prazo" dados pelo admin) e fora do Pro. Assinante, usuário de empresa e admin não são teste. A empresa é conferida aqui, e
    /// não só pelo tipo: o admin pode gravar "trial" também no usuário de empresa e no assinante.
    /// </summary>
    public static bool ContaDeTeste(Usuario usuario, Empresa? empresa)
        => empresa is null
           && usuario.Plano != PlanosV1.Pro
           && RegrasDeLicenca.Licenca(usuario, empresa) is { Tipo: TiposDaLicencaDoUsuario.Trial, SemPrazo: false };

    /// <summary>O link (com a conta dele carregada) ainda baixa?</summary>
    public static RecusaDoLink Avaliar(LinkDeDownload? link, DateTime agora, int limite)
        => link?.Usuario is null || link.Usuario.BloqueadoPeloAdmin ? RecusaDoLink.Invalido
            : link.SubstituidoEmUtc is not null || link.ExpiraEmUtc <= agora ? RecusaDoLink.Vencido
            : link.Downloads >= limite ? RecusaDoLink.Esgotado
            : RecusaDoLink.Nenhuma;

    /// <summary>O código e a frase da recusa, com o que fazer.</summary>
    public static (string Codigo, string Mensagem) Descrever(RecusaDoLink recusa, int horas) => recusa switch
    {
        RecusaDoLink.Vencido => (CodigosDoDownloadV1.LinkVencido, $"Este link venceu: ele vale por {horas} horas, ou até outro mais novo ser enviado. Peça outro para o mesmo e-mail."),
        RecusaDoLink.Esgotado => (CodigosDoDownloadV1.LinkEsgotado, "O limite de downloads deste link acabou. Peça outro para o mesmo e-mail."),
        _ => (CodigosDoDownloadV1.LinkInvalido, "Este link não é válido. Confira se o endereço veio inteiro do e-mail, ou faça o cadastro do teste."),
    };
}
