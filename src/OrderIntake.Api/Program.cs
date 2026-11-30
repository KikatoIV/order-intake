using System.Globalization;
using System.Threading.RateLimiting;
using Microsoft.OpenApi.Models;
using OrderIntake.Api;
using OrderIntake.Api.Orders;
using OrderIntake.Api.Staffing;
using OrderIntake.Application.Orders;
using OrderIntake.Application.Staffing;
using OrderIntake.Infrastructure;
using OrderIntake.Infrastructure.Persistence;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<ApiExceptionHandler>();
builder.Services.Configure<RouteHandlerOptions>(options => options.ThrowOnBadRequest = true);
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new OpenApiInfo { Title = "Order Intake API", Version = "v1" });
});
builder.Services.AddHttpContextAccessor();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<OrderService>();
builder.Services.AddScoped<ICurrentStaff, HeaderCurrentStaff>();
builder.Services.AddOrderInfrastructure(ResolveConnectionString(builder.Configuration, builder.Environment.ContentRootPath));
builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
        policy.WithOrigins("http://localhost:4200")
            .AllowAnyHeader()
            .AllowAnyMethod());
});
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = async (context, _) =>
    {
        var http = context.HttpContext;
        if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
        {
            var seconds = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds));
            http.Response.Headers.RetryAfter = seconds.ToString(CultureInfo.InvariantCulture);
        }

        await Results.Problem(
            title: "Too Many Requests",
            detail: "Rate limit exceeded for this client.",
            statusCode: StatusCodes.Status429TooManyRequests).ExecuteAsync(http);
    };

    var limits = builder.Configuration.GetSection("RateLimiting");
    var readsPerMinute = limits.GetValue("ReadsPerMinute", 60);
    var writesPerMinute = limits.GetValue("WritesPerMinute", 20);
    options.AddPolicy("reads", httpContext => FixedWindow(httpContext, readsPerMinute));
    options.AddPolicy("writes", httpContext => FixedWindow(httpContext, writesPerMinute));
});

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    scope.ServiceProvider.GetRequiredService<OrderDbContext>().EnsureReady();
}

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseCors();
app.UseRateLimiter();
app.MapOrderEndpoints();
app.Run();

static string ResolveConnectionString(IConfiguration configuration, string contentRoot)
{
    var configured = configuration.GetConnectionString("Orders");
    return string.IsNullOrWhiteSpace(configured)
        ? $"Data Source={Path.Combine(contentRoot, "orders.db")};Default Timeout=5"
        : configured;
}

static RateLimitPartition<string> FixedWindow(HttpContext httpContext, int permitLimit) =>
    RateLimitPartition.GetFixedWindowLimiter(
        partitionKey: httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        factory: _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = permitLimit,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            AutoReplenishment = true
        });

public partial class Program
{
}
