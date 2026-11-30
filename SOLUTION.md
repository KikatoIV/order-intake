# Solution notes

This covers what I built, why, and what I deliberately left out. The short version: a small ASP.NET Core 8 API with a light domain-driven core, SQLite for storage, and an Angular 22 front end. The hard parts of the brief are duplicate submissions and order status, so most of the design effort went there.

## Assumptions

- **An external reference belongs to a customer.** I read "client external reference" as the client's own PO number, so two different customers can both send `PO-1001`. Uniqueness is on (customer id, external reference). Making it global would mean changing one index and one lookup.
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
- **SQLite quirks I handled:** timestamps are stored as UTC `DateTime` because EF Core can't sort `DateTimeOffset` on SQLite. Decimals are stored as text, which is exact; aggregation happens in memory, which is fine at this scale. WAL mode and a busy timeout are on, so concurrent writes wait instead of failing.

## Idempotent submission

The rule I enforced: **the same customer and external reference never creates a second order, and the same request always gets the same answer.**

Each submission is normalised and hashed into a fingerprint. Before hashing, lines are sorted by SKU, SKU and currency are upper-cased, email is lower-cased, amounts are formatted to two decimals and empty notes count as no notes. Line order, casing and `1.5` vs `1.50` therefore don't count as changes. The submitting rep is not part of the fingerprint.

| Situation | Result |
|---|---|
| New customer + reference | `201 Created`, outcome `created` |
| Same reference, same content as the current order or any earlier accepted or auto-applied version | `200 OK`, outcome `existing`, header `Idempotent-Replay: true`. Nothing changes. |
| Same reference, different content, sent by the rep who created the order, order still Pending | `200 OK`, outcome `updated`. The change applies directly and is recorded for audit. |
| Same reference, different content, sent by another rep, order still Pending | `202 Accepted`, outcome `updateRequested`. Nothing is overwritten. An update request is created for the owner to review. Sending the same proposal again returns the same request. |
| Same reference, different content, order no longer Pending | `409 Conflict`. Confirmed, fulfilled or cancelled orders can't be changed this way. |

An accepted or auto-applied version counts as a replay so that a slow network retry of the original request can never undo a change that has already been approved.

**How it is enforced.** A unique index on (customer id, external reference) is the source of truth. The application looks the order up first, but that lookup is only an optimisation. If two identical requests race, both pass the lookup and both try to insert. The database rejects the second, and the losing request clears its context, reloads the winning order and runs the same decision. The caller sees `200 existing`, or `202`/`409` if the content differed, never a `500` and never a duplicate. There is a test that runs this race with two separate database contexts.

## Update requests and the current rep

A different payload from another rep is treated as a request, not an overwrite, because silently replacing someone else's order is the worst outcome for a sales team. The owner sees a badge and an inbox with the current and proposed lines side by side, and accepts or rejects with an optional comment.

- Only the rep who created the order can decide (`403` otherwise).
- A request can only be accepted while the order is Pending, and it can only be decided once (`409`).
- Accepting re-runs the same validation and total calculation as creating an order.
- Accepting one request, or moving the order out of Pending, marks the other pending requests as superseded, so nobody reviews a stale diff.
- Orders also carry a simple comment thread, so reps can talk about an order next to the order.

**There is no login yet, on purpose.** The current rep comes from an `X-Staff-Id` header, set by a rep switcher in the UI and read through an `ICurrentStaff` interface. Adding real authentication later means one new implementation of that interface that reads the user from a token. No endpoint or rule changes. Writes need a rep, and so does the inbox. A missing or unknown rep is `400`. Other reads do not.

## Totals live in the domain

The client sends quantity and unit price only. The server computes each line total (`quantity × unit price`, rounded to 2 decimals, half away from zero), then the subtotal as the sum of the rounded lines, then the total. Totals sent by a client are never trusted, and computing them in the `Order` aggregate means every path that creates or changes an order (submit, owner update, accepted request) produces the same numbers. The UI shows a live preview, but the server's figures are the ones stored.

Validation lives in the same place: at least one line, positive whole-number quantities, non-negative prices with at most 2 decimals, no duplicate SKUs, a valid email, a 3-letter currency, and length limits on text.

## Status state machine

| From | Allowed next |
|---|---|
| Pending | Confirmed, Cancelled |
| Confirmed | Fulfilled, Cancelled |
| Fulfilled | none (final) |
| Cancelled | none (final) |

The table lives in one place in the domain. The API returns `allowedTransitions` with every order, so the UI only shows buttons that will work. A blocked change returns `409` with a message naming the current status and the allowed options. Asking for the status an order already has is a harmless `200`, so retries are safe. An integer version on the order catches two people changing it at the same moment; the second one gets a `409` and can refresh.

## Errors

Every error is RFC 7807 ProblemDetails with the same shape: validation `400` (with per-field errors), `403`, `404`, `409` and `429`. Domain errors are mapped in one exception handler, so endpoints stay free of try/catch. Successful submissions return a small envelope (`outcome`, `message`, `order`, and `updateRequest` when relevant), so the UI can show exactly what happened without guessing from status codes.

## Rate limiting

The brief has no authentication, so the only protection is ASP.NET Core's built-in rate limiter: a fixed window per client IP, 60 requests a minute for reads and 20 a minute for writes. Rejections are a `429` ProblemDetails with `Retry-After`. I don't trust `X-Forwarded-For`, because without a known proxy anyone could spoof it to dodge the limit; behind a real load balancer I'd configure forwarded headers for that proxy only.

## Testing

Every test protects a business rule I can name. I didn't test framework plumbing, EF mappings, getters or pass-through controllers.

- **Domain:** every validation rule, rounding edge cases, every one of the 16 from/to status pairs (leaving Pending supersedes pending requests), revalidation when an update is applied, and fingerprint equivalence (line order, casing, `1.5` vs `1.50`).
- **Application, on real SQLite:** each submission outcome, replay of an older accepted version, the concurrent duplicate race, owner-only decisions, deciding once, accepting one request superseding the others, and the inbox scoped to the order's creator.
- **HTTP:** the response envelope, the replay header and the ProblemDetails shape; accepting after the order is Confirmed (`409`, pending requests already superseded); a missing or unknown rep (`400`); the comment round trip (oldest first, author id and name); and the `429`.
- **Front end:** a few tests where logic lives: the totals preview, outcome banners and error mapping. No snapshot tests.

Time comes from an injected `TimeProvider`, so tests are deterministic.

## Left out on purpose

- **Authentication and authorisation.** Not in the brief; the identity seam above is ready for it.
- **Hosting and CI/CD.** The brief asks for local running. A run script, and optionally Docker, keeps that to one command.
- **Pagination and filtering.** The list is small for a take-home. I'd add cursor pagination on `createdAt` before production.
- **Real-time notifications.** The inbox badge refreshes when you navigate. Push (SignalR) or email can be added later.
- **Editing orders outside the duplicate flow, tax, and multi-currency.**

## What I'd do next in production

1. Real authentication (OIDC) behind `ICurrentStaff`, plus role checks.
2. Postgres with proper migrations in the pipeline, and a database-level check on totals.
3. Cursor pagination, filtering by status and customer, and search.
4. An outbox for order events (created, status changed, update decided) to drive emails or other systems.
5. Structured logging, tracing and health checks; rate limits per user instead of per IP.
6. CI running the tests and a container build on every PR.
