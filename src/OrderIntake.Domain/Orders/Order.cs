using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace OrderIntake.Domain.Orders;

public sealed class Order
{
    private static readonly Regex EmailPattern = new(
        "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$",
        RegexOptions.CultureInvariant | RegexOptions.Compiled,
        TimeSpan.FromMilliseconds(250));

    private static readonly IReadOnlyDictionary<OrderStatus, OrderStatus[]> Transitions =
        new Dictionary<OrderStatus, OrderStatus[]>
        {
            [OrderStatus.Pending] = new[] { OrderStatus.Confirmed, OrderStatus.Cancelled },
            [OrderStatus.Confirmed] = new[] { OrderStatus.Fulfilled, OrderStatus.Cancelled },
            [OrderStatus.Fulfilled] = Array.Empty<OrderStatus>(),
            [OrderStatus.Cancelled] = Array.Empty<OrderStatus>()
        };

    private readonly List<OrderLine> _lines = new();
    private readonly List<UpdateRequest> _updateRequests = new();
    private readonly List<RecordedFingerprint> _fingerprints = new();

    private Order()
    {
        Customer = null!;
        ExternalRef = "";
        Currency = "";
        RequestFingerprint = "";
    }

    private Order(PreparedOrder prepared, Guid createdByStaffId, DateTime now)
    {
        Id = Guid.NewGuid();
        ExternalRef = prepared.ExternalRef;
        Customer = prepared.Customer;
        Currency = prepared.Currency;
        Notes = prepared.Notes;
        RequestFingerprint = prepared.Fingerprint;
        Subtotal = prepared.Subtotal;
        Total = prepared.Subtotal;
        Status = OrderStatus.Pending;
        CreatedByStaffId = createdByStaffId;
        CreatedAt = now;
        UpdatedAt = now;
        Version = 0;
        _lines.AddRange(prepared.Lines);
        Remember(prepared.Fingerprint);
    }

    public Guid Id { get; private set; }
    public string ExternalRef { get; private set; }
    public Customer Customer { get; private set; }
    public string Currency { get; private set; }
    public string? Notes { get; private set; }
    public decimal Subtotal { get; private set; }
    public decimal Total { get; private set; }
    public OrderStatus Status { get; private set; }
    public string RequestFingerprint { get; private set; }
    public Guid CreatedByStaffId { get; private set; }
    public DateTime CreatedAt { get; private set; }
    public DateTime UpdatedAt { get; private set; }
    public int Version { get; private set; }
    public IReadOnlyList<OrderLine> Lines => _lines;
    public IReadOnlyList<UpdateRequest> UpdateRequests => _updateRequests;
    public IReadOnlyList<RecordedFingerprint> Fingerprints => _fingerprints;
    public int PendingUpdateRequestCount => _updateRequests.Count(request => request.Status == UpdateRequestStatus.Pending);

    public IReadOnlyList<OrderStatus> AllowedTransitions => Transitions[Status];

    public bool HasKnownFingerprint(string fingerprint) =>
        RequestFingerprint == fingerprint || _fingerprints.Any(recorded => recorded.Value == fingerprint);

    public UpdateRequest? FindPendingByFingerprint(string fingerprint) =>
        _updateRequests.FirstOrDefault(request =>
            request.Status == UpdateRequestStatus.Pending && request.ProposedFingerprint == fingerprint);

    public static PreparedOrder Prepare(
        string? externalRef,
        string? customerId,
        string? customerEmail,
        string? customerName,
        string? currency,
        string? notes,
        IReadOnlyList<LineInput>? lines)
    {
        var errors = new Dictionary<string, List<string>>(StringComparer.Ordinal);

        void Add(string field, string message)
        {
            if (!errors.TryGetValue(field, out var list))
            {
                list = new List<string>();
                errors[field] = list;
            }

            list.Add(message);
        }

        var refValue = externalRef?.Trim() ?? "";
        if (refValue.Length == 0)
            Add("externalRef", "External ref is required.");
        else if (refValue.Length > 64)
            Add("externalRef", "External ref must be 64 characters or fewer.");

        var idValue = customerId?.Trim() ?? "";
        if (idValue.Length == 0)
            Add("customer.id", "Customer id is required.");
        else if (idValue.Length > 64)
            Add("customer.id", "Customer id must be 64 characters or fewer.");

        var nameValue = customerName?.Trim() ?? "";
        if (nameValue.Length == 0)
            Add("customer.name", "Customer name is required.");
        else if (nameValue.Length > 200)
            Add("customer.name", "Customer name must be 200 characters or fewer.");

        var emailValue = customerEmail?.Trim().ToLowerInvariant() ?? "";
        if (emailValue.Length == 0 || !EmailPattern.IsMatch(emailValue))
            Add("customer.email", "A valid customer email is required.");

        var currencyValue = currency?.Trim().ToUpperInvariant() ?? "";
        if (currencyValue.Length != 3 || currencyValue.Any(letter => letter is < 'A' or > 'Z'))
            Add("currency", "Currency must be 3 letters.");

        string? notesValue = string.IsNullOrWhiteSpace(notes) ? null : notes.Trim();
        if (notesValue is { Length: > 1000 })
            Add("notes", "Notes must be 1000 characters or fewer.");

        var normalizedLines = new List<(string Sku, string Name, int Quantity, decimal UnitPrice)>();
        if (lines is null || lines.Count == 0)
        {
            Add("lines", "At least one line is required.");
        }
        else if (lines.Count > 100)
        {
            Add("lines", "At most 100 lines.");
        }
        else
        {
            var seenSkus = new HashSet<string>(StringComparer.Ordinal);
            for (var i = 0; i < lines.Count; i++)
            {
                var line = lines[i];
                if (line is null)
                {
                    Add($"lines[{i}]", "Line is required.");
                    continue;
                }

                var sku = line.Sku?.Trim().ToUpperInvariant() ?? "";
                var lineName = line.Name?.Trim() ?? "";
                if (sku.Length == 0)
                    Add($"lines[{i}].sku", "SKU is required.");
                else if (sku.Length > 64)
                    Add($"lines[{i}].sku", "SKU must be 64 characters or fewer.");
                else if (!seenSkus.Add(sku))
                    Add($"lines[{i}].sku", "Duplicate SKU.");

                if (lineName.Length == 0)
                    Add($"lines[{i}].name", "Line name is required.");
                else if (lineName.Length > 200)
                    Add($"lines[{i}].name", "Line name must be 200 characters or fewer.");

                if (line.Quantity is not > 0)
                    Add($"lines[{i}].quantity", "Quantity must be a positive integer.");
                else if (line.Quantity is > 1_000_000)
                    Add($"lines[{i}].quantity", "Quantity must be 1,000,000 or fewer.");

                if (line.UnitPrice is not decimal price || price < 0)
                    Add($"lines[{i}].unitPrice", "Unit price must be zero or greater.");
                else if (price > 1_000_000_000m)
                    Add($"lines[{i}].unitPrice", "Unit price must be 1,000,000,000 or fewer.");
                else if (Math.Round(price, 2, MidpointRounding.AwayFromZero) != price)
                    Add($"lines[{i}].unitPrice", "Unit price must have at most 2 decimal places.");
                else if (sku.Length > 0 && lineName.Length > 0 && line.Quantity is > 0)
                    normalizedLines.Add((sku, lineName, line.Quantity.Value, price));
            }
        }

        if (errors.Count > 0)
        {
            throw new DomainValidationException(
                errors.ToDictionary(pair => pair.Key, pair => pair.Value.ToArray(), StringComparer.Ordinal));
        }

        var built = new List<OrderLine>(normalizedLines.Count);
        for (var i = 0; i < normalizedLines.Count; i++)
        {
            var line = normalizedLines[i];
            var lineTotal = Math.Round(line.Quantity * line.UnitPrice, 2, MidpointRounding.AwayFromZero);
            built.Add(new OrderLine(i, line.Sku, line.Name, line.Quantity, line.UnitPrice, lineTotal));
        }

        var subtotal = built.Sum(line => line.LineTotal);
        var customer = Customer.Create(idValue, emailValue, nameValue);
        var fingerprint = ComputeFingerprint(refValue, customer, currencyValue, notesValue, built);
        return new PreparedOrder(refValue, customer, currencyValue, notesValue, built, subtotal, fingerprint);
    }

    public static Order Create(PreparedOrder prepared, Guid createdByStaffId, DateTime now)
    {
        ArgumentNullException.ThrowIfNull(prepared);
        return new Order(prepared, createdByStaffId, Utc(now));
    }

    public void ChangeStatus(OrderStatus next, Guid staffId, DateTime now)
    {
        if (next == Status)
            return;

        var allowed = AllowedTransitions;
        if (!allowed.Contains(next))
            throw new InvalidStatusTransitionException(Status, next, allowed);

        var leavingPending = Status == OrderStatus.Pending;
        Status = next;
        UpdatedAt = Utc(now);
        Version++;
        if (!leavingPending)
            return;

        foreach (var request in _updateRequests.Where(item => item.Status == UpdateRequestStatus.Pending).ToList())
            request.Supersede(staffId, UpdatedAt);
    }

    public UpdateRequest AddPendingRequest(PreparedOrder prepared, Guid requestedByStaffId, string? comment, DateTime now)
    {
        if (Status != OrderStatus.Pending)
            throw new UpdateConflictException($"Order {ExternalRef} is {Status}; changes can't be requested.");

        var request = UpdateRequest.Pending(prepared, requestedByStaffId, comment, Utc(now));
        _updateRequests.Add(request);
        UpdatedAt = request.CreatedAt;
        Version++;
        return request;
    }

    public UpdateRequest ApplyOwnerChange(PreparedOrder prepared, string? comment, DateTime now)
    {
        if (Status != OrderStatus.Pending)
            throw new UpdateConflictException($"Order {ExternalRef} is {Status}; changes can't be requested.");

        var stamped = Utc(now);
        var request = UpdateRequest.AutoApplied(prepared, CreatedByStaffId, comment, stamped);
        _updateRequests.Add(request);
        ApplyCore(prepared, stamped);
        SupersedeOthers(request.Id, CreatedByStaffId, stamped);
        return request;
    }

    public UpdateRequest Accept(Guid requestId, Guid staffId, string? comment, DateTime now)
    {
        if (staffId != CreatedByStaffId)
            throw new NotOrderOwnerException();

        var request = FindRequest(requestId);
        if (request.Status != UpdateRequestStatus.Pending)
            throw new UpdateConflictException($"This update request is already {request.Status}.");
        if (Status != OrderStatus.Pending)
            throw new UpdateConflictException($"Order {ExternalRef} is {Status}; changes can't be requested.");

        var stamped = Utc(now);
        var prepared = Prepare(
            ExternalRef,
            request.CustomerId,
            request.CustomerEmail,
            request.CustomerName,
            request.Currency,
            request.Notes,
            request.ToLineInputs());
        ApplyCore(prepared, stamped);
        request.Accept(staffId, comment, stamped);
        SupersedeOthers(request.Id, staffId, stamped);
        return request;
    }

    public UpdateRequest Reject(Guid requestId, Guid staffId, string? comment, DateTime now)
    {
        if (staffId != CreatedByStaffId)
            throw new NotOrderOwnerException();

        var request = FindRequest(requestId);
        if (request.Status != UpdateRequestStatus.Pending)
            throw new UpdateConflictException($"This update request is already {request.Status}.");

        var stamped = Utc(now);
        request.Reject(staffId, comment, stamped);
        UpdatedAt = stamped;
        Version++;
        return request;
    }

    private UpdateRequest FindRequest(Guid requestId) =>
        _updateRequests.FirstOrDefault(request => request.Id == requestId)
        ?? throw new NotFoundException($"Update request {requestId} was not found.");

    private void SupersedeOthers(Guid keptId, Guid staffId, DateTime now)
    {
        foreach (var other in _updateRequests.Where(request => request.Id != keptId && request.Status == UpdateRequestStatus.Pending).ToList())
            other.Supersede(staffId, now);
    }

    private void ApplyCore(PreparedOrder prepared, DateTime now)
    {
        Customer = prepared.Customer;
        Currency = prepared.Currency;
        Notes = prepared.Notes;
        _lines.Clear();
        foreach (var line in prepared.Lines)
            _lines.Add(new OrderLine(line.Position, line.Sku, line.Name, line.Quantity, line.UnitPrice, line.LineTotal));
        Subtotal = prepared.Subtotal;
        Total = prepared.Subtotal;
        RequestFingerprint = prepared.Fingerprint;
        Remember(prepared.Fingerprint);
        UpdatedAt = Utc(now);
        Version++;
    }

    private void Remember(string fingerprint)
    {
        if (_fingerprints.Any(recorded => recorded.Value == fingerprint))
            return;

        _fingerprints.Add(new RecordedFingerprint(fingerprint));
    }

    private static DateTime Utc(DateTime now) => now.Kind switch
    {
        DateTimeKind.Utc => now,
        DateTimeKind.Local => now.ToUniversalTime(),
        _ => DateTime.SpecifyKind(now, DateTimeKind.Utc)
    };

    private static string ComputeFingerprint(
        string externalRef,
        Customer customer,
        string currency,
        string? notes,
        IReadOnlyList<OrderLine> lines)
    {
        var builder = new StringBuilder();
        builder.Append("{\"externalRef\":").Append(Json(externalRef));
        builder.Append(",\"customer\":{\"id\":").Append(Json(customer.Id));
        builder.Append(",\"email\":").Append(Json(customer.Email));
        builder.Append(",\"name\":").Append(Json(customer.Name)).Append('}');
        builder.Append(",\"currency\":").Append(Json(currency));
        builder.Append(",\"notes\":").Append(Json(notes ?? ""));
        builder.Append(",\"lines\":[");
        var first = true;
        foreach (var line in lines.OrderBy(item => item.Sku, StringComparer.Ordinal))
        {
            if (!first)
                builder.Append(',');
            first = false;
            builder.Append("{\"sku\":").Append(Json(line.Sku));
            builder.Append(",\"name\":").Append(Json(line.Name));
            builder.Append(",\"quantity\":").Append(line.Quantity.ToString(CultureInfo.InvariantCulture));
            builder.Append(",\"unitPrice\":").Append(Json(line.UnitPrice.ToString("0.00", CultureInfo.InvariantCulture)));
            builder.Append('}');
        }

        builder.Append("]}");
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(builder.ToString()));
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    private static string Json(string value) => JsonSerializer.Serialize(value);
}
