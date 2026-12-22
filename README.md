# Stocknock

Watches several orders for the UniFi store at once and tells you when everything in an order can be bought together. Work in progress: the store, the orders and the alerts work, the interface does not exist yet.

Not affiliated with Ubiquiti Inc.

Stack: Node 24, TypeScript, SQLite, Hono, Apprise.

```sh
npm ci
npm test
npm run test:live
```

`npm run test:live` reads the real stores. With `APPRISE_PYTHON` set to a Python that has Apprise 1.11, it also sends a message to a receiver on this computer.

Documentation: [decisions and gotchas](docs/MEMORY.md), [status API](docs/api.md).
