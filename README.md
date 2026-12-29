<p align="center"><img src="assets/logo.svg" alt="" width="96"></p>

<h1 align="center">Stocknock</h1>

<p align="center">Watches several orders for the UniFi store at once and tells you when everything in an order can be bought together.</p>

<p align="center"><a href="README.it.md">Italiano</a></p>

<p align="center">
  <a href="https://github.com/PilaScat/stocknock/releases/latest"><img src="https://img.shields.io/github/v/release/PilaScat/stocknock" alt="Version"></a>
  <a href="https://github.com/PilaScat/stocknock/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/PilaScat/stocknock/ci.yml" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/PilaScat/stocknock" alt="License"></a>
  <a href="https://github.com/PilaScat/stocknock/commits/main"><img src="https://img.shields.io/github/last-commit/PilaScat/stocknock" alt="Last commit"></a>
  <br>
  <a href="https://github.com/PilaScat/stocknock/pkgs/container/stocknock"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fipitio.github.io%2Fbackage%2FPilaScat%2Fstocknock%2Fstocknock.json&amp;query=%24.downloads&amp;label=ghcr%20pulls" alt="Image downloads"></a>
  <a href="https://github.com/PilaScat/stocknock/pkgs/container/stocknock"><img src="https://ghcr-badge.egpl.dev/pilascat/stocknock/size" alt="Image size"></a>
  <a href="https://github.com/PilaScat/stocknock/pkgs/container/stocknock"><img src="https://img.shields.io/badge/docker-amd64%20%7C%20arm64-2496ED?logo=docker&amp;logoColor=white" alt="Platforms"></a>
  <a href="https://ca.unraid.net/apps/stocknock-0rpnold08l8a8l"><img src="https://img.shields.io/badge/Unraid-Community%20Apps-F15A2C?logo=unraid&amp;logoColor=white" alt="Unraid Community Apps"></a>
  <br>
  <a href="https://scorecard.dev/viewer/?uri=github.com/PilaScat/stocknock"><img src="https://api.scorecard.dev/projects/github.com/PilaScat/stocknock/badge" alt="OpenSSF Scorecard"></a>
  <a href="https://www.bestpractices.dev/projects/18688"><img src="https://www.bestpractices.dev/projects/18688/badge" alt="OpenSSF Best Practices"></a>
  <a href="https://github.com/sponsors/PilaScat"><img src="https://img.shields.io/badge/sponsor-GitHub-ea4aaa?logo=githubsponsors" alt="Sponsor"></a>
  <a href="https://github.com/PilaScat/stocknock/stargazers"><img src="https://img.shields.io/github/stars/PilaScat/stocknock?style=social" alt="Stars on GitHub"></a>
</p>

## What it does

- **Several orders at once**, each with its items, quantities, optional items and accepted variants, for example three single sensors in place of a pack of three. An order is ready when every item it needs is available.
- **Alerts** when an order is ready or no longer is, when a single item comes back or runs out, when a return date or a price changes. One message for each order at each check, on Telegram, email and the other services of [Apprise](https://github.com/caronc/apprise), or straight on the phone or computer, through its browser.
- **Alert options**, off at the start: an alert for a store that stays unreadable for hours, quiet hours in which alerts wait, and a summary of each open order at set times.
- **Bought in one go or in several**: what was bought keeps its prices, the rest stays open with its alerts, and the total of the whole order stays in sight.
- **Totals** with the memory surcharge and with or without VAT, at the rate of the country chosen.
- **Message for the client**: items, links and total, ready to send, with a link to the cart already filled.
- **Shared page**, order by order: whoever has the link sees state, items and, if wanted, prices with VAT, without it or both, and can open the cart, without signing in and without changing anything. It updates by itself ([ways to publish it](docs/operations.md#shared-pages)).
- **Availability of the last 30 days** and **price changes**, item by item, with the lowest and highest price seen.
- **Europe, United States, United Kingdom and Canada**, with items added from a search, from pasted links and SKUs or from a file.
- **Gentle on the store**: few requests, never two checks of the same store within five minutes, and longer waits when the store refuses.
- **Password and passkeys**, light and dark theme, English and Italian, a [status API](docs/api.md) with an example for Homepage. It installs as an app behind HTTPS.

**How it was made.** Stocknock began as a small shell script that checked one order twice a day. It was turned into an app with the help of AI, to make it more convenient to use and to follow several orders at once.

<p align="center">
  <img src="docs/img/orders.png" width="49%" alt="Three open orders, one with everything available">
  <img src="docs/img/order.png" width="49%" alt="An order, with a port for each item">
  <img src="docs/img/history.png" width="49%" alt="The availability of the last 30 days and the price changes of an order">
  <img src="docs/img/share.png" width="49%" alt="Share: one choice of prices for the shared page and for the message">
</p>

<p align="center">Orders and products in these images are invented.</p>

Not affiliated with, endorsed by or sponsored by Ubiquiti Inc.

## Stack

- Node 24 and TypeScript
- Hono, with server-side JSX
- Tailwind v4, compiled at build time
- SQLite, the one inside Node
- Apprise 2.4 to send the alerts, with its own Python inside the image
- image `ghcr.io/pilascat/stocknock` for amd64 and arm64, about 224 MB, user 99:100, compatible with `--read-only`; about 90 MiB of RAM while it follows an order (`docker stats`, measured on Unraid on 22/12/2026)

## Quick start

### On Unraid

1. Open the **Apps** tab, search for `stocknock` and press **Install**.
2. The template already proposes the data folder `/mnt/user/appdata/stocknock` and `PUID` 99 / `PGID` 100: just press **Apply**.

The details are in [docs/operations.md](docs/operations.md#deploy-on-unraid).

### With Docker

```sh
docker run -d --name stocknock \
  -p 8791:8791 \
  -v /path/to/data:/data \
  -e PUID=1000 -e PGID=1000 \
  -e TZ=Europe/London \
  --read-only --tmpfs /tmp \
  --security-opt=no-new-privileges \
  --restart unless-stopped \
  ghcr.io/pilascat/stocknock:latest
```

`PUID` and `PGID` are the user and the group that own the data folder (`id` shows them; on Unraid 99 and 100). At start-up the container gives them the folder and runs the app as that user, so no manual `chown` is needed.

### With Docker Compose

[docker-compose.yml](docker-compose.yml) has the same options, with the data in `./data`:

```sh
mkdir stocknock && cd stocknock
wget https://raw.githubusercontent.com/PilaScat/stocknock/main/docker-compose.yml
docker compose up -d
```

If `id` does not give 1000, change `PUID` and `PGID` in the file before starting.

### First steps

1. Open `http://IP:8791` and create the password. Whoever opens the page first creates it, so do this before the app can be reached from outside.
2. In Settings, Alert destinations, add an [Apprise address](https://github.com/caronc/apprise/wiki), for example `tgram://TOKEN/CHAT`, or press Add this device. Send test says at once whether it works.
3. Press New order, choose store and alerts, then add the items.
4. Optional: open the app over HTTPS. Passkeys, alerts on the device and installation as an app need it ([how](docs/operations.md#https-and-reverse-proxy)).

### Local development

```sh
npm ci
npm run build
DATA_DIR=./data node dist/server.js
```

To send alerts from there, `APPRISE_PYTHON` is the path of a Python with the packages of [requirements.txt](requirements.txt).

The four checks to pass before handing in:

```sh
npm test
npx tsc --noEmit
npm run lint
npm run build
```

Other commands:

- `npm run test:browser` tries the pages in Edge or Chrome, with an invented store; `BROWSER_PATH` gives another path.
- `npm run test:live` reads the four real stores.
- `npm run images` makes the images of this page again, with invented orders.
- `sh scripts/smoke.sh` tries the container ([what it checks](docs/operations.md#smoke-test)).

## Release and deploy

A release is an annotated tag `vYYYY.MM.N`, which starts `release.yml`: checks, scan, amd64 and arm64 images, attestation and a GitHub Release. All the steps are in [docs/operations.md](docs/operations.md).

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PUID` | `99` | User that owns the data folder and runs the app. |
| `PGID` | `100` | Group that owns the data folder and runs the app. |
| `TZ` | UTC | Time zone of the dates and times in pages and alerts, of the quiet hours and of the summary. |
| `PORT` | `8791` | Port of the app. |
| `DATA_DIR` | `/data` | Folder of the database. |
| `TRUST_PROXY` | empty | With `1` the address of the visitor, for the lock after five wrong passwords, is the last one of `X-Forwarded-For`. Only when nobody can reach the port without going through the proxy. |

Everything else is in Settings.

## Limits

- The store does not say how many pieces are left: "available" does not promise the quantity.
- A return shorter than the time between two checks can be missed. The time is 15 minutes, and 5 at least.
- The app reads the pages of the store, which are not an official API and can change without notice. When a page cannot be read, the app says so and never takes its items for sold out. An alert for a store that stays unreadable for hours can be turned on in Settings.
- The link to the cart uses an internal API of the store and can stop working. The message is then sent without it, and the shared page says so.
- Buying stays manual.
- Alerts on the iPhone need iOS 16.4 and the app on the Home screen.

## Documentation

| File | Topic |
|---|---|
| [docs/architecture.md](docs/architecture.md) | The parts of the app and how they work together. |
| [docs/MEMORY.md](docs/MEMORY.md) | Decisions and pitfalls of the project. |
| [docs/api.md](docs/api.md) | Status API and Homepage widget. |
| [docs/operations.md](docs/operations.md) | Deploy, HTTPS, shared pages, updates, backup, release and smoke test. |
| [docs/security-design.md](docs/security-design.md) | What to expect in terms of security, threats and protections. |
| [docs/roadmap.md](docs/roadmap.md) | What the project intends to do, and not to do. |
| [docs/UI-COPY.md](docs/UI-COPY.md) | Rules for the visible texts. |
| [CHANGELOG.md](CHANGELOG.md) | Notes of each version. |
| [SECURITY.md](SECURITY.md) | How to report a vulnerability. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to report a problem and propose a change. |
| [GOVERNANCE.md](GOVERNANCE.md) | Who decides, and how. |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | How to behave here, and how to report who does not. |

## Contributing

Bugs and proposals are opened as issues; vulnerabilities are reported in private as [SECURITY.md](SECURITY.md) explains. How to prepare a pull request is in [CONTRIBUTING.md](CONTRIBUTING.md).

## License and credits

MIT license, see [LICENSE](LICENSE); the notes on third-party parts are in [NOTICE](NOTICE). Author: Filippo Scatigna (PilaScat).

- [Apprise](https://github.com/caronc/apprise) (BSD 2-Clause): it sends the alerts.
- IBM Plex fonts (OFL).
- Lucide icons (ISC).

Ubiquiti and UniFi are trademarks of Ubiquiti Inc., named here only to say which store the app reads.
