namespace OrderIntake.Domain.Orders;

public sealed class UpdateRequest
{
    private readonly List<ProposedLine> _lines = new();

    private UpdateRequest()
    {
        CustomerId = "";
        CustomerEmail = "";
        CustomerName = "";
        Currency = "";
        ProposedFingerprint = "";
    }

    private UpdateRequest(
        PreparedOrder prepared,
        Guid requestedByStaffId,
        string? comment,
        UpdateRequestStatus status,
        Guid? decidedByStaffId,
        DateTime createdAt)
    {
        Id = Guid.NewGuid();
        RequestedByStaffId = requestedByStaffId;
        CustomerId = prepared.Customer.Id;
        CustomerEmail = prepared.Customer.Email;
        CustomerName = prepared.Customer.Name;
        Currency = prepared.Currency;
        Notes = prepared.Notes;
        ProposedFingerprint = prepared.Fingerprint;
        Comment = comment;
        Status = status;
        DecidedByStaffId = decidedByStaffId;
        CreatedAt = createdAt;
        DecidedAt = decidedByStaffId is null ? null : createdAt;
        Subtotal = prepared.Subtotal;
        Total = prepared.Subtotal;
        var position = 0;
        foreach (var line in prepared.Lines)
        {
            _lines.Add(new ProposedLine(position, line.Sku, line.Name, line.Quantity, line.UnitPrice, line.LineTotal));
            position++;
        }
    }

    public Guid Id { get; private set; }
    public Guid RequestedByStaffId { get; private set; }
    public string CustomerId { get; private set; }
    public string CustomerEmail { get; private set; }
    public string CustomerName { get; private set; }
    public string Currency { get; private set; }
    public string? Notes { get; private set; }
    public string ProposedFingerprint { get; private set; }
    public string? Comment { get; private set; }
    public UpdateRequestStatus Status { get; private set; }
    public Guid? DecidedByStaffId { get; private set; }
    public string? DecisionComment { get; private set; }
    public DateTime CreatedAt { get; private set; }
    public DateTime? DecidedAt { get; private set; }
    public decimal Subtotal { get; private set; }
    public decimal Total { get; private set; }
    public IReadOnlyList<ProposedLine> Lines => _lines;

    internal static UpdateRequest Pending(PreparedOrder prepared, Guid requestedByStaffId, string? comment, DateTime now) =>
        new(prepared, requestedByStaffId, comment, UpdateRequestStatus.Pending, null, now);

    internal static UpdateRequest AutoApplied(PreparedOrder prepared, Guid staffId, string? comment, DateTime now) =>
        new(prepared, staffId, comment, UpdateRequestStatus.AutoApplied, staffId, now);

    internal IReadOnlyList<LineInput> ToLineInputs() =>
        _lines
            .OrderBy(line => line.Position)
            .Select(line => new LineInput(line.Sku, line.Name, line.Quantity, line.UnitPrice))
            .ToArray();

    internal void Accept(Guid staffId, string? comment, DateTime now)
    {
        Status = UpdateRequestStatus.Accepted;
        DecidedByStaffId = staffId;
        DecisionComment = comment;
        DecidedAt = now;
    }

    internal void Reject(Guid staffId, string? comment, DateTime now)
    {
        Status = UpdateRequestStatus.Rejected;
        DecidedByStaffId = staffId;
        DecisionComment = comment;
        DecidedAt = now;
    }

    internal void Supersede(Guid staffId, DateTime now)
    {
        Status = UpdateRequestStatus.Superseded;
        DecidedByStaffId = staffId;
        DecidedAt = now;
    }
}
