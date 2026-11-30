namespace OrderIntake.Domain.Orders;

public sealed class InvalidStatusTransitionException : Exception
{
    public InvalidStatusTransitionException(
        OrderStatus current,
        OrderStatus attempted,
        IReadOnlyList<OrderStatus> allowed)
        : base(Describe(current, attempted, allowed))
    {
        Current = current;
        Attempted = attempted;
        Allowed = allowed;
    }

    public OrderStatus Current { get; }
    public OrderStatus Attempted { get; }
    public IReadOnlyList<OrderStatus> Allowed { get; }

    private static string Describe(
        OrderStatus current,
        OrderStatus attempted,
        IReadOnlyList<OrderStatus> allowed)
    {
        var allowedText = allowed.Count == 0
            ? "none"
            : string.Join(", ", allowed);
        return $"Cannot change status from {current} to {attempted}. Current status is {current}. Allowed transitions: {allowedText}.";
    }
}
