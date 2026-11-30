namespace OrderIntake.Domain.Orders;

public sealed class UpdateConflictException : Exception
{
    public UpdateConflictException(string message)
        : base(message)
    {
    }
}
