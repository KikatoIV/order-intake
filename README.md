# Order Intake API

HTTP API for taking and tracking orders. SQLite is created on startup. There is no login. The current sales rep is the `X-Staff-Id` header (see `GET /api/staff`).

The API listens on [http://localhost:5000](http://localhost:5000). Interactive docs (Development only): [http://localhost:5000/swagger](http://localhost:5000/swagger).

## Run

```bash
dotnet run --project src/OrderIntake.Api
```

That uses the `http` launch profile and listens on port 5000. The file `src/OrderIntake.Api/orders.db` appears the first time the process starts.

## Test

```bash
dotnet build
dotnet test
```

## Projects

| Project | Role |
| --- | --- |
| `src/OrderIntake.Domain` | Order aggregate, validation, status transitions, update requests. No framework references. |
| `src/OrderIntake.Application` | Submit, idempotency, inbox, and decisions. |
| `src/OrderIntake.Infrastructure` | EF Core and SQLite. |
| `src/OrderIntake.Api` | HTTP contract, rate limits, CORS, Swagger. |

## Endpoints

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/staff` | Seeded sales reps. |
| POST | `/api/orders` | Envelope: `created`, `existing`, `updated`, or `updateRequested`. Needs `X-Staff-Id`. |
| GET | `/api/orders` | Newest first. |
| GET | `/api/orders/{id}` | |
| POST | `/api/orders/{id}/status` | `{ "status": "Confirmed" }`. Needs `X-Staff-Id`. |
| GET | `/api/inbox` | Pending requests on orders the current rep created. Needs `X-Staff-Id`. |
| GET | `/api/update-requests/{id}` | |
| POST | `/api/update-requests/{id}/accept` | Owner only. Body `{ "comment": "..." }` is optional. |
| POST | `/api/update-requests/{id}/reject` | Owner only. |
| GET | `/api/orders/{id}/comments` | Oldest first. |
| POST | `/api/orders/{id}/comments` | `{ "body": "..." }`. Needs `X-Staff-Id`. |

Writes are limited to 20 requests per minute per client IP. Reads are limited to 60. Over the limit is `429` with `Retry-After`. Every error is ProblemDetails.
