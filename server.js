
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
// V148 - NBA RATE LIMIT GUARDIAN

let nbaHistoryNextAt = 0;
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

        res.setHeader("Access-Control-Allow-Methods",
      "GET, POST, OPTIONS");

    res.setHeader("Access-Control-Allow-Headers",
      "Authorization, Content-Type");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      return res.end();
    }

    // V183 - NBA CLOUD ARCHIVE
    if (req.url === "/api/nba/cloud") {

      if (!authorized(req)) {
        return sendJSON(res, 401, {
          error: "Accesso non autorizzato"
        });
      }

      const keys = [
        "nba_bdl_valid_v150_2025",
        "nba_bdl_valid_v150_2026",
        "nba_bdl_daily_v153_2026",
        "nba_player_history_v177"
      ];

      try {
        const base = new URL(
          process.env.SUPABASE_URL.trim()
        );

        const secret =
          process.env.SUPABASE_SECRET_KEY.trim();

        if (base.protocol !== "https:" ||
            !base.hostname.endsWith(".supabase.co") ||
            !secret.startsWith("sb_secret_")) {
          throw new Error("Cloud non configurato");
        }

        const headers = {
          apikey: secret,
          "Content-Type": "application/json"
        };

        let target;
        let body;

        if (req.method === "GET") {
          target = new URL(
            "/rest/v1/v6_nba_archive", base
          );

          target.searchParams.set(
            "select", "archive_key,payload"
          );

          target.searchParams.set(
            "archive_key",
            "in.(" + keys.join(",") + ")"
          );

        } else if (req.method === "POST") {

          let size = 0;
          const chunks = [];

          for await (const chunk of req) {
            size += chunk.length;

            if (size > 8 * 1024 * 1024) {
              return sendJSON(res, 413, {
                error: "Archivio troppo grande"
              });
            }
            chunks.push(chunk);
          }

          let input;
          try {
            input = JSON.parse(
              Buffer.concat(chunks).toString("utf8")
            );
          } catch {
            return sendJSON(res, 400, {
              error: "JSON non valido"
            });
          }

          const key = input?.key;
          const payload = input?.payload;
          const games = payload?.games;
          const player = key ===
            "nba_player_history_v177";

          if (
            !keys.includes(key) ||
            !Array.isArray(games) ||
            !games.length ||
            games.length > 3000 ||
            !games.every(g =>
              g && (player ? /^\d+$/ : /^bdl_\d+$/)
                .test(String(g.id))
            ) ||
            new Set(games.map(g => String(g.id)))
              .size !== games.length ||
            (!player && (
              payload.source !== "BALLDONTLIE" ||
              payload.sport !== "basketball" ||
              payload.season !== key.slice(-4) ||
              !Number.isFinite(payload.validatedAt)
            )) ||
            (player && !games.every(g =>
              Array.isArray(g.players) &&
              g.players.length >= 10
            ))
          ) {
            return sendJSON(res, 400, {
              error: "Archivio NBA non valido"
            });
          }

          target = new URL(
            "/rest/v1/rpc/v6_nba_merge", base
          );

          body = JSON.stringify({
            p_key: key,
            p_data: payload
          });

        } else {
          return sendJSON(res, 405, {
            error: "Metodo non consentito"
          });
        }

        const response = await fetch(target, {
          method: req.method,
          headers,
          body,
          redirect: "error",
          signal: AbortSignal.timeout(30000)
        });

        if (!response.ok) {
          console.error(
            "V183 NBA CLOUD HTTP", response.status
          );
          return sendJSON(res, 502, {
            error: "Archivio cloud non disponibile"
          });
        }

        const data = await response.json();

        console.log("V183 NBA CLOUD", req.method, "OK");

        return sendJSON(res, 200, data);

      } catch {
        return sendJSON(res, 503, {
          error: "Connessione NBA Cloud non disponibile"
        });
      }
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
          version: "178.1-NBA-PLAYER-FREE"
        });
      }

      if (!authorized(req)) {

        return sendJSON(res, 401, {
          error: "Accesso non autorizzato"
        });
      }
      // V171.3 - NCAA API CONNECTION

if (url.pathname === "/api/ncaa/test") {

  const ncaaKey = process.env.CBBD_API_KEY;

  if (!ncaaKey) {
    return sendJSON(res, 503, {
      error: "Chiave NCAA non configurata"
    });
  }

  const cacheKey = "v171_ncaa_test";
  const cached = readCache(cacheKey);

  if (cached) {
    return sendJSON(res, 200, cached.data);
  }

  try {

    const target = new URL(
      "https://api.collegebasketballdata.com/games"
    );

    target.searchParams.set("season", "2027");
    target.searchParams.set("team", "Duke");
    target.searchParams.set("status", "final");

    const response = await fetch(target, {
      headers: {
        Authorization: "Bearer " + ncaaKey,
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(15000)
    });

    if (!response.ok) {
      return sendJSON(res, response.status, {
        error: "NCAA HTTP " + response.status
      });
    }

    const data = await response.json();

    if (!Array.isArray(data)) {
      throw new Error("Risposta NCAA non valida");
    }

    const games = data.filter(g =>
      g.season === 2027 &&
      g.status === "final" &&
      Date.parse(g.startDate) < Date.now() &&
      Number.isInteger(g.homePoints) &&
      Number.isInteger(g.awayPoints)
    );

    const result = {
      connected: true,
      source: "CollegeBasketballData",
      season: "2026-2027",
      received: data.length,
      completed: games.length,
      withPeriods: games.filter(g =>
        Array.isArray(g.homePeriodPoints) &&
        Array.isArray(g.awayPeriodPoints) &&
        g.homePeriodPoints.length >= 2 &&
        g.awayPeriodPoints.length >= 2
      ).length
    };

    if (games.length) {
      writeCache(cacheKey, result);
    }

    return sendJSON(res, 200, result);

  } catch (error) {

    return sendJSON(res, 503, {
      error: "Connessione NCAA non disponibile"
    });
  }
}
      // V171.4 - NCAA TEAM REGISTRY

if (url.pathname === "/api/ncaa/teams") {

  const ncaaKey = process.env.CBBD_API_KEY;

  if (!ncaaKey) {
    return sendJSON(res, 503, {
      error: "Chiave NCAA non configurata"
    });
  }

  const key = "v171_ncaa_teams_2027";
  const cached = readCache(key);

  if (cached) {
    return sendJSON(res, 200, cached.data);
  }

  try {

    const target = new URL(
      "https://api.collegebasketballdata.com/teams"
    );

    target.searchParams.set("season", "2027");

    const response = await fetch(target, {
      headers: {
        Authorization: "Bearer " + ncaaKey,
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(20000)
    });

    if (!response.ok) {
      return sendJSON(res, response.status, {
        error: "NCAA Teams HTTP " + response.status
      });
    }

    const data = await response.json();

    if (!Array.isArray(data)) {
      throw new Error("Registro NCAA non valido");
    }

    const teams = data.filter(t =>
      Number.isSafeInteger(t.id) &&
      t.id > 0 &&
      typeof t.school === "string" &&
      t.school.trim()
    ).map(t => ({
      id: t.id,
      school: t.school,
      mascot: t.mascot,
      name: t.displayName,
      shortName: t.shortDisplayName,
      conference: t.conference,
      sourceId: t.sourceId
    }));

    const result = {
      source: "CollegeBasketballData",
      season: 2027,
      count: teams.length,
      teams
    };

    if (teams.length) {
      writeCache(key, result);
    }

    return sendJSON(res, 200, result);

  } catch (error) {

    return sendJSON(res, 503, {
      error: "Registro squadre NCAA non disponibile"
    });
  }
}
      // V171.5 - NCAA HISTORY IMPORT

if (url.pathname === "/api/ncaa/history") {

  const ncaaKey = process.env.CBBD_API_KEY;

  if (!ncaaKey) {
    return sendJSON(res, 503, {
      error: "Chiave NCAA non configurata"
    });
  }

  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");

  if (!validDate(from) || !validDate(to)) {
    return sendJSON(res, 400, {
      error: "Date NCAA non valide"
    });
  }

  const start = Date.parse(from + "T00:00:00Z");
  const end = Date.parse(to + "T23:59:59.999Z");

  if (
    end < start ||
    end - start >= 14 * 86400000 ||
    start < Date.parse("2026-07-01") ||
    end >= Date.parse("2027-07-01")
  ) {
    return sendJSON(res, 400, {
      error: "Intervallo NCAA non valido"
    });
  }

  const key = "ncaa_history_2027_" + from + "_" + to;

  const cached = readCache(key);

  if (cached) {
    return sendJSON(res, 200, cached.data);
  }

  try {

    const target = new URL(
      "https://api.collegebasketballdata.com/games"
    );

    target.searchParams.set("season", "2027");

    target.searchParams.set("status", "final");

    target.searchParams.set(
      "startDateRange",
      new Date(start).toISOString()
    );

    target.searchParams.set(
      "endDateRange",
      new Date(end).toISOString()
    );

    const response = await fetch(target, {
      headers: {
        Authorization: "Bearer " + ncaaKey,
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(25000)
    });

    if (!response.ok) {
      return sendJSON(res, response.status, {
        error: "NCAA History HTTP " + response.status
      });
    }

    const data = await response.json();

    if (!Array.isArray(data) || data.length >= 3000) {
      throw new Error("Archivio NCAA incompleto");
    }

    const games = data.filter(g => {

      const date = Date.parse(g.startDate);

      return (
        Number.isSafeInteger(g.id) &&
        g.season === 2027 &&
        g.status === "final" &&
        date >= start &&
        date <= end &&
        date < Date.now() &&
        Number.isSafeInteger(g.homeTeamId) &&
        Number.isSafeInteger(g.awayTeamId) &&
        g.homeTeamId !== g.awayTeamId &&
        Number.isInteger(g.homePoints) &&
        Number.isInteger(g.awayPoints) &&
        g.homePoints > 0 &&
        g.awayPoints > 0 &&
        g.homePoints !== g.awayPoints
      );
    });

    const result = {
      source: "CollegeBasketballData",
      season: 2027,
      from,
      to,
      received: data.length,
      accepted: games.length,
      rejected: data.length - games.length,
      games
    };

    if (games.length > 0) {
      writeCache(key, result);
    }

    return sendJSON(res, 200, result);

  } catch (error) {

    return sendJSON(res, 503, {
      error: "Storico NCAA non disponibile"
    });
  }
}
// V147 - BALLDONTLIE NBA CONNECTION

if (url.pathname === "/api/nba/test") {

  const nbaKey =
    process.env.BALLDONTLIE_API_KEY;

  if (!nbaKey) {

    return sendJSON(res, 503, {
      error: "Chiave BALLDONTLIE non configurata"
    });
  }

  const cacheKey = "v147_nba_test";
  const cached = readCache(cacheKey);

  if (cached) {
    return sendJSON(res, 200, cached.data);
  }

  try {

    const target = new URL(
      "https://api.balldontlie.io/v1/games"
    );

    target.searchParams.append(
      "seasons[]", "2025"
    );

    target.searchParams.set(
      "per_page", "5"
    );

    const response = await fetch(target, {

      headers: {
        Authorization: nbaKey
      },

      signal: AbortSignal.timeout(15000)
    });

    if (!response.ok) {

      return sendJSON(res, response.status, {
        error: "BALLDONTLIE HTTP " +
          response.status
      });
    }

    const data = await response.json();

    if (!Array.isArray(data.data)) {

      throw new Error(
        "Risposta NBA non valida"
      );
    }

    const games = data.data.filter(g =>
      !g.postponed &&
      (
        g.status_state === "final" ||
        /^Final\b/i.test(g.status || "")
      ) &&
      Number.isFinite(g.home_team_score) &&
      Number.isFinite(g.visitor_team_score)
    );

    const quarterFields = [
      "home_q1", "home_q2",
      "home_q3", "home_q4",
      "visitor_q1", "visitor_q2",
      "visitor_q3", "visitor_q4"
    ];

    const quarters = games.filter(g =>
      quarterFields.every(k =>
        Number.isInteger(g[k]) &&
        g[k] >= 0
      )
    );

    const result = {
      connected: true,
      source: "BALLDONTLIE",
      season: "2025-2026",
      received: data.data.length,
      completed: games.length,
      withQuarters: quarters.length,
      nextCursor: data.meta?.next_cursor ?? null
    };

    writeCache(cacheKey, result);

    return sendJSON(res, 200, result);

  } catch (error) {

    return sendJSON(res, 503, {
      error: "Connessione NBA non disponibile"
    });
  }
}
      // V148 - NBA HISTORICAL IMPORT

if (url.pathname === "/api/nba/history") {

  const nbaKey =
    process.env.BALLDONTLIE_API_KEY;

  const season =
    url.searchParams.get("season");

  const cursor =
    url.searchParams.get("cursor");

  if (!["2025", "2026"].includes(season)) {
    return sendJSON(res, 400, {
      error: "Stagione NBA non valida"
    });
  }

  if (cursor !== null &&
      !/^\d{1,15}$/.test(cursor)) {
    return sendJSON(res, 400, {
      error: "Cursor NBA non valido"
    });
  }

  if (!nbaKey) {
    return sendJSON(res, 503, {
      error: "Chiave NBA non configurata"
    });
  }

  // V153 - NBA INCREMENTAL HISTORY

const from = url.searchParams.get("from");
const to = url.searchParams.get("to");

const day = value => {

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value || "")
  ) return NaN;

  const time =
    Date.parse(value + "T00:00:00Z");

  return Number.isFinite(time) &&
    new Date(time).toISOString()
      .slice(0, 10) === value
    ? time : NaN;
};

if (from !== null || to !== null) {

  const start = day(from);
  const end = day(to);

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end < start ||
    end - start > 6 * 86400000 ||
    to > new Date().toISOString().slice(0, 10)
  ) {

    return sendJSON(res, 400, {
      error: "Intervallo NBA non valido"
    });
  }
}

const cacheKey =
  "nba_v148_" + season + "_" +
  (from ?? "all") + "_" +
  (to ?? "all") + "_" +
  (cursor ?? "first");

  const cached = readCache(cacheKey);

  if (cached) {
    return sendJSON(res, 200, cached.data);
  }

  const now = Date.now();

  if (now < nbaHistoryNextAt) {
    return sendJSON(res, 429, {
      error: "Limite temporaneo NBA",
      retryAfter: Math.ceil(
        (nbaHistoryNextAt - now) / 1000
      )
    });
  }

  nbaHistoryNextAt = now + 15000;

  try {

    const target = new URL(
      "https://api.balldontlie.io/v1/games"
    );

    target.searchParams.append(
      "seasons[]", season
    );

    target.searchParams.set(
      "per_page", "100"
    );
// V153 - NBA DATE FILTER

if (from !== null) {

  target.searchParams.set(
    "start_date", from
  );

  target.searchParams.set(
    "end_date", to
  );
}
    if (cursor !== null) {
      target.searchParams.set(
        "cursor", cursor
      );
    }

    const response = await fetch(target, {
      headers: {
        Authorization: nbaKey
      },
      signal: AbortSignal.timeout(20000)
    });

    if (response.status === 429) {

      nbaHistoryNextAt =
        Date.now() + 60000;

      return sendJSON(res, 429, {
        error: "Limite NBA raggiunto"
      });
    }

    if (!response.ok) {
      return sendJSON(res, response.status, {
        error: "NBA HTTP " + response.status
      });
    }

    const data = await response.json();

    if (!Array.isArray(data.data)) {
      throw new Error("Archivio non valido");
    }

    const games = data.data.filter(g =>
      g.id != null &&
      String(g.season) === season &&
      !g.postponed &&
      (
        g.status_state === "final" ||
        /^Final\b/i.test(g.status || "")
      ) &&
      g.home_team?.id != null &&
      g.visitor_team?.id != null &&
      Number.isInteger(g.home_team_score) &&
      Number.isInteger(g.visitor_team_score) &&
      g.home_team_score > 0 &&
      g.visitor_team_score > 0
    );

    const result = {
      source: "BALLDONTLIE",
      season,
      received: data.data.length,
      completed: games.length,
      games,
      nextCursor:
        data.meta?.next_cursor ?? null
    };

    writeCache(cacheKey, result);

    return sendJSON(res, 200, result);

  } catch (error) {

    return sendJSON(res, 503, {
      error: "Recupero storico NBA fallito"
    });
  }
      }
      // V144 - REAL API BUDGET CHECK

if (url.pathname === "/api/status") {

  const sport = url.searchParams.get("refresh");

  if (sport === "basketball") {

    try {

      const response =
        await guardian.guardedRequest(
          sport,
          () => fetch(
            HOSTS[sport] + "/status",
            {
              headers: {
                "x-apisports-key": API_KEY
              },
              signal: AbortSignal.timeout(15000)
            }
          )
        );

      if (!response.ok) {
        throw new Error("Status API non disponibile");
      }

      const data = await response.json();

      const usage = data.response?.requests;

      const limit = usage?.limit_day;
      const used = usage?.current;

      if (
        Number.isInteger(limit) &&
        Number.isInteger(used) &&
        limit > 0 &&
        used >= 0
      ) {

        guardian.updateQuota(
          sport,
          new Headers({
            "x-ratelimit-requests-limit":
              String(limit),

            "x-ratelimit-requests-remaining":
              String(Math.max(0, limit - used))
          })
        );

      } else {
        throw new Error("Budget non disponibile");
      }

    } catch (error) {

      return sendJSON(res, 503, {
        error: "Verifica budget Basket non riuscita"
      });
    }
  }

  return sendJSON(res, 200, {
    sports: guardian.getAllStatus()
  });
}
// V160 - NBA TEAM REGISTRY
if (url.pathname === "/api/nba/teams") {

  const sport = "basketball";
  const league = url.searchParams.get("league");
  const season = url.searchParams.get("season");

  if (
    !league ||
    !/^\d{1,8}$/.test(league) ||
    !["2024-2025", "2025-2026", "2026-2027"]
      .includes(season)
  ) {
    return sendJSON(res, 400, {
      error: "Parametri NBA non validi"
    });
  }

  if (!API_KEY) {
    return sendJSON(res, 503, {
      error: "API non configurata"
    });
  }

  const key =
    "nba_teams_" + league + "_" + season;

  const cached = readCache(key);

  if (cached) {
    return sendJSON(res, 200, cached.data);
  }

  const target = new URL(
    HOSTS[sport] + "/teams"
  );

  target.searchParams.set("league", league);
  target.searchParams.set("season", season);

  const response =
    await guardian.guardedRequest(
      sport,
      () => fetch(target, {
        headers: {
          "x-apisports-key": API_KEY
        },
        signal: AbortSignal.timeout(15000)
      })
    );

  if (!response.ok) {
    throw new Error("NBA Teams HTTP " + response.status);
  }

  const data = await response.json();

  if (
    Object.keys(data.errors || {}).length ||
    !Array.isArray(data.response)
  ) {
    throw new Error("NBA Teams: risposta API non valida");
  }

  const teams = data.response
    .filter(t =>
      Number.isInteger(t.id) &&
      typeof t.name === "string"
    )
    .map(t => ({
      id: t.id,
      name: t.name
    }));

  const result = {
    source: "API-SPORTS",
    league,
    season,
    teams,
    count: teams.length
  };

  if (teams.length) {
    writeCache(key, result);
  }

  return sendJSON(res, 200, result);
}
      if (url.pathname === "/api/nba/player-test") {

  const date = new Date(Date.now() - 86400000)
    .toISOString().slice(0, 10);

  const result = await getGames("basketball", date);

  const game = result.games.find(g =>
    String(g.league?.name || "").toUpperCase() === "NBA" &&
    ["FT", "AOT"].includes(g.status?.short)
  );

  if (!game) {
    return sendJSON(res, 200, {
      message: "Nessuna partita NBA conclusa disponibile"
    });
  }

  const target = new URL(
    HOSTS.basketball + "/games/statistics/players"
  );

  target.searchParams.set("id", String(game.id));

  const response = await guardian.guardedRequest(
    "basketball",
    () => fetch(target, {
      headers: {
        "x-apisports-key": API_KEY
      },
      signal: AbortSignal.timeout(15000)
    })
  );

  if (!response.ok) {
    return sendJSON(res, 200, {
      message: "API HTTP " + response.status
    });
  }

  const data = await response.json();

  if (Object.keys(data.errors || {}).length) {
    return sendJSON(res, 200, {
      message: "Statistiche giocatori non disponibili"
    });
  }

  return sendJSON(res, 200, {
    game: game.id,
    players: data.response?.length || 0,
    sample: (data.response || []).slice(0, 3)
  });
    }
      if (url.pathname === "/api/nba/player-history") {

  const ids = [...new Set(
    String(url.searchParams.get("ids") || "")
      .split("-")
  )].sort();

  if (
    ids.length !== 1 ||
    !ids.every(id => /^[1-9]\d{0,12}$/.test(id))
  ) {
    return sendJSON(res, 400, {
      error: "ID partite non validi"
    });
  }

  const key = "nba_players_" + ids.join("-");
  const cached = readCache(key);

  if (cached) {
    return sendJSON(res, 200, cached.data);
  }

  const target = new URL(
    HOSTS.basketball + "/games/statistics/players"
  );

  target.searchParams.set("id", ids[0]);

  const response = await guardian.guardedRequest(
    "basketball",
    () => fetch(target, {
      headers: {
        "x-apisports-key": API_KEY
      },
      signal: AbortSignal.timeout(20000)
    })
  );

  const data = await response.json();

  if (!response.ok ||
      Object.keys(data.errors || {}).length ||
      !Array.isArray(data.response)) {
    let detail = JSON.stringify(data.errors || {});

for (const secret of [API_KEY, ACCESS_TOKEN]) {
  if (secret) {
    detail = detail.split(secret).join("[REDACTED]");
  }
}

return sendJSON(res, 502, {
  error: "HTTP " + response.status +
    " | " + detail.slice(0, 300)
});
  }

  const rows = data.response.map(r => ({
    gameId: String(r.game?.id || ""),
    teamId: String(r.team?.id || ""),
    playerId: String(r.player?.id || ""),
    name: r.player?.name || "",
    minutes: r.minutes,
    points: r.points,
    assists: r.assists,
    rebounds: r.rebounds?.total
  })).filter(r =>
    ids.includes(r.gameId) &&
    r.teamId && r.playerId && r.name &&
    [r.points, r.assists, r.rebounds]
      .every(v => Number.isInteger(v) && v >= 0)
  );

  const result = {
    games: ids,
    players: rows
  };

  if (rows.length) writeCache(key, result);

  return sendJSON(res, 200, result);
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

      if (url.pathname === "/api/history") {

                const sport =
          url.searchParams.get("sport") ||
          "basketball";

        const league =
          url.searchParams.get("league");

        const season =
          url.searchParams.get("season");

        const validSeason =
          sport === "basketball"
            ? /^\d{4}(-\d{4})?$/
            : /^\d{4}$/;

        if (
          !validSport(sport) ||
          !league ||
          !/^\d{1,8}$/.test(league) ||
          !season ||
          !validSeason.test(season)
        ) {
          return sendJSON(res, 400, {
            error:
              "Sport, campionato o stagione non validi"
          });
        }

        if (!API_KEY) {
          return sendJSON(res, 503, {
            error: "API non configurata"
          });
        }

        const key =
          "history_" + sport +
          "_" + league + "_" + season;

        const cached = readCache(key);

        if (cached) {

          return sendJSON(res, 200, {
            source: "cache",
            games: cached.data,
            savedAt: cached.savedAt,
            quota: guardian.getStatus(sport)
          });
        }

        const target = new URL(
          HOSTS[sport] + "/games"
        );

        target.searchParams.set(
          "league", league
        );

        target.searchParams.set(
          "season", season
        );

        const response =
          await guardian.guardedRequest(
            sport,
            () => fetch(target, {
              headers: {
                "x-apisports-key": API_KEY
              },
              signal:
                AbortSignal.timeout(20000)
            })
          );

        if (!response.ok) {

          return sendJSON(res, 503, {
            error: "Errore storico API",
            status: response.status
          });
        }

        const data = await response.json();

          if (
          data.errors &&
          Object.keys(data.errors).length
        ) {

          const details = Object.entries(
            data.errors
          ).map(([key, value]) => {

            let message = String(value);

            for (const secret of [
              API_KEY,
              ACCESS_TOKEN
            ]) {
              if (secret) {
                message = message
                  .split(secret)
                  .join("[PROTETTO]");
              }
            }

            return key + ": " +
              message.slice(0, 300);

          }).join(" | ");

          return sendJSON(res, 422, {
            error:
              sport + " | Stagione " +
              season + " | " + details
          });
          }

        if (!Array.isArray(data.response)) {

          return sendJSON(res, 503, {
            error: "Risposta storica non valida"
          });
        }

                const games = data.response.filter(
          game => {

            const status =
              game.status?.short;

            const time =
              Date.parse(game.date);

            const validStatuses =
              sport === "hockey"
                ? ["FT", "AOT", "AP"]
                : sport === "basketball"
                  ? ["FT", "AOT"]
                  : ["FT"];

            const home =
              sport === "hockey"
                ? game.scores?.home
                : game.scores?.home?.total;

            const away =
              sport === "hockey"
                ? game.scores?.away
                : game.scores?.away?.total;

            return (
              validStatuses.includes(status) &&
              Number.isFinite(time) &&
              time < Date.now() &&
              Number.isInteger(home) &&
              Number.isInteger(away) &&
              home >= 0 &&
              away >= 0
            );
          }
        );

        writeCache(key, games);

        return sendJSON(res, 200, {
          source: "api",
          games,
          savedAt: Date.now(),
          quota: guardian.getStatus(sport)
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
        // V182 - NBA CLOUD CONNECTION
    (async () => {
      try {
                const url = (process.env.SUPABASE_URL || "").trim();
        const key = (process.env.SUPABASE_SECRET_KEY || "").trim();

        if (!url) {
          return console.log("V182: URL MANCANTE");
        }

        if (!key) {
          return console.log("V182: CHIAVE MANCANTE");
        }

        if (!key.startsWith("sb_secret_")) {
          return console.log("V182: CHIAVE NON VALIDA");
        }

        let base;
        try {
          base = new URL(url);
        } catch {
          return console.log("V182: URL NON VALIDO");
        }

        if (
          base.protocol !== "https:" ||
          !base.hostname.endsWith(".supabase.co")
        ) {
          return console.log("V182: DOMINIO NON VALIDO");
        }

        console.log("V182: CONFIGURAZIONE OK");

        const response = await fetch(
          new URL(
            "/rest/v1/v6_nba_archive?select=archive_key&limit=1",
            base
          ),
          {
            headers: { apikey: key },
            redirect: "error",
            signal: AbortSignal.timeout(15000)
          }
        );

        console.log(response.ok
          ? "V182 NBA CLOUD: CONNESSIONE OK"
          : "V182 NBA CLOUD: HTTP " + response.status);
      } catch {
        console.log("V182 NBA CLOUD: CONNESSIONE FALLITA");
      }
    })();
  }
);
