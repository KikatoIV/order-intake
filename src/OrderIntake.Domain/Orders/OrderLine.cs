namespace OrderIntake.Domain.Orders;

public sealed class OrderLine
{
    private OrderLine()
    {
        Sku = "";
        Name = "";
    }

    internal OrderLine(int position, string sku, string name, int quantity, decimal unitPrice, decimal lineTotal)
    {
        Id = Guid.NewGuid();
        Position = position;
        Sku = sku;
        Name = name;
        Quantity = quantity;
        UnitPrice = unitPrice;
        LineTotal = lineTotal;
    }

    public Guid Id { get; private set; }
    public int Position { get; private set; }
    public string Sku { get; private set; }
    public string Name { get; private set; }
    public int Quantity { get; private set; }
    public decimal UnitPrice { get; private set; }
    public decimal LineTotal { get; private set; }
}
