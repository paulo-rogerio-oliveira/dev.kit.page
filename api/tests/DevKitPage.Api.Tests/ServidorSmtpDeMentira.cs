using System.Collections.Concurrent;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography.X509Certificates;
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

    /// <summary>550 5.7.1 no MAIL FROM: o remetente não é da conta.</summary>
    RecusaRemetente,

    /// <summary>535 no AUTH e 530 no MAIL FROM: a senha errada.</summary>
    RecusaSenha,

    /// <summary>Aceita a conexão e não diz nada.</summary>
    Mudo,

    /// <summary>Cumprimenta só depois de 3 s e então aceita tudo: quem desistiu antes não pode mais entregar.</summary>
    Lento,

    /// <summary>Aceita a mensagem e não responde ao QUIT: o e-mail já saiu, e a despedida não pode desfazer isso.</summary>
    MudoNoQuit,
}

/// <summary>Como o servidor falso cifra a conexão.</summary>
public enum TlsDoServidor
{
    Nenhum,

    /// <summary>TLS desde o primeiro byte, o da porta 465: sem o handshake, o servidor não diz nada.</summary>
    Direto,

    /// <summary>Oferece o STARTTLS e só oferece o AUTH depois dele, como na porta 587.</summary>
    StartTls,
}

/// <summary>Uma mensagem que chegou ao servidor falso, já decodificada.</summary>
public sealed record CartaRecebida(string De, string Para, string Assunto, string Texto, bool Cifrada = false)
{
    public string Token => Uri.UnescapeDataString(Regex.Match(Texto, @"/definir-senha\?token=(\S+)").Groups[1].Value);

    public string TokenDoDownload => Uri.UnescapeDataString(Regex.Match(Texto, @"/baixar\?token=(\S+)").Groups[1].Value);
}

/// <summary>
/// Um servidor SMTP de verdade (TCP, em loopback) para os testes das rotas: a mensagem passa pelo cliente SMTP e pela rede,
/// e o teste lê o que CHEGOU. O modo muda no meio do teste, como um servidor que cai e volta.
/// </summary>
public sealed partial class ServidorSmtpDeMentira : IDisposable
{
    private readonly TlsDoServidor _tls;
    private readonly X509Certificate2? _certificado;
    private readonly ConcurrentQueue<(string Usuario, string Senha)> _logins = new();
    private int _conexoes;
    private readonly TcpListener _escuta = new(IPAddress.Loopback, 0);
    private readonly CancellationTokenSource _fim = new();
    private readonly ConcurrentQueue<CartaRecebida> _cartas = new();

    /// <param name="tls">Como a conexão é cifrada.</param>
    /// <param name="certificado">O certificado do servidor (com a chave), obrigatório com TLS.</param>
    public ServidorSmtpDeMentira(TlsDoServidor tls = TlsDoServidor.Nenhum, X509Certificate2? certificado = null)
    {
        _tls = tls;
        _certificado = certificado;
        _escuta.Start();
        _ = AceitarAsync();
    }

    public volatile ModoDoSmtp Modo = ModoDoSmtp.Aceita;

    public int Porta => ((IPEndPoint)_escuta.LocalEndpoint).Port;

    public IReadOnlyList<CartaRecebida> Cartas => _cartas.ToArray();

    /// <summary>O usuário e a senha de cada AUTH recebido.</summary>
    public IReadOnlyList<(string Usuario, string Senha)> Logins => _logins.ToArray();

    /// <summary>Quantas conexões chegaram: zero quando a API nem tentou.</summary>
    public int Conexoes => Volatile.Read(ref _conexoes);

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
            {
                var cliente = await _escuta.AcceptTcpClientAsync(_fim.Token);
                Interlocked.Increment(ref _conexoes);
                _ = AtenderAsync(cliente);
            }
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
                Stream canal = _tls == TlsDoServidor.Direto ? await CifrarAsync(cliente.GetStream()) : cliente.GetStream();
                var cifrada = _tls == TlsDoServidor.Direto;
                var (leitor, escritor) = Abrir(canal);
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
                        if (_tls == TlsDoServidor.StartTls && !cifrada)
                            await escritor.WriteLineAsync("250 STARTTLS");
                        else
                            await escritor.WriteLineAsync("250 AUTH LOGIN");
                    }
                    else if (comando == "STARTTLS" && _tls == TlsDoServidor.StartTls && !cifrada)
                    {
                        await escritor.WriteLineAsync("220 2.0.0 pode cifrar");
                        (leitor, escritor) = Abrir(await CifrarAsync(canal));
                        cifrada = true;
                    }
                    else if (comando.StartsWith("AUTH", StringComparison.Ordinal))
                    {
                        // "AUTH LOGIN", e o usuário e a senha em base64, um por vez (o usuário pode vir na mesma linha).
                        var usuario = linha.Split(' ') is [_, _, var naLinha] ? naLinha : null;
                        if (usuario is null)
                        {
                            await escritor.WriteLineAsync("334 VXNlcm5hbWU6");
                            usuario = await leitor.ReadLineAsync(_fim.Token);
                        }

                        await escritor.WriteLineAsync("334 UGFzc3dvcmQ6");
                        var senha = await leitor.ReadLineAsync(_fim.Token);
                        _logins.Enqueue((DeBase64(usuario), DeBase64(senha)));
                        await escritor.WriteLineAsync(Modo == ModoDoSmtp.RecusaSenha ? "535 5.7.8 Usuario ou senha invalidos" : "235 2.7.0 ok");
                    }
                    else if (comando.StartsWith("MAIL FROM", StringComparison.Ordinal))
                    {
                        de = Endereco(linha);
                        await escritor.WriteLineAsync(Modo switch
                        {
                            ModoDoSmtp.Indisponivel => "451 4.3.0 Tente mais tarde",
                            ModoDoSmtp.RecusaRemetente => "550 5.7.1 Remetente nao autorizado: " + de,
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
                        _cartas.Enqueue(Carta(de, para, dados) with { Cifrada = cifrada });
                        await escritor.WriteLineAsync("250 2.0.0 aceita");
                    }
                    else if (comando == "QUIT")
                    {
                        if (Modo == ModoDoSmtp.MudoNoQuit)
                            await Task.Delay(Timeout.Infinite, _fim.Token);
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
        catch (Exception e) when (e is OperationCanceledException or IOException or ObjectDisposedException or AuthenticationException)
        {
        }
    }

    private async Task<Stream> CifrarAsync(Stream aberta)
    {
        var tls = new SslStream(aberta);
        await tls.AuthenticateAsServerAsync(new SslServerAuthenticationOptions { ServerCertificate = _certificado }, _fim.Token);
        return tls;
    }

    /// <summary>Sem dispor os dois: quem fecha a conexão é o TcpClient, e o STARTTLS troca o par sobre a mesma.</summary>
    private static (StreamReader Leitor, StreamWriter Escritor) Abrir(Stream canal)
        => (new StreamReader(canal, Encoding.Latin1), new StreamWriter(canal, Encoding.Latin1) { NewLine = "\r\n", AutoFlush = true });

    private static string DeBase64(string? texto) => Encoding.UTF8.GetString(Convert.FromBase64String(texto ?? string.Empty));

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
