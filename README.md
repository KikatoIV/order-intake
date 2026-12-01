# Order intake

Sales reps submit customer orders and track them. The API stores orders in a SQLite file it creates on first start. The Angular app is the form, the order list, and the update inbox.

There is no login. The header rep switcher sends `X-Staff-Id`. Design notes are in [SOLUTION.md](SOLUTION.md).

## Architecture

End-to-end path from the Angular UI to SQLite. Locally, `npm start` proxies `/api` to the API (`proxy.conf.json`); in Docker, nginx serves the built app and proxies `/api` to Kestrel on the Compose network (`frontend/nginx.conf`).

```mermaid
flowchart TB
  subgraph angular ["Angular frontend"]
    UI["Standalone components<br/>order-form, order-list, inbox-page"]
    OrdersApi["OrdersApi"]
    Interceptor["staffIdInterceptor"]
    UI --> OrdersApi
    OrdersApi --> Interceptor
  end

  subgraph proxy ["API proxy"]
    DevProxy["proxy.conf.json /api"]
    Nginx["nginx location /api"]
  end

  subgraph api ["OrderIntake.Api"]
    Endpoints["OrderEndpoints"]
    RateLimit["Rate limiter: writes 20/min, reads 60/min"]
    Handler["ApiExceptionHandler"]
    HeaderStaff["HeaderCurrentStaff"]
    Handler --> RateLimit
    RateLimit --> Endpoints
  end

  subgraph app ["OrderIntake.Application"]
    OrderService["OrderService.SubmitAsync"]
    ICurrentStaff["ICurrentStaff"]
    IRepo["IOrderRepository"]
    OrderService --> ICurrentStaff
    OrderService --> IRepo
  end

  subgraph domain ["OrderIntake.Domain"]
    Order["Order"]
    UpdateRequest["UpdateRequest"]
  end

  subgraph infra ["OrderIntake.Infrastructure"]
    DbCtx["OrderDbContext EF Core"]
    Repo["OrderRepository"]
    Repo --> DbCtx
  end

  DB[("orders.db SQLite")]

  Interceptor -->|"X-Staff-Id"| DevProxy
  Interceptor -->|"X-Staff-Id"| Nginx
  DevProxy --> Handler
  Nginx --> Handler
  Endpoints --> OrderService
  OrderService --> Order
  OrderService --> UpdateRequest
  Repo -.->|implements| IRepo
  DbCtx --> DB

  HeaderStaff -.->|implements| ICurrentStaff
  app -.-> domain
  infra -.-> domain
  infra -.-> app
  api -.-> app
```

`Order.ChangeStatus` allows only the transitions below; setting the current status again is a no-op and does not bump `Version`. Leaving **Pending** supersedes other pending update requests.

```mermaid
stateDiagram-v2
    [*] --> Pending
    Pending --> Confirmed
    Pending --> Cancelled
    Confirmed --> Fulfilled
    Confirmed --> Cancelled
```

`POST /api/orders` (`OrderService.SubmitAsync`): prepare and fingerprint in the domain, look up by customer id + external ref, insert on miss, treat a unique-index race as reload-then-decide.

```mermaid
sequenceDiagram
    participant EP as OrderEndpoints
    participant SVC as OrderService
    participant DOM as Order
    participant REP as OrderRepository

    EP->>SVC: SubmitAsync
    SVC->>SVC: RequireStaffAsync
    SVC->>DOM: Prepare fingerprint
    SVC->>REP: FindTrackedByCustomerAndRefAsync
    alt no row
        SVC->>DOM: Create
        SVC->>REP: SaveNewAsync
        alt insert ok
            REP-->>SVC: true
            SVC-->>EP: Created 201
        else unique index violation
            REP-->>SVC: false
            SVC->>REP: reload by customer and ref
            SVC->>SVC: ResolveExistingWithRetryAsync
            loop up to 3 attempts
                SVC->>SVC: ResolveExistingAsync
            end
            opt exhausted retries
                SVC-->>EP: 409 repeated concurrent updates
            end
        end
    else existing row
        SVC->>SVC: ResolveExistingWithRetryAsync
        loop up to 3 attempts
            SVC->>SVC: ResolveExistingAsync
        end
        opt exhausted retries
            SVC-->>EP: 409 repeated concurrent updates
        end
    end
    Note over SVC,DOM: 200 existing + Idempotent-Replay<br/>not Pending 409<br/>owner pending updated 200<br/>else updateRequested 202
```

## Prerequisites

- .NET 8 SDK
- Node.js 22.22.3 or newer, or 24.15 or newer, or 26 or newer. Angular 22 does not run on Node 18 or 20.

Nothing else. The first start creates `src/OrderIntake.Api/orders.db`.

To reset local data, stop the API, then delete `src/OrderIntake.Api/orders.db` and any `orders.db-wal` / `orders.db-shm` beside it. Delete any existing database after pulling timestamp-format changes — old files store timestamps differently.

## Quick start

From the repo root:

```bash
./run.sh
```

```bat
run.bat
```

`run.sh` restores, starts both processes, and stops both on Ctrl+C. `run.bat` restores and opens two windows, "Order Intake API" and "Order Intake UI". Close the windows to stop. The first run runs `npm ci` in `frontend/`. Later runs skip it.

- API: http://localhost:5000
- Swagger (Development): http://localhost:5000/swagger
- UI: http://localhost:4200

## Manual start

API:

```bash
dotnet restore
dotnet run --project src/OrderIntake.Api
```

UI, from `frontend/`:

```bash
npm ci
npm start
```

`npm ci` is only needed the first time, or after dependencies change. `npm start` serves on port 4200 and proxies `/api` to http://localhost:5000.

On Windows the same commands work in two `cmd` windows. Use `src\OrderIntake.Api` as the project path.

## Docker

The web image runs `npm ci` and `npm run build` in `frontend/`.

```bash
docker compose up --build
```

On Linux, run with `sudo` if your user is not in the `docker` group.

The UI is http://localhost:4200. Nginx serves the built app and proxies `/api` to `http://api:5000` on the Compose network. The API image binds Kestrel to `0.0.0.0:5000` and runs **Development** on purpose so Swagger is available at http://localhost:5000/swagger (local take-home). `orders.db` is stored in the named volume `orders-data`. To wipe Docker data: `docker compose down -v`.

## Tests

```bash
dotnet test
```

```bash
cd frontend && npm test
```

`npm test` runs Vitest once and exits. It does not need a browser.

Latest counts: **34** Domain, **11** Application, **31** API (**76** total); **71** Angular unit tests in **12** files.

Brief (f) Playwright screenshots (`scripts/capture-f-screenshots.mjs`, API + UI running) land in `/opt/cursor/artifacts` as `f-<state>-<1440|375>.png`.

## Demo

1. Open http://localhost:4200. On first visit, choose Ada Okonkwo in the centred sales-rep modal (later visits use the header picker).
2. Create an order and replace the suggested external ref with `PO-1001`. The result is created.
3. Open New order again, enter the same customer and lines, replace the suggestion with `PO-1001` and submit. The message says the order already exists and nothing changes.
4. Switch to Grace Mensah. Submit `PO-1001` again with a different quantity. The message says the changes were sent to Ada Okonkwo for review. The order itself is unchanged.
5. Switch back to Ada. Open the inbox from the badge. The current lines and the proposed lines are side by side. Accept the request. The new quantity is now the order.
6. While that order is still Pending, try to set the status to Fulfilled. That is refused: Pending can only go to Confirmed or Cancelled.

## API

Writes need `X-Staff-Id`. So does `GET /api/inbox`. Other reads do not. A missing or unknown id is `400` ProblemDetails with detail `Select a sales rep (X-Staff-Id header).`. Validation errors (including invalid JSON or non-integer quantities) are `400` ValidationProblemDetails keyed by JSON path. Every error is ProblemDetails. A `409` on resubmit while the order is not Pending includes extension `existingOrderId`. Timestamps in JSON use UTC with a `Z` suffix.

`POST /api/orders` returns an envelope: `outcome`, `message`, `order`, and `updateRequest` when there is one.

| Method | Path | Purpose | Status codes |
| --- | --- | --- | --- |
| GET | `/api/staff` | Seeded sales reps | 200 |
| POST | `/api/orders` | Create, replay, owner update, or request an update | 201 created, 200 existing or updated, 202 update requested, 400, 409 (`existingOrderId` when not Pending) |
| GET | `/api/orders` | List orders (`createdAt` desc, then `Id`) | 200 |
| GET | `/api/orders/{id}` | One order | 200, 404 |
| POST | `/api/orders/{id}/status` | Change status. The same status again is a no-op | 200, 404, 409 |
| GET | `/api/inbox` | Pending update requests on orders the current rep created | 200, 400 |
| GET | `/api/update-requests/{id}` | One update request | 200, 404 |
| POST | `/api/update-requests/{id}/accept` | Owner applies the proposal | 200, 400, 403, 404, 409 |
| POST | `/api/update-requests/{id}/reject` | Owner rejects the proposal | 200, 400, 403, 404, 409 |
| GET | `/api/orders/{id}/comments` | Comments, oldest first | 200, 404 |
| POST | `/api/orders/{id}/comments` | Add a comment. Body `{ "body": "..." }` | 201, 400, 404 |

Rate limits default to 60 reads and 20 writes per minute per client IP. Override in `src/OrderIntake.Api/appsettings.json` (`RateLimiting:ReadsPerMinute` / `RateLimiting:WritesPerMinute`) or in Docker with `RateLimiting__ReadsPerMinute` and `RateLimiting__WritesPerMinute`. Over the limit is `429` with `Retry-After: 60`. Line quantity is capped at 1,000,000 and unit price at 1,000,000,000 (`400` when exceeded).

## Seeded reps

| Name | Email | Id |
| --- | --- | --- |
| Ada Okonkwo | ada.okonkwo@northwind.example | `6f1c5c2e-1b7a-4c0d-9a11-0b5d2e6a7c31` |
| Grace Mensah | grace.mensah@northwind.example | `8a2d6e4f-3c8b-4d1e-8b22-1c6e3f7b8d42` |
| Linus Berg | linus.berg@northwind.example | `9b3e7f50-4d9c-4e2f-9c33-2d7f408c9e53` |

## Layout

| Path | What it is |
| --- | --- |
| `src/OrderIntake.Domain` | Order rules. No framework references. |
| `src/OrderIntake.Application` | Submit, status changes, inbox, decisions, comments. |
| `src/OrderIntake.Infrastructure` | EF Core and SQLite. |
| `src/OrderIntake.Api` | HTTP, rate limits, Swagger. |
| `tests/` | Domain, application (SQLite), and API tests. |
| `frontend/` | Angular UI (form, list, inbox). |
| `run.sh`, `run.bat` | One-command local start. |
| `Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml` | Optional container start. |
| [SOLUTION.md](SOLUTION.md) | Why it is built this way. |
