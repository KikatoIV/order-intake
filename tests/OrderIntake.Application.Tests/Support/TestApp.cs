using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using OrderIntake.Application.Orders;
using OrderIntake.Application.Staffing;
using OrderIntake.Domain.Orders;
using OrderIntake.Domain.Staffing;
using OrderIntake.Infrastructure;
using OrderIntake.Infrastructure.Persistence;

namespace OrderIntake.Application.Tests.Support;

internal sealed class TestApp : IAsyncDisposable
{
    private readonly ServiceProvider _provider;
    private readonly string _path;

    private TestApp(ServiceProvider provider, string path, MutableCurrentStaff staff, FakeTimeProvider clock)
    {
        _provider = provider;
        _path = path;
        Staff = staff;
        Clock = clock;
    }

    public MutableCurrentStaff Staff { get; }
    public FakeTimeProvider Clock { get; }

    public static async Task<TestApp> CreateAsync()
    {
        var path = Path.Combine(Path.GetTempPath(), $"order-intake-{Guid.NewGuid():N}.db");
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero));
        var staff = new MutableCurrentStaff { StaffId = StaffIds.Ada };
        var services = new ServiceCollection();
        services.AddSingleton<TimeProvider>(clock);
        services.AddSingleton<ICurrentStaff>(staff);
        services.AddOrderInfrastructure($"Data Source={path};Default Timeout=5;Cache=Shared");
        services.AddScoped<OrderService>();
        var provider = services.BuildServiceProvider();
        await using (var scope = provider.CreateAsyncScope())
        {
            scope.ServiceProvider.GetRequiredService<OrderDbContext>().EnsureReady();
        }

        return new TestApp(provider, path, staff, clock);
    }

    public AsyncServiceScope Open() => _provider.CreateAsyncScope();

    public static OrderService Orders(AsyncServiceScope scope) =>
        scope.ServiceProvider.GetRequiredService<OrderService>();

    public async ValueTask DisposeAsync()
    {
        await _provider.DisposeAsync();
        TryDelete(_path);
        TryDelete(_path + "-wal");
        TryDelete(_path + "-shm");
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

internal sealed class MutableCurrentStaff : ICurrentStaff
{
    public Guid? StaffId { get; set; }
}

internal static class Submit
{
    public static Task<SubmitOrderResult> OrderAsync(
        OrderService orders,
        string externalRef = "PO-1",
        string customerId = "acme",
        int quantity = 1,
        decimal unitPrice = 10m,
        string? changeComment = null) =>
        orders.SubmitAsync(
            externalRef,
            customerId,
            "buyer@acme.test",
            "Acme Buyer",
            "USD",
            null,
            changeComment,
            new[] { new LineInput("WIDGET", "Widget", quantity, unitPrice) },
            CancellationToken.None);
}
