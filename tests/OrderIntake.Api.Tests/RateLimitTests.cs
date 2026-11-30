using System.Net;
using System.Text;
using System.Text.Json;
using OrderIntake.Api.Tests.Support;

namespace OrderIntake.Api.Tests;

public class RateLimitTests
{
    [Fact]
    public async Task Write_Over20PerMinuteFromOneClient_Returns429WithRetryAfter()
    {
        await using var factory = new OrderApiFactory();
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
}
