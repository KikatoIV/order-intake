using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using OrderIntake.Application.Orders;
using OrderIntake.Application.Staffing;
using OrderIntake.Application.Tests.Support;
using OrderIntake.Domain.Orders;
using OrderIntake.Domain.Staffing;
using OrderIntake.Infrastructure;
using OrderIntake.Infrastructure.Persistence;

namespace OrderIntake.Application.Tests;

public class SubmitRetryBoundTests
{
    [Fact]
    public async Task Submit_AfterThreePersistentUniqueViolations_Throws409Conflict_AndExactlyThreeSaves()
    {
        var path = Path.Combine(Path.GetTempPath(), $"order-intake-{Guid.NewGuid():N}.db");
        try
        {
            var clock = new FakeTimeProvider(new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero));
            var staff = new MutableCurrentStaff { StaffId = StaffIds.Ada };
            var services = new ServiceCollection();
            services.AddSingleton<TimeProvider>(clock);
            services.AddSingleton<ICurrentStaff>(staff);
            services.AddOrderInfrastructure($"Data Source={path};Default Timeout=5;Cache=Shared");
            services.AddScoped<IOrderRepository>(provider =>
            {
                var inner = new OrderRepository(provider.GetRequiredService<OrderDbContext>());
                return new ConflictCountingRepository(inner);
            });
            services.AddScoped<OrderService>();

            await using var provider = services.BuildServiceProvider();
            await using (var scope = provider.CreateAsyncScope())
            {
                scope.ServiceProvider.GetRequiredService<OrderDbContext>().EnsureReady();
                await Submit.OrderAsync(scope.ServiceProvider.GetRequiredService<OrderService>(), quantity: 1);
            }

            staff.StaffId = StaffIds.Grace;

            await using var grace = provider.CreateAsyncScope();
            var repo = (ConflictCountingRepository)grace.ServiceProvider.GetRequiredService<IOrderRepository>();
            repo.FailSaves = true;
            var orders = grace.ServiceProvider.GetRequiredService<OrderService>();
            var ex = await Assert.ThrowsAsync<UpdateConflictException>(() =>
                Submit.OrderAsync(orders, quantity: 2));

            Assert.Equal(3, repo.SaveChangesCalls);
            Assert.NotNull(ex.ExistingOrderId);
        }
        finally
        {
            TryDelete(path);
            TryDelete(path + "-wal");
            TryDelete(path + "-shm");
        }
    }

    private static void TryDelete(string path)
    {
        try
        {
            if (File.Exists(path))
                File.Delete(path);
        }
        catch (IOException)
        {
        }
    }
}