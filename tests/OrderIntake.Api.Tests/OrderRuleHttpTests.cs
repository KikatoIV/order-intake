using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using OrderIntake.Api.Tests.Support;
using OrderIntake.Domain.Staffing;
using OrderIntake.Infrastructure.Persistence;

namespace OrderIntake.Api.Tests;

public class OrderRuleHttpTests : IClassFixture<OrderApiFactory>
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly OrderApiFactory _factory;

    public OrderRuleHttpTests(OrderApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task ListOrders_ReturnsNewestFirst_AsTheClockAdvances()
    {
        var client = Client(StaffIds.Ada);
        var clock = (FakeTimeProvider)_factory.Services.GetRequiredService<TimeProvider>();
        var older = await client.PostAsJsonAsync("/api/orders", Payload("PO-OLDER", "cust-list-old", 1), Json);
        Assert.Equal(HttpStatusCode.Created, older.StatusCode);
        clock.Advance(TimeSpan.FromHours(1));
        var newer = await client.PostAsJsonAsync("/api/orders", Payload("PO-NEWER", "cust-list-new", 1), Json);
        Assert.Equal(HttpStatusCode.Created, newer.StatusCode);

        var listed = await _factory.CreateClient().GetFromJsonAsync<List<ListedOrder>>("/api/orders", Json);
        Assert.NotNull(listed);
        var ours = listed
            .Where(order => order.ExternalRef is "PO-NEWER" or "PO-OLDER")
            .Select(order => order.ExternalRef)
            .ToArray();
        Assert.Equal(new[] { "PO-NEWER", "PO-OLDER" }, ours);
    }

    [Fact]
    public async Task ChangeStatus_DisallowedTransition_Returns409ProblemDetails()
    {
        var owner = Client(StaffIds.Ada);
        var created = await owner.PostAsJsonAsync("/api/orders", Payload("PO-STATUS", 1), Json);
        var orderId = (await created.Content.ReadFromJsonAsync<CreatedEnvelope>(Json))!.Order.Id;

        var fulfilled = await owner.PostAsJsonAsync($"/api/orders/{orderId}/status", new { status = "Fulfilled" }, Json);
        Assert.Equal(HttpStatusCode.Conflict, fulfilled.StatusCode);
        Assert.Equal("application/problem+json", fulfilled.Content.Headers.ContentType?.MediaType);
        using var problem = await JsonDocument.ParseAsync(await fulfilled.Content.ReadAsStreamAsync());
        Assert.Equal(409, problem.RootElement.GetProperty("status").GetInt32());
    }

    [Fact]
    public async Task Inbox_WithoutStaffHeader_Returns400()
    {
        var response = await _factory.CreateClient().GetAsync("/api/inbox");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        using var problem = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
        Assert.Equal(400, problem.RootElement.GetProperty("status").GetInt32());
        Assert.Equal("select a sales rep", problem.RootElement.GetProperty("detail").GetString());
    }

    [Theory]
    [InlineData("{\"externalRef\":\"PO-BAD\",\"customer\":{\"id\":\"acme\",\"email\":\"buyer@acme.test\",\"name\":\"Acme\"},\"currency\":\"USD\",\"lines\":[{\"sku\":\"W\",\"name\":\"W\",\"quantity\":1.5,\"unitPrice\":1}]}")]
    [InlineData("{\"externalRef\":\"PO-BAD\",\"customer\":{\"id\":\"acme\",\"email\":\"buyer@acme.test\",\"name\":\"Acme\"},\"currency\":\"USD\",\"lines\":[{\"sku\":\"W\",\"name\":\"W\",\"quantity\":\"abc\",\"unitPrice\":1}]}")]
    [InlineData("{\"externalRef\":\"PO-BAD\",\"customer\":{\"id\":\"acme\",\"email\":\"buyer@acme.test\",\"name\":\"Acme\"},\"currency\":\"USD\",\"lines\":[{\"sku\":\"W\",\"name\":\"W\",\"quantity\":1,\"unitPrice\":\"x\"}]}")]
    [InlineData("{")]
    public async Task Submit_InvalidJson_Returns400ValidationProblemKeyedByPath(string body)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/orders")
        {
            Content = new StringContent(body, Encoding.UTF8, "application/json")
        };
        request.Headers.Add("X-Staff-Id", StaffIds.Ada.ToString());
        var response = await _factory.CreateClient().SendAsync(request);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        using var problem = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
        Assert.Equal(400, problem.RootElement.GetProperty("status").GetInt32());
        Assert.True(problem.RootElement.TryGetProperty("errors", out var errors));
        Assert.NotEmpty(errors.EnumerateObject());
    }

    [Fact]
    public async Task GetOrder_PendingOrder_AllowedTransitionsMatchTheTransitionTable()
    {
        var created = await Client(StaffIds.Ada).PostAsJsonAsync("/api/orders", Payload("PO-TRANSITIONS", 1), Json);
        var order = await created.Content.ReadFromJsonAsync<TransitionsEnvelope>(Json);

        Assert.Equal(new[] { "Confirmed", "Cancelled" }, order!.Order.AllowedTransitions);
    }

    [Fact]
    public async Task Submit_ConflictOnNonPendingOrder_IncludesExistingOrderId()
    {
        var owner = Client(StaffIds.Ada);
        var externalRef = "PO-EXT-ID";
        var created = await owner.PostAsJsonAsync("/api/orders", Payload(externalRef, 1), Json);
        var orderId = (await created.Content.ReadFromJsonAsync<CreatedEnvelope>(Json))!.Order.Id;
        await owner.PostAsJsonAsync($"/api/orders/{orderId}/status", new { status = "Confirmed" }, Json);

        var conflict = await Client(StaffIds.Grace).PostAsJsonAsync("/api/orders", Payload(externalRef, 2), Json);
        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        using var problem = await JsonDocument.ParseAsync(await conflict.Content.ReadAsStreamAsync());
        Assert.Equal(orderId, problem.RootElement.GetProperty("existingOrderId").GetGuid());
    }

    [Fact]
    public async Task Submit_OwnerResubmitsSamePayloadAsPendingRequest_ReturnsUpdated()
    {
        var owner = Client(StaffIds.Ada);
        var externalRef = "PO-OWNER-HTTP";
        await owner.PostAsJsonAsync("/api/orders", Payload(externalRef, 1), Json);
        await Client(StaffIds.Grace).PostAsJsonAsync("/api/orders", Payload(externalRef, 2), Json);

        var updated = await owner.PostAsJsonAsync("/api/orders", Payload(externalRef, 2), Json);
        Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
        var body = await updated.Content.ReadFromJsonAsync<OutcomeEnvelope>(Json);
        Assert.Equal("updated", body!.Outcome);
        Assert.Equal(20m, body.Order.Total);
    }

    [Fact]
    public async Task Inbox_CurrentAndProposedSnapshots_IncludeCurrency()
    {
        var owner = Client(StaffIds.Ada);
        await owner.PostAsJsonAsync("/api/orders", Payload("PO-INBOX-CURRENCY", 1), Json);
        await Client(StaffIds.Grace).PostAsJsonAsync("/api/orders", Payload("PO-INBOX-CURRENCY", 2), Json);

        var inbox = await owner.GetFromJsonAsync<List<InboxItem>>("/api/inbox", Json);
        var item = Assert.Single(inbox!);
        Assert.Equal("USD", item.Current.Currency);
        Assert.Equal("USD", item.Proposed.Currency);
    }

    private HttpClient Client(Guid staffId)
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Add("X-Staff-Id", staffId.ToString());
        return client;
    }

    private static object Payload(string externalRef, int quantity) =>
        Payload(externalRef, "acme", quantity);

    private static object Payload(string externalRef, string customerId, int quantity) => new
    {
        externalRef,
        customer = new { id = customerId, email = "buyer@acme.test", name = "Acme Buyer" },
        currency = "USD",
        lines = new[] { new { sku = "WIDGET", name = "Widget", quantity, unitPrice = 10.00m } }
    };

    private sealed record ListedOrder(string ExternalRef);
    private sealed record CreatedEnvelope(OrderId Order);
    private sealed record OrderId(Guid Id);
    private sealed record TransitionsEnvelope(TransitionsOrder Order);
    private sealed record TransitionsOrder(IReadOnlyList<string> AllowedTransitions);
    private sealed record OutcomeEnvelope(string Outcome, OrderTotal Order);
    private sealed record OrderTotal(decimal Total);
    private sealed record InboxItem(LinesSnapshot Current, LinesSnapshot Proposed);
    private sealed record LinesSnapshot(string Currency, decimal Subtotal, decimal Total);

    [Fact]
    public async Task CreatedOrder_PersistsUtcTimestamps_ReadableFromNewDbContextAndJson()
    {
        var client = Client(StaffIds.Ada);
        var externalRef = "PO-UTC-" + Guid.NewGuid().ToString("N")[..8];
        var created = await client.PostAsJsonAsync("/api/orders", Payload(externalRef, 1), Json);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var orderId = (await created.Content.ReadFromJsonAsync<CreatedEnvelope>(Json))!.Order.Id;

        var json = await client.GetStringAsync($"/api/orders/{orderId}");
        Assert.Matches("\"createdAt\":\"[^\"]+Z\"", json);
        Assert.Matches("\"updatedAt\":\"[^\"]+Z\"", json);

        await using var scope = _factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<OrderDbContext>();
        var order = await db.Orders.AsNoTracking().SingleAsync(order => order.Id == orderId);
        Assert.Equal(DateTimeKind.Utc, order.CreatedAt.Kind);
        Assert.Equal(DateTimeKind.Utc, order.UpdatedAt.Kind);
    }
}