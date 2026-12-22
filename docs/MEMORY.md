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
- **Some product pages redirect to a longer address** (`category/…/collections/…/products/<slug>`), with status 200 and `__N_REDIRECT` in the body. The redirect is followed only to the page of the same product; any other one means that the product is gone.
- **`PARSER_VERSION`** goes up when the parser reads something new: without it, a 304 would keep the old rows forever.

## Cart link

Measured on 22/12/2026 on the four stores.

- **How it is made**: a POST to `https://ecomm.svc.ui.com/graphql` with the mutation `storefrontCreateCheckout` and the `id` of each variant, which is in the category pages. No login and no key. The answer has the id of the cart, and the link is `<store>/en/checkout/<id>`.
- **Whoever opens the link gets a copy of the cart**, under a new id, so nobody sees the email or the address typed by someone else.
- **The link opens the payment page**, and there the site itself holds the items for about seven minutes. The app never asks for that hold.
- **Only what is in stock goes in.** The message names what is left out, also when the store puts in fewer pieces than asked.
- **A cart is created when the order is shared, never in a round.** It is used again for an hour if the contents are the same, so changing the prices in the preview does not create another one. It was still good after eight hours; how long it lasts was not measured.
- **If the store refuses or changes this API**, the message goes without the link, and the rounds do not slow down for it.

## Orders and alerts

- **Ready** means that every item that is not optional has at least one accepted variant in stock. An order with only optional items, or none, is never ready.
- **The variant that counts** for the total is the first one in stock in order of preference, otherwise the first of the list. A variant can count for more pieces: three single sensors in place of a pack of three.
- **An alert compares two snapshots** of the order: the one saved after the last round and the one of now. The first snapshot of an item gives no alert. A round that stops halfway is compared too, because the pages it read are good.
- **An edit compares first, then takes a new snapshot**: what the store changed before the edit is still told, what the edit itself changes is not.
- **The snapshot and the messages are saved in the same transaction**, so a restart neither loses nor repeats an alert. A message leaves the outbox only when Apprise says it went; until then it is tried again, at most every hour, and the later ones for the same destination wait their turn.
- **A deleted order is gone for good**, in any state. A message already in the outbox still goes, because the outbox does not know its order.
- **A test message skips the outbox**: whoever asks for it sees at once whether it went.
- **VAT** is worked out on the total of the order, so the sum of the lines with VAT can differ by a cent.
- **Apprise addresses hold tokens**: they reach Python through stdin, because the arguments of a process can be read by others. They are in clear text in the database, whose file only its owner can read, and they never appear in the log or in an export.
- **SKUs can contain spaces** (`UACC-G4 Doorbell Pro PoE-Gang Box`), so a pasted line is first tried whole and only then as name and quantity. 41 short names of the EU store belong to two SKUs, one for each plug: there the app asks which one.

## Choices

- `Backorder` counts as available, a preorder does not.
- Optional items are in the total, and the message for the client says so.
- Discounts for quantity are not worked out.
- The history keeps the changes of availability of every SKU that is read, not the prices, and never expires.
- **TypeScript stays on 6.0**: `typescript-eslint` 8 does not accept 6.1, and `tests/guards.test.ts` uses the compiler API.
