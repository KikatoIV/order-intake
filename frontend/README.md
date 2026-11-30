# Order intake

Angular app for creating, listing, and updating orders. Screens:

- Order list, newest first
- New order form, with a live total preview
- Order details, with status changes, a pending-update count, and comments
- Inbox of pending changes on orders you created

The signed-in rep is the sales rep selected in the header. That id is stored in `localStorage`. Once a rep is picked, `X-Staff-Id` is sent on every request. With no rep selected, the header is not sent.

The dev server proxies `/api` to the orders API.

## Run

```bash
cd frontend
npm ci
npm start
```

Open http://localhost:4200

Start the API on port 5000 first. This app does not start it.

## Proxy

`proxy.conf.json` forwards `/api` to `http://localhost:5000`. `environment.apiRoot` is `/api`.

## Scripts

- `npm start` — dev server on port 4200
- `npm test` — unit tests, headless, then exit (**64** tests across debounce, fuzzy match, demo catalogue merge, money preview rules, and the redesigned form)
- `npm run build` — production build

The new-order form merges a static demo catalogue with customers and lines from existing orders for type-ahead (no catalogue API). Picking a known customer locks id, name and email; **Add new customer** pre-fills a browser-generated `CUST-…` id (editable).
