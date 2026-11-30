namespace OrderIntake.Domain.Staffing;

public sealed class Staff
{
    private Staff()
    {
        Name = "";
        Email = "";
    }

    public Staff(Guid id, string name, string email)
    {
        Id = id;
        Name = name;
        Email = email;
    }

    public Guid Id { get; private set; }
    public string Name { get; private set; }
    public string Email { get; private set; }
}
