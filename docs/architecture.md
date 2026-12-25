# Architecture

The parts of Stocknock and how they work together. The reasons behind them are in [MEMORY.md](MEMORY.md); trust and threats are in [security-design.md](security-design.md).

Stocknock is one Node.js process with one SQLite file. It serves the pages, reads the stores and sends the alerts. There is no other service to run, no queue and no cache outside the database.

```mermaid
flowchart LR
  ticker["Ticker<br>every 20 seconds"] --> watcher["Watcher"]
  watcher --> sync["Store sync"]
  sync --> client["Store client<br>one request at a time"]
  client --> store[("UniFi store")]
  sync --> db[("SQLite")]
  watcher --> compare["Order watch, silence, summary"]
  compare --> db
  compare --> outbox["Outbox"]
  outbox --> apprise["Apprise<br>Python process"]
  outbox --> push["Push service<br>of the browser"]
  browser["Browser"] --> web["Web pages<br>Hono"]
  web --> db
  web --> client
```

## Parts

| Folder | What it does |
|---|---|
| `src/server.ts` | Start: opens the database, puts the parts together with `services.ts`, starts the web server and the ticker, closes everything on `SIGTERM` |
| `src/store/` | Everything that talks to the store: hosts and addresses (`regions.ts`), pace (`pacer.ts`), requests (`client.ts`), when the next round is due (`schedule.ts`), a round (`sync.ts`), reading of the pages (`pages.ts`), catalogue and history (`catalog.ts`), VAT rates (`tax.ts`) |
| `src/orders/` | Orders, items and accepted variants, totals, pasted lists, cart link, message to share, shared pages, export and import |
| `src/watch/` | What changed between two rounds and what to say about it: alerts of an order, store that stays unreadable, summary |
| `src/notify/` | Destinations, outbox, quiet hours, Apprise and Web Push |
| `src/access/` | Password, sessions, passkeys, lock after wrong passwords |
| `src/web/` | Routes, pages made on the server with JSX, style, the scripts of the browser and the service worker |
| `src/db/` | Opening of the database and migrations |
| `src/i18n/` | Visible texts and formats, in English and Italian |
| `bridge/` | The Python script that hands a message to Apprise |

## A round

1. The ticker wakes the watcher every 20 seconds. A store is due when it has an open order and its interval has passed; "Check now" asks for the same round by hand.
2. The round is claimed in the database before the first request, so two rounds never start within five minutes.
3. The sync reads only the category pages of the followed items, or all seven when the catalogue is missing or a day old. The requests go out one at a time, two to four seconds apart.
4. Each page is checked against a schema. A page in an unexpected format is unread: it never becomes "sold out".
5. The order watch compares every open order with its last snapshot. The new snapshot and the messages are saved in one transaction.
6. The outbox sends the messages and keeps those that fail, to try them again.

## Pages

Every page is made on the server and works without JavaScript, apart from passkeys, alerts on the device and the choice of the theme. The scripts add what a form cannot do, such as copying a text or updating a page that is open.

`src/web/app.ts` puts the routes in order: first the public ones (health, status API with its key, assets, shared pages, sign-in), then one check of the session, then all the others.

## Data

Everything is in `stocknock.db`, in the [data folder](operations.md#backup).

| Tables | Content |
|---|---|
| `store_state`, `pages`, `catalog`, `listings`, `tax_rates` | What was read from the store, and when to read again |
| `availability_history`, `price_history` | Changes of availability and price |
| `orders`, `order_items`, `item_choices`, `order_destinations`, `shared_pages` | The orders and where their alerts go |
| `destinations`, `outbox` | Where alerts go, and the messages still to send |
| `admin`, `sessions`, `passkeys` | Access |
| `settings` | Settings, key of the status API, signing key of the push messages |

A new version changes the tables with a migration, in order and in a transaction. An older image refuses a newer database.

## Outside the process

| Service | Used for | Where in the code |
|---|---|---|
| UniFi store | Catalogue, VAT rates, cart link | `src/store/client.ts` |
| Push services of the browsers | Alerts on a device | `src/notify/web-push.ts` |
| Services of the destinations | The other alerts, through Apprise | `bridge/apprise_bridge.py` |
| GitHub | The latest version, once a day | `src/updates.ts` |

The browser takes the pictures of the products from the image service of the store.
