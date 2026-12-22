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

The app answers on port 8791, or on `PORT`. The alerts need a Python with Apprise 1.11, given with `APPRISE_PYTHON`.

`npm run test:browser` opens the pages in Edge or Chrome, with an invented store; `BROWSER_PATH` gives another path. `npm run test:live` reads the real stores. With `APPRISE_PYTHON` it also sends a message to a receiver on this computer.

Documentation: [decisions and gotchas](docs/MEMORY.md), [status API](docs/api.md), [how to write the texts](docs/UI-COPY.md).
