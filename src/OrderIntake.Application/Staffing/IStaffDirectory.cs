using OrderIntake.Domain.Staffing;

namespace OrderIntake.Application.Staffing;

public interface IStaffDirectory
{
    Task<Staff?> FindAsync(Guid id, CancellationToken cancellationToken);
    Task<IReadOnlyList<Staff>> ListAsync(CancellationToken cancellationToken);
}
