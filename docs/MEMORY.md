# Project memory: decisions and gotchas

What you cannot tell from reading the code.

## The store

Measured on 22/12/2026. None of this is an official API.

- **Seven category pages hold the whole catalogue** (EU 948 SKUs, UK 917, US and CA 905), so a round reads the few categories of the tracked items instead of one page per item. The address is `/_next/data/<buildId>/<store>/en/category/<category>.json`.
- **A 304 needs `cache-control: max-age=0`.** Node's `fetch` adds `cache-control: no-cache` by itself when it sees `if-none-match`, and the store then sends the full page. A test against a real HTTP server defends this header.
- **A page changes as soon as one of its products does**, so a 304 is not the rule: the first two rounds after the first full read, fifteen minutes apart, got none and then two out of three pages.
- **There are two kinds of 404.** `{}` means that the build id is old: it is read again from the home page. `{"notFound":true}` means that the page does not exist.
- **Prices** are in cents, without VAT. `displayPriceWithSurcharges` includes the memory surcharge: the difference from `displayPrice` is the surcharge.
- **Tax rate**: `countryTaxRate` depends on the cookie `<store>_pref_country`. For a country it does not know, the store silently answers with Austria, so the country in the answer is compared with the one asked for. US and CA give no rate.
- **Restock date**: `restockEtaAt` is a day without a time. `soldOutAt` says since when an item is sold out, so the history of an item does not start from zero.
- **Rate limits**: none is documented and none was met. The threshold was not searched for on purpose.
- **Not covered**: the store does not say how many pieces are left, and a restock shorter than the interval can be missed.

## Reading without disturbing the store

- **The five minutes hold everywhere.** The time of the next round is in the database and is claimed before the first request, so a restart, a crash halfway or "Check now" cannot start two rounds within five minutes. A clock that jumps back does not block the rounds. A round with nothing to read, the one of an order still without items, is not claimed: otherwise the first items added would wait for the next one. A catalogue missing or a day old is read all the same, because items are chosen from it.
- **One request at a time per store**, two to four seconds apart. This is why a full catalogue read takes about twenty seconds.
- **A refusal stops the round at once**: 401, 403, 429, any 5xx, a redirect, or HTML in place of JSON. The wait doubles from the interval up to six hours; a longer `Retry-After` wins, up to a day. A network failure is not a refusal and keeps the normal pace. The wait is never shorter than the interval. A home page without a build id is a challenge page, so it is a refusal too.
- **What cannot be read is never "sold out".** One variant in an unexpected format rejects its whole page, and an empty category counts as unread: otherwise a change of format would look like products that disappeared. A status that is not in `STORE_STATUSES` is an unexpected format as well.
- **A category that cannot be read is asked again by itself** at the next rounds, not with the whole catalogue: the daily read is dated from its start, and what was not read since then is still due.
- **An item that leaves its category** is looked for on its product page. It becomes `Unlisted` only when that page does not have it either. An `Unlisted` item is looked for again once a day.
- **Some product pages redirect to a longer address** (`category/…/collections/…/products/<slug>`), with status 200 and `__N_REDIRECT` in the body. The redirect is followed only to the page of the same product; any other one means that the product is gone.
- **`PARSER_VERSION`** goes up when the parser reads something new: without it, a 304 would keep the old rows forever.

## Cart link

Measured on 22/12/2026 on the four stores.

- **How it is made**: a POST to `https://ecomm.svc.ui.com/graphql` with the mutation `storefrontCreateCheckout` and the `id` of each variant, which is in the category pages. No login and no key. The answer has the id of the cart, and the link is `<store>/en/checkout/<id>`.
- **Whoever opens the link gets a copy of the cart**, under a new id, so nobody sees the email or the address typed by someone else.
- **The link opens the payment page**, and there the site itself holds the items for about seven minutes. The app never asks for that hold.
- **Only what is in stock goes in.** The message names what is left out, also when the store puts in fewer pieces than asked.
- **A cart is created when Share is opened or when the cart of a shared page is, never in a round.** It is used again for an hour if the contents are the same, by the message and by the page, so changing the prices in the preview does not create another one. A failure is kept for five minutes: whoever has the link of a page cannot make the app insist with the store. It was still good after eight hours; how long it lasts was not measured.
- **If the store refuses or changes this API**, the message goes without the link, and the rounds do not slow down for it.

## Orders and alerts

- **Ready** means that every item that is not optional has at least one accepted variant in stock. An order with only optional items, or none, is never ready.
- **The variant that counts** for the total is the first one in stock in order of preference, otherwise the first of the list. A variant can count for more pieces: three single sensors in place of a pack of three.
- **An alert compares two snapshots** of the order: the one saved after the last round and the one of now. The first snapshot of an item gives no alert, and is taken only from what the last round read: an order created or reopened on an old catalogue waits for the next round. A round that stops halfway is compared too, because the pages it read are good.
- **An edit compares first, then takes a new snapshot**: what the store changed before the edit is still told, what the edit itself changes is not.
- **A device is a destination like the others**, through the push service of its browser (RFC 8030, 8291 and 8292, with `node:crypto`). The `vapid://` of Apprise is not used: it keeps a message for a minute at most, so a sleeping phone loses it. Ours stays at the service for three days.
- **A push goes only to the hosts of the known browsers** (`pushServiceOf`): the address comes from the page, and anything else would let it reach the local network. Text and page to open are encrypted up to the device.
- **A device that is gone (404 or 410) keeps its alerts in the outbox.** Adding it again with the same name puts the new address in its place, so the orders still know it. Some services go on answering 201 for a while after the device has left.
- **A subscription can end without a sign**: on 23/12/2026 Google answered 410 less than a day after a test message had arrived. So each page opened on a device asks the app about its subscription (`keepDevice` in `app.js`) and makes a new one when the service or the browser dropped the old. The browser remembers the last address in `localStorage`, because after a loss it no longer has it. Without the permission it cannot, and the page says so.
- **The worker carries its own images** (`build-web.mjs` writes them in `sw.js` as `data:`). A browser shows an alert only after its icon has loaded or failed, and Chromium waits for it up to 90 seconds: a phone that is asleep, with the app behind a VPN, would show it late. The policy of `/sw.js` is its own, because the one of the pages stops `data:` images. A device takes a new worker when a page is opened on it.
- **The icon of an alert is blank on purpose** (`blank-192.png`). Android already puts on the left the icon of Stocknock when it is installed, or the one of the browser, and ours on the right was a second one. Without `icon`, Chromium draws a circle with the first letter of the address in its place. Tried on a Galaxy S25 Ultra on 24/12/2026.
- **Every page names the destinations with a failed message** (`unreached` in the view). A dead device with nothing to send does not show there: only its own browser can tell.
- **The total can move without any price changing**, when another accepted variant starts to count. It is a price alert, with the cost of the item before and after; a switch at the same cost says nothing.
- **A store that stays unreadable has its own alert**, off at the start (`store-silence.ts`). It needs the hours chosen and at least two failed rounds, so a long interval with one network error says nothing. Only a round decides that a store fails: a round fails when it stops, or when it misses a page of a followed item. The VAT page and a category without followed items do not count. The hours start again with the app, because nothing was tried while it was stopped.
- **The snapshot and the messages are saved in the same transaction**, so a restart neither loses nor repeats an alert. A message leaves the outbox only when Apprise or the push service says it went; until then it is tried again, at most every hour and never in the quiet hours, and the later ones for the same destination wait their turn.
- **In the quiet hours the outbox stops**, also halfway through its messages (`quiet.ts`). What waits leaves in order at the end, so it can tell of things that changed again meanwhile. The hours are local, from `TZ`. A test message does not go through the outbox, so it leaves at once.
- **The summary leaves when its time falls between two ticks** (`digest.ts`), compared as local date and time. The last tick is only in memory, so a restart right at that time skips it, and turning it on or moving its time sends nothing at once. A time between 02:00 and 03:00 comes twice in the night the clock goes back.
- **State and date belong to one variant.** The table and the message give those of the variant that counts; the headline and the alerts about a return give the first date among the accepted variants, with the name of the variant it belongs to.
- **A bought order has no cart link**: it would invite to buy it twice.
- **Buying in several goes splits the order.** What was bought becomes a bought order of its own, tied to the first one (`part_of`), with its frozen prices; the rest stays in the order that was already open. So ready, alerts and cart link only ever look at what is still to buy.
- **A part is never open.** Reopened while the whole order is open, its items go back there and the part disappears; otherwise it becomes an order like the others.
- **The pieces proposed are all those of the available items**, because the store does not say how many it has.
- **A deleted order is gone for good**, in any state. A message already in the outbox still goes, because the outbox does not know its order.
- **A test message skips the outbox**: whoever asks for it sees at once whether it went.
- **VAT** is worked out on the total of the order, so the sum of the lines with VAT can differ by a cent.
- **Apprise addresses hold tokens**: they reach Python through stdin, because the arguments of a process can be read by others. They are in clear text in the database, whose file only its owner can read, and they never appear in the log or in an export.
- **SKUs can contain spaces**, so a pasted line is first tried whole and only then as name and quantity. 41 short names of the EU store belong to two SKUs, one for each plug: there the app asks which one.

## Access

- **One administrator.** The first visitor creates the password, so the app must not be reachable from outside before that.
- **Passkeys need HTTPS or `localhost`**, a rule of the browsers. On `http://<address>:8791` the page says so and the password stays. A passkey is tied to the full address it was created on, port included: the browser alone would accept it from any other port of the same host.
- **Five wrong passwords lock the address for fifteen minutes**, also for the right one. The attempt is counted before the password is verified, so parallel requests do not get more. Passkeys are not locked, because they cannot be guessed.
- **Behind a proxy every visitor has the same address**, so one can lock the others. `TRUST_PROXY=1` takes the last address of `X-Forwarded-For`: only when nobody can reach the port without going through the proxy.
- **A lost password** is replaced with `docker exec stocknock node dist/reset-password.js`, which prints a new one and closes every session. Changing it from Settings closes the other sessions too.
- **A shared page never sees the session** (`routes/shared.tsx`): its routes come before the view and the sign-in, and it has its own render, also for its 404 and its failures. So it is the same page for everyone. Its code is 24 random bytes, in clear text in the database because Share shows it again, masked in the log and left out of the export.
- **A shared page is written for who receives it** (`parts/shared-sheet.tsx`), so it does not reuse the parts of the order page: totals come first, items are under their state with what is missing on top, and what was bought shows no availability, because the store of today says nothing about it. Accepted variants and quantity discounts stay in the app.
- **The cart of a shared page is a link, not a form**: `form-action 'self'` stops a form that is redirected to the store.
- **Share has one choice of prices**, for the message and for the shared page. With a link already made, a new choice is saved at once, together with the message it prepares. When the rate is not known the page falls back to prices without VAT, but the choice saved stays.
- **A shared page refreshes by asking for itself again** (`shared.js`) and compares the answer with the last one received, not with the screen, which a browser extension may have changed. An answer without `data-live`, like a failure or the challenge page of a proxy, leaves the last good state on screen. A 404 ends it.
- **Archiving an order deletes its shared page**, and reopening it does not bring the link back: a new one has another code. For a bought order the link stays, so the client still sees what was bought.
- **A shared order left without items keeps its Share button**: otherwise its link could not be deleted.
- **Session and challenge cookies** are `Secure` when the page was opened over HTTPS, seen from `Origin` or `X-Forwarded-Proto`. A form from another site is refused by `hono/csrf`; behind an HTTPS proxy it passes thanks to `Sec-Fetch-Site`.

## Interface

- **The pages work without JavaScript**, passkeys aside. `src/web/public/app.js` adds the search while typing, the message that arrives by itself, copy, theme, tooltips and the messages of the fields in the language of the app, and takes the new parts from the same pages.
- **The policy forbids inline styles**, so no `style` attribute: positions in the charts are SVG attributes.
- **The place of the scroll bar is always kept** (`scrollbar-gutter: stable`). Without it, on computers the centred column moved by half a scroll bar between a short page and a long one.
- **The base rules of `styles.css` are in `@layer base`.** Outside a layer they win over every Tailwind class: a global `border-color` made all the coloured borders grey.
- **`Enter` in the item form** presses the first submit button of the page, which would be "Move up": a hidden Save comes first.
- **The port is the sign of the app**: lit, dashed, empty or crossed out, so the state reads without colour. Blue is only for what is available, for what is selected, for links and for the main button.
- **Thumbnails** come from the image service of the store, loaded by the browser. They are never copied here. They are white or black products on transparent, so the tile behind them is grey in both themes.
- **The open pages reload by themselves** 45 seconds after the next check, or every 4 seconds while the store is being read, unless something is open or the tab is hidden.
- **The new version line** asks GitHub once a day, only in a released build.
- **After an icon change** run `node scripts/sync-icons.mjs` (lucide) or `node scripts/build-icons.mjs` (logo): the results are in git.

## Container

- **Apprise comes from pip, not from Alpine**, whose package is older (2.2.0 against 2.4.0). `requirements.txt` pins every package with its hashes, so Dependabot can raise it and the build refuses anything else.
- **The final image is plain Alpine with the `node` binary copied in**: npm and the build tools stay out.
- **Python writes no bytecode** (`PYTHONDONTWRITEBYTECODE`), because the file system is read-only.
- **The container starts as root only to give the data folder to `PUID:PGID`**, then `su-exec` runs the app without capabilities. `docker exec` enters as root: what `reset-password.js` writes goes in files that already exist, so their owner does not change.

## Choices

- `Backorder` counts as available, a preorder does not.
- A new order starts from the last country chosen in Europe, in a new order or in an edit. An import does not change it.
- The page tells the kind of problem a store has, in the language of the app; the exact reason, in English, is in the log and in the status API.
- Optional items are in the total, and the message for the client says so.
- Discounts for quantity are not worked out.
- The history keeps the changes of availability and of price of every SKU that is read, and never expires. The store does not tell old prices, so theirs starts with the update to this version. They are unit prices without VAT, with the memory surcharge; a page without a price adds nothing.
- **`.bestpractices.json`** holds the answers for the OpenSSF Best Practices badge: [project 18688 on bestpractices.dev](https://www.bestpractices.dev/projects/18688) reads it from `main` and proposes them in its form, where they are checked and saved. When one stops being true, it changes here first, then there with "Save (and continue)".
- **The silver level stays incomplete by choice**, for two mandatory requirements. `access_continuity` asks for someone who can go on within a week if the maintainer stops, and there is one maintainer. `crypto_credential_agility` asks for the credentials in files apart from the database: today they are together, so that a backup is one folder. They are answered "Unmet", with the reason.
- **TypeScript stays on 6.0**: `typescript-eslint` 8 does not accept 6.1, and `tests/guards.test.ts` uses the compiler API.
