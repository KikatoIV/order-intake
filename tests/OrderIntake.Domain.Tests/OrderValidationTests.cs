using OrderIntake.Domain.Orders;
using OrderIntake.Domain.Tests.Support;

namespace OrderIntake.Domain.Tests;

public class OrderValidationTests
{
    [Fact]
    public void Order_Create_RequiresAtLeastOneLine()
    {
        Assert.Contains("lines", Reject(useDefaultLines: false).Errors.Keys);
        Assert.Contains("lines", Reject(lines: Array.Empty<LineInput>()).Errors.Keys);
    }

    [Fact]
    public void Order_Create_RequiresAPositiveQuantity()
    {
        Assert.Contains("lines[0].quantity", Reject(lines: Samples.Lines(0)).Errors.Keys);
        Assert.Contains("lines[0].quantity", Reject(lines: Samples.Lines(-1)).Errors.Keys);
        Assert.Contains("lines[0].quantity", Reject(lines: new[] { new LineInput("SKU-1", "Widget", null, 10m) }).Errors.Keys);
    }

    [Fact]
    public void Order_Create_RejectsANegativeUnitPrice()
    {
        var ex = Reject(lines: new[] { new LineInput("SKU-1", "Widget", 1, -0.01m) });
        Assert.Contains("lines[0].unitPrice", ex.Errors.Keys);
    }

    [Fact]
    public void Order_Create_RejectsAUnitPriceWithMoreThanTwoDecimalPlaces()
    {
        Assert.Contains("lines[0].unitPrice", Reject(lines: Samples.Lines(1, 1.005m)).Errors.Keys);
        Assert.Contains("lines[0].unitPrice", Reject(lines: Samples.Lines(1, 0.001m)).Errors.Keys);
        Assert.Equal(1.50m, Samples.Create(lines: Samples.Lines(1, 1.50m)).Lines[0].UnitPrice);
    }

    [Fact]
    public void Order_Create_RequiresAValidCustomerEmail_AndStoresItTrimmedAndLowerCase()
    {
        Assert.Contains("customer.email", Reject(email: "not-an-email").Errors.Keys);
        Assert.Contains("customer.email", Reject(email: "a@b").Errors.Keys);
        Assert.Contains("customer.email", Reject(email: "  ").Errors.Keys);
        Assert.Equal("ada@example.com", Samples.Create(email: "  Ada@Example.com  ").Customer.Email);
    }

    public static IEnumerable<object[]> LimitedText()
    {
        yield return new object[] { "externalRef", 64 };
        yield return new object[] { "customer.id", 64 };
        yield return new object[] { "customer.name", 200 };
    }

    [Theory]
    [MemberData(nameof(LimitedText))]
    public void Order_Create_TrimsRequiredText_AndRejectsBlankOrOverlongValues(string field, int max)
    {
        Assert.Contains(field, RejectField(field, null).Errors.Keys);
        Assert.Contains(field, RejectField(field, "   ").Errors.Keys);
        Assert.Contains(field, RejectField(field, new string('a', max + 1)).Errors.Keys);

        var exact = new string('b', max);
        var order = AcceptField(field, " " + exact + " ");
        var stored = field switch
        {
            "externalRef" => order.ExternalRef,
            "customer.id" => order.Customer.Id,
            "customer.name" => order.Customer.Name,
            _ => throw new ArgumentOutOfRangeException(nameof(field))
        };
        Assert.Equal(exact, stored);
    }

    [Fact]
    public void Order_Create_RequiresAThreeLetterCurrency_AndStoresItUpperCase()
    {
        Assert.Contains("currency", Reject(currency: "US").Errors.Keys);
        Assert.Contains("currency", Reject(currency: "US1").Errors.Keys);
        Assert.Contains("currency", Reject(currency: "").Errors.Keys);
        Assert.Equal("USD", Samples.Create(currency: " usd ").Currency);
    }

    [Fact]
    public void Order_Create_RejectsDuplicateSkus_AfterTrimAndUpperCase()
    {
        var ex = Reject(lines: new[]
        {
            new LineInput("ab", "One", 1, 1m),
            new LineInput(" AB ", "Two", 1, 1m)
        });
        Assert.Contains("lines[1].sku", ex.Errors.Keys);
    }

    [Fact]
    public void Order_Create_TreatsBlankNotesAsNone_AndRejectsNotesOver1000Characters()
    {
        Assert.Null(Samples.Create(notes: "   ").Notes);
        Assert.Equal(1000, Samples.Create(notes: new string('n', 1000)).Notes!.Length);
        Assert.Contains("notes", Reject(notes: new string('n', 1001)).Errors.Keys);
    }

    [Fact]
    public void Order_Create_RejectsMoreThan100LinesAndOverlongSkuOrName()
    {
        var tooMany = Enumerable.Range(1, 101)
            .Select(i => new LineInput($"SKU-{i}", "Widget", 1, 1m))
            .ToArray();
        Assert.Contains("lines", Reject(lines: tooMany).Errors.Keys);

        Assert.Contains("lines[0].sku", Reject(lines: new[] { new LineInput(new string('s', 65), "Widget", 1, 1m) }).Errors.Keys);
        Assert.Contains("lines[0].name", Reject(lines: new[] { new LineInput("SKU", new string('n', 201), 1, 1m) }).Errors.Keys);
    }

    [Fact]
    public void Order_Create_AcceptsCapsAt100Lines64SkuAnd200Name()
    {
        var lines = Enumerable.Range(1, 100)
            .Select(i => new LineInput($"SKU-{i}", "Widget", 1, 1m))
            .ToArray();
        Samples.CreateRaw("REF-100", "cust", "buyer@acme.test", "Buyer", "USD", null, lines);

        Samples.CreateRaw(
            "REF-LIMITS",
            "cust",
            "buyer@acme.test",
            "Buyer",
            "USD",
            null,
            new[] { new LineInput(new string('S', 64), new string('N', 200), 1, 1m) });
    }

    [Fact]
    public void Order_Create_RejectsAbsurdQuantityAndUnitPrice()
    {
        Assert.Contains("lines[0].quantity", Reject(lines: Samples.Lines(1_000_001)).Errors.Keys);
        Assert.Contains("lines[0].unitPrice", Reject(lines: new[] { new LineInput("SKU-1", "Widget", 1, 1_000_000_001m) }).Errors.Keys);
    }

    [Fact]
    public void Order_Create_RequiresASkuAndANameOnEveryLine()
    {
        var ex = Reject(lines: new[]
        {
            new LineInput("  ", "Widget", 1, 1m),
            new LineInput("SKU-2", "   ", 1, 1m)
        });
        Assert.Contains("lines[0].sku", ex.Errors.Keys);
        Assert.Contains("lines[1].name", ex.Errors.Keys);
    }

    private static DomainValidationException RejectField(string field, string? value) => field switch
    {
        "externalRef" => Reject(externalRef: value),
        "customer.id" => Reject(customerId: value),
        "customer.name" => Reject(name: value),
        _ => throw new ArgumentOutOfRangeException(nameof(field))
    };

    private static Order AcceptField(string field, string value) => field switch
    {
        "externalRef" => Samples.Create(externalRef: value),
        "customer.id" => Samples.Create(customerId: value),
        "customer.name" => Samples.Create(name: value),
        _ => throw new ArgumentOutOfRangeException(nameof(field))
    };

    private static DomainValidationException Reject(
        string? externalRef = "REF-1",
        string? customerId = "cust-1",
        string? email = "ada@example.com",
        string? name = "Ada Lovelace",
        string? currency = "USD",
        string? notes = null,
        IReadOnlyList<LineInput>? lines = null,
        bool useDefaultLines = true)
    {
        var payload = useDefaultLines ? lines ?? Samples.DefaultLines() : lines;
        return Assert.Throws<DomainValidationException>(() =>
            Samples.CreateRaw(externalRef, customerId, email, name, currency, notes, payload));
    }
}
