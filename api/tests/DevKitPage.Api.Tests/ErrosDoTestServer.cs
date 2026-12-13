using System.Collections.Concurrent;
using DevKitPage.Core;
using Microsoft.Extensions.Logging;

namespace DevKitPage.Api.Tests;

/// <summary>Diagnóstico limitado e mascarado de exceções do TestServer; não serve para provar ausência de segredo no log original.</summary>
internal sealed class ErrosDoTestServer : ILoggerProvider
{
    private readonly ConcurrentQueue<string> _erros = new();
    public IEnumerable<string> Erros => _erros.ToArray();
    public ILogger CreateLogger(string categoria) => new Registrador(this, categoria);
    public void Dispose() { }

    private sealed class Registrador(ErrosDoTestServer dono, string categoria) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel nivel) => nivel >= LogLevel.Error;
        public void Log<TState>(LogLevel nivel, EventId evento, TState estado, Exception? erro, Func<TState, Exception?, string> formatar)
        {
            if (!IsEnabled(nivel) || erro is null) return;
            dono._erros.Enqueue(RegrasDosRelatos.Mascarar($"{categoria}: {formatar(estado, erro)}\n{erro}", 4000));
            while (dono._erros.Count > 10) dono._erros.TryDequeue(out _);
        }
    }
}
