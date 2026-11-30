namespace OrderIntake.Domain.Orders;

public sealed class RecordedFingerprint
{
    private RecordedFingerprint()
    {
        Value = "";
    }

    internal RecordedFingerprint(string value)
    {
        Value = value;
    }

    public string Value { get; private set; }
}
