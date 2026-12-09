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

async function fetchOpenSkyBbox(lamin, lamax, lomin, lomax) {
  // Riquadro visibile sulla mappa (anche il mondo intero): OpenSky accetta
  // direttamente il riquadro. Se gli aerei sono troppi, ne restituisce un
  // campione uniforme (max 800) cosi' la mappa resta veloce.
  var url = "https://opensky-network.org/api/states/all"
    + "?lamin=" + lamin.toFixed(2)
    + "&lamax=" + lamax.toFixed(2)
    + "&lomin=" + lomin.toFixed(2)
    + "&lomax=" + lomax.toFixed(2);
  var r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "LiveCamsMondo/1.0 (+https://mapcam-sepia.vercel.app)" } });
  if (!r.ok) throw new Error("opensky http " + r.status);
  var data = await r.json();
  var states = Array.isArray(data.states) ? data.states : [];
  var ac = states.map(pickOpenSky).filter(function (a) { return a.lat != null && a.lon != null; });
  var total = ac.length;
  var MAX = 800;
  if (ac.length > MAX) {
    var step = ac.length / MAX;
    var sampled = [];
    for (var i = 0; i < MAX; i++) sampled.push(ac[Math.floor(i * step)]);
    ac = sampled;
  }
  return {
    now: data.time || Math.floor(Date.now() / 1000),
    count: total,
    ac: ac,
    source: "opensky"
  };
}

// Riserva quando OpenSky non risponde: adsb.lol accetta solo un punto con
// raggio max 250 miglia. Una griglia uniforme cade spesso su oceani e
// deserti (pochi aerei) mentre il cerchio sull'Europa ne restituisce
// centinaia: gli aerei finivano tutti ammucchiati li'. Quindi i punti
// sono gli snodi di traffico dentro il riquadro (max 8); se ce ne sono
// meno di 3, si usa la griglia uniforme come ripiego.
var HUBS = [
  [51.5, -0.1], [40.7, -74.0], [41.9, -87.6], [34.0, -118.2],
  [25.2, 55.3], [28.6, 77.2], [1.35, 103.8], [35.7, 139.7],
  [-33.9, 151.2], [-23.5, -46.6], [-26.1, 28.0], [55.75, 37.6]
];
async function fetchAdsbTiles(lamin, lamax, lomin, lomax) {
  var latSpan = lamax - lamin, lonSpan = lomax - lomin;
  var pts = HUBS.filter(function (h) {
    return h[0] >= lamin - 5 && h[0] <= lamax + 5 && h[1] >= lomin - 5 && h[1] <= lomax + 5;
  });
  if (pts.length > 8) {
    var step = pts.length / 8, sampled = [];
    for (var i = 0; i < 8; i++) sampled.push(pts[Math.floor(i * step)]);
    pts = sampled;
  }
  if (pts.length < 3) {
    var cols = lonSpan > 60 ? 3 : (lonSpan > 20 ? 2 : 1);
    var rows = latSpan > 40 ? 2 : 1;
    pts = [];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        pts.push([lamin + latSpan * (r + 0.5) / rows, lomin + lonSpan * (c + 0.5) / cols]);
      }
    }
  }
  var jobs = [];
  pts.forEach(function (pt) {
    var la = pt[0], lo = pt[1];
    jobs.push(fetch(UPSTREAM + "/" + la.toFixed(2) + "/" + lo.toFixed(2) + "/250", {
      headers: { Accept: "application/json", "User-Agent": "LiveCamsMondo/1.0 (+https://mapcam-sepia.vercel.app)" }
    }).then(function (res) { return res.ok ? res.json() : null; }).catch(function () { return null; }));
  });
  var results = await Promise.all(jobs);
  var seen = {}, out = [];
  results.forEach(function (d) {
    if (!d || !Array.isArray(d.ac)) return;
    d.ac.forEach(function (a) {
      if (typeof a.lat !== "number" || typeof a.lon !== "number") return;
      var k = a.hex || ((a.flight || "") + a.lat + a.lon);
      if (seen[k]) return;
      seen[k] = 1;
      out.push(pick(a));
    });
  });
  return {
    now: Math.floor(Date.now() / 1000),
    count: out.length,
    ac: out.slice(0, 800),
    source: "adsb.lol"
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
var CACHE_BBOX_MS = 60 * 1000; // riquadri: piu' a lungo, la griglia costa piu' richieste
var cache = {}; // chiave -> {at, body}

function num(v, min, max, fallback) {
  var n = Number(v);
  if (!isFinite(n)) return fallback;
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

// Longitudine avvolta in [-180, 180]: la mappa (worldCopyJump) puo' inviare
// valori come 190 o 550; limitarsi a tagliarli a 180 rendeva il riquadro
// invalido e l'app non mostrava nessun aereo.
function wrapLon(v) {
  var n = Number(v);
  if (!isFinite(n)) return null;
  return ((n + 540) % 360) - 180;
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

    // Modalita' riquadro: la mappa chiede i voli di TUTTA la zona visibile
    // (anche il mondo intero), senza dover inquadrare una citta'.
    if (q.lamin != null && q.lamax != null && q.lomin != null && q.lomax != null) {
      var lamin = num(q.lamin, -90, 90, null);
      var lamax = num(q.lamax, -90, 90, null);
      var lomin = wrapLon(q.lomin);
      var lomax = wrapLon(q.lomax);
      if (lomax != null && lomin != null && lomax <= lomin) { lomin = -180; lomax = 180; }
      if (lamin == null || lamax == null || lomin == null || lomax == null || lamax <= lamin) {
        res.status(400).json({ error: "Riquadro non valido." });
        return;
      }
      var bkey = "bbox:" + lamin.toFixed(1) + "," + lamax.toFixed(1) + "," + lomin.toFixed(1) + "," + lomax.toFixed(1);
      var bhit = cache[bkey];
      if (bhit && Date.now() - bhit.at < CACHE_BBOX_MS) {
        res.setHeader("Cache-Control", "public, max-age=15");
        res.status(200).json(bhit.body);
        return;
      }
      try {
        var bb = await fetchOpenSkyBbox(lamin, lamax, lomin, lomax);
        cache[bkey] = { at: Date.now(), body: bb };
        res.setHeader("Cache-Control", "public, max-age=15");
        res.status(200).json(bb);
      } catch (e) {
        // Riserva: griglia di punti adsb.lol su tutto il riquadro, non solo
        // il centro (che sulla vista mondo cade sull'Africa centrale e
        // spesso non ha aerei nel raggio di 250 miglia).
        try {
          var body2 = await fetchAdsbTiles(lamin, lamax, lomin, lomax);
          cache[bkey] = { at: Date.now(), body: body2 };
          res.setHeader("Cache-Control", "public, max-age=60");
          res.status(200).json(body2);
        } catch (e2) {
          res.status(502).json({ error: "Il servizio dei voli non risponde al momento." });
        }
      }
      return;
    }

    var lat = num(q.lat, -90, 90, null);
    var lon = wrapLon(q.lon);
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
