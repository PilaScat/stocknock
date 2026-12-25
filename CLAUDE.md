# Stocknock

Working rules of this repository: they win over the general ones. Decisions and gotchas are in [docs/MEMORY.md](docs/MEMORY.md).

## Texts and documents

The visible texts are in English (the source) and in Italian, following [docs/UI-COPY.md](docs/UI-COPY.md). The documents are in English, apart from `README.it.md`. `README.md` and `README.it.md` change together.

## Private data

Examples, tests, documents and screenshots use invented orders and products, never a real order.

## Store

- Requests to the store go only through `StoreClient`, which uses the `Pacer`: never a direct `fetch` elsewhere, never parallel requests to the same store.
- `npm test` does not reach the network. `npm run test:browser` tries the pages in Edge with a fake store: run it when `src/web/` changes. `npm run test:live` reads the four real stores: run it when `src/store/` changes, not at every edit.
- The request that reserves the goods is not used. A cart link is checked without a browser: the payment page reserves by itself.

## Before calling it done

`npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`.

## Pull requests, no push to main

The ruleset of GitHub refuses a push to `main`. Every change goes through a pull request:

1. a branch for each topic (`feat/…`, `fix/…`, `docs/…`), with the commits split by feature;
2. the four checks, locally;
3. push of the branch and `gh pr create`;
4. `gh pr checks --watch`: the job "Test, types, lint, build and security" must be green, on a branch that contains the latest `main` (`gh pr update-branch --rebase` updates it);
5. `gh pr merge --rebase --delete-branch`, then `git pull` on `main`.

A release tag is pushed only with the approval of the maintainer, from an up-to-date `main`.
