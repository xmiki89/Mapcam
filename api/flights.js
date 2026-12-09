// api/flights.js — Proxy serverless per i voli live di Live Cams Mondo.
//
// Perche' serve: adsb.lol (la fonte gratuita dei dati ADS-B) non invia
// header CORS, quindi il browser non puo' chiamarlo direttamente. Questa
// funzione gira sullo stesso dominio del sito e inoltra la richiesta.
//
// Nessuna variabile d'ambiente, nessuna chiave, zero dipendenze.
// Limite gratuito di adsb.lol: 500 richieste/giorno per IP (l'IP di uscita
// di Vercel e' condiviso con altri progetti, quindi il budget puo' finire
// prima). Quando finisce, l'upstream risponde 429 e l'app mostra un avviso.

var UPSTREAM = "https://api.adsb.lol/v2/point";
var CACHE_MS = 15 * 1000;
var cache = {}; // chiave -> {at, body}

function num(v, min, max, fallback) {
  var n = Number(v);
  if (!isFinite(n)) return fallback;
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

function pick(ac) {
  var flight = (ac.flight || "").replace(/\s+$/g, "");
  return {
    hex: ac.hex || null,
    flight: flight || null,
    lat: typeof ac.lat === "number" ? ac.lat : null,
    lon: typeof ac.lon === "number" ? ac.lon : null,
    alt_ft: typeof ac.alt_baro === "number" ? ac.alt_baro : null,
    gs_kts: typeof ac.gs === "number" ? ac.gs : null,
    track: typeof ac.track === "number" ? ac.track : null,
    reg: ac.r || null,
    type: ac.t || null
  };
}

module.exports = async function (req, res) {
  try {
    var q = req.query || {};
    var lat = num(q.lat, -90, 90, null);
    var lon = num(q.lon, -180, 180, null);
    var dist = Math.round(num(q.dist, 10, 250, 100));

    if (lat === null || lon === null) {
      res.status(400).json({ error: "Coordinate non valide: servono lat e lon." });
      return;
    }

    var key = lat.toFixed(2) + "," + lon.toFixed(2) + "," + dist;
    var hit = cache[key];
    if (hit && Date.now() - hit.at < CACHE_MS) {
      res.setHeader("Cache-Control", "public, max-age=15");
      res.status(200).json(hit.body);
      return;
    }

    var url = UPSTREAM + "/" + lat.toFixed(2) + "/" + lon.toFixed(2) + "/" + dist;
    var r = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "LiveCamsMondo/1.0 (+https://mapcam-sepia.vercel.app)"
      }
    });

    if (r.status === 429) {
      var retry = r.headers.get("retry-after") || "60";
      res.setHeader("Retry-After", retry);
      res.status(429).json({ error: "Limite giornaliero dei voli raggiunto, riprovo piu' tardi." });
      return;
    }
    if (!r.ok) {
      res.status(502).json({ error: "Il servizio dei voli non risponde al momento." });
      return;
    }

    var data = await r.json();
    var list = Array.isArray(data.ac) ? data.ac : [];
    var body = {
      now: data.now || Math.floor(Date.now() / 1000),
      count: list.length,
      ac: list
        .filter(function (a) { return typeof a.lat === "number" && typeof a.lon === "number"; })
        .map(pick)
    };
    cache[key] = { at: Date.now(), body: body };
    res.setHeader("Cache-Control", "public, max-age=15");
    res.status(200).json(body);
  } catch (e) {
    res.status(502).json({ error: "Il servizio dei voli non risponde al momento." });
  }
};
