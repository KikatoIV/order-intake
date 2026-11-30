using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using OrderIntake.Application.Orders;
using OrderIntake.Domain.Orders;

namespace OrderIntake.Application.Tests.Support;

internal sealed class ConflictCountingRepository : IOrderRepository
{
    private readonly IOrderRepository _inner;

    public ConflictCountingRepository(IOrderRepository inner) => _inner = inner;

    public Func<Exception>? FailOnSave { get; set; }

    public int SaveChangesCalls { get; private set; }

    public Task<Order?> FindByIdAsync(Guid id, CancellationToken cancellationToken) =>
        _inner.FindByIdAsync(id, cancellationToken);

    public Task<Order?> FindTrackedByIdAsync(Guid id, CancellationToken cancellationToken) =>
        _inner.FindTrackedByIdAsync(id, cancellationToken);

    public Task<Order?> FindTrackedByCustomerAndRefAsync(string customerId, string externalRef, CancellationToken cancellationToken) =>
        _inner.FindTrackedByCustomerAndRefAsync(customerId, externalRef, cancellationToken);

    public Task<Order?> FindByRequestIdAsync(Guid requestId, CancellationToken cancellationToken) =>
        _inner.FindByRequestIdAsync(requestId, cancellationToken);

    public Task<Order?> FindTrackedByRequestIdAsync(Guid requestId, CancellationToken cancellationToken) =>
        _inner.FindTrackedByRequestIdAsync(requestId, cancellationToken);

    public Task<IReadOnlyList<Order>> ListByCreatedDescAsync(CancellationToken cancellationToken) =>
        _inner.ListByCreatedDescAsync(cancellationToken);

    public Task<IReadOnlyList<Order>> ListByCreatorWithPendingRequestsAsync(Guid createdByStaffId, CancellationToken cancellationToken) =>
        _inner.ListByCreatorWithPendingRequestsAsync(createdByStaffId, cancellationToken);

    public Task<bool> SaveNewAsync(Order order, CancellationToken cancellationToken) =>
        _inner.SaveNewAsync(order, cancellationToken);

    public Task SaveChangesAsync(CancellationToken cancellationToken)
    {
        if (FailOnSave is not null)
        {
            SaveChangesCalls++;
            throw FailOnSave();
        }

        return _inner.SaveChangesAsync(cancellationToken);
    }

    public void ClearChangeTracker() => _inner.ClearChangeTracker();

    public bool IsUniqueConstraintViolation(DbUpdateException exception) =>
        _inner.IsUniqueConstraintViolation(exception);

    public Task AddCommentAsync(OrderComment comment, CancellationToken cancellationToken) =>
        _inner.AddCommentAsync(comment, cancellationToken);

    public Task<IReadOnlyList<OrderComment>> ListCommentsAsync(Guid orderId, CancellationToken cancellationToken) =>
        _inner.ListCommentsAsync(orderId, cancellationToken);

    internal static DbUpdateException UniqueViolation() =>
        new(
            "UNIQUE constraint failed",
            new SqliteException("SQLite Error 19: 'UNIQUE constraint failed'.", 19));

    internal static DbUpdateException BusyWrapped() =>
        new("database is locked", new SqliteException("SQLite Error 5: 'database is locked'.", 5));

    internal static SqliteException LockedBare() =>
        new("SQLite Error 6: 'database table is locked'.", 6);
}