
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

    
      const keys = [
        "quarter_1",
        "quarter_2",
        "quarter_3",
        "quarter_4"
      ];

      const ownQ = keys.map(k => own[k]);
      const oppQ = keys.map(k => opponent[k]);

      function consistent(score, quarters) {

        if (!quarters.every(validScore)) {
          return false;
        }

        const overtime = score.over_time == null
          ? 0
          : score.over_time;

        if (!validScore(overtime)) {
          return false;
        }

        if (
          game.status?.short === "AOT" &&
          overtime === 0
        ) {
          return false;
        }

        return quarters.reduce(
          (a, b) => a + b, 0
        ) + overtime === score.total;
      }

      const totals = keys.map(
        (_, i) => sumScores(
          ownQ[i],
          oppQ[i]
        )
      );

      const complete =
        consistent(own, ownQ) &&
        consistent(opponent, oppQ);

      const twoHalfPattern =
        complete &&
        totals[0] === 0 &&
        totals[2] === 0 &&
        totals[1] > 0 &&
        totals[3] > 0;

      const ncaa =
        String(game.league?.id) === "116" &&
        String(game.league?.name)
          .toUpperCase() === "NCAA";

      const twoHalves =
        ncaa && twoHalfPattern;

      const fourQuarters =
        complete &&
        totals.every(v => v > 0);

      return {
    // V138 REST & RECOVERY
playedAt: game.date ?? null,

scored: own.total,

        conceded: opponent.total,
margin: own.total - opponent.total,

halfMargin: twoHalves
  ? ownQ[1] - oppQ[1]
  : fourQuarters
    ? ownQ[0] + ownQ[1] - oppQ[0] - oppQ[1]
    : null,
        total:
          own.total + opponent.total,

        won: own.total > opponent.total
          ? 1 : 0,
        lost: own.total < opponent.total
          ? 1 : 0,
        q1: fourQuarters ? ownQ[0] : null,
        q2: fourQuarters ? ownQ[1] : null,
        q3: fourQuarters ? ownQ[2] : null,
        q4: fourQuarters ? ownQ[3] : null,

        totalQ1:
          fourQuarters ? totals[0] : null,

        totalQ2:
          fourQuarters ? totals[1] : null,

        totalQ3:
          fourQuarters ? totals[2] : null,

        totalQ4:
          fourQuarters ? totals[3] : null,

        firstHalf: twoHalves
          ? totals[1]
          : fourQuarters
            ? totals[0] + totals[1]
            : null,

        secondHalf: twoHalves
          ? totals[3]
          : fourQuarters
            ? totals[2] + totals[3]
            : null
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
// V140 - BASKET MARKET DATA ENGINE

marketSamples: {
margin: values("margin")
  .filter(Number.isFinite),

halfMargin: values("halfMargin")
  .filter(Number.isFinite),
  scored: values("scored")
    .filter(validScore),

  conceded: values("conceded")
    .filter(validScore),

  total: values("total")
    .filter(validScore),

  firstHalf: values("firstHalf")
    .filter(validScore),

  secondHalf: values("secondHalf")
    .filter(validScore),

  totalQ1: values("totalQ1")
    .filter(validScore),

  totalQ2: values("totalQ2")
    .filter(validScore),

  totalQ3: values("totalQ3")
    .filter(validScore),

  totalQ4: values("totalQ4")
    .filter(validScore)

},
      ...Object.fromEntries(
        [70, 80, 90].flatMap(line => [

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
      lossRate: frequency(
        values("lost"),
        v => v === 1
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
morePointsFirstHalf: frequency(
  halves.map(row =>
    row.firstHalf > row.secondHalf ? 1 : 0
  ),
  value => value === 1
),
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


// V170 - SMART SEASON CONTROL
const leagueId = String(match.leagueId ?? "").trim();
const season = String(match.season ?? "").trim();

if (!leagueId || !season) return null;

const history = prepareHistory(
  (Array.isArray(games) ? games : []).filter(game =>
    String(game?.league?.id ?? "").trim() === leagueId &&
    String(game?.league?.season ?? "").trim() === season
  ),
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

  // V140 - DYNAMIC BASKET MARKETS

const MARKET_TYPES = {
  home: ["scored", "conceded", 5,
    "Punti casa"],

  away: ["conceded", "scored", 5,
    "Punti ospite"],

  total: ["total", "total", 5,
    "Totale partita"],

  h1: ["firstHalf", "firstHalf", 5,
    "Totale 1T"],

  h2: ["secondHalf", "secondHalf", 5,
    "Totale 2T"],

  q1: ["totalQ1", "totalQ1", 2,
    "Totale 1° quarto"],

  q2: ["totalQ2", "totalQ2", 2,
    "Totale 2° quarto"],

  q3: ["totalQ3", "totalQ3", 2,
    "Totale 3° quarto"],

  q4: ["totalQ4", "totalQ4", 2,
    "Totale 4° quarto"]
};

function marketDefinition(key) {

  const parts = String(key).match(
    /^b140_(home|away|total|h1|h2|q1|q2|q3|q4)_(over|under)_(\d+)$/
  );

  if (!parts) return null;

  const [, type, direction, number] = parts;

  const config = MARKET_TYPES[type];

  const line = Number(number) + 0.5;

  return {
    key,
    type,
    direction,
    line,
    homeField: config[0],
    awayField: config[1],
    group: "basket_" + type,
    label: config[3] + " " +
      (direction === "over" ? "Over " : "Under ") +
      line
  };
}

function marketFrequency(
  summary, key, side = "home"
) {

  const market = marketDefinition(key);

  if (!market) return null;

  const field = side === "away"
    ? market.awayField
    : market.homeField;

  const samples =
    summary?.marketSamples?.[field];

  if (!Array.isArray(samples)) return null;

  return frequency(
    samples,
    value => market.direction === "over"
      ? value > market.line
      : value < market.line
  );
}

function dynamicMarkets(analysis) {

  const markets = [];

  for (const [type, config] of
    Object.entries(MARKET_TYPES)) {

    const [homeField, awayField, step] =
      config;

    const home =
      analysis.home?.last20
        ?.marketSamples?.[homeField] || [];

    const away =
      analysis.away?.last20
        ?.marketSamples?.[awayField] || [];

    if (
      home.length < MIN_SAMPLE ||
      away.length < MIN_SAMPLE
    ) continue;

    const center =
      (average(home) + average(away)) / 2;

    const base =
      Math.round(center / step) * step;

    for (const offset of [-step, 0, step]) {

      const number = base + offset;

      if (number <= 0) continue;

      for (const direction of
        ["over", "under"]) {

        const key = [
          "b140",
          type,
          direction,
          number
        ].join("_");

        const market = marketDefinition(key);

        markets.push({
          ...market,
          center,
          distance:
            Math.abs(market.line - center)
        });
      }
    }
  }

  return markets;
}

return Object.freeze({
  analyze,
  summarize,
  prepareHistory,
  frequency,
  marketDefinition,
  marketFrequency,
  dynamicMarkets
});

})();
        
