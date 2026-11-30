using Microsoft.AspNetCore.Diagnostics;
using Microsoft.EntityFrameworkCore;
using OrderIntake.Application.Staffing;
using OrderIntake.Domain;
using OrderIntake.Domain.Orders;

namespace OrderIntake.Api;

public sealed class ApiExceptionHandler : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)
    {
        if (exception is DomainValidationException validation)
        {
            await Results.ValidationProblem(new Dictionary<string, string[]>(validation.Errors)).ExecuteAsync(httpContext);
            return true;
        }

        var (status, detail) = exception switch
        {
            StaffSelectionException staff => (StatusCodes.Status400BadRequest, staff.Message),
            NotOrderOwnerException forbidden => (StatusCodes.Status403Forbidden, forbidden.Message),
            InvalidStatusTransitionException transition => (StatusCodes.Status409Conflict, transition.Message),
            UpdateConflictException conflict => (StatusCodes.Status409Conflict, conflict.Message),
            NotFoundException missing => (StatusCodes.Status404NotFound, missing.Message),
            DbUpdateConcurrencyException => (StatusCodes.Status409Conflict, "The order was changed by someone else. Reload and try again."),
            _ => (0, null)
        };

        if (detail is null)
            return false;

        await Results.Problem(detail: detail, statusCode: status).ExecuteAsync(httpContext);
        return true;
    }
}
