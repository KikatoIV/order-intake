using OrderIntake.Domain.Orders;
using OrderIntake.Domain.Staffing;
using OrderIntake.Domain.Tests.Support;

namespace OrderIntake.Domain.Tests;

public class OrderFingerprintTests
{
    [Fact]
    public void Order_Fingerprint_IgnoresLineOrderCasingAndDecimalScale_ButNotExternalRefCaseOrQuantity()
    {
        var first = Samples.Create(
            externalRef: " PO-1 ",
            email: "Buyer@Acme.test",
            currency: "usd",
            notes: "   ",
            lines: new[]
            {
                new LineInput(" widget ", "Widget", 1, 1.5m),
                new LineInput("GADGET", "Gadget", 2, 0.10m)
            },
            staffId: StaffIds.Ada);

        var second = Samples.Create(
            externalRef: "PO-1",
            email: "buyer@acme.test",
            currency: "USD",
            notes: "",
            lines: new[]
            {
                new LineInput("gadget", "Gadget", 2, 0.10m),
                new LineInput("WIDGET", "Widget", 1, 1.50m)
            },
            staffId: StaffIds.Grace);

        var differentRefCase = Samples.Create(externalRef: "po-1", lines: second.Lines.Select(ToInput).ToArray());
        var differentQuantity = Samples.Create(lines: Samples.Lines(2));

        Assert.Equal(first.RequestFingerprint, second.RequestFingerprint);
        Assert.NotEqual(first.RequestFingerprint, differentRefCase.RequestFingerprint);
        Assert.NotEqual(first.RequestFingerprint, differentQuantity.RequestFingerprint);
    }

    [Fact]
    public void Order_Fingerprint_ChangesWhenNotesChange()
    {
        var withNotes = Samples.Create(notes: "Ship Friday");
        var withoutNotes = Samples.Create(notes: "");
        Assert.NotEqual(withNotes.RequestFingerprint, withoutNotes.RequestFingerprint);
    }

    private static LineInput ToInput(OrderLine line) => new(line.Sku, line.Name, line.Quantity, line.UnitPrice);
}
