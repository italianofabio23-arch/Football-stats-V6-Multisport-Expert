
"use strict";

const ANOMALY_DETECTOR = (() => {

  const CONFIG = Object.freeze({

    minSample: 10,
    minFrequency: 80,
    minRecentSample: 5,
    minRecentHits: 4

  });

  function validFrequency(data, minimum) {

    return Boolean(

      data &&

      Number.isInteger(data.sample) &&

      Number.isInteger(data.hits) &&

      data.sample >= minimum &&

      data.hits >= 0 &&

      data.hits <= data.sample

    );
  }

  function percent(data) {

    return Number(
      (data.hits / data.sample * 100)
        .toFixed(1)
    );
  }

  function evaluateMarket(
  analysis,
  market,
  minFrequency = CONFIG.minFrequency
) {

    const home = analysis.home;
    const away = analysis.away;

    
    const homeKey =
      market.homeKey || market.key;

    const awayKey =
      market.awayKey || market.key;

    // V140 - DYNAMIC MARKET FREQUENCY

const dynamic =
  analysis.sport === "basketball" &&
  market.key.startsWith("b140_");

const h20 = dynamic
  ? BASKET_ENGINE.marketFrequency(
      home.last20, market.key, "home"
    )
  : home.last20?.[homeKey];

const a20 = dynamic
  ? BASKET_ENGINE.marketFrequency(
      away.last20, market.key, "away"
    )
  : away.last20?.[awayKey];

const h5 = dynamic
  ? BASKET_ENGINE.marketFrequency(
      home.last5, market.key, "home"
    )
  : home.last5?.[homeKey];

const a5 = dynamic
  ? BASKET_ENGINE.marketFrequency(
      away.last5, market.key, "away"
    )
  : away.last5?.[awayKey];
    

    if (

      !validFrequency(
        h20,
        CONFIG.minSample
      ) ||

      !validFrequency(
        a20,
        CONFIG.minSample
      ) ||

      !validFrequency(
        h5,
        CONFIG.minRecentSample
      ) ||

      !validFrequency(
        a5,
        CONFIG.minRecentSample
      )

    ) return null;

    if (

      percent(h20) <
        minFrequency ||

      percent(a20) <
        minFrequency ||

      h5.hits <
        CONFIG.minRecentHits ||

      a5.hits <
        CONFIG.minRecentHits

    ) return null;

    const historicalFrequency =
      Math.min(
        percent(h20),
        percent(a20)
      );

    return {

      market: market.label,

      key: market.key,

      sport: analysis.sport,

      group: market.group,

      historicalFrequency,

      homeFrequency: percent(h20),

      awayFrequency: percent(a20),

      homeSample: h20.sample,

      awaySample: a20.sample,

      homeHits: h20.hits,

      awayHits: a20.hits,

      recentHome:
        h5.hits + "/" + h5.sample,

      recentAway:
        a5.hits + "/" + a5.sample,

      status: "historical_candidate",

      reliability: "unvalidated",

      probability: null,

      validated: false,

      reason:

        "Tendenza storica concordante. " +

        "Richiede validazione predittiva."

    };
  }

  const MARKETS = {

    basketball: [

      {
        key: "morePointsSecondHalf",
        label: "2T piu punti del 1T",
        group: "halves"
      }

    ],

    hockey: [

      {
        key: "over45",
        label: "Over 4.5 gol regolamentari",
        group: "totalGoals"
      },

      {
        key: "over55",
        label: "Over 5.5 gol regolamentari",
        group: "totalGoals"
      },

      {
        key: "over65",
        label: "Over 6.5 gol regolamentari",
        group: "totalGoals"
      },

      {
        key: "under45",
        label: "Under 4.5 gol regolamentari",
        group: "totalGoals"
      },

      {
        key: "under55",
        label: "Under 5.5 gol regolamentari",
        group: "totalGoals"
      },

      {
        key: "under65",
        label: "Under 6.5 gol regolamentari",
        group: "totalGoals"
      },

      {
        key: "thirdHighest",
        label: "3 periodo con piu gol",
        group: "periods"
      }

    ],

    baseball: [

      {
        key: "over65",
        label: "Over 6.5 runs",
        group: "totalRuns"
      },

      {
        key: "over75",
        label: "Over 7.5 runs",
        group: "totalRuns"
      },

      {
        key: "over85",
        label: "Over 8.5 runs",
        group: "totalRuns"
      },

      {
        key: "over95",
        label: "Over 9.5 runs",
        group: "totalRuns"
      },

      {
        key: "under75",
        label: "Under 7.5 runs",
        group: "totalRuns"
      },

      {
        key: "under85",
        label: "Under 8.5 runs",
        group: "totalRuns"
      },

      {
        key: "firstInningRun",
        label: "Run nel primo inning",
        group: "firstInning"
      },

      {
        key: "firstInningNoRun",
        label: "Nessun run nel primo inning",
        group: "firstInning"
      },

      {
        key: "firstFiveOver35",
        label: "Over 3.5 runs primi 5 inning",
        group: "firstFive"
      },

      {
        key: "firstFiveOver45",
        label: "Over 4.5 runs primi 5 inning",
        group: "firstFive"
      }

    ]

  };

  function detect(match) {

    if (!match) return [];

    const analysis = {

      basketball: match.basketAnalysis,

      hockey: match.hockeyAnalysis,

      baseball: match.baseballAnalysis

    }[match.sport];

    if (

      !analysis?.sufficientData ||

      !analysis.home ||

      !analysis.away ||

      analysis.matchId !== match.id

    ) return [];

    
    const teamLines = {

      basketball: [],

      hockey: [2, 3],

      baseball: [3, 4, 5]

    }[match.sport] || [];

    const unit = {

      basketball: "punti finali",

      hockey: "gol regolamentari",

      baseball: "runs finali"

    }[match.sport];

    const teamMarkets = [];

    for (const line of teamLines) {

      teamMarkets.push({

        key: "homeOver" + line,

        homeKey:
          "scoredAtLeast" + line,

        awayKey:
          "concededAtLeast" + line,

        label:
          "Casa Over " +
          (line - 0.5) + " " + unit +
          " (segnati casa / subiti ospite)",

        group: "teamHome"

      });

      teamMarkets.push({

        key: "awayOver" + line,

        homeKey:
          "concededAtLeast" + line,

        awayKey:
          "scoredAtLeast" + line,

        label:
          "Ospite Over " +
          (line - 0.5) + " " + unit +
          " (subiti casa / segnati ospite)",

        group: "teamAway"

      });
    }

    
    const winnerMarkets = [

      {
        key: "homeWinner",

        homeKey: "winRate",

        awayKey: "lossRate",

        label:
          "Vittoria casa (risultato finale)",

        group: "winner"
      },

      {
        key: "awayWinner",

        homeKey: "lossRate",

        awayKey: "winRate",

        label:
          "Vittoria ospite (risultato finale)",

        group: "winner"
      }

    ].filter(market => {

      const homeVenue =
        analysis.home.atHome;

      const awayVenue =
        analysis.away.awayGames;

      const h =
        homeVenue?.[market.homeKey];

      const a =
        awayVenue?.[market.awayKey];

      return (

        validFrequency(h, 5) &&

        validFrequency(a, 5) &&

        percent(h) >= 80 &&

        percent(a) >= 80

      );
    });

    const markets = [

      ...(MARKETS[match.sport] || []),

    ...teamMarkets,

...(match.sport === "basketball"
  ? BASKET_ENGINE.dynamicMarkets(analysis)
  : []),

      ...winnerMarkets

    ];
    
    

    const candidates = [];

    for (const market of markets) {

      const result =
        evaluateMarket(
  analysis,
  market,
  match.sport === "basketball" &&
  String(match.league)
    .trim().toUpperCase() === "NBA" &&
  market.key.startsWith("b140_")
    ? 70
    : CONFIG.minFrequency
);

      if (result) {

        candidates.push(result);
      }
    }

    candidates.sort((a, b) =>

      b.historicalFrequency -
        a.historicalFrequency ||

      Math.min(
        b.homeSample,
        b.awaySample
      ) -

      Math.min(
        a.homeSample,
        a.awaySample
      )

    );

    const selected = [];

    const usedGroups = new Set();

    for (const candidate of candidates) {

      if (
        usedGroups.has(candidate.group)
      ) continue;

      selected.push(candidate);

      usedGroups.add(candidate.group);
    }

    return selected;
  }

  return Object.freeze({

    detect,

    evaluateMarket,

    CONFIG

  });

})();
