using Microsoft.Extensions.DependencyInjection;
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
            Assert.Equal(20m, accepted.Order.Total);
            await TestApp.Orders(scope).ChangeStatusAsync(accepted.Order.Id, "Confirmed", CancellationToken.None);
        }

        await using var replay = app.Open();
        var result = Assert.IsType<SubmitOrderResult.Existing>(await Submit.OrderAsync(TestApp.Orders(replay), quantity: 1));
        Assert.Equal(20m, result.Order.Total);
        Assert.Equal(OrderStatus.Confirmed, result.Order.Status);
    }

    [Fact]
    public async Task Submit_ParallelIdenticalCreatesOnSeparateDbContexts_CreateExactlyOneOrderPerCustomerAndRef()
    {
        const int workers = 8;
        await using var app = await TestApp.CreateAsync();
        using var barrier = new Barrier(workers);
        var scopes = new AsyncServiceScope[workers];
        var tasks = new Task<SubmitOrderResult>[workers];

        try
        {
            for (var i = 0; i < workers; i++)
            {
                scopes[i] = app.Open();
                var orders = TestApp.Orders(scopes[i]);
                tasks[i] = Task.Run(async () =>
                {
                    barrier.SignalAndWait();
                    return await Submit.OrderAsync(orders, externalRef: "PO-RACE", customerId: "race-co");
                });
            }

            var results = await Task.WhenAll(tasks);
            Assert.Single(results, result => result is SubmitOrderResult.Created);
            Assert.All(results, result => Assert.True(result is SubmitOrderResult.Created or SubmitOrderResult.Existing));
            Assert.Single(results.Select(result => result.Order.Id).Distinct());

            await using var check = app.Open();
            var listed = await TestApp.Orders(check).ListAsync(CancellationToken.None);
            Assert.Equal(
                1,
                listed.Count(order => order.Customer.Id == "race-co" && order.ExternalRef == "PO-RACE"));
        }
        finally
        {
            for (var i = 0; i < workers; i++)
            {
                if (scopes[i] is { } scope)
                    await scope.DisposeAsync();
            }
        }
    }

    [Fact]
    public async Task Submit_ParallelIdenticalOwnerUpdates_ReturnUpdatedAndExisting()
    {
        await using var app = await TestApp.CreateAsync();
        await using (var scope = app.Open())
        {
            await Submit.OrderAsync(TestApp.Orders(scope), externalRef: "PO-OWNER-RACE", quantity: 1);
        }

        const int workers = 2;
        using var barrier = new Barrier(workers);
        var scopes = new AsyncServiceScope[workers];
        var tasks = new Task<SubmitOrderResult>[workers];
        try
        {
            for (var i = 0; i < workers; i++)
            {
                scopes[i] = app.Open();
                var orders = TestApp.Orders(scopes[i]);
                tasks[i] = Task.Run(async () =>
                {
                    barrier.SignalAndWait();
                    return await Submit.OrderAsync(orders, externalRef: "PO-OWNER-RACE", quantity: 2);
                });
            }

            var results = await Task.WhenAll(tasks);
            Assert.Single(results, result => result is SubmitOrderResult.Updated);
            Assert.Single(results, result => result is SubmitOrderResult.Existing);
            Assert.Equal(results[0].Order.Id, results[1].Order.Id);
        }
        finally
        {
            for (var i = 0; i < workers; i++)
            {
                if (scopes[i] is { } scope)
                    await scope.DisposeAsync();
            }
        }
    }

    [Fact]
    public async Task Submit_ParallelIdenticalOtherRepUpdates_ReturnTheSameUpdateRequested()
    {
        await using var app = await TestApp.CreateAsync();
        await using (var scope = app.Open())
        {
            await Submit.OrderAsync(TestApp.Orders(scope), externalRef: "PO-GRACE-RACE", quantity: 1);
        }

        app.Staff.StaffId = StaffIds.Grace;
        const int workers = 2;
        using var barrier = new Barrier(workers);
        var scopes = new AsyncServiceScope[workers];
        var tasks = new Task<SubmitOrderResult>[workers];
        try
        {
            for (var i = 0; i < workers; i++)
            {
                scopes[i] = app.Open();
                var orders = TestApp.Orders(scopes[i]);
                tasks[i] = Task.Run(async () =>
                {
                    barrier.SignalAndWait();
                    return await Submit.OrderAsync(orders, externalRef: "PO-GRACE-RACE", quantity: 2);
                });
            }

            var results = await Task.WhenAll(tasks);
            Assert.All(results, result => Assert.IsType<SubmitOrderResult.UpdateRequested>(result));
            Assert.Single(results.Select(result => ((SubmitOrderResult.UpdateRequested)result).Request.Id).Distinct());
        }
        finally
        {
            for (var i = 0; i < workers; i++)
            {
                if (scopes[i] is { } scope)
                    await scope.DisposeAsync();
            }
        }
    }

    [Fact]
    public async Task Submit_OwnerResubmitsSamePayloadAsAnotherRepsPendingRequest_ReturnsUpdated()
    {
        await using var app = await TestApp.CreateAsync();
        await using (var scope = app.Open())
        {
            await Submit.OrderAsync(TestApp.Orders(scope), quantity: 1);
        }

        Guid graceRequestId;
        app.Staff.StaffId = StaffIds.Grace;
        await using (var grace = app.Open())
        {
            var requested = Assert.IsType<SubmitOrderResult.UpdateRequested>(
                await Submit.OrderAsync(TestApp.Orders(grace), quantity: 2));
            graceRequestId = requested.Request.Id;
            Assert.Equal(10m, requested.Order.Total);
        }

        app.Staff.StaffId = StaffIds.Ada;
        await using var owner = app.Open();
        var updated = Assert.IsType<SubmitOrderResult.Updated>(
            await Submit.OrderAsync(TestApp.Orders(owner), quantity: 3));
        Assert.Equal(30m, updated.Order.Total);
        Assert.Equal(UpdateRequestStatus.AutoApplied, updated.Request.Status);
        var superseded = updated.Order.UpdateRequests.Single(request => request.Id == graceRequestId);
        Assert.Equal(UpdateRequestStatus.Superseded, superseded.Status);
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
    public async Task UpdateRequest_RejectingLeavesOrderUnchangedAndMarksRequestRejected()
    {
        await using var app = await TestApp.CreateAsync();
        Guid orderId;
        Guid requestId;
        await using (var scope = app.Open())
        {
            orderId = (await Submit.OrderAsync(TestApp.Orders(scope), quantity: 1)).Order.Id;
        }

        app.Staff.StaffId = StaffIds.Grace;
        await using (var graceScope = app.Open())
        {
            requestId = Assert.IsType<SubmitOrderResult.UpdateRequested>(
                await Submit.OrderAsync(TestApp.Orders(graceScope), quantity: 4)).Request.Id;
        }

        app.Staff.StaffId = StaffIds.Ada;
        await using var ownerScope = app.Open();
        var orders = TestApp.Orders(ownerScope);
        var rejected = await orders.RejectAsync(requestId, "No thanks", CancellationToken.None);
        Assert.Equal(UpdateRequestStatus.Rejected, rejected.Request.Status);
        Assert.Equal(10m, rejected.Order.Total);
        Assert.Equal(1, rejected.Order.Lines[0].Quantity);
        var reloaded = await orders.GetAsync(orderId, CancellationToken.None);
        Assert.Equal(10m, reloaded.Total);
        Assert.Equal(1, reloaded.Lines[0].Quantity);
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