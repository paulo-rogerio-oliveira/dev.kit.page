using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;

namespace DevKitPage.Api.Tests;

/// <summary>Como o servidor falso responde.</summary>
public enum ModoDoSmtp
{
    Aceita,

    /// <summary>451 no MAIL FROM: a falha temporária.</summary>
    Indisponivel,

    /// <summary>550 5.1.1 no RCPT TO: a caixa não existe.</summary>
    RecusaDestinatario,

    /// <summary>535 no AUTH e 530 no MAIL FROM: a senha errada.</summary>
    RecusaSenha,

    /// <summary>Aceita a conexão e não diz nada.</summary>
    Mudo,

    /// <summary>Cumprimenta só depois de 3 s e então aceita tudo: quem desistiu antes não pode mais entregar.</summary>
    Lento,
}

/// <summary>Uma mensagem que chegou ao servidor falso, já decodificada.</summary>
public sealed record CartaRecebida(string De, string Para, string Assunto, string Texto)
{
    public string Token => Uri.UnescapeDataString(Regex.Match(Texto, @"/definir-senha\?token=(\S+)").Groups[1].Value);

    public string TokenDoDownload => Uri.UnescapeDataString(Regex.Match(Texto, @"/baixar\?token=(\S+)").Groups[1].Value);
}

/// <summary>
/// Um servidor SMTP de verdade (TCP, em loopback) para os testes das rotas: a mensagem passa pelo <c>SmtpClient</c> e pela rede,
/// e o teste lê o que CHEGOU. O modo muda no meio do teste, como um servidor que cai e volta.
/// </summary>
public sealed partial class ServidorSmtpDeMentira : IDisposable
{
    private readonly TcpListener _escuta = new(IPAddress.Loopback, 0);
    private readonly CancellationTokenSource _fim = new();
    private readonly ConcurrentQueue<CartaRecebida> _cartas = new();

    public ServidorSmtpDeMentira()
    {
        _escuta.Start();
        _ = AceitarAsync();
    }

    public volatile ModoDoSmtp Modo = ModoDoSmtp.Aceita;

    public int Porta => ((IPEndPoint)_escuta.LocalEndpoint).Port;

    public IReadOnlyList<CartaRecebida> Cartas => _cartas.ToArray();

    /// <summary>As settings da API que apontam para este servidor.</summary>
    public Dictionary<string, string?> Configuracao(params (string Chave, string? Valor)[] mais)
    {
        var cfg = new Dictionary<string, string?>
        {
            ["Email:Host"] = "127.0.0.1", ["Email:Porta"] = Porta.ToString(System.Globalization.CultureInfo.InvariantCulture), ["Email:Ssl"] = "false",
            ["Email:Remetente"] = "dev.kit <nao-responda@site.test>",
        };
        foreach (var (chave, valor) in mais)
            cfg[chave] = valor;
        return cfg;
    }

    public void Dispose()
    {
        _fim.Cancel();
        _escuta.Stop();
        _fim.Dispose();
    }

    private async Task AceitarAsync()
    {
        try
        {
            while (true)
                _ = AtenderAsync(await _escuta.AcceptTcpClientAsync(_fim.Token));
        }
        catch (Exception e) when (e is OperationCanceledException or SocketException or ObjectDisposedException)
        {
        }
    }

    private async Task AtenderAsync(TcpClient cliente)
    {
        try
        {
            using (cliente)
            {
                using var leitor = new StreamReader(cliente.GetStream(), Encoding.Latin1);
                await using var escritor = new StreamWriter(cliente.GetStream(), Encoding.Latin1) { NewLine = "\r\n", AutoFlush = true };
                if (Modo == ModoDoSmtp.Mudo)
                {
                    await Task.Delay(Timeout.Infinite, _fim.Token);
                    return;
                }

                if (Modo == ModoDoSmtp.Lento)
                    await Task.Delay(TimeSpan.FromSeconds(3), _fim.Token);
                await escritor.WriteLineAsync("220 smtp.de.mentira ESMTP");
                string de = string.Empty, para = string.Empty;
                while (await leitor.ReadLineAsync(_fim.Token) is { } linha)
                {
                    var comando = linha.ToUpperInvariant();
                    if (comando.StartsWith("EHLO", StringComparison.Ordinal))
                    {
                        await escritor.WriteLineAsync("250-smtp.de.mentira");
                        await escritor.WriteLineAsync("250 AUTH LOGIN");
                    }
                    else if (comando.StartsWith("AUTH", StringComparison.Ordinal))
                    {
                        // "AUTH LOGIN <usuário em base64>": falta só a senha.
                        await escritor.WriteLineAsync("334 UGFzc3dvcmQ6");
                        await leitor.ReadLineAsync(_fim.Token);
                        await escritor.WriteLineAsync(Modo == ModoDoSmtp.RecusaSenha ? "535 5.7.8 Usuario ou senha invalidos" : "235 2.7.0 ok");
                    }
                    else if (comando.StartsWith("MAIL FROM", StringComparison.Ordinal))
                    {
                        de = Endereco(linha);
                        await escritor.WriteLineAsync(Modo switch
                        {
                            ModoDoSmtp.Indisponivel => "451 4.3.0 Tente mais tarde",
                            ModoDoSmtp.RecusaSenha => "530 5.7.0 Autenticacao exigida",
                            _ => "250 2.1.0 ok",
                        });
                    }
                    else if (comando.StartsWith("RCPT TO", StringComparison.Ordinal))
                    {
                        para = Endereco(linha);
                        await escritor.WriteLineAsync(Modo == ModoDoSmtp.RecusaDestinatario ? "550 5.1.1 Caixa inexistente" : "250 2.1.5 ok");
                    }
                    else if (comando == "DATA")
                    {
                        await escritor.WriteLineAsync("354 mande");
                        var dados = new List<string>();
                        while (await leitor.ReadLineAsync(_fim.Token) is { } parte && parte != ".")
                            dados.Add(parte.StartsWith("..", StringComparison.Ordinal) ? parte[1..] : parte);
                        _cartas.Enqueue(Carta(de, para, dados));
                        await escritor.WriteLineAsync("250 2.0.0 aceita");
                    }
                    else if (comando == "QUIT")
                    {
                        await escritor.WriteLineAsync("221 2.0.0 tchau");
                        return;
                    }
                    else
                    {
                        await escritor.WriteLineAsync("250 ok");
                    }
                }
            }
        }
        catch (Exception e) when (e is OperationCanceledException or IOException or ObjectDisposedException)
        {
        }
    }

    private static string Endereco(string linha) => linha[(linha.IndexOf('<') + 1)..linha.IndexOf('>')];

    private static CartaRecebida Carta(string de, string para, List<string> linhas)
    {
        var vazia = linhas.IndexOf(string.Empty);
        // O cabeçalho dobrado (a continuação começa por espaço) volta a ser uma linha só.
        var cabecalhos = string.Join('\n', linhas.Take(vazia)).Replace("\n ", " ", StringComparison.Ordinal).Split('\n');
        string Valor(string nome) => cabecalhos.FirstOrDefault(c => c.StartsWith(nome + ":", StringComparison.OrdinalIgnoreCase))?[(nome.Length + 1)..].Trim() ?? string.Empty;
        var corpo = string.Join("\r\n", linhas.Skip(vazia + 1));
        var texto = Valor("Content-Transfer-Encoding").ToLowerInvariant() switch
        {
            "base64" => Encoding.UTF8.GetString(Convert.FromBase64String(corpo)),
            "quoted-printable" => Imprimivel(corpo.Replace("=\r\n", string.Empty, StringComparison.Ordinal)),
            _ => corpo,
        };
        var assunto = PalavraCodificada().Replace(Regex.Replace(Valor("Subject"), @"\?=\s+=\?", "?==?"), m => m.Groups[1].Value.ToUpperInvariant() == "B"
            ? Encoding.UTF8.GetString(Convert.FromBase64String(m.Groups[2].Value))
            : Imprimivel(m.Groups[2].Value.Replace('_', ' ')));
        return new CartaRecebida(de, para, assunto, texto);
    }

    private static string Imprimivel(string texto)
        => Encoding.UTF8.GetString(Encoding.Latin1.GetBytes(Regex.Replace(texto, "=([0-9A-Fa-f]{2})", m => ((char)Convert.ToByte(m.Groups[1].Value, 16)).ToString())));

    [GeneratedRegex(@"=\?utf-8\?([BQ])\?([^?]*)\?=", RegexOptions.IgnoreCase)]
    private static partial Regex PalavraCodificada();
}
