# Order intake

Angular app for creating, listing, and updating orders. Screens:

- Order list, newest first
- New order form, with a live total preview
- Order details, with status changes, a pending-update count, and comments
- Inbox of pending changes on orders you created

The signed-in rep is the sales rep selected in the header. That id is stored in `localStorage` and sent as `X-Staff-Id` on requests. Reads work without it. Writes without it return 400.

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
- `npm test` — unit tests, headless, then exit
- `npm run build` — production build
