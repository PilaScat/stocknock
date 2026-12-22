# Stocknock

Watches several orders for the UniFi store at once and tells you when everything in an order can be bought together. Work in progress: only the part that reads the store exists.

Not affiliated with Ubiquiti Inc.

Stack: Node 24, TypeScript, SQLite.

```sh
npm ci
npm test
npm run test:live
```

`npm run test:live` reads the real stores.

Documentation: [decisions and gotchas](docs/MEMORY.md).
