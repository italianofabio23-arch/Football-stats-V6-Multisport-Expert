
"use strict";

const API_CLIENT = (() => {

  const BASE_URL =
    "https://football-stats-v6-multisport-expert.onrender.com";

  const SPORTS = [
    "basketball",
    "hockey",
    "baseball"
  ];

  
  const TOKEN_STORAGE =
    "v6_multisport_access_token_v1";

  function loadToken() {

    try {

      return localStorage.getItem(
        TOKEN_STORAGE
      ) || "";

    } catch {

      return "";
    }
  }

  let accessToken = loadToken();

  function setToken(token) {

    accessToken =
      String(token || "").trim();

    if (!accessToken) {
      return false;
    }

    try {

      localStorage.setItem(
        TOKEN_STORAGE,
        accessToken
      );

    } catch (error) {

      console.warn(
        "Salvataggio token non disponibile"
      );
    }

    SMART_CACHE.save(
  TOKEN_STORAGE,
  { token: accessToken }
).catch(error => {
  console.warn("V135 Token Backup:", error);
});

return true;
  }

  function hasToken() {

    return accessToken.length > 0;
  }

  
  let persistenceRequested = false;

  async function restoreToken() {

    if (hasToken()) return true;

    try {

      const record =
        await SMART_CACHE.load(
          TOKEN_STORAGE
        );

      const token =
        record?.data?.token;

      if (
        typeof token === "string" &&
        token.trim()
      ) {

        return setToken(token);
      }

    } catch {}

    return false;
  }

  async function clearToken() {

    accessToken = "";

    try {

      localStorage.removeItem(
        TOKEN_STORAGE
      );

    } catch {}

    try {

      await SMART_CACHE.save(
        TOKEN_STORAGE,
        { token: "" }
      );

    } catch {}
  }
  
  

    async function request(path, payload = undefined) {

    if (!hasToken()) {

      throw new Error(
        "Token di accesso non configurato."
      );
    }

    const controller =
      new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      90000
    );

    try {

      const response = await fetch(
        BASE_URL + path,
        {
                    method: payload === undefined ? "GET" : "POST",

          headers: {
            Authorization: "Bearer " + accessToken,
            ...(payload === undefined ? {} : {
              "Content-Type": "application/json"
            })
          },

          body: payload === undefined
            ? undefined
            : JSON.stringify(payload),

          cache: "no-store",

          signal: controller.signal
        }
      );

      if (response.status === 401) {

        console.warn("V135: autenticazione rifiutata, token conservato.");

        throw new Error(
          "Token di accesso non valido."
        );
      }

      const data = await response.json();

      if (!response.ok) {

        throw new Error(
          data.error ||
          "Errore HTTP " + response.status
        );
      }

      return data;

    } catch (error) {

      if (error.name === "AbortError") {

        throw new Error(
          "Server non raggiungibile entro il limite."
        );
      }

      throw error;

    } finally {

      clearTimeout(timeout);
    }
  }

  
  // V144 - REAL BUDGET CONNECTION

async function getStatus(refresh = null) {

  const endpoint =
    refresh === "basketball"
      ? "/api/status?refresh=basketball"
      : "/api/status";

  const data = await request(endpoint);

    if (Array.isArray(data.sports)) {

      try {

        localStorage.setItem(
          TOKEN_STORAGE,
          accessToken
        );

      } catch {}

      try {

        await SMART_CACHE.save(
          TOKEN_STORAGE,
          { token: accessToken }
        );

      } catch {}

      if (!persistenceRequested) {

        persistenceRequested = true;

        try {

          await navigator.storage?.persist?.();

        } catch {}
      }
    }

    return data;
  }
  

  async function getGames(sport, date) {

    if (!SPORTS.includes(sport)) {

      throw new Error(
        "Sport non valido."
      );
    }

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {

      throw new Error(
        "Data non valida."
      );
    }

    const params = new URLSearchParams({
      sport,
      date
    });

    return request(
      "/api/games?" + params.toString()
    );
  }

  
  
  
  
  async function getSportArchive(
    sport,
        days = 60,
    allowFetch = true,
backfillLimit = 0
  ) {

    if (!SPORTS.includes(sport)) {
      throw new Error("Sport non valido");
    }

    days = Math.min(
      60,
      Math.max(1, Math.floor(Number(days) || 60))
    );

    const finished = {
      basketball: ["FT", "AOT"],
      hockey: ["FT", "AOT", "AP"],
      baseball: ["FT"]
    };

    const prefixes = {
      basketball: "basket_daily_history_",
      hockey: "hockey_daily_history_",
      baseball: "baseball_daily_history_"
    };

    const archive = new Map();
    const report = [];
    const now = new Date();

    let requests = 0;
    let cachedDays = 0;
    let errors = 0;
    let missingDays = 0;

    for (let i = 1; i <= days; i++) {

      const day = new Date(now);

      day.setUTCDate(
        day.getUTCDate() - i
      );

      const date =
        day.toISOString().slice(0, 10);

      const key =
        prefixes[sport] + date;

      let cached = null;
      let games = null;

      try {

        cached = await SMART_CACHE.load(key);

      } catch {}

      
      const hasCache =
        Array.isArray(cached?.data?.games);

      if (hasCache) {

        games = cached.data.games;
        cachedDays++;
      }

      const refreshTime = new Date(now);

      refreshTime.setUTCHours(
        16, 0, 0, 0
      );

      const needsRefresh =

        hasCache &&

        now.getTime() >=
          refreshTime.getTime() &&

        Number(cached.updatedAt || 0) <
          refreshTime.getTime();

      if (

        // V145 - FREE PLAN HISTORY PROTECTION

i === 1 &&

        allowFetch &&

        (!hasCache || needsRefresh)

      ) {

        try {

          requests++;

          const data =
            await getGames(sport, date);

          if (!Array.isArray(data.games)) {

            throw new Error(
              "Risposta storica non valida"
            );
          }

          const freshGames =
            data.games.filter(game => {

              if (

                game?.id == null ||

                game.teams?.home?.id == null ||

                game.teams?.away?.id == null ||

                !finished[sport].includes(
                  game.status?.short
                )

              ) return false;

              if (
                sport === "basketball"
              ) {

                return Number.isFinite(
                  game.scores?.home?.total
                ) && Number.isFinite(
                  game.scores?.away?.total
                );
              }

              return true;
            });

          const merged = new Map();

          for (
            const game of games || []
          ) {

            merged.set(
              String(game.id),
              game
            );
          }

          for (
            const game of freshGames
          ) {

            merged.set(
              String(game.id),
              game
            );
          }

          games = [...merged.values()];

          await SMART_CACHE.save(

            key,

            { date, games }

          );

          report.push(

            date + ": " +

            games.length +

            " risultati complessivi"

          );

        } catch (error) {

          errors++;

          report.push(

            date + ": " +

            error.message

          );
        }
      }
      

      if (!Array.isArray(games)) {

        missingDays++;
        continue;
      }

      for (const game of games) {

        archive.set(
          String(game.id),
          game
        );
      }
    }

    report.push(
      "Giorni non disponibili: " +
      missingDays
    );

    return {
      sport,
      games: [...archive.values()],
      requests,
      cachedDays,
      errors,
      missingDays,
      report
    };
  }

  async function getBasketArchive(days = 60) {

    return getSportArchive(
      "basketball",
      days
    );
  }

  async function getBasketHistory(
    league,
    season
  ) {

    const data =
      await getBasketArchive(60);

    return {
      ...data,
      games: data.games.filter(game =>

        String(game.league?.id) ===
        String(league) &&

        String(game.league?.season) ===
        String(season)
      )
    };
  }
  // MULTISPORT SMART SEASON CACHE 1.0

  async function getSeasonHistory(
    sport,
    league,
    season,
    maxAgeHours = 6
  ) {

    if (
      !SPORTS.includes(sport) ||
      !/^\d{1,8}$/.test(String(league)) ||
      !/^\d{4}(-\d{4})?$/.test(String(season))
    ) {
      throw new Error(
        "Parametri storico non validi"
      );
    }

    const key =
      "season_history_v1_" +
      sport + "_" +
      league + "_" + season;

    try {

      const saved =
        await SMART_CACHE.load(key);

      if (
        saved &&
        Date.now() - saved.updatedAt <
          maxAgeHours * 3600000 &&
        Array.isArray(saved.data?.games) &&
        saved.data.games.length > 0
      ) {

        return {
          sport,
          league,
          season,
          games: saved.data.games,
          source: "local-cache",
          requests: 0
        };
      }

    } catch (error) {

      console.warn("Season Cache:", error);
    }

    const params = new URLSearchParams({
      sport,
      league: String(league),
      season: String(season)
    });

    const data = await request(
      "/api/history?" + params.toString()
    );

    if (!Array.isArray(data.games)) {

      throw new Error(
        "Archivio storico non valido"
      );
    }

    const games = [...new Map(
      data.games.filter(g =>
        g.id != null &&
        String(g.league?.id) ===
          String(league) &&
        String(
          g.league?.season ?? g.season
        ) === String(season)
      ).map(g => [String(g.id), g])
    ).values()];

    if (games.length > 0) {

      try {

        await SMART_CACHE.save(key, {
          games,
          sport,
          league,
          season
        });

      } catch (error) {

        console.warn("Season Save:", error);
      }
    }

    return {
      sport,
      league,
      season,
      games,
      source: data.source || "server",
      requests: 1
    };
  }
  
  // SMART LEARNING 4.0
  // Unificazione archivi storici

  async function getAllArchives(
    days = 60,
    allowFetch = true
  ) {

    const archives = {};

    let seasons = [];

    try {

      seasons =
        await SMART_CACHE.loadSeasonArchives();

    } catch (error) {

      console.warn(
        "Smart Learning 4.0:",
        error
      );
    }
    // V153 - NBA DAILY ARCHIVE INTEGRATION

try {

  const saved = await SMART_CACHE.load(
    "nba_bdl_daily_v153_2026"
  );

  const data = saved?.data;

  if (
    data?.sport === "basketball" &&
    data.source === "BALLDONTLIE" &&
    data.season === "2026" &&
    Number.isFinite(data.validatedAt) &&
    Array.isArray(data.games)
  ) {

    const games = data.games.filter(g =>

      g?.source === "BALLDONTLIE" &&

      /^bdl_\d+$/.test(String(g.id)) &&

      g.league?.season === "2026-2027" &&

      String(g.league?.name)
        .trim().toUpperCase() === "NBA" &&

      ["FT", "AOT"].includes(
        g.status?.short
      )
    );

    seasons.push({
      ...data,
      games
    });

    console.info(
      "V153 NBA aggiornamenti:",
      games.length
    );
  }

} catch (error) {

  console.warn(
    "V153 NBA archivio:",
    error.message
  );
}
// V151 - NBA VALIDATED ARCHIVE

for (const year of ["2025", "2026"]) {

  try {

    const saved = await SMART_CACHE.load(
      "nba_bdl_valid_v150_" + year
    );

    const data = saved?.data;

    if (
      data?.source !== "BALLDONTLIE" ||
      data.sport !== "basketball" ||
      data.season !== year ||
      !Number.isFinite(data.validatedAt) ||
      !Array.isArray(data.games)
    ) continue;

    const games = data.games.filter(g =>

      g?.source === "BALLDONTLIE" &&

      /^bdl_\d+$/.test(String(g.id)) &&

      g.league?.season ===
        year + "-" + (Number(year) + 1) &&

      String(g.league?.name)
        .trim().toUpperCase() === "NBA" &&

      ["FT", "AOT"].includes(
        g.status?.short
      )
    );

    seasons.push({
      ...data,
      games
    });

    console.info(
      "V151 NBA validata:",
      year,
      games.length
    );

  } catch (error) {

    console.warn(
      "V151 archivio NBA:",
      year,
      error.message
    );
  }
}
    for (const sport of SPORTS) {

      const recent =
        await getSportArchive(
          sport,
          days,
        allowFetch && sport === "basketball"
        );

      const merged = new Map();

      for (const game of recent.games) {

        if (game.id != null) {
          merged.set(String(game.id), game);
        }
      }

      for (const season of seasons) {

        if (season.sport !== sport) continue;

        for (const game of season.games) {

          if (game.id != null) {

            const id = String(game.id);

            if (!merged.has(id)) {
              merged.set(id, game);
            }
          }
        }
      }

      // V148 - NBA CROSS SOURCE DEDUP

let games = [...merged.values()];

if (sport === "basketball") {

  const isNBA = game =>
    String(game.league?.name)
      .trim().toUpperCase() === "NBA";

  const pairKey = game => {

    const home = game.teams?.home?.id;
    const away = game.teams?.away?.id;

    return home == null || away == null
      ? null
      : String(home) + "|" + String(away);
  };

  const native = new Map();

  for (const game of games) {

    if (
      !isNBA(game) ||
      game.source === "BALLDONTLIE"
    ) continue;

    const key = pairKey(game);
    const time = Date.parse(game.date);

    if (!key || !Number.isFinite(time)) {
      continue;
    }

    if (!native.has(key)) {
      native.set(key, []);
    }

    native.get(key).push(time);
  }

  let duplicates = 0;

  games = games.filter(game => {

    if (
      !isNBA(game) ||
      game.source !== "BALLDONTLIE"
    ) return true;

    const key = pairKey(game);
    const time = Date.parse(game.date);

    if (!key || !Number.isFinite(time)) {
      return false;
    }

    const duplicate =
      (native.get(key) || []).some(
        other =>
          Math.abs(other - time)
            <= 12 * 3600000
      );

    if (duplicate) duplicates++;

    return !duplicate;
  });

  console.info(
    "V148 NBA duplicati esclusi:",
    duplicates
  );
}

archives[sport] = {
  ...recent,
  games
};

      console.info(
        "SMART LEARNING 4.0",
        sport,
        "Archivio:",
        merged.size
      );
    }

    return archives;
  }
  

  return Object.freeze({
    setToken,
    hasToken,
    restoreToken,
    clearToken,
    getStatus,
    // V147 - NBA API TEST
testNBA: () => request("/api/nba/test"),
    testNBAPlayers: () => request("/api/nba/player-test"),
    getNBAPlayerHistory: ids => request(
  "/api/nba/player-history?ids=" +
  encodeURIComponent(ids.join("-"))
),
    testNCAA: () => request("/api/ncaa/test"),
    getNCAATeams: () => request("/api/ncaa/teams"),
    getNCAAHistory: (from, to) => {
  const params = new URLSearchParams({
    from, to
  });

  return request(
    "/api/ncaa/history?" + params.toString()
  );
},
    // V148 - NBA HISTORY CLIENT
    // V160 - NBA TEAM REGISTRY CLIENT
    getNBATeams: (league, season) => {

      const params = new URLSearchParams({
        league: String(league),
        season: String(season)
      });

      return request(
        "/api/nba/teams?" + params.toString()
      );
    },
getNBAHistory: (season, cursor = null) => {

  const year = String(season);

  if (!["2025", "2026"].includes(year)) {
    throw new Error(
      "Stagione NBA non valida"
    );
  }

  const params = new URLSearchParams({
    season: year
  });

  if (cursor !== null) {

    if (!/^\d{1,15}$/.test(String(cursor))) {
      throw new Error(
        "Cursor NBA non valido"
      );
    }

    params.set("cursor", String(cursor));
  }

  return request(
    "/api/nba/history?" + params.toString()
  );
},
    // V153 - NBA DAILY HISTORY CLIENT

getNBARecent: (
  season, from, to, cursor = null
) => {

  const year = String(season);

  if (!["2025", "2026"].includes(year)) {
    throw new Error(
      "Stagione NBA non valida"
    );
  }

  const params = new URLSearchParams({
    season: year,
    from: String(from),
    to: String(to)
  });

  if (cursor !== null) {

    if (!/^\d{1,15}$/.test(String(cursor))) {
      throw new Error(
        "Cursor NBA non valido"
      );
    }

    params.set(
      "cursor", String(cursor)
    );
  }

  return request(
    "/api/nba/history?" +
    params.toString()
  );
},
    getGames,
    getBasketHistory,
    getBasketArchive,
        getSportArchive,
    getSeasonHistory,
        getAllArchives,
    getNBACloud: () =>
      request("/api/nba/cloud"),
    saveNBACloud: (key, payload) =>
      request("/api/nba/cloud", { key, payload })
  });
  
    
        

})();
  
