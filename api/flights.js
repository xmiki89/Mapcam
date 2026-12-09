// api/flights.js — Proxy serverless per i voli live di Live Cams Mondo.
//
// Perche' serve: adsb.lol (la fonte gratuita dei dati ADS-B) non invia
// header CORS, quindi il browser non puo' chiamarlo direttamente. Questa
// funzione gira sullo stesso dominio del sito e inoltra la richiesta.
//
// Nessuna variabile d'ambiente, nessuna chiave, zero dipendenze.
// Limite gratuito di adsb.lol: 500 richieste/giorno per IP (l'IP di uscita
// di Vercel e' condiviso con altri progetti, quindi il budget puo' finire
// prima). Quando finisce, l'upstream risponde 429 e si passa alla riserva
// OpenSky Network (gratuita, senza chiave), cosi' i voli restano visibili
// anche se adsb.lol e' esaurito. Solo se falliscono entrambe, l'app mostra
// un avviso.

// Converte uno stato OpenSky (array posizionale) nello stesso formato di pick().
function pickOpenSky(st) {
  var altM = typeof st[7] === "number" ? st[7] : (typeof st[13] === "number" ? st[13] : null);
  var vel = typeof st[9] === "number" ? st[9] : null;
  return {
    hex: st[0] || null,
    flight: (st[1] || "").replace(/\s+$/g, "") || null,
    lat: typeof st[6] === "number" ? st[6] : null,
    lon: typeof st[5] === "number" ? st[5] : null,
    alt_ft: altM != null ? Math.round(altM / 0.3048) : null,
    gs_kts: vel != null ? Math.round(vel * 1.94384 * 10) / 10 : null,
    track: typeof st[10] === "number" ? st[10] : null,
    reg: null,
    type: null
  };
}

async function fetchOpenSky(lat, lon, distNm) {
  // Raggio in miglia nautiche -> riquadro approssimato in gradi.
  var km = distNm * 1.852;
  var dLat = km / 111;
  var dLon = km / (111 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
  var url = "https://opensky-network.org/api/states/all"
    + "?lamin=" + (lat - dLat).toFixed(2)
    + "&lamax=" + (lat + dLat).toFixed(2)
    + "&lomin=" + (lon - dLon).toFixed(2)
    + "&lomax=" + (lon + dLon).toFixed(2);
  var r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "LiveCamsMondo/1.0 (+https://mapcam-sepia.vercel.app)" } });
  if (!r.ok) throw new Error("opensky http " + r.status);
  var data = await r.json();
  var states = Array.isArray(data.states) ? data.states : [];
  return {
    now: data.time || Math.floor(Date.now() / 1000),
    count: states.length,
    ac: states.map(pickOpenSky).filter(function (a) { return a.lat != null && a.lon != null; }),
    source: "opensky"
  };
}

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

    if (r.ok) {
      var data = await r.json();
      var list = Array.isArray(data.ac) ? data.ac : [];
      var body = {
        now: data.now || Math.floor(Date.now() / 1000),
        count: list.length,
        ac: list
          .filter(function (a) { return typeof a.lat === "number" && typeof a.lon === "number"; })
          .map(pick),
        source: "adsb.lol"
      };
      cache[key] = { at: Date.now(), body: body };
      res.setHeader("Cache-Control", "public, max-age=15");
      res.status(200).json(body);
      return;
    }

    // adsb.lol non risponde o ha esaurito il limite: prova la riserva OpenSky.
    try {
      var fb = await fetchOpenSky(lat, lon, dist);
      cache[key] = { at: Date.now(), body: fb };
      res.setHeader("Cache-Control", "public, max-age=15");
      res.status(200).json(fb);
    } catch (e2) {
      if (r.status === 429) {
        var retry = r.headers.get("retry-after") || "60";
        res.setHeader("Retry-After", retry);
        res.status(429).json({ error: "Limite giornaliero dei voli raggiunto, riprovo piu' tardi." });
      } else {
        res.status(502).json({ error: "Il servizio dei voli non risponde al momento." });
      }
    }
  } catch (e) {
    res.status(502).json({ error: "Il servizio dei voli non risponde al momento." });
  }
};
