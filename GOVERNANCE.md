# Governance

How decisions are made in Stocknock, and who does what.

## Decisions

Anyone can propose a change, in an [issue](https://github.com/PilaScat/stocknock/issues) or in a pull request. The maintainer decides, and answers there with the reason. Three things weigh most:

- the [roadmap](docs/roadmap.md), which says what is in scope and what is not;
- the load on the store: a change must not make the app ask it for more;
- the time that one person has to look after it later.

A decision that cannot be understood from the code is written in [docs/MEMORY.md](docs/MEMORY.md).

## Roles

| Role | Who | Tasks |
|---|---|---|
| Maintainer | Filippo Scatigna ([PilaScat](https://github.com/PilaScat)) | Answers issues, reviews and merges pull requests, publishes the releases, updates the dependencies, handles the [vulnerability reports](SECURITY.md) and the [code of conduct](CODE_OF_CONDUCT.md) |
| Contributor | Whoever opens an issue or a pull request | Follows [CONTRIBUTING.md](CONTRIBUTING.md) and the code of conduct |

Only the maintainer can write to the repository, publish images and change the Unraid template.

## If the maintainer stops

Nobody else has access today, so nobody could publish a release in their place.

- **What is installed keeps working**: the app needs no service of the project. It would stop reading the store only when the store changes its format.
- **Anyone can go on in a fork**: the license is MIT, and code, tests, documents and the workflows that build the images are all in this repository.
