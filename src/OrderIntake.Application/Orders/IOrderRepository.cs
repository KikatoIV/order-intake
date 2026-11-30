using Microsoft.EntityFrameworkCore;
using OrderIntake.Domain.Orders;

namespace OrderIntake.Application.Orders;

public interface IOrderRepository
{
    Task<Order?> FindByIdAsync(Guid id, CancellationToken cancellationToken);
    Task<Order?> FindTrackedByIdAsync(Guid id, CancellationToken cancellationToken);
    Task<Order?> FindTrackedByCustomerAndRefAsync(string customerId, string externalRef, CancellationToken cancellationToken);
    Task<Order?> FindByRequestIdAsync(Guid requestId, CancellationToken cancellationToken);
    Task<Order?> FindTrackedByRequestIdAsync(Guid requestId, CancellationToken cancellationToken);
    Task<IReadOnlyList<Order>> ListByCreatedDescAsync(CancellationToken cancellationToken);
    Task<IReadOnlyList<Order>> ListByCreatorWithPendingRequestsAsync(Guid createdByStaffId, CancellationToken cancellationToken);

    /// <summary>
    /// Inserts the order. Returns false when SQLite rejects the unique (CustomerId, ExternalRef) index
    /// (SqliteException 19 / 2067). The context is cleared so the caller can reload the winner and run the same decision again.
    /// </summary>
    Task<bool> SaveNewAsync(Order order, CancellationToken cancellationToken);

    Task SaveChangesAsync(CancellationToken cancellationToken);
    void ClearChangeTracker();
    bool IsUniqueConstraintViolation(DbUpdateException exception);
    Task AddCommentAsync(OrderComment comment, CancellationToken cancellationToken);
    Task<IReadOnlyList<OrderComment>> ListCommentsAsync(Guid orderId, CancellationToken cancellationToken);
}
