# Operations: deploy, HTTPS, updates, backup, release and smoke test

This document collects the operations for running Stocknock and releasing its versions. For the basic start and the environment variables see the [README](../README.md).

## Deploy with Docker

The commands are in the [README](../README.md#quick-start). These points apply to a stable installation:

- the data folder is the only state to keep. At start the container, which starts as root, gives it to `PUID:PGID` (default 99:100) if it has another owner, and then runs the app as that user, with no capability. If the `chown` fails, for example on NFS, it writes this in the log and goes on;
- the image works with `--read-only`: it writes only to `/data` and to `/tmp` (tmpfs);
- to stay on a version, the tag of a Release takes the place of `latest`;
- the first visitor creates the password: open the page before the port can be reached from outside.

To take the privileges of the start away from the container too, start it with the right user: `--user 99:100 --cap-drop=ALL`. The data folder must already belong to that user. With `--cap-drop=ALL` and no `--user` the container stops at once and writes the two possible fixes in the log.

## Deploy on Unraid

The template [stocknock.xml](https://github.com/PilaScat/unraid-templates/blob/main/stocknock/stocknock.xml) is in the [unraid-templates](https://github.com/PilaScat/unraid-templates) repo. Without Community Applications, copy it to `/boot/config/plugins/dockerMan/templates-user/my-stocknock.xml` and add the container from the Docker tab by choosing the template.

- **Data path**: `/mnt/user/appdata/stocknock`. The direct path of the pool is fine too, for example `/mnt/cache/appdata/stocknock`. A folder under `/mnt` without a pool ends up in RAM and is lost at reboot.
- **Owner**: `PUID` 99 and `PGID` 100 (nobody:users). Docker creates a missing folder as root, and the container gives it to them at start.
- **Time zone**: Unraid passes its own.
- **Template**: Unraid saves the values entered in `my-stocknock.xml`; copying the template of the repo over that file erases them. A new variable is added to the template in unraid-templates in the same round as the release that introduces it.

[deploy/deploy.sh](../deploy/deploy.sh) downloads the template, if it is missing on the server, and publishes the app as the Tailscale service `svc:stocknock`: `UNRAID_HOST=root@tower sh deploy/deploy.sh`.

## HTTPS and reverse proxy

Browsers allow passkeys, alerts on the device and installation as an app only over HTTPS, or on `localhost`. Any reverse proxy with a certificate is fine; Tailscale Serve is enough inside a tailnet:

```sh
tailscale serve --bg 8791
```

- **`TRUST_PROXY=1`** makes the lock after five wrong passwords count the address of the visitor in place of the one of the proxy. Set it only when nobody can reach the port without going through the proxy: otherwise anyone can write a false address.
- The proxy must send `X-Forwarded-Proto: https`, as nearly every one does by itself.
- **A passkey and a device belong to the address they were added from.** After a change of address they are added again. The password always works.

## Shared pages

Share, in an order, creates the link of a read-only page. It works for whoever can reach the app, until it is deleted there, or the order is archived or deleted. There are three ways to use it:

| Who opens the links | What is needed |
|---|---|
| Whoever reaches the app already, at home or through a VPN | Nothing |
| Anyone, with only the shared pages public | A reverse proxy that lets through only the paths starting with `/shared/` and `/assets/`, and its address in Settings → Shared pages → Public address, so the links are written with it |
| Anyone, with the whole app public | A reverse proxy with HTTPS. The password is created first, because the first visitor creates it |

- Every other address under `/shared` answers with the same 404, also to who is signed in. The pages are not indexed and not kept in a cache.
- While it is on screen, the page asks the app for its state every thirty seconds; without JavaScript it reloads every minute. This makes no request to the store.
- While the order is open and something is available, the page has a link to the cart, `/shared/<code>/cart`. The cart is created on the store when the link is opened, and used again for an hour, so many visits do not make many requests.
- The page has no link to the app and no form. It shows the name of the order, so the name is chosen with that in mind.
- The code of a page is in its address, so the access log of the proxy has it too.
- `TRUST_PROXY=1` is for the lock after five wrong passwords, as above: the shared pages do not need it.

## Updating the image

The bottom of every page says when there is a newer Release on GitHub; the app asks once a day.

```sh
docker compose pull && docker compose up -d
```

The database moves to the new version by itself at start. The opposite does not work: an older image refuses a newer database and says so in the log, so going back needs the copy of the data folder made before the update.

## Backup

The backup is a copy of the data folder with the container stopped. A snapshot of the file system is fine with the container running too; a plain copy is not, because the last changes can be in `stocknock.db-wal`.

| File | Content |
|---|---|
| `stocknock.db` | Everything: orders, catalogue, history, settings, password hash, passkeys, addresses of the destinations and devices |
| `stocknock.db-wal`, `stocknock.db-shm` | The last changes, only while the app runs. They go together with the database |

The addresses of the destinations are in clear text in the database, so the copy must be kept like a password. Orders can also be exported from Settings, without any address.

## Lost password

```sh
docker exec stocknock node dist/reset-password.js
```

It prints a new password and closes every session. It can then be changed in Settings. Passkeys stay.

## Release

A release is an annotated tag plus a Release on GitHub: a tag without a Release is not a release.

1. Write in `CHANGELOG.md` a section `## vYYYY.MM.N` with the notes, before the tag: the workflow stops if it does not find it.
2. Create the annotated tag on the updated `main` and publish it: `git tag -a vYYYY.MM.N -m "vYYYY.MM.N"` and `git push origin vYYYY.MM.N`.
3. `release.yml` starts from the tag. It can also be launched by hand with the `tag` input, for a tag already published.

The workflow runs in order:

1. **Check** of the code at the tag: tests, types, lint, build, `npm audit`, package signatures, licences and the section in the CHANGELOG.
2. **Trivy** on the amd64 image: it stops on CRITICAL or HIGH vulnerabilities that have a fix.
3. **Images** amd64 and arm64, each on a native runner, with SBOM and provenance.
4. **Manifest** joining the two images under `:vYYYY.MM.N` and `:latest`, and provenance **attestation**.
5. **Release** on GitHub with the section of the CHANGELOG, the commits since the previous tag and the signed provenance `stocknock-<tag>.intoto.jsonl`.

If only the last job fails, images and attestation are already published. The tag is not moved and the workflow is not run again, because it would build images with new digests: the Release is completed by hand with the steps of that job.

## Automatic workflows

All of them can also be launched by hand.

| Workflow | When it starts |
|---|---|
| `ci.yml` | On every pull request. Its job "Test, types, lint, build and security" is required to get into `main`; the job "Container smoke test" is not |
| `codeql.yml` | Push to `main`, pull requests and every week |
| `scorecard.yml` | Every week |
| `store-check.yml` | Every week. It reads the four real stores and opens an issue when their format has changed |
| Dependabot | Every week, for npm and Python packages, GitHub Actions and the base images |
| `release.yml` | Only from a `v*` tag or by hand |

`store-check.yml` fails without opening an issue when the store refuses or does not answer: that says nothing about the format. If an issue is already open, it adds a comment. GitHub stops the scheduled workflows of a repository without activity for 60 days.

`main` is entered only with a pull request, merged with a rebase, so the commits stay split by feature. No approval is needed, because there is one maintainer.

A branch must contain the latest `main`. When another pull request is merged first, `gh pr update-branch <number> --rebase` updates it, and CI runs again.

## Smoke test

`sh scripts/smoke.sh` builds the image and tries it as in production. It needs Docker and `curl`. It checks:

- size under 230 MB and RAM at rest under 100 MiB;
- start with a read-only file system, from a data folder owned by root, which becomes 99:100;
- process as 99:100, with no capability;
- password, home, assets, nothing visible without signing in;
- a message sent through Apprise to a receiver inside the container;
- database at `600`, and no file of root left after a lost password is replaced;
- clean stop and no error in the log;
- restart with `--user 99:100 --cap-drop=ALL`;
- `PUID` and `PGID` at 1000, not a number, and 0.

`PLATFORM` (default `linux/amd64`), `IMAGE`, `SMOKE_PORT` and `SKIP_BUILD=1`, for an image already built, change how it runs. With `PLATFORM=linux/arm64` on an amd64 machine the image is emulated and the RAM is not measured.

## Images of the repository

`npm run images` makes them again in `docs/img/`, with Edge or Chrome: `orders.png`, `order.png`, `history.png` and `share.png` at 1280×800, and `social-preview.png` at 1280×640, whose source is `social-preview.html`. Orders and products are the invented ones of `tests/images/invented-store.ts`, drawn with Lucide: never a real order, never the pictures of Ubiquiti.

The social preview is uploaded by hand from Settings → General → Social preview, because GitHub has no API for it. Its content stays 40 px from the edges: `social-preview.html#check` shows the border.
