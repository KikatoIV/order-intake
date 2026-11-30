# Order Intake API

Backend for order intake and tracking. The Angular app lives in `frontend/` on a separate branch. Do not create or edit `frontend/` from backend work.

## Stack

.NET 8 ASP.NET Core, EF Core with a file-backed SQLite database, xUnit. The built-in rate limiter is the only protection. No auth and no separate hosting project.

`dotnet run --project src/OrderIntake.Api` listens on **http://localhost:5000**. Swagger is at `/swagger` in Development. The database file `orders.db` is created next to the API project on startup. CORS allows `http://localhost:4200`.

The current sales rep is the `X-Staff-Id` header. `ICurrentStaff` is the only seam a later login would replace.

## Layout

- `src/OrderIntake.Domain` — aggregates and invariants. This project references nothing (no EF, no ASP.NET).
- `src/OrderIntake.Application` — orchestration. It depends only on Domain. It injects `TimeProvider` and passes `GetUtcNow().UtcDateTime` into the domain.
- `src/OrderIntake.Infrastructure` — EF Core and SQLite.
- `src/OrderIntake.Api` — HTTP, ProblemDetails, rate limiting, Swagger.
- `tests/OrderIntake.Domain.Tests`, `tests/OrderIntake.Application.Tests` (real SQLite), `tests/OrderIntake.Api.Tests` (one factory test and one 429 test).

## Rules that must hold

- `Order` is the aggregate root and owns its lines, update requests, and recorded fingerprints. `Customer` is a value object. Invalid orders and illegal status changes are rejected inside the aggregate. Domain methods take `now` as a UTC `DateTime`.
- `Order.Version` is an int concurrency token, increased by the domain on a real change. `UpdateRequest` has no token. A lost update is `409`.
- `POST /api/orders` returns an envelope `{ outcome, message, order, updateRequest? }`. Outcomes: `created` (201), `existing` (200, `Idempotent-Replay: true`), `updated` (200, owner resubmit while Pending), `updateRequested` (202, `Location` of the request). A fingerprint match against the current order or any earlier accepted or auto-applied version is `existing`, including after the order has left Pending.
- A different payload while the order is not Pending is `409`. Accepting a request, or leaving Pending, marks the other pending requests `Superseded`. Reject does not.
- Only the order's creator accepts or rejects (`403` otherwise). A second decision is `409`.
- Every `4xx` is ProblemDetails, including rate-limit `429` with `Retry-After`. Writes are 20/minute and reads 60/minute, partitioned on `RemoteIpAddress` or `"unknown"`.
- Money: line total is `Round(qty * price, 2, AwayFromZero)`, subtotal is the sum, total equals subtotal. A unit price with more than 2 decimal places is `400`.
- Timestamps are UTC `DateTime` (SQLite cannot `ORDER BY` a `DateTimeOffset`). WAL and a busy timeout are set at startup.

## Endpoints

| Method | Path | Policy |
| --- | --- | --- |
| GET | `/api/staff` | reads |
| POST | `/api/orders` | writes, staff |
| GET | `/api/orders` | reads |
| GET | `/api/orders/{id}` | reads |
| POST | `/api/orders/{id}/status` | writes, staff |
| GET | `/api/inbox` | reads, staff |
| GET | `/api/update-requests/{id}` | reads |
| POST | `/api/update-requests/{id}/accept` | writes, staff, owner |
| POST | `/api/update-requests/{id}/reject` | writes, staff, owner |
| GET | `/api/orders/{id}/comments` | reads |
| POST | `/api/orders/{id}/comments` | writes, staff |

## Tests

Every test names the business rule it protects. Do not add duplicate tests, framework-plumbing tests, trivial getter tests, or padding.

```bash
dotnet build
dotnet test
```
