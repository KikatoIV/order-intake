namespace OrderIntake.Domain.Orders;

public enum UpdateRequestStatus
{
    Pending,
    Accepted,
    Rejected,
    Superseded,
    AutoApplied
}
