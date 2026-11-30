namespace OrderIntake.Domain.Orders;

public sealed class NotOrderOwnerException : Exception
{
    public NotOrderOwnerException()
        : base("Only the sales rep who created the order can decide this request.")
    {
    }
}
