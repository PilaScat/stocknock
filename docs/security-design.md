# Security design

What to expect from Stocknock in terms of security, which threats it considers, and why its protections hold. How to report a vulnerability is in [SECURITY.md](../SECURITY.md).

## What to expect

- Without signing in, an order can be read only with the link of its shared page, and the state of the orders only with the key of the status API.
- The password cannot be read from the database, and neither can the token of a session.
- The addresses of the destinations are never shown again after they are saved, and do not appear in the log or in the export of the orders.
- The app contacts only the store, the push services of the browsers, GitHub and the destinations that were added.
- It never buys or reserves anything.
- A published image can be [traced back](../SECURITY.md#verifying-an-image) to the commit and the workflow that made it.

## What not to expect

- **The three limits in [SECURITY.md](../SECURITY.md#what-is-in-scope)**: the first visitor creates the password, whoever has signed in can make the container call any host, and the link of a shared page is enough to read it.
- **HTTPS from the app itself.** It answers in HTTP, and HTTPS comes from the [reverse proxy](operations.md#https-and-reverse-proxy). Without one, password and session travel in clear text on the network.
- **Encrypted data.** Addresses of the destinations, signing key of the push messages and key of the status API are in clear text in the database, next to the orders. Whoever reads the data folder or a backup has them.
- **Several users.** Whoever signs in can do everything.

## Threat model

What is worth protecting: the credentials inside the addresses of the destinations, the access to the app, the content of the orders, and the good standing of the address with the store.

| Who | What they could try | What stops them |
|---|---|---|
| Someone who reaches the port | Guess the password, get in without a session, read the status API | scrypt, lock of the address for 15 minutes after five wrong passwords, one check of the session before every page that is not public, a random key for the API |
| A site open in the same browser | Send a form in the name of who has signed in, frame the app | Origin check, `SameSite` cookies, `frame-ancestors 'none'` |
| Someone with the link of a shared page | Read other orders, change something, insist with the store | Random codes of 192 bits, no form in the page, one cart an hour and a failure kept for five minutes |
| The store, or who answers in its place | Send pages in an unexpected format, huge ones, addresses elsewhere, or code in a name | HTTPS, closed list of hosts, redirects followed only to the page of the same product, limit of 12 MB, schemas, escaped output |
| A file to import | Write what a form would refuse | The same schemas as the forms, limit of 4 MB, one transaction |
| A package or an Action that turns hostile | Get into the image or the release | Four npm packages and Apprise at run time, versions and hashes locked, Actions pinned to a commit, seven days of wait before an update, npm audit and Trivy before a release |

Out of the model: whoever controls the machine, Docker or the data folder.

## Trust boundaries

| Boundary | What crosses it | Check |
|---|---|---|
| Browser → app | Forms, JSON, files, cookies | Session, origin, size, schemas (`src/web/app.ts`, `src/orders/model.ts`, `src/settings.ts`) |
| Reverse proxy → app | Address of the visitor | Believed only with `TRUST_PROXY=1` (`src/web/http.tsx`) |
| Store → app | Pages, prices, id of the cart | Hosts, size, schemas (`src/store/client.ts`, `src/store/pages.ts`) |
| App → push services | Address that comes from the page | Only the hosts of the known browsers, in HTTPS and on the usual port (`src/notify/web-push.ts`) |
| App → Apprise | Address and message | Separate process, without a shell, input through a pipe, one minute at most (`src/notify/apprise.ts`) |
| App → log | Errors and data | Addresses, key of the status API and codes of the shared pages are removed (`src/log.ts`) |
| Container → host | Data folder | User 99:100, no capability, works with a read-only file system (`docker-entrypoint.sh`) |

## Design principles

The ones of Saltzer and Schroeder.

| Principle | How it is applied |
|---|---|
| Economy of mechanism | One process, one database, four npm packages and Apprise at run time |
| Fail-safe defaults | The policy of the pages starts from `default-src 'none'`; an unknown host, status or format is refused; a new route is behind the sign-in unless it is put before the check |
| Complete mediation | One check of the session for all the pages, one client for all the requests to the store |
| Open design | Public code and documents; the secrets are only the keys |
| Separation of privilege | A passkey asks for the device and for its unlock |
| Least privilege | App without root and without capabilities; every job of the workflows has only the permissions it needs |
| Least common mechanism | Apprise, which speaks with many services, runs in its own process and only for the time of a message |
| Psychological acceptability | Passkeys in place of the password; an error says what to do |

## Common weaknesses

| Weakness | How it is countered |
|---|---|
| Injection in SQL (CWE-89) | Values are always bound parameters. The two queries put together from parts use only fixed text |
| Cross-site scripting (CWE-79) | The JSX of Hono escapes the output; the policy allows only the scripts of the app, without `unsafe-inline` |
| Cross-site request forgery (CWE-352) | Origin check on the forms, `SameSite` cookies |
| Command injection (CWE-78) | One command, fixed, started without a shell |
| Path traversal (CWE-22) | The assets are a list read at start; no path is made from a request |
| Server-side request forgery (CWE-918) | Closed lists of hosts for the store and the push services. For the other destinations it is a [known limit](../SECURITY.md#what-is-in-scope) |
| Broken authentication (CWE-287, CWE-307) | scrypt with a salt, comparison in constant time, lock, passkeys checked by SimpleWebAuthn with challenges that are valid once and for five minutes |
| Weak session handling (CWE-384, CWE-613) | A new random token at each sign-in, only its hash in the database, 30 days at most, all closed when the password changes; cookies `HttpOnly`, and `Secure` behind HTTPS |
| Secrets in the log (CWE-532) | Removed before a line is written |
| Exhaustion of resources (CWE-400) | Limits on size, time and number of items; one round at a time per store |
| Vulnerable components (CWE-1395) | Dependabot every week, npm audit on every pull request, Trivy on the image before a release |

## How it is verified

On every pull request: about 280 tests with at least 90% coverage, 21 tests in a real browser, a test of the running container, types in strict mode, ESLint, CodeQL with the `security-extended` queries, and zizmor on the workflows. Among them, `tests/access.test.ts`, `tests/shared-pages.test.ts`, `tests/web-push.test.ts` and `tests/client.test.ts` cover the boundaries above. There was no external review.
