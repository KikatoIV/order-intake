using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using OrderIntake.Api;

namespace OrderIntake.Api.Tests;

public class ApiExceptionHandlerTests
{
    [Fact]
    public async Task TryHandleAsync_UnmappedException_LogsErrorWithException()
    {
        var sink = new LogSink();
        var handler = new ApiExceptionHandler(sink);
        var context = new DefaultHttpContext
        {
            Request = { Method = "POST", Path = "/api/orders" }
        };
        var exception = new InvalidOperationException("test-only failure");

        var handled = await handler.TryHandleAsync(context, exception, CancellationToken.None);

        Assert.False(handled);
        var entry = Assert.Single(sink.Entries, item => item.Level == LogLevel.Error);
        Assert.Same(exception, entry.Exception);
        Assert.Contains("POST", entry.Message, StringComparison.Ordinal);
        Assert.Contains("/api/orders", entry.Message, StringComparison.Ordinal);
    }

    private sealed class LogSink : ILogger<ApiExceptionHandler>
    {
        public List<(LogLevel Level, Exception? Exception, string Message)> Entries { get; } = new();

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(
            LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter) =>
            Entries.Add((logLevel, exception, formatter(state, exception)));
    }
}