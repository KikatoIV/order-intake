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
        Assert.Equal(
            $"Order {externalRef} is Confirmed; changes can't be requested.",
            problem.RootElement.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task Submit_AtCapBoundary_Accepts100Lines64SkuAnd200Name()
    {
        var lines = Enumerable.Range(1, 100)
            .Select(i => new { sku = $"SKU-{i}", name = "Widget", quantity = 1, unitPrice = 1m })
            .ToArray();
        var cap = await Client(StaffIds.Ada).PostAsJsonAsync(
            "/api/orders",
            new
            {
                externalRef = "PO-CAP-" + Guid.NewGuid().ToString("N")[..6],
                customer = new { id = "acme", email = "buyer@acme.test", name = "Acme Buyer" },
                currency = "USD",
                lines
            },
            Json);
        Assert.Equal(HttpStatusCode.Created, cap.StatusCode);

        var sku = new string('S', 64);
        var name = new string('N', 200);
        var text = await Client(StaffIds.Ada).PostAsJsonAsync(
            "/api/orders",
            new
            {
                externalRef = "PO-TEXT-" + Guid.NewGuid().ToString("N")[..6],
                customer = new { id = "acme", email = "buyer@acme.test", name = "Acme Buyer" },
                currency = "USD",
                lines = new[] { new { sku, name, quantity = 1, unitPrice = 1m } }
            },
            Json);
        Assert.Equal(HttpStatusCode.Created, text.StatusCode);
    }

    [Fact]
    public async Task UpdateRequest_NonOwnerReject_Returns403()
    {
        var owner = Client(StaffIds.Ada);
        var externalRef = "PO-REJECT-403";
        await owner.PostAsJsonAsync("/api/orders", Payload(externalRef, 1), Json);
        var requested = await Client(StaffIds.Grace).PostAsJsonAsync("/api/orders", Payload(externalRef, 2), Json);
        var requestId = (await requested.Content.ReadFromJsonAsync<RequestEnvelope>(Json))!.UpdateRequest.Id;

        var denied = await Client(StaffIds.Grace).PostAsJsonAsync(
            $"/api/update-requests/{requestId}/reject",
            new { comment = "Not owner" },
            Json);
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        Assert.Equal("application/problem+json", denied.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task Submit_MoreThan100Lines_Returns400()
    {
        var lines = Enumerable.Range(1, 101)
            .Select(i => new { sku = $"SKU-{i}", name = "Widget", quantity = 1, unitPrice = 1m })
            .ToArray();
        var body = new
        {
            externalRef = "PO-101",
            customer = new { id = "acme", email = "buyer@acme.test", name = "Acme Buyer" },
            currency = "USD",
            lines
        };
        var response = await Client(StaffIds.Ada).PostAsJsonAsync("/api/orders", body, Json);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        using var problem = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
        Assert.True(problem.RootElement.TryGetProperty("errors", out var errors));
        Assert.True(errors.TryGetProperty("lines", out _));
    }

    [Fact]
    public async Task Submit_OverlongSkuOrName_Returns400()
    {
        var longSku = new string('S', 65);
        var response = await Client(StaffIds.Ada).PostAsJsonAsync(
            "/api/orders",
            new
            {
                externalRef = "PO-LONG-SKU",
                customer = new { id = "acme", email = "buyer@acme.test", name = "Acme Buyer" },
                currency = "USD",
                lines = new[] { new { sku = longSku, name = "Widget", quantity = 1, unitPrice = 1m } }
            },
            Json);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);

        var longName = new string('N', 201);
        response = await Client(StaffIds.Ada).PostAsJsonAsync(
            "/api/orders",
            new
            {
                externalRef = "PO-LONG-NAME",
                customer = new { id = "acme", email = "buyer@acme.test", name = "Acme Buyer" },
                currency = "USD",
                lines = new[] { new { sku = "SKU", name = longName, quantity = 1, unitPrice = 1m } }
            },
            Json);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task GetOrder_UnknownId_Returns404ProblemJson()
    {
        var response = await _factory.CreateClient().GetAsync($"/api/orders/{Guid.NewGuid()}");
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task GetOrder_InvalidGuidPath_Returns404ProblemJson()
    {
        var response = await _factory.CreateClient().GetAsync("/api/orders/abc");
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task Submit_OwnerEdit_SupersedesAnotherRepsPendingRequest()
    {
        var owner = Client(StaffIds.Ada);
        var externalRef = "PO-SUPERSEDE-OWNER";
        await owner.PostAsJsonAsync("/api/orders", Payload(externalRef, 1), Json);
        var graceReq = await Client(StaffIds.Grace).PostAsJsonAsync("/api/orders", Payload(externalRef, 2), Json);
        var graceId = (await graceReq.Content.ReadFromJsonAsync<RequestEnvelope>(Json))!.UpdateRequest.Id;

        await owner.PostAsJsonAsync("/api/orders", Payload(externalRef, 3), Json);

        var status = await _factory.CreateClient().GetFromJsonAsync<RequestStatus>($"/api/update-requests/{graceId}", Json);
        Assert.Equal("Superseded", status!.Status);
    }

    [Fact]
    public async Task Inbox_ItemCarriesProposedCustomerAndNotes()
    {
        var owner = Client(StaffIds.Ada);
        var externalRef = "PO-INBOX-NOTES-" + Guid.NewGuid().ToString("N")[..8];
        await owner.PostAsJsonAsync(
            "/api/orders",
            new
            {
                externalRef,
                customer = new { id = "acme", email = "buyer@acme.test", name = "Acme Buyer" },
                currency = "USD",
                notes = "Original",
                lines = new[] { new { sku = "WIDGET", name = "Widget", quantity = 1, unitPrice = 10m } }
            },
            Json);
        await Client(StaffIds.Grace).PostAsJsonAsync(
            "/api/orders",
            new
            {
                externalRef,
                customer = new { id = "acme", email = "proposed@acme.test", name = "Acme Proposed Ltd" },
                currency = "USD",
                notes = "Proposed notes",
                lines = new[] { new { sku = "WIDGET", name = "Widget", quantity = 1, unitPrice = 10m } }
            },
            Json);

        var inbox = await owner.GetFromJsonAsync<List<InboxItem>>("/api/inbox", Json);
        var item = Assert.Single(inbox!, candidate => candidate.Proposed.Notes == "Proposed notes");
        Assert.Equal("Original", item.Current.Notes);
        Assert.Equal("Proposed notes", item.Proposed.Notes);
        Assert.Equal("acme", item.Proposed.Customer.Id);
        Assert.Equal("proposed@acme.test", item.Proposed.Customer.Email);
        Assert.Equal("Acme Proposed Ltd", item.Proposed.Customer.Name);
        Assert.Equal("Acme Buyer", item.Current.Customer.Name);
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
    private sealed record OutcomeEnvelope(string Outcome, OrderTotal Order);
    private sealed record OrderTotal(decimal Total);
    private sealed record RequestEnvelope(UpdateRequestId UpdateRequest);
    private sealed record UpdateRequestId(Guid Id);
    private sealed record RequestStatus(string Status);
    private sealed record InboxItem(OrderSnapshot Current, OrderSnapshot Proposed);
    private sealed record OrderSnapshot(CustomerSnapshot Customer, string Currency, string? Notes);
    private sealed record CustomerSnapshot(string Id, string Email, string Name);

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