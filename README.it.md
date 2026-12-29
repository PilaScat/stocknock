<p align="center"><img src="assets/logo.svg" alt="" width="96"></p>

<h1 align="center">Stocknock</h1>

<p align="center">Segue più ordini per lo store UniFi insieme e avvisa quando tutto quello che c'è in un ordine si può comprare in una volta.</p>

<p align="center"><a href="README.md">English</a></p>

<p align="center">
  <a href="https://github.com/PilaScat/stocknock/releases/latest"><img src="https://img.shields.io/github/v/release/PilaScat/stocknock" alt="Versione"></a>
  <a href="https://github.com/PilaScat/stocknock/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/PilaScat/stocknock/ci.yml" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/PilaScat/stocknock" alt="Licenza"></a>
  <a href="https://github.com/PilaScat/stocknock/commits/main"><img src="https://img.shields.io/github/last-commit/PilaScat/stocknock" alt="Ultimo commit"></a>
  <br>
  <a href="https://github.com/PilaScat/stocknock/pkgs/container/stocknock"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fipitio.github.io%2Fbackage%2FPilaScat%2Fstocknock%2Fstocknock.json&amp;query=%24.downloads&amp;label=ghcr%20pulls" alt="Download dell'immagine"></a>
  <a href="https://github.com/PilaScat/stocknock/pkgs/container/stocknock"><img src="https://ghcr-badge.egpl.dev/pilascat/stocknock/size" alt="Dimensione dell'immagine"></a>
  <a href="https://github.com/PilaScat/stocknock/pkgs/container/stocknock"><img src="https://img.shields.io/badge/docker-amd64%20%7C%20arm64-2496ED?logo=docker&amp;logoColor=white" alt="Piattaforme"></a>
  <a href="https://ca.unraid.net/apps/stocknock-0rpnold08l8a8l"><img src="https://img.shields.io/badge/Unraid-Community%20Apps-F15A2C?logo=unraid&amp;logoColor=white" alt="Unraid Community Apps"></a>
  <br>
  <a href="https://scorecard.dev/viewer/?uri=github.com/PilaScat/stocknock"><img src="https://api.scorecard.dev/projects/github.com/PilaScat/stocknock/badge" alt="OpenSSF Scorecard"></a>
  <a href="https://www.bestpractices.dev/projects/18688"><img src="https://www.bestpractices.dev/projects/18688/badge" alt="OpenSSF Best Practices"></a>
  <a href="https://github.com/sponsors/PilaScat"><img src="https://img.shields.io/badge/sponsor-GitHub-ea4aaa?logo=githubsponsors" alt="Sponsor"></a>
  <a href="https://github.com/PilaScat/stocknock/stargazers"><img src="https://img.shields.io/github/stars/PilaScat/stocknock?style=social" alt="Stelle su GitHub"></a>
</p>

## Cosa fa

- **Più ordini insieme**, ognuno con articoli, quantità, articoli facoltativi e varianti accettate, per esempio tre sensori singoli al posto della confezione da tre. Un ordine è pronto quando ogni articolo che serve è disponibile.
- **Avvisi** quando un ordine è pronto o non lo è più, quando un singolo articolo torna o finisce, quando cambia una data di rientro o un prezzo. Un messaggio per ordine a ogni controllo, su Telegram, email e gli altri servizi di [Apprise](https://github.com/caronc/apprise), o direttamente su telefono e computer, tramite il browser.
- **Opzioni degli avvisi**, spente all'inizio: un avviso per lo store che resta illeggibile per ore, ore silenziose in cui gli avvisi aspettano, e un riepilogo di ogni ordine aperto a orari fissi.
- **Acquistato in una volta o in più volte**: quello che è stato acquistato tiene i suoi prezzi, il resto rimane aperto con i suoi avvisi, e il totale dell'ordine intero resta in vista.
- **Totali** con il sovrapprezzo memoria e con o senza IVA, all'aliquota del Paese scelto.
- **Messaggio per il cliente**: articoli, link e totale, pronto da inviare, con un link al carrello già pieno.
- **Pagina condivisa**, ordine per ordine: chi ha il link vede stato, articoli e, se si vuole, prezzi con IVA, senza o tutti e due, e può aprire il carrello, senza accedere e senza poter cambiare niente. Si aggiorna da sola ([come pubblicarla](docs/operations.md#shared-pages)).
- **Disponibilità degli ultimi 30 giorni** e **variazioni di prezzo**, articolo per articolo, col prezzo più basso e il più alto visti.
- **Europa, Stati Uniti, Regno Unito e Canada**, con gli articoli aggiunti da una ricerca, da link e SKU incollati o da un file.
- **Leggera sullo store**: poche richieste, mai due controlli dello stesso store entro cinque minuti, e attese più lunghe quando lo store rifiuta.
- **Password e passkey**, tema chiaro e scuro, italiano e inglese, una [API di stato](docs/api.md) con un esempio per Homepage. Dietro HTTPS si installa come app.

**Com'è nata.** Stocknock era un piccolo script che controllava un solo ordine due volte al giorno. È diventata un'app con l'aiuto dell'AI, per renderla più comoda e seguire più ordini insieme.

<p align="center">
  <img src="docs/img/orders.png" width="49%" alt="Tre ordini aperti, uno con tutto disponibile">
  <img src="docs/img/order.png" width="49%" alt="Un ordine, con una porta per ogni articolo">
  <img src="docs/img/history.png" width="49%" alt="La disponibilità degli ultimi 30 giorni e le variazioni di prezzo di un ordine">
  <img src="docs/img/share.png" width="49%" alt="Condividi: una scelta sola dei prezzi per la pagina condivisa e per il messaggio">
</p>

<p align="center">Ordini e prodotti di queste immagini sono inventati.</p>

Non affiliata a Ubiquiti Inc., né approvata o sponsorizzata da Ubiquiti Inc.

## Stack

- Node 24 e TypeScript
- Hono, con JSX lato server
- Tailwind v4, compilato in fase di build
- SQLite, quello dentro Node
- Apprise 2.4 per inviare gli avvisi, col suo Python dentro l'immagine
- immagine `ghcr.io/pilascat/stocknock` per amd64 e arm64, circa 224 MB, utente 99:100, compatibile con `--read-only`; circa 90 MiB di RAM mentre segue un ordine (`docker stats`, misurati su Unraid il 22/12/2026)

## Avvio rapido

### Su Unraid

1. Aprire la scheda **Apps**, cercare `stocknock` e premere **Install**.
2. Il template propone già la cartella dei dati `/mnt/user/appdata/stocknock` e `PUID` 99 / `PGID` 100: basta premere **Apply**.

I dettagli sono in [docs/operations.md](docs/operations.md#deploy-on-unraid).

### Con Docker

```sh
docker run -d --name stocknock \
  -p 8791:8791 \
  -v /percorso/dati:/data \
  -e PUID=1000 -e PGID=1000 \
  -e TZ=Europe/Rome \
  --read-only --tmpfs /tmp \
  --security-opt=no-new-privileges \
  --restart unless-stopped \
  ghcr.io/pilascat/stocknock:latest
```

`PUID` e `PGID` sono l'utente e il gruppo a cui va la cartella dei dati (`id` li mostra; su Unraid 99 e 100). All'avvio il container dà loro la cartella e fa girare l'app con quell'utente, quindi non serve nessun `chown` a mano.

### Con Docker Compose

[docker-compose.yml](docker-compose.yml) ha le stesse opzioni, con i dati in `./data`:

```sh
mkdir stocknock && cd stocknock
wget https://raw.githubusercontent.com/PilaScat/stocknock/main/docker-compose.yml
docker compose up -d
```

Se `id` non dà 1000, prima dell'avvio vanno cambiati `PUID` e `PGID` nel file.

### Primi passi

1. Aprire `http://IP:8791` e creare la password. La crea chi apre la pagina per primo, quindi va fatto prima che l'app sia raggiungibile da fuori.
2. In Impostazioni, Destinazioni degli avvisi, aggiungere un [indirizzo Apprise](https://github.com/caronc/apprise/wiki), per esempio `tgram://TOKEN/CHAT`, o premere Aggiungi questo dispositivo. Invia prova dice subito se funziona.
3. Premere Nuovo ordine, scegliere store e avvisi, poi aggiungere gli articoli.
4. Facoltativo: aprire l'app in HTTPS. Serve per passkey, avvisi sul dispositivo e installazione come app ([come](docs/operations.md#https-and-reverse-proxy)).

### Sviluppo in locale

```sh
npm ci
npm run build
DATA_DIR=./data node dist/server.js
```

Per inviare avvisi da lì, `APPRISE_PYTHON` è il percorso di un Python con i pacchetti di [requirements.txt](requirements.txt).

I quattro controlli da far passare prima di consegnare:

```sh
npm test
npx tsc --noEmit
npm run lint
npm run build
```

Altri comandi:

- `npm run test:browser` prova le pagine in Edge o Chrome, con uno store inventato; `BROWSER_PATH` indica un altro percorso.
- `npm run test:live` legge i quattro store veri.
- `npm run images` rifà le immagini di questa pagina, con ordini inventati.
- `sh scripts/smoke.sh` prova il container ([cosa controlla](docs/operations.md#smoke-test)).

## Rilascio e deploy

Un rilascio è un tag annotato `vAAAA.MM.N`, che fa partire `release.yml`: verifiche, scansione, immagini amd64 e arm64, attestazione e Release su GitHub. Tutti i passaggi sono in [docs/operations.md](docs/operations.md).

## Variabili d'ambiente

| Variabile | Predefinito | Significato |
|---|---|---|
| `PUID` | `99` | Utente a cui va la cartella dei dati e con cui gira l'app. |
| `PGID` | `100` | Gruppo a cui va la cartella dei dati e con cui gira l'app. |
| `TZ` | UTC | Fuso orario di date e ore in pagine e avvisi, delle ore silenziose e del riepilogo. |
| `PORT` | `8791` | Porta dell'app. |
| `DATA_DIR` | `/data` | Cartella del database. |
| `TRUST_PROXY` | vuota | Con `1` l'indirizzo del visitatore, per il blocco dopo cinque password sbagliate, è l'ultimo di `X-Forwarded-For`. Solo se nessuno può raggiungere la porta senza passare dal proxy. |

Tutto il resto è nelle Impostazioni.

## Limiti

- Lo store non dice quanti pezzi restano: "disponibile" non garantisce la quantità.
- Un rientro più breve del tempo fra due controlli può sfuggire. Il tempo è di 15 minuti, e almeno 5.
- L'app legge le pagine dello store, che non sono un'API ufficiale e possono cambiare senza preavviso. Quando una pagina non si legge, l'app lo dice e non dà mai per esauriti i suoi articoli. In Impostazioni si può accendere un avviso per lo store che resta illeggibile per ore.
- Il link al carrello usa un'API interna dello store e può smettere di funzionare. In quel caso il messaggio parte senza, e la pagina condivisa lo dice.
- L'acquisto resta a mano.
- Gli avvisi su iPhone richiedono iOS 16.4 e l'app nella schermata Home.

## Documentazione

I documenti sono in inglese.

| File | Argomento |
|---|---|
| [docs/architecture.md](docs/architecture.md) | Le parti dell'app e come lavorano insieme. |
| [docs/MEMORY.md](docs/MEMORY.md) | Decisioni e trappole del progetto. |
| [docs/api.md](docs/api.md) | API di stato e widget per Homepage. |
| [docs/operations.md](docs/operations.md) | Deploy, HTTPS, pagine condivise, aggiornamenti, backup, rilascio e smoke test. |
| [docs/security-design.md](docs/security-design.md) | Cosa aspettarsi per la sicurezza, minacce e protezioni. |
| [docs/roadmap.md](docs/roadmap.md) | Cosa il progetto intende fare e non fare. |
| [docs/UI-COPY.md](docs/UI-COPY.md) | Regole per i testi visibili. |
| [CHANGELOG.md](CHANGELOG.md) | Note di ogni versione. |
| [SECURITY.md](SECURITY.md) | Come segnalare una vulnerabilità. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Come segnalare un problema e proporre una modifica. |
| [GOVERNANCE.md](GOVERNANCE.md) | Chi decide, e come. |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | Come ci si comporta qui, e come segnalare chi non lo fa. |

## Contribuire

Bug e proposte si aprono come issue; le vulnerabilità si segnalano in privato come spiega [SECURITY.md](SECURITY.md). Come preparare una pull request è in [CONTRIBUTING.md](CONTRIBUTING.md).

## Licenza e crediti

Licenza MIT, vedi [LICENSE](LICENSE); le note delle parti di terzi sono in [NOTICE](NOTICE). Autore: Filippo Scatigna (PilaScat).

- [Apprise](https://github.com/caronc/apprise) (BSD 2-Clause): invia gli avvisi.
- Font IBM Plex (OFL).
- Icone Lucide (ISC).

Ubiquiti e UniFi sono marchi di Ubiquiti Inc., nominati qui solo per dire quale store legge l'app.
