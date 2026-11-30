namespace OrderIntake.Domain.Orders;

public sealed record LineInput(string? Sku, string? Name, int? Quantity, decimal? UnitPrice);
