using Microsoft.EntityFrameworkCore;
using OrderIntake.Application.Staffing;
using OrderIntake.Domain.Staffing;

namespace OrderIntake.Infrastructure.Persistence;

public sealed class StaffDirectory : IStaffDirectory
{
    private readonly OrderDbContext _db;

    public StaffDirectory(OrderDbContext db)
    {
        _db = db;
    }

    public Task<Staff?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        _db.Staff.AsNoTracking().FirstOrDefaultAsync(person => person.Id == id, cancellationToken);

    public async Task<IReadOnlyList<Staff>> ListAsync(CancellationToken cancellationToken) =>
        await _db.Staff.AsNoTracking().OrderBy(person => person.Name).ToListAsync(cancellationToken);
}
