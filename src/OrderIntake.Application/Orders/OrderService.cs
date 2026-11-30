using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using OrderIntake.Application.Staffing;
using OrderIntake.Domain;
using OrderIntake.Domain.Orders;
using OrderIntake.Domain.Staffing;

namespace OrderIntake.Application.Orders;

public sealed class OrderService
{
    private readonly IOrderRepository _orders;
    private readonly IStaffDirectory _staff;
    private readonly ICurrentStaff _current;
    private readonly TimeProvider _clock;

    public OrderService(IOrderRepository orders, IStaffDirectory staff, ICurrentStaff current, TimeProvider clock)
    {
        _orders = orders;
        _staff = staff;
        _current = current;
        _clock = clock;
    }

    public async Task<SubmitOrderResult> SubmitAsync(
        string? externalRef,
        string? customerId,
        string? customerEmail,
        string? customerName,
        string? currency,
        string? notes,
        string? changeComment,
        IReadOnlyList<LineInput>? lines,
        CancellationToken cancellationToken)
    {
        var staff = await RequireStaffAsync(cancellationToken);
        var comment = NormalizeOptionalText(changeComment, "changeComment", 1000, "Comment must be 1000 characters or fewer.");
        var prepared = Order.Prepare(externalRef, customerId, customerEmail, customerName, currency, notes, lines);
        var now = Now();

        var existing = await _orders.FindTrackedByCustomerAndRefAsync(prepared.CustomerId, prepared.ExternalRef, cancellationToken);
        if (existing is null)
        {
            var order = Order.Create(prepared, staff.Id, now);
            if (await _orders.SaveNewAsync(order, cancellationToken))
                return new SubmitOrderResult.Created(order, $"Order {order.ExternalRef} was created.");

            existing = await _orders.FindTrackedByCustomerAndRefAsync(prepared.CustomerId, prepared.ExternalRef, cancellationToken)
                ?? throw new InvalidOperationException("The order reference was taken but the existing order could not be reloaded.");
        }

        return await ResolveExistingWithRetryAsync(existing, prepared, staff, comment, now, cancellationToken);
    }

    public async Task<Order> GetAsync(Guid id, CancellationToken cancellationToken) =>
        await _orders.FindByIdAsync(id, cancellationToken)
        ?? throw new NotFoundException($"Order {id} was not found.");

    public Task<IReadOnlyList<Order>> ListAsync(CancellationToken cancellationToken) =>
        _orders.ListByCreatedDescAsync(cancellationToken);

    public async Task<Order> ChangeStatusAsync(Guid id, string? status, CancellationToken cancellationToken)
    {
        var staff = await RequireStaffAsync(cancellationToken);
        if (!TryParseStatus(status, out var next))
        {
            throw new DomainValidationException(new Dictionary<string, string[]>
            {
                ["status"] = new[] { "Status must be one of: Pending, Confirmed, Fulfilled, Cancelled." }
            });
        }

        var order = await _orders.FindTrackedByIdAsync(id, cancellationToken)
            ?? throw new NotFoundException($"Order {id} was not found.");
        order.ChangeStatus(next, staff.Id, Now());
        await _orders.SaveChangesAsync(cancellationToken);
        return order;
    }

    public async Task<IReadOnlyList<Order>> InboxAsync(CancellationToken cancellationToken)
    {
        var staff = await RequireStaffAsync(cancellationToken);
        return await _orders.ListByCreatorWithPendingRequestsAsync(staff.Id, cancellationToken);
    }

    public async Task<Order> GetUpdateRequestOrderAsync(Guid requestId, CancellationToken cancellationToken) =>
        await _orders.FindByRequestIdAsync(requestId, cancellationToken)
        ?? throw new NotFoundException($"Update request {requestId} was not found.");

    public Task<(Order Order, UpdateRequest Request)> AcceptAsync(Guid requestId, string? comment, CancellationToken cancellationToken) =>
        DecideAsync(requestId, comment, static (order, id, staffId, text, now) => order.Accept(id, staffId, text, now), cancellationToken);

    public Task<(Order Order, UpdateRequest Request)> RejectAsync(Guid requestId, string? comment, CancellationToken cancellationToken) =>
        DecideAsync(requestId, comment, static (order, id, staffId, text, now) => order.Reject(id, staffId, text, now), cancellationToken);

    public async Task<OrderComment> AddCommentAsync(Guid orderId, string? body, CancellationToken cancellationToken)
    {
        var staff = await RequireStaffAsync(cancellationToken);
        _ = await _orders.FindByIdAsync(orderId, cancellationToken)
            ?? throw new NotFoundException($"Order {orderId} was not found.");
        var comment = OrderComment.Create(orderId, staff.Id, body, Now());
        await _orders.AddCommentAsync(comment, cancellationToken);
        return comment;
    }

    public async Task<IReadOnlyList<OrderComment>> ListCommentsAsync(Guid orderId, CancellationToken cancellationToken)
    {
        _ = await _orders.FindByIdAsync(orderId, cancellationToken)
            ?? throw new NotFoundException($"Order {orderId} was not found.");
        return await _orders.ListCommentsAsync(orderId, cancellationToken);
    }

    public Task<IReadOnlyList<Staff>> ListStaffAsync(CancellationToken cancellationToken) =>
        _staff.ListAsync(cancellationToken);

    public Task<IReadOnlyDictionary<Guid, Staff>> StaffByIdAsync(CancellationToken cancellationToken) =>
        LoadStaffAsync(cancellationToken);

    private async Task<SubmitOrderResult> ResolveExistingWithRetryAsync(
        Order existing,
        PreparedOrder prepared,
        Staff staff,
        string? comment,
        DateTime now,
        CancellationToken cancellationToken)
    {
        for (var attempt = 0; attempt < 3; attempt++)
        {
            try
            {
                return await ResolveExistingAsync(existing, prepared, staff, comment, now, cancellationToken);
            }
            catch (DbUpdateException exception) when (
                _orders.IsUniqueConstraintViolation(exception) || IsSqliteBusyOrLocked(exception))
            {
                _orders.ClearChangeTracker();
                existing = await _orders.FindTrackedByCustomerAndRefAsync(prepared.CustomerId, prepared.ExternalRef, cancellationToken)
                    ?? throw new InvalidOperationException("The order could not be reloaded after a concurrent update.");
            }
            catch (SqliteException exception) when (exception.SqliteErrorCode is 5 or 6)
            {
                _orders.ClearChangeTracker();
                existing = await _orders.FindTrackedByCustomerAndRefAsync(prepared.CustomerId, prepared.ExternalRef, cancellationToken)
                    ?? throw new InvalidOperationException("The order could not be reloaded after a concurrent update.");
            }
            catch (DbUpdateConcurrencyException)
            {
                _orders.ClearChangeTracker();
                existing = await _orders.FindTrackedByCustomerAndRefAsync(prepared.CustomerId, prepared.ExternalRef, cancellationToken)
                    ?? throw new InvalidOperationException("The order could not be reloaded after a concurrent update.");
            }
        }

        throw new UpdateConflictException(
            $"Order {existing.ExternalRef} could not be saved after repeated concurrent updates.",
            existing.Id);
    }

    private async Task<SubmitOrderResult> ResolveExistingAsync(
        Order existing,
        PreparedOrder prepared,
        Staff staff,
        string? comment,
        DateTime now,
        CancellationToken cancellationToken)
    {
        if (existing.HasKnownFingerprint(prepared.Fingerprint))
            return new SubmitOrderResult.Existing(existing, $"Order {existing.ExternalRef} already exists – no changes.");

        if (existing.Status != OrderStatus.Pending)
            throw new UpdateConflictException(
                $"Order {existing.ExternalRef} is {existing.Status}; changes can't be requested.",
                existing.Id);

        if (staff.Id == existing.CreatedByStaffId)
        {
            var applied = existing.ApplyOwnerChange(prepared, comment, now);
            await _orders.SaveChangesAsync(cancellationToken);
            return new SubmitOrderResult.Updated(existing, applied, "Your changes were applied.");
        }

        var pending = existing.FindPendingByFingerprint(prepared.Fingerprint);
        if (pending is not null)
            return new SubmitOrderResult.UpdateRequested(existing, pending, await ReviewMessageAsync(existing, cancellationToken));

        var request = existing.AddPendingRequest(prepared, staff.Id, comment, now);
        await _orders.SaveChangesAsync(cancellationToken);
        return new SubmitOrderResult.UpdateRequested(existing, request, await ReviewMessageAsync(existing, cancellationToken));
    }

    private async Task<(Order Order, UpdateRequest Request)> DecideAsync(
        Guid requestId,
        string? comment,
        Func<Order, Guid, Guid, string?, DateTime, UpdateRequest> decide,
        CancellationToken cancellationToken)
    {
        var staff = await RequireStaffAsync(cancellationToken);
        var text = NormalizeOptionalText(comment, "comment", 1000, "Comment must be 1000 characters or fewer.");
        var order = await _orders.FindTrackedByRequestIdAsync(requestId, cancellationToken)
            ?? throw new NotFoundException($"Update request {requestId} was not found.");
        var request = decide(order, requestId, staff.Id, text, Now());
        await _orders.SaveChangesAsync(cancellationToken);
        return (order, request);
    }

    private async Task<string> ReviewMessageAsync(Order order, CancellationToken cancellationToken)
    {
        var owner = await _staff.FindAsync(order.CreatedByStaffId, cancellationToken);
        var name = owner?.Name ?? "the order owner";
        return $"Order {order.ExternalRef} already exists; your changes were sent to {name} for review.";
    }

    private async Task<Staff> RequireStaffAsync(CancellationToken cancellationToken)
    {
        if (_current.StaffId is not Guid staffId)
            throw new StaffSelectionException();

        return await _staff.FindAsync(staffId, cancellationToken) ?? throw new StaffSelectionException();
    }

    private async Task<IReadOnlyDictionary<Guid, Staff>> LoadStaffAsync(CancellationToken cancellationToken)
    {
        var all = await _staff.ListAsync(cancellationToken);
        return all.ToDictionary(person => person.Id);
    }

    private DateTime Now() => _clock.GetUtcNow().UtcDateTime;

    private static string? NormalizeOptionalText(string? value, string field, int max, string message)
    {
        if (string.IsNullOrWhiteSpace(value))
            return null;

        var trimmed = value.Trim();
        if (trimmed.Length > max)
        {
            throw new DomainValidationException(new Dictionary<string, string[]>
            {
                [field] = new[] { message }
            });
        }

        return trimmed;
    }

    private static bool IsSqliteBusyOrLocked(Exception exception)
    {
        for (var inner = exception.InnerException; inner is not null; inner = inner.InnerException)
        {
            if (inner is SqliteException sqlite && sqlite.SqliteErrorCode is 5 or 6)
                return true;
        }

        return false;
    }

    private static bool TryParseStatus(string? status, out OrderStatus parsed)
    {
        parsed = default;
        if (string.IsNullOrWhiteSpace(status))
            return false;

        var trimmed = status.Trim();
        if (int.TryParse(trimmed, out _))
            return false;

        return Enum.TryParse(trimmed, ignoreCase: true, out parsed) && Enum.IsDefined(parsed);
    }
}
