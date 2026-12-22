# Stocknock

Watches several orders for the UniFi store at once and tells you when everything in an order can be bought together. Work in progress: it works, but there is no image to install yet.

Not affiliated with Ubiquiti Inc.

Stack: Node 24, TypeScript, SQLite, Hono, Apprise.

```sh
npm ci
npm test
npm run test:browser
npm run test:live
npm run build
DATA_DIR=./data node dist/server.js
```

| Variable | Default | What it does |
|---|---|---|
| `DATA_DIR` | `/data` | where the database is |
| `PORT` | `8791` | port of the app |
| `TZ` | the one of the system | dates and times in pages and alerts |
| `APPRISE_PYTHON` | `python3` | a Python with Apprise 1.11, for the alerts |
| `TRUST_PROXY` | off | `1` only when nobody can reach the port without going through the proxy |
| `APP_VERSION` | `dev` | set by the released image; without it there is no notice of new versions |

`npm run test:browser` opens the pages in Edge or Chrome, with an invented store; `BROWSER_PATH` gives another path. `npm run test:live` reads the real stores. With `APPRISE_PYTHON` it also sends a message to a receiver on this computer.

Documentation: [decisions and gotchas](docs/MEMORY.md), [status API](docs/api.md), [how to write the texts](docs/UI-COPY.md).
