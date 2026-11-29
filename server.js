
"use strict";

const http = require("node:http");
const crypto = require("node:crypto");
const guardian = require("./api-guardian.cjs");

const PORT = process.env.PORT || 10000;

const API_KEY = process.env.API_SPORTS_KEY;
const ACCESS_TOKEN = process.env.ACCESS_TOKEN;

const ALLOWED_ORIGIN =
  "https://italianofabio23-arch.github.io";

const HOSTS = Object.freeze({
  basketball:
    "https://v1.basketball.api-sports.io",

  hockey:
    "https://v1.hockey.api-sports.io",

  baseball:
    "https://v1.baseball.api-sports.io"
});

const serverCache = new Map();

const CACHE_TTL = 30 * 60 * 1000;
const MAX_CACHE = 100;

function sendJSON(res, status, data) {

  res.writeHead(status, {
    "Content-Type":
      "application/json; charset=utf-8",

    "Cache-Control": "no-store"
  });

  res.end(JSON.stringify(data));
}

function authorized(req) {

  if (!ACCESS_TOKEN) return false;

  const received =
    req.headers.authorization || "";

  const expected =
    "Bearer " + ACCESS_TOKEN;

  const a = crypto
    .createHash("sha256")
    .update(received)
    .digest();

  const b = crypto
    .createHash("sha256")
    .update(expected)
    .digest();

  return crypto.timingSafeEqual(a, b);
}

function validSport(sport) {

  return Object.prototype
    .hasOwnProperty.call(HOSTS, sport);
}

function validDate(date) {

  if (
    !date ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  ) {
    return false;
  }

  const timestamp = Date.parse(
    date + "T00:00:00Z"
  );

  if (!Number.isFinite(timestamp)) {
    return false;
  }

  return new Date(timestamp)
    .toISOString()
    .slice(0, 10) === date;
}

function readCache(key) {

  const item = serverCache.get(key);

  if (!item) return null;

  if (
    Date.now() - item.savedAt >
    CACHE_TTL
  ) {

    serverCache.delete(key);
    return null;
  }

  return item;
}

function writeCache(key, data) {

  if (serverCache.size >= MAX_CACHE) {

    const first =
      serverCache.keys().next().value;

    serverCache.delete(first);
  }

  serverCache.set(key, {
    data,
    savedAt: Date.now()
  });
}

async function getGames(sport, date) {

  const key = sport + "_" + date;

  const cached = readCache(key);

  if (cached) {

    return {
      source: "cache",
      savedAt: cached.savedAt,
      games: cached.data,
      quota: guardian.getStatus(sport)
    };
  }

  const url = new URL(
    HOSTS[sport] + "/games"
  );

  url.searchParams.set("date", date);

  const response =
    await guardian.guardedRequest(
      sport,
      () => fetch(url, {

        headers: {
          "x-apisports-key": API_KEY
        },

        signal: AbortSignal.timeout(15000)
      })
    );

  if (!response.ok) {

    throw new Error(
      "Errore API HTTP " + response.status
    );
  }

  const data = await response.json();

  
  if (
    data.errors &&
    Object.keys(data.errors).length > 0
  ) {

    let details = JSON.stringify(data.errors);

    for (const secret of [API_KEY, ACCESS_TOKEN]) {
      if (secret) {
        details = details.split(secret)
          .join("[REDACTED]");
      }
    }

    console.error(
      "API DIAGNOSTIC:",
      sport,
      details.slice(0, 1500)
    );

    throw new Error(
      "API " + sport + ": richiesta rifiutata"
    );
  }
  

  if (!Array.isArray(data.response)) {

    throw new Error(
      "Risposta API non valida"
    );
  }

  writeCache(key, data.response);

  return {
    source: "api",
    savedAt: Date.now(),
    games: data.response,
    quota: guardian.getStatus(sport)
  };
}

const server = http.createServer(
  async (req, res) => {

    const origin = req.headers.origin;

    if (
      origin &&
      origin !== ALLOWED_ORIGIN
    ) {

      return sendJSON(res, 403, {
        error: "Origine non autorizzata"
      });
    }

    res.setHeader(
      "Access-Control-Allow-Origin",
      ALLOWED_ORIGIN
    );

    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET, OPTIONS"
    );

    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type"
    );

    if (req.method === "OPTIONS") {

      res.writeHead(204);
      return res.end();
    }

    if (req.method !== "GET") {

      return sendJSON(res, 405, {
        error: "Metodo non consentito"
      });
    }

    try {

      const url = new URL(
        req.url,
        "http://localhost"
      );

      if (
        url.pathname === "/" ||
        url.pathname === "/health"
      ) {

        return sendJSON(res, 200, {
          system: "V6 MULTISPORT EXPERT",
          status: "online",
          version: "1.0"
        });
      }

      if (!authorized(req)) {

        return sendJSON(res, 401, {
          error: "Accesso non autorizzato"
        });
      }

      if (url.pathname === "/api/status") {

        return sendJSON(res, 200, {
          sports: guardian.getAllStatus()
        });
      }

      if (url.pathname === "/api/games") {

        if (!API_KEY) {

          return sendJSON(res, 503, {
            error: "API non configurata"
          });
        }

        const sport =
          url.searchParams.get("sport");

        const date =
          url.searchParams.get("date");

        if (
          !validSport(sport) ||
          !validDate(date)
        ) {

          return sendJSON(res, 400, {
            error: "Sport o data non validi"
          });
        }

        const result =
          await getGames(sport, date);

        return sendJSON(res, 200, {
          sport,
          date,
          ...result
        });
      }

      return sendJSON(res, 404, {
        error: "Endpoint non trovato"
      });

    } catch (error) {

      console.error(
        "Server error:", error.message
      );

      return sendJSON(res, 503, {
        error: "Richiesta non disponibile"
      });
    }
  }
);

server.listen(
  PORT,
  "0.0.0.0",
  () => {

    console.log(
      "V6 MULTISPORT SERVER ONLINE"
    );

    console.log(
      "API GUARDIAN ATTIVO"
    );

    console.log(
      "Porta: " + PORT
    );
  }
);
