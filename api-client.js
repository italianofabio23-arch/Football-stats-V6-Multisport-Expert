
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

    return true;
  }

  function hasToken() {

    return accessToken.length > 0;
  }

  function clearToken() {

    accessToken = "";

    try {

      localStorage.removeItem(
        TOKEN_STORAGE
      );

    } catch {}
  }
  

  async function request(path) {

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
          method: "GET",

          headers: {
            Authorization:
              "Bearer " + accessToken
          },

          cache: "no-store",

          signal: controller.signal
        }
      );

      if (response.status === 401) {

        clearToken();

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

  async function getStatus() {

    return request("/api/status");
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

  
  
  async function getBasketArchive(days = 7) {

    days = Math.min(
      7,
      Math.max(1, Math.floor(Number(days) || 7))
    );

    const archive = new Map();
    const report = [];

    let requests = 0;
    let cachedDays = 0;
    let errors = 0;

    for (let i = 1; i <= days; i++) {

      const day = new Date();

      day.setUTCDate(
        day.getUTCDate() - i
      );

      const date =
        day.toISOString().slice(0, 10);

      const key =
        "basket_daily_history_" + date;

      let cached = null;
      let games = null;

      try {

        cached = await SMART_CACHE.load(key);

      } catch {}

      if (
        Array.isArray(cached?.data?.games)
      ) {

        const maxAge = i <= 2
          ? 6 * 3600000
          : 7 * 86400000;

        if (
          Date.now() - cached.updatedAt <
          maxAge
        ) {

          games = cached.data.games;
          cachedDays++;
        }
      }

      if (games === null) {

        try {

          requests++;

          const data = await getGames(
            "basketball",
            date
          );

          if (!Array.isArray(data.games)) {

            throw new Error(
              "Risposta storica non valida"
            );
          }

          games = data.games.filter(game =>

            game.id != null &&

            ["FT", "AOT"].includes(
              game.status?.short
            ) &&

            Number.isFinite(
              game.scores?.home?.total
            ) &&

            Number.isFinite(
              game.scores?.away?.total
            )
          );

          try {

            await SMART_CACHE.save(
              key,
              { date, games }
            );

          } catch (error) {

            console.warn(
              "Archivio non salvato",
              date
            );
          }

        } catch (error) {

          errors++;

          report.push(
            date + ": " + error.message
          );

          games = cached?.data?.games || [];
        }
      }

      for (const game of games) {

        archive.set(
          String(game.id),
          game
        );
      }
    }

    return {
      games: [...archive.values()],
      requests,
      cachedDays,
      errors,
      report
    };
  }

  let archivePromise = null;
  let archiveTime = 0;

  async function getBasketHistory(
    league,
    season
  ) {

    if (
      !archivePromise ||
      Date.now() - archiveTime > 300000
    ) {

      archiveTime = Date.now();

      archivePromise =
        getBasketArchive(7);
    }

    const data = await archivePromise;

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

  return Object.freeze({
    setToken,
    hasToken,
    clearToken,
    getStatus,
    getGames,
    getBasketHistory,
    getBasketArchive
  });
    
        

})();
  
