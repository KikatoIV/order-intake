namespace OrderIntake.Domain.Orders;

public sealed class PreparedOrder
{
    internal PreparedOrder(
        string externalRef,
        Customer customer,
        string currency,
        string? notes,
        IReadOnlyList<OrderLine> lines,
        decimal subtotal,
        string fingerprint)
    {
        ExternalRef = externalRef;
        Customer = customer;
        CustomerId = customer.Id;
        Currency = currency;
        Notes = notes;
        Lines = lines;
        Subtotal = subtotal;
        Fingerprint = fingerprint;
    }

    public string ExternalRef { get; }
    public string CustomerId { get; }
    public string Fingerprint { get; }
    internal Customer Customer { get; }
    internal string Currency { get; }
    internal string? Notes { get; }
    internal IReadOnlyList<OrderLine> Lines { get; }
    internal decimal Subtotal { get; }
}
