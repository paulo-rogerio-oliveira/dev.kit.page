using System.Text.RegularExpressions;
using DevKitPage.Core;

namespace DevKitPage.Api.Tests;

/// <summary>
/// O envio de e-mail falso (US #425): guarda as mensagens, e o teste lê o link de definir a senha do texto — o mesmo
/// caminho do dev que abre o e-mail.
/// </summary>
public sealed partial class EmailsDeTeste : IEnvioDeEmail
{
    private readonly List<MensagemDeEmail> _mensagens = [];

    public IReadOnlyList<MensagemDeEmail> Mensagens
    {
        get
        {
            lock (_mensagens)
                return _mensagens.ToArray();
        }
    }

    /// <summary>O resultado de todo envio enquanto não for nulo: a mensagem não sai.</summary>
    public ResultadoDoEnvioDeEmail? Falha { get; set; }

    public Task<ResultadoDoEnvioDeEmail> EnviarAsync(MensagemDeEmail mensagem, CancellationToken ct)
    {
        if (Falha is { } falha)
            return Task.FromResult(falha);
        lock (_mensagens)
            _mensagens.Add(mensagem);
        return Task.FromResult(ResultadoDoEnvioDeEmail.Ok);
    }

    /// <summary>O token do ÚLTIMO link mandado ao e-mail.</summary>
    public string TokenPara(string email)
    {
        var mensagem = Mensagens.Last(m => string.Equals(m.Para, email, StringComparison.OrdinalIgnoreCase));
        return Uri.UnescapeDataString(Token().Match(mensagem.Texto).Groups[1].Value);
    }

    /// <summary>O token do ÚLTIMO link de baixar o teste mandado ao e-mail.</summary>
    public string TokenDoDownloadPara(string email)
    {
        var mensagem = Mensagens.Last(m => string.Equals(m.Para, email, StringComparison.OrdinalIgnoreCase) && m.Texto.Contains("/baixar?token=", StringComparison.Ordinal));
        return Uri.UnescapeDataString(TokenDoDownload().Match(mensagem.Texto).Groups[1].Value);
    }

    [GeneratedRegex(@"/baixar\?token=(\S+)")]
    private static partial Regex TokenDoDownload();

    [GeneratedRegex(@"/definir-senha\?token=(\S+)")]
    private static partial Regex Token();
}
