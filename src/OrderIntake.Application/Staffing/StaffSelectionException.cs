namespace OrderIntake.Application.Staffing;

public sealed class StaffSelectionException : Exception
{
    public StaffSelectionException()
        : base("Select a sales rep (X-Staff-Id header).")
    {
    }
}
