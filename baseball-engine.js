
"use strict";

const BASEBALL_ENGINE = (() => {

  const MIN_SAMPLE = 10;

  function validScore(value) {

    return Number.isInteger(value) &&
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

  function frequency(values, condition) {

    const valid = values.filter(validScore);

    if (!valid.length) return null;

    const hits =
      valid.filter(condition).length;

    return {
      hits,
      sample: valid.length,
      percentage: Number(
        (hits / valid.length * 100)
          .toFixed(1)
      )
    };
  }

  function sumScores(...values) {

    return values.every(validScore)
      ? values.reduce((a, b) => a + b, 0)
      : null;
  }

  function prepareHistory(games, cutoff) {

    if (!Array.isArray(games)) {
      return [];
    }

    const unique = new Map();

    for (const game of games) {

      if (
        !game ||
        game.id == null ||
        game.teams?.home?.id == null ||
        game.teams?.away?.id == null
      ) continue;

      if (game.status?.short !== "FT") {
        continue;
      }

      const date = Date.parse(game.date);

      if (
        !Number.isFinite(date) ||
        date >= cutoff
      ) continue;

      if (
        !validScore(game.scores?.home?.total) ||
        !validScore(game.scores?.away?.total)
      ) continue;

      unique.set(String(game.id), game);
    }

    return [...unique.values()].sort(
      (a, b) =>
        Date.parse(b.date) -
        Date.parse(a.date)
    );
  }

  function teamHistory(
    games,
    teamId,
    venue
  ) {

    if (teamId == null) return [];

    return games.filter(game => {

      const home =
        String(game.teams.home.id) ===
        String(teamId);

      const away =
        String(game.teams.away.id) ===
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

      const innings = {};

      let ownKnown = 0;
      let oppKnown = 0;

      for (let i = 1; i <= 9; i++) {

        const a = own.innings?.[i];
        const b = opponent.innings?.[i];

        if (validScore(a)) ownKnown += a;
        if (validScore(b)) oppKnown += b;

        innings[i] = sumScores(a, b);
      }

      if (
        ownKnown > own.total ||
        oppKnown > opponent.total
      ) {

        for (let i = 1; i <= 9; i++) {
          innings[i] = null;
        }
      }

      const firstFive = sumScores(
        innings[1],
        innings[2],
        innings[3],
        innings[4],
        innings[5]
      );

      return {

        // V138 REST & RECOVERY
playedAt: game.date ?? null,

scored: own.total,

        conceded: opponent.total,

        total:
          own.total + opponent.total,

        won:
          own.total > opponent.total
            ? 1 : 0,
        lost: own.total < opponent.total
          ? 1 : 0,
        firstInning: innings[1],

        firstFive,

        innings,

        hitsFor:
          validScore(own.hits)
            ? own.hits
            : null,

        hitsAgainst:
          validScore(opponent.hits)
            ? opponent.hits
            : null,

        errors:
          validScore(own.errors)
            ? own.errors
            : null
      };
    });
  }

  function summarize(history, limit = 20) {

    const rows = history.slice(0, limit);

    function values(key) {
      return rows.map(row => row[key]);
    }

    const inningAverages = {};

    for (let i = 1; i <= 9; i++) {

      inningAverages[i] = average(
        rows.map(row => row.innings[i])
      );
    }

    return {

      sample: rows.length,

      runsFor: average(
        values("scored")
      ),

      runsAgainst: average(
        values("conceded")
      ),

      totalRuns: average(
        values("total")
      ),

      winRate: frequency(
        values("won"),
        v => v === 1
      ),
      lossRate: frequency(
        values("lost"),
        v => v === 1
      ),
      over65: frequency(
        values("total"),
        v => v >= 7
      ),

      over75: frequency(
        values("total"),
        v => v >= 8
      ),

      over85: frequency(
        values("total"),
        v => v >= 9
      ),

      over95: frequency(
        values("total"),
        v => v >= 10
      ),

      under75: frequency(
        values("total"),
        v => v <= 7
      ),

      under85: frequency(
        values("total"),
        v => v <= 8
      ),

      ...Object.fromEntries(
        [3, 4, 5].flatMap(line => [

          [
            "scoredAtLeast" + line,
            frequency(
              values("scored"),
              v => v >= line
            )
          ],

          [
            "concededAtLeast" + line,
            frequency(
              values("conceded"),
              v => v >= line
            )
          ]

        ])
      ),

      
      teamOver25: frequency(
        values("scored"),
        v => v >= 3
      ),

      teamOver35: frequency(
        values("scored"),
        v => v >= 4
      ),

      teamOver45: frequency(
        values("scored"),
        v => v >= 5
      ),

      firstInningAverage: average(
        values("firstInning")
      ),

      firstInningRun: frequency(
        values("firstInning"),
        v => v >= 1
      ),

      firstInningNoRun: frequency(
        values("firstInning"),
        v => v === 0
      ),

      firstFiveAverage: average(
        values("firstFive")
      ),

      firstFiveOver35: frequency(
        values("firstFive"),
        v => v >= 4
      ),

      firstFiveOver45: frequency(
        values("firstFive"),
        v => v >= 5
      ),

      hitsFor: average(
        values("hitsFor")
      ),

      hitsAgainst: average(
        values("hitsAgainst")
      ),

      errorsAverage: average(
        values("errors")
      ),

      innings: inningAverages,

      firstInningSample:
        values("firstInning")
          .filter(validScore).length,

      firstFiveSample:
        values("firstFive")
          .filter(validScore).length
    };
  }

  function analyze(match, games) {

    if (
      !match ||
      match.sport !== "baseball"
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

    const direct = history.filter(game => {

      const h =
        String(game.teams.home.id);

      const a =
        String(game.teams.away.id);

      return (
        h === String(match.homeId) &&
        a === String(match.awayId)
      ) || (
        h === String(match.awayId) &&
        a === String(match.homeId)
      );
    });

    return {

      sport: "baseball",

      matchId: match.id,
// V138 RECOVERY CONTEXT
restHours: {
  home: home[0]?.playedAt
    ? Math.round(
        (kickoff - Date.parse(home[0].playedAt))
        / 3600000
      )
    : null,

  away: away[0]?.playedAt
    ? Math.round(
        (kickoff - Date.parse(away[0].playedAt))
        / 3600000
      )
    : null
},
      sufficientData:
        home.length >= MIN_SAMPLE &&
        away.length >= MIN_SAMPLE,

      home: {

        last5: summarize(home, 5),

        last10: summarize(home, 10),

        last20: summarize(home, 20),

        atHome:
          summarize(homeVenue, 20)
      },

      away: {

        last5: summarize(away, 5),

        last10: summarize(away, 10),

        last20: summarize(away, 20),

        awayGames:
          summarize(awayVenue, 20)
      },

      h2h: summarize(
        teamHistory(
          direct,
          match.homeId
        ),
        10
      ),

      probability: null,

      analyzedAt:
        new Date().toISOString()
    };
  }

  return Object.freeze({
    analyze,
    summarize,
    prepareHistory,
    frequency
  });

})();
