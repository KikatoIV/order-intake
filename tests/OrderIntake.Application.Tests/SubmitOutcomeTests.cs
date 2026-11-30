using OrderIntake.Application.Orders;
using OrderIntake.Application.Tests.Support;
using OrderIntake.Domain.Orders;
using OrderIntake.Domain.Staffing;

namespace OrderIntake.Application.Tests;

public class SubmitOutcomeTests
{
    [Fact]
    public async Task Submit_ReplayOfAnEarlierAcceptedVersion_ReturnsExistingWithoutReverting()
    {
        await using var app = await TestApp.CreateAsync();
        Guid requestId;
        await using (var scope = app.Open())
        {
            await Submit.OrderAsync(TestApp.Orders(scope), quantity: 1);
        }

        app.Staff.StaffId = StaffIds.Grace;
        await using (var scope = app.Open())
        {
            requestId = Assert.IsType<SubmitOrderResult.UpdateRequested>(await Submit.OrderAsync(TestApp.Orders(scope), quantity: 2)).Request.Id;
        }

        app.Staff.StaffId = StaffIds.Ada;
        await using (var scope = app.Open())
        {
            var accepted = await TestApp.Orders(scope).AcceptAsync(requestId, null, CancellationToken.None);
            // Accepting applies the proposed lines and recomputes the total.
            Assert.Equal(20m, accepted.Order.Total);
            await TestApp.Orders(scope).ChangeStatusAsync(accepted.Order.Id, "Confirmed", CancellationToken.None);
        }

        await using var replay = app.Open();
        var result = Assert.IsType<SubmitOrderResult.Existing>(await Submit.OrderAsync(TestApp.Orders(replay), quantity: 1));
        Assert.Equal(20m, result.Order.Total);
        Assert.Equal(OrderStatus.Confirmed, result.Order.Status);
    }

    [Fact]
    public async Task Submit_ConcurrentIdenticalRequestsOnTwoContexts_CreateOneOrder()
    {
        await using var app = await TestApp.CreateAsync();
        await using var first = app.Open();
        await using var second = app.Open();
        var results = await Task.WhenAll(
            Submit.OrderAsync(TestApp.Orders(first)),
            Submit.OrderAsync(TestApp.Orders(second)));

        Assert.Single(results, result => result is SubmitOrderResult.Created);
        Assert.Single(results, result => result is SubmitOrderResult.Existing);
        Assert.Equal(results[0].Order.Id, results[1].Order.Id);

        await using var check = app.Open();
        Assert.Single(await TestApp.Orders(check).ListAsync(CancellationToken.None));
    }

    [Fact]
    public async Task UpdateRequest_AcceptingOne_SupersedesTheOthersAndRecomputesTheTotal()
    {
        await using var app = await TestApp.CreateAsync();
        await using (var scope = app.Open())
        {
            await Submit.OrderAsync(TestApp.Orders(scope), quantity: 1);
        }

        Guid graceRequest;
        app.Staff.StaffId = StaffIds.Grace;
        await using (var scope = app.Open())
        {
            graceRequest = Assert.IsType<SubmitOrderResult.UpdateRequested>(await Submit.OrderAsync(TestApp.Orders(scope), quantity: 2)).Request.Id;
        }

        Guid linusRequest;
        app.Staff.StaffId = StaffIds.Linus;
        await using (var scope = app.Open())
        {
            linusRequest = Assert.IsType<SubmitOrderResult.UpdateRequested>(await Submit.OrderAsync(TestApp.Orders(scope), quantity: 3)).Request.Id;
        }

        app.Staff.StaffId = StaffIds.Ada;
        await using var decide = app.Open();
        var accepted = await TestApp.Orders(decide).AcceptAsync(graceRequest, "Ship the pair", CancellationToken.None);
        var order = accepted.Order;
        Assert.Equal(20m, order.Total);
        Assert.Equal(UpdateRequestStatus.Accepted, order.UpdateRequests.Single(request => request.Id == graceRequest).Status);
        Assert.Equal(UpdateRequestStatus.Superseded, order.UpdateRequests.Single(request => request.Id == linusRequest).Status);
        Assert.Equal(0, order.PendingUpdateRequestCount);
    }

    [Fact]
    public async Task Inbox_ShowsPendingRequestsOnlyForOrdersTheCurrentRepCreated()
    {
        await using var app = await TestApp.CreateAsync();
        await using (var scope = app.Open())
        {
            await Submit.OrderAsync(TestApp.Orders(scope), externalRef: "PO-ADA");
        }

        app.Staff.StaffId = StaffIds.Grace;
        await using (var scope = app.Open())
        {
            await Submit.OrderAsync(TestApp.Orders(scope), externalRef: "PO-GRACE", customerId: "globex");
            await Submit.OrderAsync(TestApp.Orders(scope), externalRef: "PO-ADA", quantity: 4);
        }

        app.Staff.StaffId = StaffIds.Ada;
        await using var ada = app.Open();
        var inbox = await TestApp.Orders(ada).InboxAsync(CancellationToken.None);
        Assert.Equal("PO-ADA", Assert.Single(inbox).ExternalRef);

        app.Staff.StaffId = StaffIds.Grace;
        await using var grace = app.Open();
        Assert.Empty(await TestApp.Orders(grace).InboxAsync(CancellationToken.None));
    }
}
