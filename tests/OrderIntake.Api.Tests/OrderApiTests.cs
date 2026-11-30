using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using OrderIntake.Api.Tests.Support;
using OrderIntake.Domain.Staffing;

namespace OrderIntake.Api.Tests;

public class OrderApiTests : IClassFixture<OrderApiFactory>
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly OrderApiFactory _factory;

    public OrderApiTests(OrderApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task GetStaff_ReturnsTheThreeSeededSalesReps()
    {
        var response = await _factory.CreateClient().GetAsync("/api/staff");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var people = await response.Content.ReadFromJsonAsync<List<StaffListItem>>(Json);
        Assert.Equal(
            new[]
            {
                (StaffIds.Ada, "Ada Okonkwo", "ada.okonkwo@northwind.example"),
                (StaffIds.Grace, "Grace Mensah", "grace.mensah@northwind.example"),
                (StaffIds.Linus, "Linus Berg", "linus.berg@northwind.example")
            },
            people!.Select(person => (person.Id, person.Name, person.Email)).ToArray());
    }

    [Fact]
    public async Task UpdateRequest_AcceptAfterTheOrderIsConfirmed_Returns409_AndLeavingPendingSupersedesIt()
    {
        var owner = Client(StaffIds.Ada);
        var created = await owner.PostAsJsonAsync("/api/orders", Payload("PO-2001"), Json);
        var orderId = (await created.Content.ReadFromJsonAsync<CreatedOrder>(Json))!.Order.Id;

        var requested = await Client(StaffIds.Grace).PostAsJsonAsync("/api/orders", Payload("PO-2001", quantity: 4), Json);
        Assert.Equal(HttpStatusCode.Accepted, requested.StatusCode);
        var requestId = (await requested.Content.ReadFromJsonAsync<CreatedRequest>(Json))!.UpdateRequest.Id;

        var confirmed = await owner.PostAsJsonAsync($"/api/orders/{orderId}/status", new { status = "Confirmed" }, Json);
        Assert.Equal(HttpStatusCode.OK, confirmed.StatusCode);

        var afterMove = await _factory.CreateClient().GetFromJsonAsync<RequestStatus>($"/api/update-requests/{requestId}", Json);
        Assert.Equal("Superseded", afterMove!.Status);

        var accept = await owner.PostAsJsonAsync($"/api/update-requests/{requestId}/accept", new { comment = "Too late" }, Json);
        Assert.Equal(HttpStatusCode.Conflict, accept.StatusCode);
        Assert.Equal("application/problem+json", accept.Content.Headers.ContentType?.MediaType);
        using var problem = await JsonDocument.ParseAsync(await accept.Content.ReadAsStreamAsync());
        Assert.Equal(409, problem.RootElement.GetProperty("status").GetInt32());

        var order = await _factory.CreateClient().GetFromJsonAsync<OrderTotal>($"/api/orders/{orderId}", Json);
        Assert.Equal("Confirmed", order!.Status);
        Assert.Equal(20m, order.Total);
    }

    [Fact]
    public async Task UpdateRequest_OnlyTheCreatingRepCanAccept_Returns403()
    {
        var created = await Client(StaffIds.Ada).PostAsJsonAsync("/api/orders", Payload("PO-403", quantity: 1), Json);
        var orderId = (await created.Content.ReadFromJsonAsync<CreatedOrder>(Json))!.Order.Id;
        var requested = await Client(StaffIds.Grace).PostAsJsonAsync("/api/orders", Payload("PO-403", quantity: 4), Json);
        var requestId = (await requested.Content.ReadFromJsonAsync<CreatedRequest>(Json))!.UpdateRequest.Id;

        var denied = await Client(StaffIds.Grace).PostAsJsonAsync(
            $"/api/update-requests/{requestId}/accept",
            new { comment = "Not mine" },
            Json);

        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        Assert.Equal("application/problem+json", denied.Content.Headers.ContentType?.MediaType);
        using var problem = await JsonDocument.ParseAsync(await denied.Content.ReadAsStreamAsync());
        Assert.Equal(403, problem.RootElement.GetProperty("status").GetInt32());
        Assert.Equal(
            "Only the sales rep who created the order can decide this request.",
            problem.RootElement.GetProperty("detail").GetString());

        var order = await _factory.CreateClient().GetFromJsonAsync<OrderTotal>($"/api/orders/{orderId}", Json);
        Assert.Equal(10m, order!.Total);
    }

    [Fact]
    public async Task UpdateRequest_DecidingTwice_Returns409()
    {
        var created = await Client(StaffIds.Ada).PostAsJsonAsync("/api/orders", Payload("PO-TWICE", quantity: 1), Json);
        var orderId = (await created.Content.ReadFromJsonAsync<CreatedOrder>(Json))!.Order.Id;
        var requested = await Client(StaffIds.Grace).PostAsJsonAsync("/api/orders", Payload("PO-TWICE", quantity: 2), Json);
        var requestId = (await requested.Content.ReadFromJsonAsync<CreatedRequest>(Json))!.UpdateRequest.Id;

        var owner = Client(StaffIds.Ada);
        var first = await owner.PostAsJsonAsync($"/api/update-requests/{requestId}/accept", new { comment = "Yes" }, Json);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);

        var second = await owner.PostAsJsonAsync($"/api/update-requests/{requestId}/accept", new { comment = "Again" }, Json);
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        Assert.Equal("application/problem+json", second.Content.Headers.ContentType?.MediaType);
        using var problem = await JsonDocument.ParseAsync(await second.Content.ReadAsStreamAsync());
        Assert.Equal(409, problem.RootElement.GetProperty("status").GetInt32());
        Assert.Contains("already", problem.RootElement.GetProperty("detail").GetString());

        var order = await _factory.CreateClient().GetFromJsonAsync<OrderTotal>($"/api/orders/{orderId}", Json);
        Assert.Equal(20m, order!.Total);
    }

    public static IEnumerable<object?[]> MissingOrUnknownStaff()
    {
        yield return new object?[] { null };
        yield return new object?[] { "11111111-1111-1111-1111-111111111111" };
    }

    [Theory]
    [MemberData(nameof(MissingOrUnknownStaff))]
    public async Task Write_MissingOrUnknownStaffId_Returns400SelectASalesRep(string? staffId)
    {
        var client = staffId is null ? _factory.CreateClient() : Client(Guid.Parse(staffId));
        var response = await client.PostAsJsonAsync("/api/orders", Payload("PO-2002"), Json);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        using var problem = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
        Assert.Equal(400, problem.RootElement.GetProperty("status").GetInt32());
        Assert.Equal("Select a sales rep (X-Staff-Id header).", problem.RootElement.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task Inbox_MissingStaffHeader_Returns400SelectASalesRep()
    {
        var response = await _factory.CreateClient().GetAsync("/api/inbox");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        using var problem = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
        Assert.Equal(400, problem.RootElement.GetProperty("status").GetInt32());
        Assert.Equal("Select a sales rep (X-Staff-Id header).", problem.RootElement.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task Comment_PostThenGet_Returns201AndListsOldestFirstWithAuthor()
    {
        var owner = Client(StaffIds.Ada);
        var created = await owner.PostAsJsonAsync("/api/orders", Payload("PO-2003"), Json);
        var orderId = (await created.Content.ReadFromJsonAsync<CreatedOrder>(Json))!.Order.Id;
        var clock = (FakeTimeProvider)_factory.Services.GetRequiredService<TimeProvider>();

        var first = await Client(StaffIds.Grace).PostAsJsonAsync(
            $"/api/orders/{orderId}/comments",
            new { body = "  Left at the dock.  " },
            Json);
        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        var firstBody = await first.Content.ReadFromJsonAsync<CommentBody>(Json);
        Assert.Equal(StaffIds.Grace, firstBody!.Author.Id);
        Assert.Equal("Grace Mensah", firstBody.Author.Name);
        Assert.Equal("Left at the dock.", firstBody.Body);

        clock.Advance(TimeSpan.FromMinutes(1));
        var second = await owner.PostAsJsonAsync(
            $"/api/orders/{orderId}/comments",
            new { body = "Received." },
            Json);
        Assert.Equal(HttpStatusCode.Created, second.StatusCode);

        var listed = await _factory.CreateClient().GetFromJsonAsync<List<CommentBody>>($"/api/orders/{orderId}/comments", Json);
        Assert.NotNull(listed);
        Assert.Equal(new[] { "Left at the dock.", "Received." }, listed.Select(comment => comment.Body));
        Assert.Equal(StaffIds.Grace, listed[0].Author.Id);
        Assert.Equal("Grace Mensah", listed[0].Author.Name);
        Assert.Equal(StaffIds.Ada, listed[1].Author.Id);
        Assert.Equal("Ada Okonkwo", listed[1].Author.Name);
        Assert.True(listed[0].CreatedAt < listed[1].CreatedAt);
    }

    private HttpClient Client(Guid staffId)
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Add("X-Staff-Id", staffId.ToString());
        return client;
    }

    private static object Payload(string externalRef, int quantity = 2) => new
    {
        externalRef,
        customer = new { id = "acme", email = "buyer@acme.test", name = "Acme Buyer" },
        currency = "USD",
        notes = "Leave at dock",
        lines = new[]
        {
            new { sku = "WIDGET", name = "Widget", quantity, unitPrice = 10.00m }
        }
    };

    private sealed record CreatedOrder(OrderId Order);
    private sealed record OrderId(Guid Id);
    private sealed record CreatedRequest(RequestId UpdateRequest);
    private sealed record RequestId(Guid Id);
    private sealed record RequestStatus(string Status);
    private sealed record OrderTotal(string Status, decimal Total);
    private sealed record StaffListItem(Guid Id, string Name, string Email);
    private sealed record CommentBody(Guid Id, AuthorBody Author, string Body, DateTime CreatedAt);
    private sealed record AuthorBody(Guid Id, string Name);
}
