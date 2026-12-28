using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

namespace DevKitPage.Api.Tests;

/// <summary>
/// Uma autoridade certificadora só do teste e os certificados que ela assina: o TLS dos testes é conferido de verdade (a cadeia, o
/// nome e a validade), sem instalar nada na máquina.
/// </summary>
public sealed class CertificadosDeTeste : IDisposable
{
    private readonly X509Certificate2 _raiz;
    private readonly List<X509Certificate2> _emitidos = [];

    public CertificadosDeTeste()
    {
        using var chave = RSA.Create(2048);
        var pedido = new CertificateRequest("CN=Raiz do teste do dev.kit", chave, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        pedido.CertificateExtensions.Add(new X509BasicConstraintsExtension(true, false, 0, true));
        pedido.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.KeyCertSign, true));
        _raiz = pedido.CreateSelfSigned(DateTimeOffset.UtcNow.AddYears(-2), DateTimeOffset.UtcNow.AddYears(1));
    }

    /// <summary>A raiz, sem a chave: o que o cliente confia.</summary>
    public X509Certificate2Collection Raizes => [X509CertificateLoader.LoadCertificate(_raiz.RawData)];

    /// <summary>O certificado de 127.0.0.1, ou de outro nome, ou já vencido.</summary>
    public X509Certificate2 Emitir(string? outroNome = null, bool vencido = false)
    {
        using var chave = RSA.Create(2048);
        var pedido = new CertificateRequest("CN=smtp.de.mentira", chave, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        var nomes = new SubjectAlternativeNameBuilder();
        if (outroNome is null)
            nomes.AddIpAddress(IPAddress.Loopback);
        else
            nomes.AddDnsName(outroNome);
        pedido.CertificateExtensions.Add(nomes.Build());
        pedido.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension([new Oid("1.3.6.1.5.5.7.3.1")], false));
        var agora = DateTimeOffset.UtcNow;
        using var publico = pedido.Create(_raiz, agora.AddMonths(-2), vencido ? agora.AddDays(-1) : agora.AddMonths(2), RandomNumberGenerator.GetBytes(8));
        using var comChave = publico.CopyWithPrivateKey(chave);
        // O SChannel (Windows) não usa a chave efêmera: o PFX a recarrega.
        var certificado = X509CertificateLoader.LoadPkcs12(comChave.Export(X509ContentType.Pfx), null);
        _emitidos.Add(certificado);
        return certificado;
    }

    public void Dispose()
    {
        _raiz.Dispose();
        _emitidos.ForEach(c => c.Dispose());
    }
}
