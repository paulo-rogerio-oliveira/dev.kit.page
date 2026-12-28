using System.Collections.Concurrent;
using Microsoft.Extensions.Logging;

namespace DevKitPage.Api.Tests;

/// <summary>Todas as linhas de log da API, de qualquer categoria e nível, com a exceção.</summary>
internal sealed class LogsDaApi : ILoggerProvider, ILogger
{
    private readonly ConcurrentQueue<string> _linhas = new();

    public IReadOnlyList<string> Linhas => _linhas.ToArray();

    public ILogger CreateLogger(string categoryName) => this;

    public void Dispose()
    {
    }

    public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

    public bool IsEnabled(LogLevel logLevel) => true;

    public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        => _linhas.Enqueue($"{formatter(state, exception)} {exception}");
}
