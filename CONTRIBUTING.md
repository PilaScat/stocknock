# Contributing

How to report a problem and propose a change to Stocknock.

## Reporting a problem

- **Bugs, ideas and questions**: an [issue](https://github.com/PilaScat/stocknock/issues) with the version (at the bottom of every page), what was done, what was expected and what happened. The addresses of the destinations must never be pasted: they are credentials.
- **Vulnerabilities**: never in a public issue. Use the private report described in [SECURITY.md](SECURITY.md).

## Proposing a change

1. A pull request to `main`, small and on a single topic. For a big change it is better to open an issue first.
2. The four checks in [Local development](README.md#local-development) must pass: test, types, lint and build. CI runs them again on the pull request, together with the tests in a browser, and the merge, with rebase, is done only when it is green.
3. A new feature or a fix comes with its tests (Vitest, in `tests/`). They never go to the network: `tests/support/fake-store.ts` is the store they read. The minimum coverage is 90%.
4. Choices that cannot be understood from the code go in [docs/MEMORY.md](docs/MEMORY.md); a visible change goes in the [CHANGELOG](CHANGELOG.md) under the next version.

## Code rules

- Code in English: identifiers, file names, routes and fields.
- Visible texts in English, the source, and in Italian, both in `src/i18n/`, following [docs/UI-COPY.md](docs/UI-COPY.md); `tests/copy-style.test.ts` and `tests/i18n.test.ts` check them.
- No comments in the code: it is explained with good names and small functions. Directives stay, such as `// eslint-disable-*` and `// @ts-expect-error`.
- LF line endings, as `.gitattributes` requires.
- Requests to the store go only through `StoreClient`, one at a time. A change must not add requests to a round, nor shorten the waits, without saying why.
- Examples, tests and images use invented orders and products.

Contributors agree that their code is distributed under the project's MIT license ([LICENSE](LICENSE)).
