namespace OrderIntake.Domain.Orders;

public sealed class UpdateConflictException : Exception
{
    public UpdateConflictException(string message, Guid? existingOrderId = null)
        : base(message)
    {
        ExistingOrderId = existingOrderId;
    }

    public Guid? ExistingOrderId { get; }
}
