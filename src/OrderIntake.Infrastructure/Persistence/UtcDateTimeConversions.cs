using System.Globalization;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace OrderIntake.Infrastructure.Persistence;

internal static class UtcDateTimeConversions
{
    public static readonly ValueConverter<DateTime, string> DateTimeToText = new(
        value => value.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture),
        text => DateTime.Parse(text, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind));

    public static readonly ValueConverter<DateTime?, string?> NullableDateTimeToText = new(
        value => value.HasValue
            ? value.Value.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture)
            : null,
        text => string.IsNullOrWhiteSpace(text)
            ? null
            : DateTime.Parse(text, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind));
}