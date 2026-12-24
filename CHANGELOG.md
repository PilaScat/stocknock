# Changelog

Versions follow the `vYYYY.MM.N` format. Each section is written before its tag.

## v2026.12.8

- **An alert on a device shows one icon.** Android already puts the icon of Stocknock, or of the browser, next to the text: the second one, on the right, is gone. To get the change, open Stocknock once on each device that receives alerts.

## v2026.12.7

- **Alerts on a device no longer wait for the connection to Stocknock.** The browser loaded the icon from the app before showing an alert, so a phone that was asleep and reached Stocknock through a VPN could show it late. The icon is now kept on the device. To get the change, open Stocknock once on each device that receives alerts.

## v2026.12.6

- **Archiving an order deletes its shared page.** Reopening the order does not bring the link back.
- **The items of a new order are checked at once.** An order still empty could use up the check, and its first items kept old data for up to a whole interval.
- **Import and export are on one line** in Settings, and the import of "New order" has the same layout.

## v2026.12.5

This version changes the database: going back to v2026.12.4 needs a copy of the data folder made before the update.

- **The shared page has a new layout**: state and totals first, then the items under their state, with what is missing on top. What was already bought is listed item by item, without the availability of today.
- **The shared page updates by itself** while it is open.
- **The shared page opens the cart**, while the order is open and something is available.
- **Prices with and without VAT together**, on the shared page and in the message. It is the first choice for an order with VAT; existing links keep theirs.
- **Share has one choice of prices**, for the shared page and for the message, then the link and the text to copy. A new choice applies at once to a link already sent.

## v2026.12.4

This version changes the database: going back to v2026.12.3 needs a copy of the data folder made before the update.

- **Price changes** of each item, under the availability of the last 30 days: a line, the lowest, the highest and today's price. They are recorded from this update on.
- **Shared page**, off until its link is created in Share: a read-only page of the order, for whoever has the link, with or without prices. Settings has an optional public address for the links.
- **Alert options** in Settings, all off:
  - an alert when a store stays unreadable for the hours chosen, and another when it can be read again;
  - quiet hours, in which alerts wait and then leave in order;
  - a summary of each open order, at one or two set times.
- **Messages waiting** in Settings are red only after a failed attempt.

## v2026.12.3

- **Alerts that do not arrive are shown on every page**, with the name of the destination, no longer in Settings only.
- **A device keeps its alerts**: when the browser or its push service drops the subscription, the next page opened on that device makes a new one, and the alerts that were waiting arrive. If the browser no longer allows alerts, the page says so.
- **A device that lost its alerts can be added again with the same name** at once, before one fails to arrive.

## v2026.12.2

This version changes the database: going back to v2026.12.1 needs a backup made before the update.

- **Orders bought in several goes**: "Mark as bought" asks how many pieces were bought. The rest stays open, with its alerts and its cart link, and the page shows what was already bought and the total of the whole order.
- **Language from the browser**: Settings has an Automatic choice, the one of new installations. An existing one keeps its language until it is changed.
- **Pages stay in place** on computers when the scroll bar appears or goes away.
- **The file field of the import and the messages about a field** left empty or out of range are in the language of the app, no longer in the one of the browser.

## v2026.12.1

The first release.

- **Several orders at once** for the UniFi stores of Europe, United States, United Kingdom and Canada, with quantities, optional items and accepted variants, a pack included.
- **Alerts** for an order that is ready, or no longer is, for single items, return dates and prices, chosen order by order. They go to the services of [Apprise](https://github.com/caronc/apprise) and to phones and computers through their browser.
- **Totals** with the memory surcharge and with or without VAT, at the rate of the country chosen.
- **Message for the client** with items, links, total and a link to the cart already filled.
- **Availability of the last 30 days** for each item.
- **Items** from a search in the catalogue, from pasted links and SKUs, or from a file; orders can be exported and imported.
- **Checks every 15 minutes**, 5 at least, with longer waits when the store refuses.
- **Password and passkeys**, light and dark theme, English and Italian, status API, app that installs from the browser.
- **Image** for amd64 and arm64, with a provenance attestation.
