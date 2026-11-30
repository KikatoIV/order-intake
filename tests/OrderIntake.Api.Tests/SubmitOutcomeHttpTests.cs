using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using OrderIntake.Api.Tests.Support;
using OrderIntake.Domain.Staffing;

namespace OrderIntake.Api.Tests;

public class SubmitOutcomeHttpTests : IClassFixture<OrderApiFactory>
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly OrderApiFactory _factory;

    public SubmitOutcomeHttpTests(OrderApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task Submit_NewCustomerAndExternalRef_Returns201Created()
    {
        var response = await Client(StaffIds.Ada).PostAsJsonAsync("/api/orders", Payload("PO-NEW"), Json);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<Envelope>(Json);
        Assert.Equal("created", body!.Outcome);
        Assert.Equal("Order PO-NEW was created.", body.Message);
        Assert.Equal(StaffIds.Ada, body.Order.CreatedBy.Id);
        Assert.EndsWith($"/api/orders/{body.Order.Id}", response.Headers.Location?.ToString());
    }

    public static IEnumerable<object[]> Outcomes()
    {
        yield return new object[] { "existing" };
        yield return new object[] { "updated" };
        yield return new object[] { "updateRequested" };
        yield return new object[] { "conflict" };
    }

    [Theory]
    [MemberData(nameof(Outcomes))]
    public async Task Submit_SameCustomerAndExternalRef_FollowsTheOutcomeTable(string outcome)
    {
        var owner = Client(StaffIds.Ada);
        var externalRef = "PO-" + outcome;
        var created = await owner.PostAsJsonAsync("/api/orders", Payload(externalRef, 1), Json);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var orderId = (await created.Content.ReadFromJsonAsync<Envelope>(Json))!.Order.Id;

        switch (outcome)
        {
            case "existing":
                var replay = await owner.PostAsJsonAsync("/api/orders", Payload(externalRef, 1), Json);
                Assert.Equal(HttpStatusCode.OK, replay.StatusCode);
                Assert.Equal("true", replay.Headers.GetValues("Idempotent-Replay").Single());
                var existing = await replay.Content.ReadFromJsonAsync<Envelope>(Json);
                Assert.Equal("existing", existing!.Outcome);
                Assert.Equal($"Order {externalRef} already exists – no changes.", existing.Message);
                Assert.Equal(orderId, existing.Order.Id);
                Assert.Equal(10m, existing.Order.Total);
                break;

            case "updated":
                var updatedResponse = await owner.PostAsJsonAsync("/api/orders", Payload(externalRef, 2), Json);
                Assert.Equal(HttpStatusCode.OK, updatedResponse.StatusCode);
                Assert.False(updatedResponse.Headers.Contains("Idempotent-Replay"));
                var updated = await updatedResponse.Content.ReadFromJsonAsync<UpdateEnvelope>(Json);
                Assert.Equal("updated", updated!.Outcome);
                Assert.Equal("Your changes were applied.", updated.Message);
                Assert.Equal("AutoApplied", updated.UpdateRequest!.Status);
                Assert.Equal(20m, updated.Order.Total);
                break;

            case "updateRequested":
                var other = Client(StaffIds.Grace);
                var first = await other.PostAsJsonAsync("/api/orders", Payload(externalRef, 2), Json);
                Assert.Equal(HttpStatusCode.Accepted, first.StatusCode);
                var requested = await first.Content.ReadFromJsonAsync<UpdateEnvelope>(Json);
                Assert.Equal("updateRequested", requested!.Outcome);
                Assert.Contains("Ada Okonkwo", requested.Message);
                Assert.EndsWith($"/api/update-requests/{requested.UpdateRequest!.Id}", first.Headers.Location?.ToString());
                Assert.Equal(10m, requested.Order.Total);

                var repeat = await other.PostAsJsonAsync("/api/orders", Payload(externalRef, 2), Json);
                Assert.Equal(HttpStatusCode.Accepted, repeat.StatusCode);
                var repeated = await repeat.Content.ReadFromJsonAsync<UpdateEnvelope>(Json);
                Assert.Equal(requested.UpdateRequest.Id, repeated!.UpdateRequest!.Id);
                break;

            case "conflict":
                var confirmed = await owner.PostAsJsonAsync($"/api/orders/{orderId}/status", new { status = "Confirmed" }, Json);
                Assert.Equal(HttpStatusCode.OK, confirmed.StatusCode);
                var conflict = await Client(StaffIds.Grace).PostAsJsonAsync("/api/orders", Payload(externalRef, 3), Json);
                Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
                Assert.Equal("application/problem+json", conflict.Content.Headers.ContentType?.MediaType);
                using (var problem = await JsonDocument.ParseAsync(await conflict.Content.ReadAsStreamAsync()))
                {
                    Assert.Equal(409, problem.RootElement.GetProperty("status").GetInt32());
                    var detail = problem.RootElement.GetProperty("detail").GetString();
                    Assert.Contains("Confirmed", detail);
                    Assert.Contains("can't be requested", detail);
                    Assert.Equal(orderId, problem.RootElement.GetProperty("existingOrderId").GetGuid());
                }

                var ownerConflict = await owner.PostAsJsonAsync("/api/orders", Payload(externalRef, 3), Json);
                Assert.Equal(HttpStatusCode.Conflict, ownerConflict.StatusCode);
                using (var ownerProblem = await JsonDocument.ParseAsync(await ownerConflict.Content.ReadAsStreamAsync()))
                {
                    Assert.Equal(409, ownerProblem.RootElement.GetProperty("status").GetInt32());
                    var ownerDetail = ownerProblem.RootElement.GetProperty("detail").GetString();
                    Assert.Contains("Confirmed", ownerDetail);
                    Assert.Contains("can't be requested", ownerDetail);
                    Assert.Equal(orderId, ownerProblem.RootElement.GetProperty("existingOrderId").GetGuid());
                }

                var order = await _factory.CreateClient().GetFromJsonAsync<OrderBody>($"/api/orders/{orderId}", Json);
                Assert.Equal(10m, order!.Total);
                break;
        }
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
        lines = new[]
        {
            new { sku = "WIDGET", name = "Widget", quantity, unitPrice = 10.00m }
        }
    };

    private sealed record Envelope(string Outcome, string Message, OrderBody Order);
    private sealed record UpdateEnvelope(string Outcome, string Message, OrderBody Order, RequestBody? UpdateRequest);
    private sealed record OrderBody(Guid Id, decimal Total, StaffBody CreatedBy);
    private sealed record StaffBody(Guid Id, string Name);
    private sealed record RequestBody(Guid Id, string Status);
}
