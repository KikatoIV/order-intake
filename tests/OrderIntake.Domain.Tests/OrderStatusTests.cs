using OrderIntake.Domain.Orders;
using OrderIntake.Domain.Staffing;
using OrderIntake.Domain.Tests.Support;

namespace OrderIntake.Domain.Tests;

public class OrderStatusTests
{
    private static readonly IReadOnlyDictionary<OrderStatus, OrderStatus[]> Allowed = new Dictionary<OrderStatus, OrderStatus[]>
    {
        [OrderStatus.Pending] = new[] { OrderStatus.Confirmed, OrderStatus.Cancelled },
        [OrderStatus.Confirmed] = new[] { OrderStatus.Fulfilled, OrderStatus.Cancelled },
        [OrderStatus.Fulfilled] = Array.Empty<OrderStatus>(),
        [OrderStatus.Cancelled] = Array.Empty<OrderStatus>()
    };

    public static IEnumerable<object[]> AllPairs()
    {
        foreach (var from in Enum.GetValues<OrderStatus>())
        {
            foreach (var to in Enum.GetValues<OrderStatus>())
                yield return new object[] { from, to };
        }
    }

    [Theory]
    [MemberData(nameof(AllPairs))]
    public void Order_ChangeStatus_AllowsOnlyTheTransitionTable_AndLeavingPendingSupersedesRequests(OrderStatus from, OrderStatus to)
    {
        var order = OrderIn(from);
        UpdateRequest? pending = null;
        if (from == OrderStatus.Pending)
        {
            pending = order.AddPendingRequest(
                Order.Prepare("REF-1", "cust-1", "ada@example.com", "Ada Lovelace", "USD", null, Samples.Lines(4)),
                StaffIds.Grace,
                null,
                Samples.Now);
        }

        var version = order.Version;
        var updatedAt = order.UpdatedAt;
        var later = updatedAt.AddHours(1);

        if (from == to)
        {
            order.ChangeStatus(to, StaffIds.Ada, later);
            Assert.Equal(from, order.Status);
            Assert.Equal(updatedAt, order.UpdatedAt);
            Assert.Equal(version, order.Version);
            if (pending is not null)
                Assert.Equal(UpdateRequestStatus.Pending, pending.Status);
            return;
        }

        if (!Allowed[from].Contains(to))
        {
            var ex = Assert.Throws<InvalidStatusTransitionException>(() => order.ChangeStatus(to, StaffIds.Ada, later));
            Assert.Equal(from, order.Status);
            Assert.Equal(version, order.Version);
            Assert.Contains(from.ToString(), ex.Message);
            if (Allowed[from].Length == 0)
                Assert.Contains("none", ex.Message);
            else
            {
                foreach (var allowed in Allowed[from])
                    Assert.Contains(allowed.ToString(), ex.Message);
            }

            return;
        }

        order.ChangeStatus(to, StaffIds.Ada, later);
        Assert.Equal(to, order.Status);
        Assert.Equal(later, order.UpdatedAt);
        Assert.Equal(Allowed[to], order.AllowedTransitions);
        if (from == OrderStatus.Pending)
            Assert.Equal(UpdateRequestStatus.Superseded, pending!.Status);
    }

    [Fact]
    public void Order_ApplyUpdate_RevalidatesThePayload_AndRecomputesTheTotal()
    {
        var order = Samples.Create(lines: Samples.Lines(1, 10m));
        var later = Samples.Now.AddMinutes(5);

        order.ApplyUpdate("cust-1", "ada@example.com", "Ada Lovelace", "USD", null, Samples.Lines(2, 10m), later);

        Assert.Equal(20m, order.Total);
        Assert.Equal(20m, order.Subtotal);
        Assert.Equal(later, order.UpdatedAt);

        var version = order.Version;
        Assert.Throws<DomainValidationException>(() =>
            order.ApplyUpdate("cust-1", "ada@example.com", "Ada Lovelace", "USD", null, Samples.Lines(1, 1.005m), later.AddMinutes(1)));
        Assert.Equal(20m, order.Total);
        Assert.Equal(version, order.Version);
    }

    private static Order OrderIn(OrderStatus status)
    {
        var order = Samples.Create();
        var now = Samples.Now;
        void Step(OrderStatus next)
        {
            now = now.AddMinutes(1);
            order.ChangeStatus(next, StaffIds.Ada, now);
        }

        switch (status)
        {
            case OrderStatus.Pending:
                break;
            case OrderStatus.Confirmed:
                Step(OrderStatus.Confirmed);
                break;
            case OrderStatus.Fulfilled:
                Step(OrderStatus.Confirmed);
                Step(OrderStatus.Fulfilled);
                break;
            case OrderStatus.Cancelled:
                Step(OrderStatus.Cancelled);
                break;
            default:
                throw new ArgumentOutOfRangeException(nameof(status));
        }

        return order;
    }
}
