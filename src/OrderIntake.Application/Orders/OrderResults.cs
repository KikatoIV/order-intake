using OrderIntake.Domain.Orders;

namespace OrderIntake.Application.Orders;

public abstract record SubmitOrderResult(Order Order, string Message)
{
    public sealed record Created(Order Order, string Message) : SubmitOrderResult(Order, Message);
    public sealed record Existing(Order Order, string Message) : SubmitOrderResult(Order, Message);
    public sealed record Updated(Order Order, UpdateRequest Request, string Message) : SubmitOrderResult(Order, Message);
    public sealed record UpdateRequested(Order Order, UpdateRequest Request, string Message) : SubmitOrderResult(Order, Message);
}
