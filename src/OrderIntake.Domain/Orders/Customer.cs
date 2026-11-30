namespace OrderIntake.Domain.Orders;

public sealed class Customer
{
    private Customer()
    {
        Id = "";
        Email = "";
        Name = "";
    }

    private Customer(string id, string email, string name)
    {
        Id = id;
        Email = email;
        Name = name;
    }

    public string Id { get; private set; }
    public string Email { get; private set; }
    public string Name { get; private set; }

    internal static Customer Create(string id, string email, string name) => new(id, email, name);
}
