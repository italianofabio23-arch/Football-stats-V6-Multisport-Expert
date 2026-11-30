
"use strict";

const BASKET_ENGINE = (() => {

  const MIN_SAMPLE = 10;

  function validScore(value) {

    return typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0;
  }

  function average(values) {

    const valid = values.filter(validScore);

    if (!valid.length) return null;

    return Number(
      (
        valid.reduce((a, b) => a + b, 0) /
        valid.length
      ).toFixed(2)
    );
  }

  function sumScores(...values) {

    return values.every(validScore)
      ? values.reduce((a, b) => a + b, 0)
      : null;
  }

  function frequency(values, condition) {

    const valid = values.filter(validScore);

    if (!valid.length) return null;

    const hits = valid.filter(condition).length;

    return {
      hits,
      sample: valid.length,
      percentage: Number(
        (hits / valid.length * 100).toFixed(1)
      )
    };
  }

  function prepareHistory(games, cutoff) {

    if (!Array.isArray(games)) return [];

    const unique = new Map();

    games.forEach(game => {

      if (!game || game.id == null) return;

      if (
        !["FT", "AOT"].includes(
          game.status?.short
        )
      ) return;

      const date = Date.parse(game.date);

      if (
        !Number.isFinite(date) ||
        date >= cutoff
      ) return;

      if (
        !validScore(game.scores?.home?.total) ||
        !validScore(game.scores?.away?.total)
      ) return;

      unique.set(String(game.id), game);
    });

    return [...unique.values()].sort(
      (a, b) =>
        Date.parse(b.date) -
        Date.parse(a.date)
    );
  }

  function teamHistory(games, teamId, venue) {

    if (teamId == null) return [];

    return games.filter(game => {

      const home =
        String(game.teams?.home?.id) ===
        String(teamId);

      const away =
        String(game.teams?.away?.id) ===
        String(teamId);

      if (venue === "home") return home;
      if (venue === "away") return away;

      return home || away;

    }).map(game => {

      const home =
        String(game.teams.home.id) ===
        String(teamId);

      const own = home
        ? game.scores.home
        : game.scores.away;

      const opponent = home
        ? game.scores.away
        : game.scores.home;

      return {
        scored: own.total,
        conceded: opponent.total,

        total:
          own.total + opponent.total,

        won: own.total > opponent.total
          ? 1 : 0,

        q1: own.quarter_1,
        q2: own.quarter_2,
        q3: own.quarter_3,
        q4: own.quarter_4,

        totalQ1: sumScores(
          own.quarter_1,
          opponent.quarter_1
        ),

        totalQ2: sumScores(
          own.quarter_2,
          opponent.quarter_2
        ),

        totalQ3: sumScores(
          own.quarter_3,
          opponent.quarter_3
        ),

        totalQ4: sumScores(
          own.quarter_4,
          opponent.quarter_4
        ),

        firstHalf: sumScores(
          own.quarter_1,
          own.quarter_2,
          opponent.quarter_1,
          opponent.quarter_2
        ),

        secondHalf: sumScores(
          own.quarter_3,
          own.quarter_4,
          opponent.quarter_3,
          opponent.quarter_4
        )
      };
    });
  }

  function summarize(history, limit = 20) {

    const rows = history.slice(0, limit);

    function values(key) {
      return rows.map(row => row[key]);
    }

    const halves = rows
      .filter(row =>
        validScore(row.firstHalf) &&
        validScore(row.secondHalf)
      );

    const secondHalfHigher =
      halves.map(row =>
        row.secondHalf > row.firstHalf
          ? 1 : 0
      );

    return {
      sample: rows.length,

      pointsFor: average(
        values("scored")
      ),

      pointsAgainst: average(
        values("conceded")
      ),

      totalPoints: average(
        values("total")
      ),

      winRate: frequency(
        values("won"),
        value => value === 1
      ),

      firstHalf: average(
        values("firstHalf")
      ),

      secondHalf: average(
        values("secondHalf")
      ),

      quarters: {
        q1: average(values("totalQ1")),
        q2: average(values("totalQ2")),
        q3: average(values("totalQ3")),
        q4: average(values("totalQ4"))
      },

      morePointsSecondHalf: frequency(
        secondHalfHigher,
        value => value === 1
      ),

      completeHalfSample: halves.length
    };
  }

  function analyze(match, games) {

    if (
      !match ||
      match.sport !== "basketball"
    ) return null;

    const kickoff = Date.parse(match.date);

    if (
      !Number.isFinite(kickoff) ||
      match.homeId == null ||
      match.awayId == null
    ) return null;

    const history = prepareHistory(
      games,
      Math.min(kickoff, Date.now())
    );

    const home = teamHistory(
      history,
      match.homeId
    );

    const away = teamHistory(
      history,
      match.awayId
    );

    const homeVenue = teamHistory(
      history,
      match.homeId,
      "home"
    );

    const awayVenue = teamHistory(
      history,
      match.awayId,
      "away"
    );

    const h2h = homeHistoryH2H(
      history,
      match.homeId,
      match.awayId
    );

    return {
      sport: "basketball",

      matchId: match.id,

      sufficientData:
        home.length >= MIN_SAMPLE &&
        away.length >= MIN_SAMPLE,

      home: {
        last5: summarize(home, 5),
        last10: summarize(home, 10),
        last20: summarize(home, 20),
        atHome: summarize(homeVenue, 20)
      },

      away: {
        last5: summarize(away, 5),
        last10: summarize(away, 10),
        last20: summarize(away, 20),
        awayGames: summarize(awayVenue, 20)
      },

      h2h: summarize(h2h, 10),

      probability: null,

      analyzedAt:
        new Date().toISOString()
    };
  }

  function homeHistoryH2H(
    games,
    homeId,
    awayId
  ) {

    const direct = games.filter(game => {

      const h = String(game.teams?.home?.id);
      const a = String(game.teams?.away?.id);

      return (
        h === String(homeId) &&
        a === String(awayId)
      ) || (
        h === String(awayId) &&
        a === String(homeId)
      );
    });

    return teamHistory(direct, homeId);
  }

  return Object.freeze({
    analyze,
    summarize,
    prepareHistory,
    frequency
  });

})();
        
