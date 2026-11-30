using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using OrderIntake.Application.Orders;
using OrderIntake.Domain.Orders;

namespace OrderIntake.Infrastructure.Persistence;

public sealed class OrderRepository : IOrderRepository
{
    private readonly OrderDbContext _db;

    public OrderRepository(OrderDbContext db)
    {
        _db = db;
    }

    public Task<Order?> FindByIdAsync(Guid id, CancellationToken cancellationToken) =>
        Read().FirstOrDefaultAsync(order => order.Id == id, cancellationToken);

    public Task<Order?> FindTrackedByIdAsync(Guid id, CancellationToken cancellationToken) =>
        Tracked().FirstOrDefaultAsync(order => order.Id == id, cancellationToken);

    public Task<Order?> FindTrackedByCustomerAndRefAsync(string customerId, string externalRef, CancellationToken cancellationToken) =>
        Tracked().FirstOrDefaultAsync(
            order => order.Customer.Id == customerId && order.ExternalRef == externalRef,
            cancellationToken);

    public Task<Order?> FindByRequestIdAsync(Guid requestId, CancellationToken cancellationToken) =>
        Read().FirstOrDefaultAsync(order => order.UpdateRequests.Any(request => request.Id == requestId), cancellationToken);

    public Task<Order?> FindTrackedByRequestIdAsync(Guid requestId, CancellationToken cancellationToken) =>
        Tracked().FirstOrDefaultAsync(order => order.UpdateRequests.Any(request => request.Id == requestId), cancellationToken);

    public async Task<IReadOnlyList<Order>> ListByCreatedDescAsync(CancellationToken cancellationToken) =>
        await Read()
            .OrderByDescending(order => order.CreatedAt)
            .ThenByDescending(order => order.Id)
            .ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<Order>> ListByCreatorWithPendingRequestsAsync(Guid createdByStaffId, CancellationToken cancellationToken) =>
        await Read()
            .Where(order => order.CreatedByStaffId == createdByStaffId
                && order.UpdateRequests.Any(request => request.Status == UpdateRequestStatus.Pending))
            .OrderByDescending(order => order.CreatedAt)
            .ThenByDescending(order => order.Id)
            .ToListAsync(cancellationToken);

    public async Task<bool> SaveNewAsync(Order order, CancellationToken cancellationToken)
    {
        _db.Orders.Add(order);
        try
        {
            await _db.SaveChangesAsync(cancellationToken);
            return true;
        }
        catch (DbUpdateException exception) when (IsUniqueViolation(exception))
        {
            _db.ChangeTracker.Clear();
            return false;
        }
    }

    public Task SaveChangesAsync(CancellationToken cancellationToken) =>
        _db.SaveChangesAsync(cancellationToken);

    public void ClearChangeTracker() => _db.ChangeTracker.Clear();

    public bool IsUniqueConstraintViolation(DbUpdateException exception) => IsUniqueViolation(exception);

    public async Task AddCommentAsync(OrderComment comment, CancellationToken cancellationToken)
    {
        _db.Comments.Add(comment);
        await _db.SaveChangesAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<OrderComment>> ListCommentsAsync(Guid orderId, CancellationToken cancellationToken) =>
        await _db.Comments.AsNoTracking()
            .Where(comment => comment.OrderId == orderId)
            .OrderBy(comment => comment.CreatedAt)
            .ThenBy(comment => comment.Id)
            .ToListAsync(cancellationToken);

    private IQueryable<Order> Read() => WithDetails(_db.Orders.AsNoTracking());

    private IQueryable<Order> Tracked() => WithDetails(_db.Orders);

    private static IQueryable<Order> WithDetails(IQueryable<Order> query) =>
        query
            .AsSplitQuery()
            .Include(order => order.Lines)
            .Include(order => order.UpdateRequests)
            .ThenInclude(request => request.Lines)
            .Include(order => order.Fingerprints);

    private static bool IsUniqueViolation(DbUpdateException exception)
    {
        for (Exception? inner = exception.InnerException; inner is not null; inner = inner.InnerException)
        {
            if (inner is SqliteException sqlite
                && (int)sqlite.SqliteErrorCode == 19
                && (sqlite.SqliteExtendedErrorCode is 2067 or 1555
                    || sqlite.Message.Contains("UNIQUE constraint failed", StringComparison.OrdinalIgnoreCase)))
            {
                return true;
            }
        }

        return false;
    }
}
