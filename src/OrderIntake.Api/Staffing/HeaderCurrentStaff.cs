using OrderIntake.Application.Staffing;

namespace OrderIntake.Api.Staffing;

public sealed class HeaderCurrentStaff : ICurrentStaff
{
    public const string HeaderName = "X-Staff-Id";

    private readonly IHttpContextAccessor _http;

    public HeaderCurrentStaff(IHttpContextAccessor http)
    {
        _http = http;
    }

    public Guid? StaffId
    {
        get
        {
            var context = _http.HttpContext;
            if (context is null || !context.Request.Headers.TryGetValue(HeaderName, out var value))
                return null;

            return Guid.TryParse(value.ToString(), out var id) ? id : null;
        }
    }
}
