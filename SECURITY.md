# Security

## Supported versions

Only the latest published release receives fixes.

## How to report a vulnerability

Do not open a public issue. Use GitHub's private report:
**Security → Report a vulnerability** in this repository, or directly
<https://github.com/PilaScat/stocknock/security/advisories/new>.

The report needs the version, the steps to reproduce the problem and the impact. The
first answer arrives within 7 days.

## Coordinated disclosure

1. The report stays private until the fix is out.
2. The fix is released in a new release, with an entry in the [CHANGELOG](CHANGELOG.md).
3. Together with the release, a GitHub Security Advisory is published with the description of the
   vulnerability, the affected versions and the fixed one, and the name of the reporter, if they
   wish.

## What is in scope

- the app and the Docker image `ghcr.io/pilascat/stocknock`;
- password, passkeys, sessions and the key of the status API;
- the shared pages, and what they show beyond the order they belong to;
- the handling of the addresses of the alert destinations and of the devices;
- the calls to the store, to GitHub, to the push services of the browsers and, through Apprise, to the services of the destinations.

Three known limits, not vulnerabilities:

- until the password is created, whoever reaches the port can create it;
- whoever has signed in can add a destination and make the container call any host it sees, those of the local network included;
- whoever has the link of a shared page reads that order without signing in, until the page is deleted.

What to expect from the app, the threats considered and how they are countered are in [docs/security-design.md](docs/security-design.md).

Problems of Apprise go to [its project](https://github.com/caronc/apprise/security). The store does not belong to this project: its problems must be reported to Ubiquiti.

## Verifying an image

Every published image has a provenance attestation:

```sh
gh attestation verify oci://ghcr.io/pilascat/stocknock:<version> -R PilaScat/stocknock
```
