using OrderIntake.Domain.Orders;
using OrderIntake.Domain.Staffing;

namespace OrderIntake.Api.Orders;

public sealed class CreateOrderRequest
{
    public string? ExternalRef { get; set; }
    public CustomerRequest? Customer { get; set; }
    public string? Currency { get; set; }
    public string? Notes { get; set; }
    public string? ChangeComment { get; set; }
    public List<LineRequest>? Lines { get; set; }
}

public sealed class CustomerRequest
{
    public string? Id { get; set; }
    public string? Email { get; set; }
    public string? Name { get; set; }
}

public sealed class LineRequest
{
    public string? Sku { get; set; }
    public string? Name { get; set; }
    public int? Quantity { get; set; }
    public decimal? UnitPrice { get; set; }
}

public sealed class ChangeStatusRequest
{
    public string? Status { get; set; }
}

public sealed class DecisionRequest
{
    public string? Comment { get; set; }
}

public sealed class CommentRequest
{
    public string? Body { get; set; }
}

public sealed record CommentResponse(Guid Id, StaffResponse Author, string Body, DateTime CreatedAt);

public sealed record SubmitResponse(
    string Outcome,
    string Message,
    OrderResponse Order,
    UpdateRequestResponse? UpdateRequest);

public sealed record DecisionResponse(UpdateRequestResponse UpdateRequest, OrderResponse Order);

public sealed record OrderResponse(
    Guid Id,
    string ExternalRef,
    CustomerResponse Customer,
    string Currency,
    string? Notes,
    IReadOnlyList<LineResponse> Lines,
    decimal Subtotal,
    decimal Total,
    string Status,
    IReadOnlyList<string> AllowedTransitions,
    DateTime CreatedAt,
    DateTime UpdatedAt,
    StaffResponse CreatedBy,
    int PendingUpdateRequestCount);

public sealed record CustomerResponse(string Id, string Email, string Name);

public sealed record LineResponse(string Sku, string Name, int Quantity, decimal UnitPrice, decimal LineTotal);

public sealed record StaffResponse(Guid Id, string Name);

public sealed record StaffListItem(Guid Id, string Name, string Email);

public sealed record UpdateRequestResponse(
    Guid Id,
    Guid OrderId,
    string ExternalRef,
    string Status,
    string? Comment,
    string? DecisionComment,
    StaffResponse RequestedBy,
    StaffResponse? DecidedBy,
    DateTime CreatedAt,
    DateTime? DecidedAt,
    ProposalResponse Proposed);

public sealed record ProposalResponse(
    CustomerResponse Customer,
    string Currency,
    string? Notes,
    IReadOnlyList<LineResponse> Lines,
    decimal Subtotal,
    decimal Total);

public sealed record InboxItemResponse(
    Guid Id,
    Guid OrderId,
    string ExternalRef,
    StaffResponse Requester,
    string? Comment,
    DateTime CreatedAt,
    OrderSnapshot Current,
    OrderSnapshot Proposed);

public sealed record OrderSnapshot(
    CustomerResponse Customer,
    string Currency,
    string? Notes,
    IReadOnlyList<LineResponse> Lines,
    decimal Subtotal,
    decimal Total);

public static class OrderMapper
{
    public static OrderResponse ToOrder(Order order, IReadOnlyDictionary<Guid, Staff> staff) => new(
        order.Id,
        order.ExternalRef,
        new CustomerResponse(order.Customer.Id, order.Customer.Email, order.Customer.Name),
        order.Currency,
        order.Notes,
        order.Lines
            .OrderBy(line => line.Position)
            .Select(ToLine)
            .ToArray(),
        order.Subtotal,
        order.Total,
        order.Status.ToString(),
        order.AllowedTransitions.Select(status => status.ToString()).ToArray(),
        order.CreatedAt,
        order.UpdatedAt,
        ToStaff(order.CreatedByStaffId, staff),
        order.PendingUpdateRequestCount);

    public static UpdateRequestResponse ToRequest(Order order, UpdateRequest request, IReadOnlyDictionary<Guid, Staff> staff) => new(
        request.Id,
        order.Id,
        order.ExternalRef,
        request.Status.ToString(),
        request.Comment,
        request.DecisionComment,
        ToStaff(request.RequestedByStaffId, staff),
        request.DecidedByStaffId is Guid decided ? ToStaff(decided, staff) : null,
        request.CreatedAt,
        request.DecidedAt,
        new ProposalResponse(
            new CustomerResponse(request.CustomerId, request.CustomerEmail, request.CustomerName),
            request.Currency,
            request.Notes,
            request.Lines.OrderBy(line => line.Position).Select(line => new LineResponse(line.Sku, line.Name, line.Quantity, line.UnitPrice, line.LineTotal)).ToArray(),
            request.Subtotal,
            request.Total));

    public static InboxItemResponse ToInboxItem(Order order, UpdateRequest request, IReadOnlyDictionary<Guid, Staff> staff) => new(
        request.Id,
        order.Id,
        order.ExternalRef,
        ToStaff(request.RequestedByStaffId, staff),
        request.Comment,
        request.CreatedAt,
        new OrderSnapshot(
            new CustomerResponse(order.Customer.Id, order.Customer.Email, order.Customer.Name),
            order.Currency,
            order.Notes,
            order.Lines.OrderBy(line => line.Position).Select(ToLine).ToArray(),
            order.Subtotal,
            order.Total),
        new OrderSnapshot(
            new CustomerResponse(request.CustomerId, request.CustomerEmail, request.CustomerName),
            request.Currency,
            request.Notes,
            request.Lines.OrderBy(line => line.Position).Select(line => new LineResponse(line.Sku, line.Name, line.Quantity, line.UnitPrice, line.LineTotal)).ToArray(),
            request.Subtotal,
            request.Total));

    private static LineResponse ToLine(OrderLine line) =>
        new(line.Sku, line.Name, line.Quantity, line.UnitPrice, line.LineTotal);

    private static StaffResponse ToStaff(Guid id, IReadOnlyDictionary<Guid, Staff> staff) =>
        new(id, staff.TryGetValue(id, out var person) ? person.Name : "");
}
