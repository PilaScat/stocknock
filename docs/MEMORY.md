# Project memory: decisions and gotchas

What you cannot tell from reading the code.

## The store

Measured on 22/12/2026. None of this is an official API.

- **Seven category pages hold the whole catalogue** (EU 948 SKUs, UK 917, US and CA 905), so a round reads the few categories of the tracked items instead of one page per item. The address is `/_next/data/<buildId>/<store>/en/category/<category>.json`.
- **A 304 needs `cache-control: max-age=0`.** Node's `fetch` adds `cache-control: no-cache` by itself when it sees `if-none-match`, and the store then sends the full page. A test against a real HTTP server defends this header.
- **There are two kinds of 404.** `{}` means that the build id is old: it is read again from the home page. `{"notFound":true}` means that the page does not exist.
- **Prices** are in cents, without VAT. `displayPriceWithSurcharges` includes the memory surcharge: the difference from `displayPrice` is the surcharge.
- **Tax rate**: `countryTaxRate` depends on the cookie `<store>_pref_country`. For a country it does not know, the store silently answers with Austria, so the country in the answer is compared with the one asked for. US and CA give no rate.
- **Restock date**: `restockEtaAt` is a day without a time. `soldOutAt` says since when an item is sold out, so the history of an item does not start from zero.
- **Rate limits**: none is documented and none was met. The threshold was not searched for on purpose.
- **Not covered**: the store does not say how many pieces are left, and a restock shorter than the interval can be missed.

## Reading without disturbing the store

- **The five minutes hold everywhere.** The time of the next round is in the database and is claimed before the first request, so a restart, a crash halfway or "Check now" cannot start two rounds within five minutes. A clock that jumps back does not block the rounds.
- **One request at a time per store**, two to four seconds apart. This is why a full catalogue read takes about twenty seconds.
- **A refusal stops the round at once**: 401, 403, 429, any 5xx, a redirect, or HTML in place of JSON. The wait doubles from the interval up to six hours; a longer `Retry-After` wins, up to a day. A network failure is not a refusal and keeps the normal pace.
- **What cannot be read is never "sold out".** One variant in an unexpected format rejects its whole page, and an empty category counts as unread: otherwise a change of format would look like products that disappeared.
- **An item that leaves its category** is looked for on its product page. It becomes `Unlisted` only when that page does not have it either. An `Unlisted` item is looked for again once a day.
- **`PARSER_VERSION`** goes up when the parser reads something new: without it, a 304 would keep the old rows forever.

## Choices

- `Backorder` counts as available, a preorder does not.
- The history keeps the changes of availability of every SKU that is read, not the prices, and never expires.
- **TypeScript stays on 6.0**: `typescript-eslint` 8 does not accept 6.1, and `tests/guards.test.ts` uses the compiler API.
