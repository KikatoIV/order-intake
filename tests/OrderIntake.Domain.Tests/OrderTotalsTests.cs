using OrderIntake.Domain.Orders;
using OrderIntake.Domain.Tests.Support;

namespace OrderIntake.Domain.Tests;

public class OrderTotalsTests
{
    [Fact]
    public void Order_LineTotal_RoundsHalfAwayFromZero_AndTotalEqualsTheSumOfLineTotals()
    {
        var order = Samples.Create(lines: new[]
        {
            new LineInput("A", "First", 1, 1.5m),
            new LineInput("B", "Second", 3, 0.10m),
            new LineInput("C", "Third", 2, 1.25m)
        });

        Assert.Equal(1.50m, order.Lines[0].LineTotal);
        Assert.Equal(0.30m, order.Lines[1].LineTotal);
        Assert.Equal(2.50m, order.Lines[2].LineTotal);
        Assert.Equal(4.30m, order.Subtotal);
        Assert.Equal(order.Subtotal, order.Total);
    }
}
