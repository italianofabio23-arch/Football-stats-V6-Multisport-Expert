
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

  
  async function getBasketHistory(
    league,
    season
  ) {

    league = String(league);
    season = String(season);

    if (
      !/^\d{1,8}$/.test(league) ||
      !/^\d{4}(-\d{4})?$/.test(season)
    ) {
      throw new Error(
        "Campionato o stagione non validi"
      );
    }

    const key =
      "basket_history_" +
      league + "_" + season;

    let cached = null;

    try {

      cached = await SMART_CACHE.load(key);

    } catch {}

    if (
      cached &&
      Array.isArray(cached.data?.games) &&
      Date.now() - cached.updatedAt <
        12 * 60 * 60 * 1000
    ) {

      return {
        ...cached.data,
        source: "local-cache"
      };
    }

    const params = new URLSearchParams({
      league,
      season
    });

    const data = await request(
      "/api/history?" + params.toString()
    );

    if (!Array.isArray(data.games)) {

      throw new Error(
        "Storico Basket non valido"
      );
    }

    try {

      await SMART_CACHE.save(key, data);

    } catch (error) {

      console.warn(
        "Storico non salvato:", error
      );
    }

    return data;
  }

  return Object.freeze({
    setToken,
    hasToken,
    clearToken,
    getStatus,
    getGames,
    getBasketHistory
  });
        

})();
  
