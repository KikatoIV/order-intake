# Solution notes

This covers what I built, why, and what I deliberately left out. The short version: a small ASP.NET Core 8 API with a light domain-driven core, SQLite for storage, and an Angular 22 front end. The hard parts of the brief are duplicate submissions and order status, so most of the design effort went there.

## Assumptions

- **An external reference belongs to a customer.** It is the client's own PO number, unique per customer, so two different customers can both send `PO-1001`. The new-order form prefills a suggestion and leaves the field editable. Uniqueness is on (customer id, external reference). Making it global would mean changing one index and one lookup.
- External references are trimmed and compared case-sensitively, because they are identifiers from another system.
- There is no tax, discount or shipping in the brief, so the total equals the subtotal. They are kept as separate fields so that a later rule has an obvious place to go.
- One currency per order (a 3-letter ISO code). No currency conversion.

## Architecture

```
Api             HTTP endpoints, ProblemDetails, rate limiting, current-rep header
Application     Use cases (submit order, change status, decide update request, comments)
Domain          Order, OrderLine, Customer, UpdateRequest, Staff, rules and errors
Infrastructure  EF Core + SQLite, startup seed, repositories
```

The domain depends on nothing. All rules live there: validation, totals, the status state machine and the update-request rules. The application layer orchestrates a use case, and the API layer only translates HTTP.

I kept it light on purpose. There's no mediator library, no generic repository, no CQRS split and no event bus. For a service this size those would add files and indirection without adding safety. The layering is there so the rules are testable without a database or HTTP, not for ceremony.

## Storage: SQLite

The brief asks for minimal local steps. SQLite is a single file that the app creates and seeds on first start, so there is nothing to install and data survives restarts.

- **Why not in-memory:** an in-memory store makes the duplicate rule a lie, because there's no real unique constraint, no real concurrency and no persistence. I wanted the idempotency guarantee to come from the database, as it would in production.
- **Why not Postgres or SQL Server:** that's more realistic, but it costs the reviewer a container or an install. EF Core keeps the switch to a provider change plus a migration.
- **Schema:** the app calls `EnsureCreated()` at startup (no EF migrations). A schema change means stopping the API and deleting the SQLite file (local: `src/OrderIntake.Api/orders.db*`; Docker: `docker compose down -v`).
- **SQLite quirks I handled:** timestamps are stored as UTC `DateTime` and serialised in JSON with a `Z` suffix via value converters. EF Core can't sort `DateTimeOffset` on SQLite. Decimals are stored as text, which is exact; aggregation happens in memory, which is fine at this scale. WAL mode and a busy timeout are on, so concurrent writes wait instead of failing.

## Idempotent submission

The rule I enforced: **the same customer and external reference never creates a second order, and the same request always gets the same answer.**

Each submission is normalised and hashed into a fingerprint. Before hashing, lines are sorted by SKU, SKU and currency are upper-cased, email is lower-cased, amounts are formatted to two decimals and empty notes count as no notes. Line order, casing and `1.5` vs `1.50` therefore don't count as changes. The submitting rep is not part of the fingerprint.

| Situation | Result |
|---|---|
| New customer + reference | `201 Created`, outcome `created` |
| Same reference, same content as the current order or any earlier accepted or auto-applied version | `200 OK`, outcome `existing`, header `Idempotent-Replay: true`. Nothing changes. |
| Same reference, different content, sent by the rep who created the order, order still Pending | `200 OK`, outcome `updated`. The change applies directly and is recorded for audit. |
| Same reference, different content, sent by another rep, order still Pending | `202 Accepted`, outcome `updateRequested`. Nothing is overwritten. An update request is created for the owner to review. Sending the same proposal again returns the same request. |
| Same reference, different content, order no longer Pending | `409 Conflict` with extension `existingOrderId`. Confirmed, fulfilled or cancelled orders can't be changed this way. |

When the owner resubmits while still Pending, the change applies directly and any other reps' pending requests on that order are marked superseded, so nobody reviews a stale diff.

An accepted or auto-applied version counts as a replay so that a slow network retry of the original request can never undo a change that has already been approved.

**How it is enforced.** A unique index on (customer id, external reference) is the source of truth. The application looks the order up first, but that lookup is only an optimisation. If two identical requests race, both pass the lookup and both try to insert. The database rejects the second; the losing request clears its change tracker, reloads the winning order, and runs the same decision. The caller sees `200 existing`, or `202`/`409` if the content differed, never a `500` and never a duplicate. Create races collide on the (customer, external reference) unique index. Parallel owner updates with **identical** payloads collide on the fingerprint unique index: one applies `updated`, the loser reloads and returns `existing` (`created` only applies on a new reference). Parallel owner updates with **different** payloads each return `updated` and the last write wins. Tests cover these races with separate database contexts.

## Update requests and the current rep

A different payload from another rep is treated as a request, not an overwrite, because silently replacing someone else's order is the worst outcome for a sales team. The owner sees a badge and an inbox with the current and proposed order snapshot side by side (customer, notes, currency, lines, totals), and accepts or rejects with an optional comment.

- Only the rep who created the order can decide (`403` otherwise).
- A request can only be accepted while the order is Pending, and it can only be decided once (`409`).
- Accepting re-runs the same validation and total calculation as creating an order.
- Accepting one request, or moving the order out of Pending, marks the other pending requests as superseded, so nobody reviews a stale diff.
- Orders also carry a simple comment thread, so reps can talk about an order next to the order.

**There is no login yet, on purpose.** The current rep comes from an `X-Staff-Id` header, set by a rep switcher in the UI and read through an `ICurrentStaff` interface. Adding real authentication later means one new implementation of that interface that reads the user from a token. No endpoint or rule changes. Writes need a rep, and so does the inbox. A missing or unknown rep is `400`. Other reads do not.

## Totals live in the domain

The client sends quantity and unit price only. The server computes each line total (`quantity × unit price`, rounded to 2 decimals, half away from zero), then the subtotal as the sum of the rounded lines, then the total. Totals sent by a client are never trusted, and computing them in the `Order` aggregate means every path that creates or changes an order (submit, owner update, accepted request) produces the same numbers. The UI shows a live preview, but the server's figures are the ones stored.

Validation lives in the same place: at least one line, at most 100 lines, positive whole-number quantities (integers only — non-integers are `400` with a JSON-path key such as `lines[0].quantity`), quantities up to 1,000,000, unit prices up to 1,000,000,000, non-negative prices with at most 2 decimals, no duplicate SKUs, SKU length up to 64 and line name up to 200, a valid email, a 3-letter currency, and length limits on text. Invalid JSON bodies map to `400` ValidationProblemDetails keyed by JSON path.

## Status state machine

| From | Allowed next |
|---|---|
| Pending | Confirmed, Cancelled |
| Confirmed | Fulfilled, Cancelled |
| Fulfilled | none (final) |
| Cancelled | none (final) |

The table lives in one place in the domain. The API returns `allowedTransitions` with every order, so the UI only shows buttons that will work. A blocked change returns `409` with a message naming the current status and the allowed options. Asking for the status an order already has is a harmless `200`, so retries are safe. An integer version on the order catches two people changing it at the same moment; the second one gets a `409` and can refresh.

`GET /api/orders` and the inbox list sort by `createdAt` descending, then order `Id` (a GUID — stable, but not SQLite insertion order).

## Errors

Every error is RFC 7807 ProblemDetails with the same shape: validation `400` (with per-field errors keyed by JSON path where applicable), `403`, `404`, `409` and `429`. Unmatched routes and other empty status responses go through `UseStatusCodePages()` so clients still get ProblemDetails (for example `GET /api/orders/abc` → `404`). Domain errors are mapped in one exception handler, so endpoints stay free of try/catch. Handled client errors log at **Information** or **Warning** with status, method, path and detail only — no stack trace. Unhandled failures still surface as **500**; `ApiExceptionHandler` logs them at **Error** with the exception before the pipeline handles the response. EF SQL/update noise and duplicate exception-handler middleware lines for handled cases are suppressed via log levels. Successful submissions return a small envelope (`outcome`, `message`, `order`, and `updateRequest` when relevant), so the UI can show exactly what happened without guessing from status codes.

## Rate limiting

The brief has no authentication, so the only protection is ASP.NET Core's built-in rate limiter: a fixed window per client IP. Defaults are **20** writes and **60** reads per minute (`RateLimiting:WritesPerMinute` and `RateLimiting:ReadsPerMinute` in configuration). Rejections are `429` ProblemDetails with `Retry-After: 60`. I don't trust `X-Forwarded-For`, because without a known proxy anyone could spoof it to dodge the limit; behind a real load balancer I'd configure forwarded headers for that proxy only. In Docker, all UI traffic is proxied by nginx, so those requests share the **nginx container IP's** rate-limit bucket at the API. Calls made directly to port 5000 use the caller's own bucket.

## Customer and catalogue data (brief f)

Customer details on an order are a **snapshot** for intake (the brief's shapes are illustrative). In production I would add a customer aggregate with server-issued ids, referenced by id, while still persisting the snapshot on each order.

New customer ids on the redesigned form are **minted in the browser** (`CUST-` plus eight random alphanumerics). That is fine for the UI path; a direct API call under a fresh id still creates a second order. The form's email reuse warning only nudges reps in the UI.

External refs are unique **per customer** (like PO numbers). The new-order form prefills a suggestion from the customer and date and leaves the field editable, so a rep can type the client's PO again and get the existing order back. The same ref under a different customer is a new order by design. The same ref with a **different payload** while the order is still Pending becomes an update request (or an owner auto-apply), not a Stripe-style idempotency-key `422`. Reps fix POs by resubmitting. Once the order has left Pending, a different payload returns **`409 Conflict`** with `existingOrderId` and does not edit the order (covered by `SubmitOutcomeHttpTests`).

Form **suggestions** merge a static **demo seed catalogue** (`demo-catalogue.ts`: five customers and ten SKUs for local demos) with distinct values from existing orders (`GET /api/orders`, client-side), deduped by customer id or SKU (order snapshots win on clash). Production would replace the demo file with customer and product endpoints.

## Testing

Every test protects a business rule I can name. I didn't test framework plumbing, EF mappings, getters or pass-through controllers. **76 backend tests (34 Domain, 11 Application, 31 API)** plus **71 Angular unit tests** below.

- **Domain:** validation rules and caps, rounding edge cases, status transitions and superseding pending requests, revalidation when an update is applied, and fingerprint equivalence (line order, casing, `1.5` vs `1.50`).
- **Application, on real SQLite:** each submission outcome, replay of an older accepted version, concurrent duplicate create races, parallel identical owner updates (`updated` then `existing`), parallel identical update requests, owner-only decisions, deciding once, accepting one request superseding the others, and the inbox scoped to the order's creator.
- **HTTP:** response envelope, replay header, `existingOrderId` on non-pending resubmit, UTC `Z` timestamps, status rules and validation shapes, comments, inbox currency snapshots, and rate limits.
- **Front end:** debounce and fuzzy matcher (pure functions), form catalog helpers, totals preview, outcome banners and error mapping, customer pick/add-new/email-reuse, SKU pick-fill, conditional change comment, remove line, currency select, and the external-ref suggestion (regenerates until edited, stays put on retry, and a typed PO on a fresh form replays). No snapshot tests.

Time comes from an injected `TimeProvider`, so tests are deterministic.

## Left out on purpose

- **Authentication and authorisation.** Not in the brief; the identity seam above is ready for it.
- **Hosting and CI/CD.** The brief asks for local running. A run script, and optionally Docker, keeps that to one command. The API container image runs **Development** on purpose so Swagger stays available for reviewers.
- **Pagination and filtering.** The list is small for a take-home. I'd add cursor pagination on `createdAt` before production.
- **Real-time notifications.** The inbox badge refreshes when you navigate. Push (SignalR) or email can be added later.
- **Editing orders outside the duplicate flow, tax, and multi-currency.**
- **Concurrent-change retries:** `DbUpdateException` handling still lives in Application with an EF package reference and **Microsoft.Data.Sqlite** for busy/locked retries; a production cut would move that behind Infrastructure and an application-owned `ConcurrentChangeException`.

## What I'd do next in production

1. Real authentication (OIDC) behind `ICurrentStaff`, plus role checks.
2. Postgres with proper migrations in the pipeline, and a database-level check on totals.
3. Cursor pagination, filtering by status and customer, and search.
4. An outbox for order events (created, status changed, update decided) to drive emails or other systems.
5. Structured logging, tracing and health checks; rate limits per user instead of per IP.
6. CI running the tests and a container build on every PR.