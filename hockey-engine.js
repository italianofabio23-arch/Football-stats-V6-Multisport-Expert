
"use strict";

const HOCKEY_ENGINE = (() => {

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

    const valid = values.filter(
      value => value !== null &&
        value !== undefined
    );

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

  function parsePeriod(value) {

    if (typeof value !== "string") {
      return null;
    }

    const match = value.match(
      /^\s*(\d+)\s*[-:]\s*(\d+)\s*$/
    );

    if (!match) return null;

    return {
      home: Number(match[1]),
      away: Number(match[2])
    };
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

      if (
        !["FT", "AOT", "AP"].includes(
          game.status?.short
        )
      ) continue;

      const date = Date.parse(game.date);

      if (
        !Number.isFinite(date) ||
        date >= cutoff
      ) continue;

      if (
        !validScore(game.scores?.home) ||
        !validScore(game.scores?.away)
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

      const periods = [
        parsePeriod(game.periods?.first),
        parsePeriod(game.periods?.second),
        parsePeriod(game.periods?.third)
      ];

      let complete =
        periods.every(p => p !== null);

      let regulationHome = null;
      let regulationAway = null;

      if (complete) {

        regulationHome = periods.reduce(
          (sum, p) => sum + p.home,
          0
        );

        regulationAway = periods.reduce(
          (sum, p) => sum + p.away,
          0
        );

        if (
          regulationHome > game.scores.home ||
          regulationAway > game.scores.away
        ) {
          complete = false;
        }

        if (
          game.status.short === "FT" &&
          (
            regulationHome !== game.scores.home ||
            regulationAway !== game.scores.away
          )
        ) {
          complete = false;
        }

        if (
          ["AOT", "AP"].includes(
            game.status.short
          ) &&
          regulationHome !== regulationAway
        ) {
          complete = false;
        }
      }

      if (
        !complete &&
        game.status.short === "FT"
      ) {

        regulationHome = game.scores.home;
        regulationAway = game.scores.away;

      } else if (!complete) {

        regulationHome = null;
        regulationAway = null;
      }

      const totals = complete
        ? periods.map(p => p.home + p.away)
        : [null, null, null];

      const scored = home
        ? regulationHome
        : regulationAway;

      const conceded = home
        ? regulationAway
        : regulationHome;

      return {
        // V138 REST & RECOVERY
playedAt: game.date ?? null,

scored,
        conceded,

        total:
          validScore(scored) &&
          validScore(conceded)
            ? scored + conceded
            : null,

        finalTotal: own + opponent,

        won: own > opponent ? 1 : 0,
        lost: own < opponent ? 1 : 0,
        p1: totals[0],
        p2: totals[1],
        p3: totals[2],

        thirdHighest: complete
          ? (
              totals[2] > totals[0] &&
              totals[2] > totals[1]
            )
          : null,

        completePeriods: complete
      };
    });
  }

  function summarize(history, limit = 20) {

    const rows = history.slice(0, limit);

    function values(key) {
      return rows.map(row => row[key]);
    }

    const totals = values("total")
      .filter(validScore);

    return {
      sample: rows.length,

      regulationSample: totals.length,

      goalsFor: average(
        values("scored")
      ),

      goalsAgainst: average(
        values("conceded")
      ),

      totalGoals: average(totals),

      winRate: frequency(
        values("won"),
        v => v === 1
      ),
      lossRate: frequency(
        values("lost"),
        v => v === 1
      ),
      over45: frequency(
        totals,
        v => v >= 5
      ),

      over55: frequency(
        totals,
        v => v >= 6
      ),

      over65: frequency(
        totals,
        v => v >= 7
      ),

      under45: frequency(
        totals,
        v => v <= 4
      ),

      under55: frequency(
        totals,
        v => v <= 5
      ),

      under65: frequency(
        totals,
        v => v <= 6
      ),

      ...Object.fromEntries(
        [2, 3].flatMap(line => [

          [
            "scoredAtLeast" + line,
            frequency(
              values("scored").filter(validScore),
              v => v >= line
            )
          ],

          [
            "concededAtLeast" + line,
            frequency(
              values("conceded").filter(validScore),
              v => v >= line
            )
          ]

        ])
      ),

      
      teamOver15: frequency(
        values("scored").filter(validScore),
        v => v >= 2
      ),

      teamOver25: frequency(
        values("scored").filter(validScore),
        v => v >= 3
      ),

      periods: {

        p1: average(values("p1")),
        p2: average(values("p2")),
        p3: average(values("p3"))

      },

      thirdHighest: frequency(
        values("thirdHighest"),
        v => v === true
      ),

      completePeriodSample:
        rows.filter(
          row => row.completePeriods
        ).length
    };
  }

  function analyze(match, games) {

    if (
      !match ||
      match.sport !== "hockey"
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

      const h = String(game.teams.home.id);
      const a = String(game.teams.away.id);

      return (
        h === String(match.homeId) &&
        a === String(match.awayId)
      ) || (
        h === String(match.awayId) &&
        a === String(match.homeId)
      );
    });

    const home20 = summarize(home, 20);
    const away20 = summarize(away, 20);

    return {
      sport: "hockey",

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

        home20.regulationSample >= MIN_SAMPLE &&

        away20.regulationSample >= MIN_SAMPLE,

      home: {

        last5: summarize(home, 5),
        last10: summarize(home, 10),
        last20: home20,

        atHome:
          summarize(homeVenue, 20)
      },

      away: {

        last5: summarize(away, 5),
        last10: summarize(away, 10),
        last20: away20,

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
