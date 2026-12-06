
"use strict";

const SPORTS_DATA = (() => {

  function normalizeStatus(status) {

    const code = String(
      status?.short || ""
    ).toUpperCase();

    if (["NS", "TBD"].includes(code)) {
      return "scheduled";
    }

    if (
      ["FT", "AOT", "AP", "FIN", "AET"]
        .includes(code)
    ) {
      return "finished";
    }

    if (
      ["CANC", "ABD", "AWD", "WO"]
        .includes(code)
    ) {
      return "cancelled";
    }

    if (
      ["PST", "POST", "SUSP"]
        .includes(code)
    ) {
      return "postponed";
    }

    return "unknown";
  }

  function normalizeGame(sport, game) {

    if (!game || game.id == null) {
      return null;
    }

    const home =
      game.teams?.home;

    const away =
      game.teams?.away;

    if (!home?.name || !away?.name) {
      return null;
    }

    const date = game.timestamp
      ? new Date(
          Number(game.timestamp) * 1000
        )
      : new Date(game.date);

    if (
      !Number.isFinite(date.getTime())
    ) {
      return null;
    }

    return {
      id: sport + "_" + game.id,

      apiId: game.id,

      sport,

      date: date.toISOString(),

      league:
        game.league?.name || "",

      leagueId:
        game.league?.id || null,

      season:
        game.league?.season ||
        game.season || null,
// V138 MATCH CONTEXT
stage: game.stage ?? game.league?.stage ?? null,

round: game.round ?? game.league?.round ?? null,
      country:
        game.country?.name ||
        game.league?.country || "",

      home: home.name,

      away: away.name,

      homeId: home.id || null,

      awayId: away.id || null,

      homeLogo: home.logo || "",

      awayLogo: away.logo || "",

      status: normalizeStatus(
        game.status
      ),

      rawStatus:
        game.status?.short || "",

      scores: game.scores || null,

      periods: game.periods || null,

      anomaly: null,

      probability: null,

      reliability: null,

      fetchedAt:
        new Date().toISOString()
    };
  }

  function normalizeGames(sport, games) {

    if (!Array.isArray(games)) {
      return [];
    }

    return games
      .map(game =>
        normalizeGame(sport, game)
      )
      .filter(Boolean);
  }

  function mergeMatches(oldList, newList) {

    const records = new Map();

    for (const match of oldList || []) {

      if (match?.id) {
        records.set(match.id, match);
      }
    }

    for (const match of newList || []) {

      if (match?.id) {
        records.set(match.id, match);
      }
    }

    return [...records.values()]
      .sort(
        (a, b) =>
          Date.parse(a.date) -
          Date.parse(b.date)
      );
  }

  return Object.freeze({
    normalizeGame,
    normalizeGames,
    normalizeStatus,
    mergeMatches
  });

})();
