# Stocknock

Regole di lavoro di questo repository: valgono sopra quelle generali. Decisioni e trappole sono in [docs/MEMORY.md](docs/MEMORY.md).

## Testi e documenti

I testi visibili sono in inglese (la fonte) e in italiano, secondo [docs/UI-COPY.md](docs/UI-COPY.md). I documenti (`README.md`, `docs/`, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`) sono in inglese; in italiano restano `README.it.md` e questo file. `README.md` e `README.it.md` cambiano insieme.

## Dati privati

Esempi, test, documenti e screenshot usano ordini e prodotti inventati, mai un ordine vero.

## Store

- Le richieste allo store passano solo da `StoreClient`, che usa il `Pacer`: mai un `fetch` diretto altrove, mai richieste in parallelo sullo stesso store.
- `npm test` non esce in rete. `npm run test:browser` prova le pagine in Edge con uno store finto: si lancia quando cambia `src/web/`. `npm run test:live` legge i quattro store veri: si lancia quando cambia `src/store/`, non a ogni modifica.
- La richiesta di prenotazione della merce non si usa. Un link al carrello si controlla senza browser: la pagina di pagamento prenota da sola.

## Prima di dire che è fatto

`npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`.

## Pull request, non push su main

La regola "main protetto" di GitHub rifiuta il push su `main`. Ogni modifica passa da una pull request:

1. un ramo per argomento (`feat/…`, `fix/…`, `docs/…`), con i commit divisi per feature;
2. i quattro controlli in locale;
3. push del ramo e `gh pr create`;
4. `gh pr checks --watch`: il job "Test, types, lint, build and security" deve essere verde;
5. `gh pr merge --rebase --delete-branch`, poi `git pull` su `main`.

L'autore dei commit è solo Filippo Scatigna: niente `Co-Authored-By` nei commit e niente «Generated with Claude Code» nelle pull request. Il tag di rilascio parte solo col suo sì, dal `main` già aggiornato.
