using OrderIntake.Application.Orders;
using OrderIntake.Domain;
using OrderIntake.Domain.Orders;
using OrderIntake.Domain.Staffing;

namespace OrderIntake.Api.Orders;

public static class OrderEndpoints
{
    public static void MapOrderEndpoints(this WebApplication app)
    {
        var reads = app.MapGroup("").RequireRateLimiting("reads");
        var writes = app.MapGroup("").RequireRateLimiting("writes");

        writes.MapPost("/api/orders", CreateOrder);
        reads.MapGet("/api/orders/{id:guid}", GetOrder);
        reads.MapGet("/api/orders", ListOrders);
        writes.MapPost("/api/orders/{id:guid}/status", ChangeStatus);
        reads.MapGet("/api/staff", ListStaff);
        reads.MapGet("/api/inbox", Inbox);
        reads.MapGet("/api/update-requests/{id:guid}", GetUpdateRequest);
        writes.MapPost("/api/update-requests/{id:guid}/accept", Accept);
        writes.MapPost("/api/update-requests/{id:guid}/reject", Reject);
        reads.MapGet("/api/orders/{id:guid}/comments", ListComments);
        writes.MapPost("/api/orders/{id:guid}/comments", AddComment);
    }

    private static async Task<IResult> CreateOrder(
        CreateOrderRequest? body,
        OrderService orders,
        HttpContext http,
        CancellationToken cancellationToken)
    {
        if (body is null)
        {
            throw new DomainValidationException(new Dictionary<string, string[]>
            {
                ["body"] = new[] { "Request body is required." }
            });
        }

        var result = await orders.SubmitAsync(
            body.ExternalRef,
            body.Customer?.Id,
            body.Customer?.Email,
            body.Customer?.Name,
            body.Currency,
            body.Notes,
            body.ChangeComment,
            body.Lines?.Select(line => new LineInput(line.Sku, line.Name, line.Quantity, line.UnitPrice)).ToList(),
            cancellationToken);
        var staff = await orders.StaffByIdAsync(cancellationToken);

        return result switch
        {
            SubmitOrderResult.Created created => Results.Created(
                $"/api/orders/{created.Order.Id}",
                Envelope("created", created, null, staff)),
            SubmitOrderResult.Existing existing => Existing(http, Envelope("existing", existing, null, staff)),
            SubmitOrderResult.Updated updated => Results.Ok(Envelope("updated", updated, updated.Request, staff)),
            SubmitOrderResult.UpdateRequested requested => Results.Accepted(
                $"/api/update-requests/{requested.Request.Id}",
                Envelope("updateRequested", requested, requested.Request, staff)),
            _ => throw new InvalidOperationException("Unknown submit result.")
        };
    }

    private static async Task<IResult> GetOrder(Guid id, OrderService orders, CancellationToken cancellationToken)
    {
        var order = await orders.GetAsync(id, cancellationToken);
        var staff = await orders.StaffByIdAsync(cancellationToken);
        return Results.Ok(OrderMapper.ToOrder(order, staff));
    }

    private static async Task<IResult> ListOrders(OrderService orders, CancellationToken cancellationToken)
    {
        var listed = await orders.ListAsync(cancellationToken);
        var staff = await orders.StaffByIdAsync(cancellationToken);
        return Results.Ok(listed.Select(order => OrderMapper.ToOrder(order, staff)).ToArray());
    }

    private static async Task<IResult> ChangeStatus(
        Guid id,
        ChangeStatusRequest? body,
        OrderService orders,
        CancellationToken cancellationToken)
    {
        var order = await orders.ChangeStatusAsync(id, body?.Status, cancellationToken);
        var staff = await orders.StaffByIdAsync(cancellationToken);
        return Results.Ok(OrderMapper.ToOrder(order, staff));
    }

    private static async Task<IResult> ListStaff(OrderService orders, CancellationToken cancellationToken)
    {
        var people = await orders.ListStaffAsync(cancellationToken);
        return Results.Ok(people.Select(person => new StaffListItem(person.Id, person.Name, person.Email)).ToArray());
    }

    private static async Task<IResult> Inbox(OrderService orders, CancellationToken cancellationToken)
    {
        var listed = await orders.InboxAsync(cancellationToken);
        var staff = await orders.StaffByIdAsync(cancellationToken);
        var items = listed
            .SelectMany(order => order.UpdateRequests
                .Where(request => request.Status == UpdateRequestStatus.Pending)
                .Select(request => OrderMapper.ToInboxItem(order, request, staff)))
            .OrderBy(item => item.CreatedAt)
            .ToArray();
        return Results.Ok(items);
    }

    private static async Task<IResult> GetUpdateRequest(Guid id, OrderService orders, CancellationToken cancellationToken)
    {
        var order = await orders.GetUpdateRequestOrderAsync(id, cancellationToken);
        var request = order.UpdateRequests.FirstOrDefault(item => item.Id == id)
            ?? throw new NotFoundException($"Update request {id} was not found.");
        var staff = await orders.StaffByIdAsync(cancellationToken);
        return Results.Ok(OrderMapper.ToRequest(order, request, staff));
    }

    private static Task<IResult> Accept(Guid id, DecisionRequest? body, OrderService orders, CancellationToken cancellationToken) =>
        Decide(id, body, orders, orders.AcceptAsync, cancellationToken);

    private static Task<IResult> Reject(Guid id, DecisionRequest? body, OrderService orders, CancellationToken cancellationToken) =>
        Decide(id, body, orders, orders.RejectAsync, cancellationToken);

    private static async Task<IResult> Decide(
        Guid id,
        DecisionRequest? body,
        OrderService orders,
        Func<Guid, string?, CancellationToken, Task<(Order Order, UpdateRequest Request)>> decide,
        CancellationToken cancellationToken)
    {
        var (order, request) = await decide(id, body?.Comment, cancellationToken);
        var staff = await orders.StaffByIdAsync(cancellationToken);
        return Results.Ok(new DecisionResponse(OrderMapper.ToRequest(order, request, staff), OrderMapper.ToOrder(order, staff)));
    }

    private static async Task<IResult> ListComments(Guid id, OrderService orders, CancellationToken cancellationToken)
    {
        var comments = await orders.ListCommentsAsync(id, cancellationToken);
        var staff = await orders.StaffByIdAsync(cancellationToken);
        return Results.Ok(comments.Select(comment => ToComment(comment, staff)).ToArray());
    }

    private static async Task<IResult> AddComment(
        Guid id,
        CommentRequest? body,
        OrderService orders,
        CancellationToken cancellationToken)
    {
        var comment = await orders.AddCommentAsync(id, body?.Body, cancellationToken);
        var staff = await orders.StaffByIdAsync(cancellationToken);
        var response = ToComment(comment, staff);
        return Results.Created($"/api/orders/{id}/comments/{comment.Id}", response);
    }

    private static CommentResponse ToComment(OrderComment comment, IReadOnlyDictionary<Guid, Staff> staff) =>
        new(comment.Id, new StaffResponse(comment.AuthorStaffId, staff.TryGetValue(comment.AuthorStaffId, out var person) ? person.Name : ""), comment.Body, comment.CreatedAt);

    private static SubmitResponse Envelope(
        string outcome,
        SubmitOrderResult result,
        UpdateRequest? request,
        IReadOnlyDictionary<Guid, Staff> staff) =>
        new(outcome, result.Message, OrderMapper.ToOrder(result.Order, staff), request is null ? null : OrderMapper.ToRequest(result.Order, request, staff));

    private static IResult Existing(HttpContext http, SubmitResponse body)
    {
        http.Response.Headers["Idempotent-Replay"] = "true";
        return Results.Ok(body);
    }
}
