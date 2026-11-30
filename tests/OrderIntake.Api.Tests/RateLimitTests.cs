using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using OrderIntake.Api.Tests.Support;

namespace OrderIntake.Api.Tests;

public class RateLimitTests
{
    [Fact]
    public async Task Write_Over20PerMinuteFromOneClient_Returns429WithRetryAfter()
    {
        await using var factory = new LowWriteLimitFactory();
        var client = factory.CreateClient();

        HttpResponseMessage? last = null;
        for (var attempt = 1; attempt <= 21; attempt++)
        {
            last = await client.PostAsync(
                "/api/orders",
                new StringContent("{}", Encoding.UTF8, "application/json"));
            if (attempt < 21)
                Assert.NotEqual(HttpStatusCode.TooManyRequests, last.StatusCode);
        }

        Assert.NotNull(last);
        Assert.Equal(HttpStatusCode.TooManyRequests, last!.StatusCode);
        Assert.True(last.Headers.TryGetValues("Retry-After", out var retryAfter));
        Assert.True(int.TryParse(retryAfter!.Single(), out var seconds));
        Assert.True(seconds >= 1);

        using var document = await JsonDocument.ParseAsync(await last.Content.ReadAsStreamAsync());
        Assert.Equal(429, document.RootElement.GetProperty("status").GetInt32());
    }

    private sealed class LowWriteLimitFactory : WebApplicationFactory<Program>
    {
        private readonly string _dbPath = Path.Combine(Path.GetTempPath(), $"order-intake-{Guid.NewGuid():N}.db");

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseSetting("ConnectionStrings:Orders", $"Data Source={_dbPath};Default Timeout=5;Cache=Shared");
            builder.UseSetting("RateLimiting:WritesPerMinute", "20");
            builder.UseSetting("RateLimiting:ReadsPerMinute", "60");
            builder.UseEnvironment("Development");
            builder.ConfigureServices(services =>
            {
                foreach (var descriptor in services.Where(item => item.ServiceType == typeof(TimeProvider)).ToList())
                    services.Remove(descriptor);
                services.AddSingleton<TimeProvider>(new FakeTimeProvider(new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero)));
            });
        }

        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            TryDelete(_dbPath);
            TryDelete(_dbPath + "-wal");
            TryDelete(_dbPath + "-shm");
        }

        private static void TryDelete(string path)
        {
            try
            {
                if (File.Exists(path))
                    File.Delete(path);
            }
            catch (IOException)
            {
            }
        }
    }
}