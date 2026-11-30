using System.Text.Json;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OrderIntake.Application.Staffing;
using OrderIntake.Domain;
using OrderIntake.Domain.Orders;

namespace OrderIntake.Api;

public sealed class ApiExceptionHandler : IExceptionHandler
{
    private readonly ILogger<ApiExceptionHandler> _logger;

    public ApiExceptionHandler(ILogger<ApiExceptionHandler> logger)
    {
        _logger = logger;
    }

    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)
    {
        if (exception is DomainValidationException validation)
        {
            LogClientError(httpContext, StatusCodes.Status400BadRequest, validation.Message);
            await Results.ValidationProblem(new Dictionary<string, string[]>(validation.Errors)).ExecuteAsync(httpContext);
            return true;
        }

        if (TryMapJsonProblem(exception, out var jsonErrors)
            || exception is BadHttpRequestException bad && TryMapBadRequest(bad, out jsonErrors))
        {
            LogClientError(httpContext, StatusCodes.Status400BadRequest, exception.Message);
            await Results.ValidationProblem(jsonErrors).ExecuteAsync(httpContext);
            return true;
        }

        var (status, title, detail) = exception switch
        {
            StaffSelectionException staff => (StatusCodes.Status400BadRequest, "Bad Request", staff.Message),
            NotOrderOwnerException forbidden => (StatusCodes.Status403Forbidden, "Forbidden", forbidden.Message),
            InvalidStatusTransitionException transition => (StatusCodes.Status409Conflict, "Conflict", transition.Message),
            UpdateConflictException conflict => (StatusCodes.Status409Conflict, "Conflict", conflict.Message),
            NotFoundException missing => (StatusCodes.Status404NotFound, "Not Found", missing.Message),
            DbUpdateConcurrencyException => (StatusCodes.Status409Conflict, "Conflict", "The order was changed by someone else. Reload and try again."),
            _ => (0, null, null)
        };

        if (detail is null)
        {
            _logger.LogError(
                exception,
                "Unhandled {Method} {Path}",
                httpContext.Request.Method,
                httpContext.Request.Path.Value);
            return false;
        }

        LogClientError(httpContext, status, detail);
        var extensions = new Dictionary<string, object?>(StringComparer.Ordinal);
        if (exception is UpdateConflictException updateConflict && updateConflict.ExistingOrderId is Guid orderId)
            extensions["existingOrderId"] = orderId;

        await WriteProblem(httpContext, status, title!, detail, extensions);
        return true;
    }

    private void LogClientError(HttpContext httpContext, int status, string detail)
    {
        var level = status switch
        {
            StatusCodes.Status400BadRequest => LogLevel.Information,
            StatusCodes.Status403Forbidden => LogLevel.Warning,
            StatusCodes.Status404NotFound => LogLevel.Information,
            StatusCodes.Status409Conflict => LogLevel.Warning,
            _ => LogLevel.Warning
        };
        _logger.Log(
            level,
            "Client error {Status} {Method} {Path}: {Detail}",
            status,
            httpContext.Request.Method,
            httpContext.Request.Path.Value ?? string.Empty,
            detail);
    }

    private static bool TryMapJsonProblem(Exception exception, out Dictionary<string, string[]> errors)
    {
        errors = new Dictionary<string, string[]>(StringComparer.Ordinal);
        var json = FindJsonException(exception);
        if (json is null)
            return false;

        errors[NormalizeJsonPath(json.Path)] = new[] { JsonErrorMessage(json) };
        return true;
    }

    private static bool TryMapBadRequest(BadHttpRequestException exception, out Dictionary<string, string[]> errors)
    {
        errors = new Dictionary<string, string[]>(StringComparer.Ordinal);
        if (FindJsonException(exception) is JsonException json)
        {
            errors[NormalizeJsonPath(json.Path)] = new[] { JsonErrorMessage(json) };
            return true;
        }

        if (exception.Message.Contains("JSON", StringComparison.OrdinalIgnoreCase))
        {
            errors["$"] = new[] { "The request body is not valid JSON." };
            return true;
        }

        return false;
    }

    private static JsonException? FindJsonException(Exception exception)
    {
        for (Exception? current = exception; current is not null; current = current.InnerException)
        {
            if (current is JsonException json)
                return json;
        }

        return null;
    }

    private static string JsonErrorMessage(JsonException exception) =>
        exception.Path?.EndsWith("quantity", StringComparison.OrdinalIgnoreCase) == true
            ? "Quantity must be a positive integer."
            : exception.Path?.EndsWith("unitPrice", StringComparison.OrdinalIgnoreCase) == true
                ? "Unit price must be a number."
                : "The request body is not valid JSON.";

    private static string NormalizeJsonPath(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
            return "$";

        if (path.StartsWith("$.", StringComparison.Ordinal))
            return path[2..];

        if (path is "$")
            return "$";

        return path.StartsWith('$') ? path[1..].TrimStart('.') : path;
    }

    private static Task WriteProblem(
        HttpContext httpContext,
        int status,
        string title,
        string detail,
        IDictionary<string, object?> extensions) =>
        Results.Problem(
            statusCode: status,
            title: title,
            detail: detail,
            extensions: extensions).ExecuteAsync(httpContext);
}