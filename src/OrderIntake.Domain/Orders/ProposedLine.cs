namespace OrderIntake.Domain.Orders;

public sealed class ProposedLine
{
    private ProposedLine()
    {
        Sku = "";
        Name = "";
    }

    internal ProposedLine(int position, string sku, string name, int quantity, decimal unitPrice, decimal lineTotal)
    {
        Position = position;
        Sku = sku;
        Name = name;
        Quantity = quantity;
        UnitPrice = unitPrice;
        LineTotal = lineTotal;
    }

    public int Position { get; private set; }
    public string Sku { get; private set; }
    public string Name { get; private set; }
    public int Quantity { get; private set; }
    public decimal UnitPrice { get; private set; }
    public decimal LineTotal { get; private set; }
}
