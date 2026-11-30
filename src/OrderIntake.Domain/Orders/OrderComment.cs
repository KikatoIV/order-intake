namespace OrderIntake.Domain.Orders;

public sealed class OrderComment
{
    private OrderComment()
    {
    }

    public Guid Id { get; private set; }
    public Guid OrderId { get; private set; }
    public Guid AuthorStaffId { get; private set; }
    public string Body { get; private set; } = "";
    public DateTime CreatedAt { get; private set; }

    public static OrderComment Create(Guid orderId, Guid authorStaffId, string? body, DateTime now)
    {
        var trimmed = body?.Trim() ?? "";
        if (trimmed.Length == 0)
        {
            throw new DomainValidationException(new Dictionary<string, string[]>
            {
                ["body"] = new[] { "Comment is required." }
            });
        }

        if (trimmed.Length > 2000)
        {
            throw new DomainValidationException(new Dictionary<string, string[]>
            {
                ["body"] = new[] { "Comment must be 2000 characters or fewer." }
            });
        }

        return new OrderComment
        {
            Id = Guid.NewGuid(),
            OrderId = orderId,
            AuthorStaffId = authorStaffId,
            Body = trimmed,
            CreatedAt = SpecifyUtc(now)
        };
    }

    private static DateTime SpecifyUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
    };
}
