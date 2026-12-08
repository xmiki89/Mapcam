# Live Cams Mondo

App web per vedere le live cam di tutto il mondo su una mappa zoomabile, con video live di SkylineWebCams direttamente dentro l'app.

## Cosa fa

- Mappa del mondo a tutto schermo, zoom e trascinamento, anche in vista Satellite
- 140 live cam reali di SkylineWebCams con marker e cluster
- Tocchi una cam e parte subito il **video live HD dentro l'app**, con schermo intero
- Cerca per città o luogo, filtri per categoria: Città, Monumenti, Spiagge, Montagna, Natura, Vulcani
- Pulsante "la mia posizione", cam a sorpresa, elenco scorrevole sotto la mappa, preferiti

## Metterla online su Vercel

Il progetto è un solo file statico (`index.html`), quindi non serve nessuna variabile d'ambiente.

### Da GitHub (consigliato)

1. Repo pubblico su GitHub: `xmiki89/Mapcam`, branch `main`
2. Carica `index.html` (e questo README) nel repo, branch `main`
3. Vai su [vercel.com](https://vercel.com) e accedi con GitHub
4. **Add New > Project**, scegli il repo `Mapcam` e importa
5. **Deploy** — il sito sarà su `mapcam.vercel.app`

### Con drag & drop (senza GitHub)

1. Metti `index.html` da solo in una cartella, per esempio `live-cams`
2. Vai su [vercel.com](https://vercel.com) e fai login
3. Clicca **Add New > Project** e trascina la cartella nella pagina
4. Vercel la carica e ti dà il link

## Note

- I video live sono incorporati da SkylineWebCams e si vedono dentro l'app, senza uscire dal sito.
- Se una cam è momentaneamente offline, l'app mostra l'anteprima live che si aggiorna da sola e lo segnala.
