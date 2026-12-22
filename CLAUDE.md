# Stocknock

Regole di lavoro di questo repository: valgono sopra quelle generali. Decisioni e trappole sono in [docs/MEMORY.md](docs/MEMORY.md).

## Testi e documenti

I testi visibili sono in inglese (la fonte) e in italiano. I documenti (`README.md`, `docs/`) sono in inglese; in italiano resta questo file.

## Dati privati

Esempi, test, documenti e screenshot usano ordini e prodotti inventati, mai un ordine vero.

## Store

- Le richieste allo store passano solo da `StoreClient`, che usa il `Pacer`: mai un `fetch` diretto altrove, mai richieste in parallelo sullo stesso store.
- `npm test` non esce in rete. `npm run test:browser` prova le pagine in Edge con uno store finto: si lancia quando cambia `src/web/`. `npm run test:live` legge i quattro store veri: si lancia quando cambia `src/store/`, non a ogni modifica.
- La richiesta di prenotazione della merce non si usa. Un link al carrello si controlla senza browser: la pagina di pagamento prenota da sola.

## Prima di dire che è fatto

`npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`.
