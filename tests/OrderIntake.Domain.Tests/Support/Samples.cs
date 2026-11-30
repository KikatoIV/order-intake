using OrderIntake.Domain.Orders;
using OrderIntake.Domain.Staffing;

namespace OrderIntake.Domain.Tests.Support;

internal static class Samples
{
    public static readonly DateTime Now = new(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);

    public static Order Create(
        string? externalRef = "REF-1",
        string? customerId = "cust-1",
        string? email = "ada@example.com",
        string? name = "Ada Lovelace",
        string? currency = "USD",
        string? notes = null,
        IReadOnlyList<LineInput>? lines = null,
        Guid? staffId = null,
        DateTime? now = null)
    {
        return Order.Create(
            Order.Prepare(externalRef, customerId, email, name, currency, notes, lines ?? DefaultLines()),
            staffId ?? StaffIds.Ada,
            now ?? Now);
    }

    public static Order CreateRaw(
        string? externalRef = "REF-1",
        string? customerId = "cust-1",
        string? email = "ada@example.com",
        string? name = "Ada Lovelace",
        string? currency = "USD",
        string? notes = null,
        IReadOnlyList<LineInput>? lines = null)
    {
        return Order.Create(
            Order.Prepare(externalRef, customerId, email, name, currency, notes, lines),
            StaffIds.Ada,
            Now);
    }

    public static LineInput[] DefaultLines() => new[] { new LineInput("SKU-1", "Widget", 1, 10m) };

    public static LineInput[] Lines(int quantity, decimal unitPrice = 10m, string sku = "SKU-1") =>
        new[] { new LineInput(sku, "Widget", quantity, unitPrice) };
}
