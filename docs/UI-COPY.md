# How to write in the app and in the messages

Rules for the visible texts. They live in `src/i18n/`: `en.ts` and `ui-en.ts` are the source and define the `Copy` type, `it.ts` and `ui-it.ts` must satisfy it, so a text missing in Italian does not compile. The guards are `tests/copy-style.test.ts` and `tests/i18n.test.ts`.

## Languages

- One setting, in Settings, decides the language of the pages and of the alerts. It starts on Automatic: each browser gets its own language. Alerts have no browser, so they take the one of the browser that created the password or last saved the settings. The message to share has its own choice. A shared page ignores the setting: it follows the browser of who opens it.
- The browser writes some texts by itself, in its own language. Those of a file field and of a field that is empty or out of range are replaced by ours, in `form` and `field`: a new kind of constraint needs its own text in `fieldProblem` of `app.js`.
- A new text is written first in English, then in Italian. A text that is the same in both goes in the `SHARED` list of `tests/copy-style.test.ts`.
- Money, dates and times come only from the functions in `src/i18n/index.ts`.

## Register and form

- **Impersonal**: never "you", "we" or "I".
- **No exclamation marks, emoji or ellipses.**
- **Sentence case** everywhere, also for buttons and titles.
- **No full stop** at the end of a label, a hint or a notice. A text of two sentences keeps both.
- **Say what happened, then the remedy** if there is one: `No destinations. They are added in Settings`.
- **States are written with a comma**, not with dots or bars: `Sold out, expected back on 31 Dec 2026, optional`.

## Lengths

| Where | Maximum |
|---|---|
| button | 3 words |
| label | 6 words |
| hint of a field | 12 words |
| notice | 12 words, plus the reason if there is one |

`tests/copy-style.test.ts` measures buttons, labels and hints. The words of Apprise are shown as they are, in English.

## Vocabulary

| Concept | English | Italiano | Not |
|---|---|---|---|
| things to buy together | **order** | **ordine** | list, project, lista |
| a line of the order | **item** | **articolo** | product, prodotto |
| a SKU that is fine for an item | **accepted variant** | **variante accettata** | alternative, alternativa |
| can be bought now | **available** | **disponibile** | in stock, in magazzino |
| the day it comes back | **return** | **rientro** | restock, riassortimento |
| reading the store | **check** | **controllo** | scan, round, scansione |
| a store whose checks keep failing | **unreadable**, **not readable** | **illeggibile**, **non si legge** | down, offline |
| an order closed after buying | **bought** | **acquistato** | done, purchased, comprato |
| an order with what was bought of it before | **whole order** | **ordine intero** | parent, main order, ordine padre |
| a message about a change | **alert** | **avviso** | notification, notifica |
| hours without alerts | **quiet hours** | **ore silenziose** | do not disturb, night mode |
| the state of an order at a set time | **summary** | **riepilogo** | digest, report, resoconto |
| the read-only page of an order | **shared page** | **pagina condivisa** | public page, client page, pagina pubblica |
| where alerts go | **destination** | **destinazione** | channel, canale |
| the memory extra on the price | **memory surcharge** | **sovrapprezzo memoria** | fee, supplemento |
| removing for good | **Delete** | **Elimina** | Remove, Cancella |
| taking a variant out of an item | **Remove** | **Togli** | Delete, Elimina |
| keeping the changes | **Save** | **Salva** | Apply, Conferma |

In English, write British English (`catalogue`), like the dates.
