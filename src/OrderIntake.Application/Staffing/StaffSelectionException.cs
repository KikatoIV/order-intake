namespace OrderIntake.Application.Staffing;

public sealed class StaffSelectionException : Exception
{
    public StaffSelectionException()
        : base("select a sales rep")
    {
    }
}
