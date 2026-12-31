namespace DevKitPage.Contracts.V1;

/// <summary>
/// A última versão estável do dev.kit (US #405, <c>GET /api/versoes/ultima</c>, anônima) — o que o app
/// e a landing leem para oferecer a atualização. Vem da GitHub Release do repositório do dev.kit, mas
/// nada aqui aponta para o GitHub: o download passa pela API (<see cref="UrlDownload"/>), que é quem
/// conhece o token.
/// </summary>
/// <param name="Versao">O número do dev.kit (a tag <c>v136</c> é 136; a legada <c>v1.2.3</c> é 1).</param>
/// <param name="Tag">A tag da release, como está no GitHub.</param>
/// <param name="Nome">O nome da release (ou a tag, sem nome).</param>
/// <param name="PublicadaEm">Quando a release foi publicada.</param>
/// <param name="Destaques">Os itens de lista do corpo da release, sem markdown, no máximo 5.</param>
/// <param name="TamanhoBytes">O tamanho do pacote (o zip).</param>
/// <param name="Sha256">O SHA-256 do zip em hex minúsculo (o <c>digest</c> do asset ou o <c>&lt;zip&gt;.sha256</c>); nulo quando a release não o tem.</param>
/// <param name="UrlDownload">A rota da API que entrega o zip (autenticada).</param>
/// <param name="LoginObrigatorio">A política de login do app — a mesma de <c>GET /api/auth/politica</c>.</param>
/// <param name="Novidades">
/// As novidades COMPLETAS da release — o que o setup do dev.kit mostra no modo Atualizar, igual à janela Novidades do
/// app: cada item de lista do corpo, com o negrito do começo como título e o resto como texto, sem o corte dos
/// <paramref name="Destaques"/>; só o teto de segurança de <c>RegrasDeVersao.MaximoDeNovidades</c> itens e
/// <c>RegrasDeVersao.TamanhoMaximoDaNovidade</c> caracteres. Campo ADITIVO: o cliente que não o conhece o ignora, e
/// os destaques continuam iguais para a página de download e a landing. Vazio quando o corpo não tem itens de lista.
/// </param>
public sealed record VersaoV1(
    int Versao, string Tag, string Nome, DateTimeOffset PublicadaEm, IReadOnlyList<string> Destaques,
    long TamanhoBytes, string? Sha256, string UrlDownload, bool LoginObrigatorio, IReadOnlyList<NovidadeV1>? Novidades = null);

/// <summary>
/// Um item das novidades da release (<see cref="VersaoV1.Novidades"/>), em texto puro — sem HTML, imagem nem marcação
/// de link (o link fica só com o texto dele).
/// </summary>
/// <param name="Titulo">O trecho em negrito do começo do item (<c>- **Título**: texto</c>); vazio quando o item não o tem.</param>
/// <param name="Texto">O resto do item, sem o separador (<c>:</c>, <c>—</c>, <c>–</c>, <c>-</c>) que vinha depois do título.</param>
public sealed record NovidadeV1(string Titulo, string Texto);

/// <summary>Os códigos das recusas do download (assinaturas-e-leads, item 4) — a extensão <c>codigo</c> do ProblemDetails.</summary>
public static class CodigosDoDownloadV1
{
    /// <summary>403 de <c>GET /api/versoes/ultima/download</c>: a conta de teste baixa pelo link do e-mail.</summary>
    public const string TestePeloEmail = "teste-pelo-email";

    /// <summary>404: o token não é de um link de download.</summary>
    public const string LinkInvalido = "link-invalido";

    /// <summary>410: passou da validade, ou um link mais novo saiu.</summary>
    public const string LinkVencido = "link-vencido";

    /// <summary>410: os downloads do link acabaram.</summary>
    public const string LinkEsgotado = "link-esgotado";
}

/// <summary>O token do link do e-mail, no corpo de <c>POST /api/versoes/link/abrir</c>, <c>/download</c> e <c>/reenviar</c>.</summary>
public sealed record TokenDoDownloadV1(string? Token);

/// <summary>O link que ainda baixa: até quando vale e quantos downloads restam.</summary>
public sealed record LinkDeDownloadV1(DateTimeOffset ValeAte, int DownloadsRestantes);

/// <summary>O pedido do link pela conta logada (<c>POST /api/versoes/link</c>).</summary>
/// <param name="Enviado">O e-mail saiu; falso quando a API ainda vai tentar de novo, ou não conseguiu (a mensagem diz qual).</param>
public sealed record EnvioDoLinkV1(string Mensagem, bool Enviado);
