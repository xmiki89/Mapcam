# Live Cams Mondo

App web per vedere le live cam di tutto il mondo su una mappa zoomabile, con video live di SkylineWebCams direttamente dentro l'app.

## Cosa fa

- Mappa del mondo a tutto schermo, zoom e trascinamento, anche in vista Satellite
- 306 live cam reali di SkylineWebCams con marker e cluster
- Tocchi una cam e parte subito il **video live HD dentro l'app**, con schermo intero
- Cerca per città o luogo, filtri per categoria: Città, Monumenti, Spiagge, Montagna, Natura, Vulcani
- Pulsante "la mia posizione", cam a sorpresa, elenco scorrevole sotto la mappa, preferiti
- Pulsante **✈️ Voli live** nella barra in alto: mostra gli aerei in volo sopra la zona inquadrata, con quota e velocità; toccando un aereo vedi le cam più vicine alla sua posizione
- Nel popup di un aereo, **🛩️ Vista 3D dal volo**: globo 3D (CesiumJS) con l'aereo in posizione reale, modalità Segui e Cabina, HUD live con quota, velocità, rotta e coordinate

## Vista 3D dal volo

Nel popup di un aereo c'è **🛩️ Vista 3D dal volo**: si apre un globo 3D a schermo intero con l'aereo (modello geometrico orientato lungo la rotta) nella sua **posizione reale**, aggiornata ogni 20 secondi da `/api/flights`. Due modalità di camera: **Segui** (camera dietro e sopra l'aereo) e **Cabina** (vista in prima persona dalla prua). L'HUD mostra numero di volo, registrazione/tipo, quota in ft e m, velocità in kt e km/h, rotta e coordinate live, con pulsante **📷 Cam vicine** (chiude la 3D e apre la cam più vicina) e Chiudi ✕. Se il volo sparisce dal tracciamento, la vista resta sull'ultima posizione con l'avviso "Volo non più tracciato".

**Importante: è una ricostruzione 3D live, non un video dalla cabina** — non esistono webcam pubbliche a bordo degli aerei di linea. Il globo usa tile OpenStreetMap e terreno ellissoidale, senza chiavi né token Cesium Ion; se il CDN di Cesium non si carica, l'app mostra un messaggio d'errore e il pulsante Chiudi invece di una schermata nera.

## Voli live: come funziona

Il pulsante **✈️ Voli live** mostra gli aerei ADS-B di **tutta la zona visibile sulla mappa** — anche il mondo intero, senza dover inquadrare una città — aggiornati ogni 20 secondi (solo mentre è attivo e la pagina è visibile). I dati arrivano da [adsb.lol](https://adsb.lol) e [OpenSky Network](https://opensky-network.org) tramite una piccola funzione serverless in `api/flights.js`:

- `GET /api/flights?lat=41.90&lon=12.50&dist=100` — `lat`/`lon` sono il centro della mappa, `dist` il raggio in miglia nautiche (10–250). Risponde con `{now, count, ac:[{hex, flight, lat, lon, alt_ft, gs_kts, track, reg, type}]}`
- `GET /api/flights?lamin=..&lamax=..&lomin=..&lomax=..` — vista larga: tutti i voli del riquadro visibile (fino a 800 disegnati, campionati se sono di più)
- La funzione fa da proxy perché adsb.lol non invia header CORS e il browser non potrebbe chiamarlo direttamente; in più tiene una cache di 15 secondi per non sprecare richieste.
- **Non servono variabili d'ambiente né chiavi.**

### Limite gratuito di adsb.lol

Il piano gratuito di adsb.lol permette **500 richieste al giorno per IP**. Su Vercel l'IP di uscita è condiviso con altri progetti, quindi il budget può esaurirsi anche prima: quando succede, la funzione passa in automatico alla riserva gratuita OpenSky Network, così i voli restano visibili. Solo se falliscono entrambe le fonti l'app mostra "Voli live non disponibili al momento, riprovo tra poco", poi riprova con intervalli sempre più lunghi. Le webcam non sono toccate. Per le viste larghe, se OpenSky non risponde (il suo limite gratuito anonimo si esaurisce spesso sull'IP condiviso di Vercel), la funzione copre il riquadro con una griglia di punti adsb.lol (max 6 richieste, cache di 60 secondi) invece di guardare solo il centro del riquadro.

### Note sui costi Vercel

Ogni aggiornamento dei voli (ogni 20 secondi mentre il layer è attivo) è un'invocazione della funzione serverless: con uso normale resta ampiamente dentro il piano gratuito di Vercel, ma se molti utenti tengono i voli accesi a lungo il numero di invocazioni cresce.

## Metterla online su Vercel

Il progetto è una pagina statica (`index.html`) più una piccola funzione serverless (`api/flights.js`, rilevata automaticamente da Vercel): non serve nessuna variabile d'ambiente.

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
