
"use strict";

const ANTI_FALSE = (() => {

  const STORAGE_KEY =
    "multisport_anti_false_v1";

  const MODEL_VERSION = "1.0";

  async function load() {

    const cached =
      await SMART_CACHE.load(
        STORAGE_KEY
      );

    if (!cached) return [];

    if (
      !Array.isArray(
        cached.data?.records
      )
    ) {
      throw new Error(
        "Registro Anti-False non valido"
      );
    }

    return cached.data.records;
  }

  async function save(records) {

    return SMART_CACHE.save(
      STORAGE_KEY,
      {
        version: MODEL_VERSION,
        records
      }
    );
  }

  function getEngine(sport) {

    return {

      basketball: BASKET_ENGINE,

      hockey: HOCKEY_ENGINE,

      baseball: BASEBALL_ENGINE

    }[sport];
  }

  function getFrequency(
    analysis,
    key
  ) {

    const home = analysis.home.last20;
    const away = analysis.away.last20;
// V140 - BASKET DYNAMIC SETTLEMENT

if (
  analysis.sport === "basketball" &&
  String(key).startsWith("b140_")
) {

  const market =
    BASKET_ENGINE.marketDefinition(key);

  if (!market) return null;

  const side = market.type === "away"
    ? "away"
    : "home";

  return BASKET_ENGINE.marketFrequency(
    side === "away" ? away : home,
    key,
    side
  );
}
    if (key === "homeWinner") {
      return home.winRate;
    }

    if (key === "awayWinner") {
      return away.winRate;
    }

    const teamMarket = key.match(
      /^(home|away)Over(\d+)$/
    );

    if (teamMarket) {

      const team = teamMarket[1] === "home"
        ? home
        : away;

      return team[
        "scoredAtLeast" + teamMarket[2]
      ];
    }

    return home[key];
  }

  function settle(record, game) {

    const kickoff = Date.parse(game.date);

    const recorded =
      Date.parse(record.recordedAt);

    if (
      !Number.isFinite(kickoff) ||
      !Number.isFinite(recorded)
    ) return;

    if (
      String(game.teams?.home?.id) !==
        String(record.homeId) ||

      String(game.teams?.away?.id) !==
        String(record.awayId) ||

      recorded >= kickoff
    ) {

      record.status = "excluded";

      record.reason =
        "Identita o data non coerente";

      return;
    }

    const engine =
      getEngine(record.sport);

    if (!engine) return;

    const analysis = engine.analyze(
      {
        id: record.matchId,

        sport: record.sport,

        homeId: record.homeId,

        awayId: record.awayId,

        date: new Date(
          kickoff + 1
        ).toISOString()
      },
      [game]
    );

    if (!analysis) return;

    const outcome = getFrequency(
      analysis,
      record.marketKey
    );

    if (
      !outcome ||
      outcome.sample !== 1 ||
      ![0, 1].includes(outcome.hits)
    ) {

      record.status = "unverified";

      record.reason =
        "Risultato non verificabile";

      return;
    }

    record.status = outcome.hits === 1
      ? "hit"
      : "miss";

    record.settledAt =
      new Date().toISOString();
  }

  function register(records, matches) {

    const existing = new Set(
      records.map(record => record.id)
    );

    let added = 0;

    for (const match of matches) {

      const now = Date.now();

      if (
        match.status !== "scheduled" ||
        match.apiId == null ||
        match.homeId == null ||
        match.awayId == null ||
        !Number.isFinite(Date.parse(match.date)) ||
        Date.parse(match.date) <= now
      ) continue;

      const candidates =
        ANOMALY_DETECTOR.detect(match);

      for (const candidate of candidates) {

        const id =
          match.id + "|" +
          candidate.group + "|" +
          MODEL_VERSION;

        if (existing.has(id)) continue;

        records.push({

          id,

          version: MODEL_VERSION,

          matchId: match.id,

          apiId: match.apiId,

          sport: match.sport,

          home: match.home,

          away: match.away,

          homeId: match.homeId,

          awayId: match.awayId,

          leagueId: match.leagueId,

          market: candidate.market,

          marketKey: candidate.key,

          group: candidate.group,

          historicalFrequency:
            candidate.historicalFrequency,

          homeSample:
            candidate.homeSample,

          awaySample:
            candidate.awaySample,

          kickoff: match.date,

          recordedAt:
            new Date(now).toISOString(),

          status: "pending"

        });

        existing.add(id);

        added++;
      }
    }

    return added;
  }

  function summarize(records) {

    const stats = {

      registered: records.length,

      pending: 0,

      unverified: 0,

      excluded: 0,

      hits: 0,

      misses: 0,

      settled: 0,

      hitRate: null,

      markets: {}

    };

    for (const record of records) {

      if (record.status === "pending") {

        stats.pending++;

      } else if (
        record.status === "unverified"
      ) {

        stats.unverified++;

      } else if (
        record.status === "excluded"
      ) {

        stats.excluded++;

      } else if (
        ["hit", "miss"].includes(
          record.status
        )
      ) {

        const key =
          record.sport + "|" +
          record.marketKey;

        if (!stats.markets[key]) {

          stats.markets[key] = {

            sport: record.sport,

            market: record.market,

            hits: 0,

            misses: 0,

            sample: 0,

            hitRate: null

          };
        }

        const market =
          stats.markets[key];

        market.sample++;
        stats.settled++;

        if (record.status === "hit") {

          market.hits++;
          stats.hits++;

        } else {

          market.misses++;
          stats.misses++;
        }

        market.hitRate = Number(
          (
            market.hits /
            market.sample * 100
          ).toFixed(1)
        );
      }
    }

    if (stats.settled > 0) {

      stats.hitRate = Number(
        (
          stats.hits /
          stats.settled * 100
        ).toFixed(1)
      );
    }

    return stats;
  }

  // V154 - ANTI-FALSE UPDATE GUARDIAN

let updateQueue = Promise.resolve();

function update(matches, archives) {

  const task = updateQueue.then(
    () => updateInternal(matches, archives)
  );

  updateQueue = task.catch(() => {});

  return task;
}

async function updateInternal(
    matches,
    archives
  ) {

    const records = await load();

    const games = new Map();

    for (
      const sport of [
        "basketball",
        "hockey",
        "baseball"
      ]
    ) {

      for (
        const game of
          archives[sport]?.games || []
      ) {

        games.set(
          sport + "_" + game.id,
          game
        );
      }
    }

    for (const record of records) {

      if (
        !["pending", "unverified"]
          .includes(record.status)
      ) continue;

      // V154 - NBA DUAL SOURCE SETTLEMENT

let game = games.get(
  record.sport + "_" + record.apiId
);

if (!game && record.sport === "basketball") {

  const kickoff = Date.parse(record.kickoff);
  const recorded = Date.parse(record.recordedAt);

  if (
    record.leagueId != null &&
    record.homeId != null &&
    record.awayId != null &&
    Number.isFinite(kickoff) &&
    Number.isFinite(recorded) &&
    recorded < kickoff &&
    kickoff < Date.now()
  ) {

    const alternatives = (
      archives.basketball?.games || []
    ).filter(g =>

      g?.source === "BALLDONTLIE" &&
      /^bdl_\d+$/.test(String(g.id)) &&

      String(g.league?.name)
        .trim().toUpperCase() === "NBA" &&

      String(g.league?.id) ===
        String(record.leagueId) &&

      String(g.teams?.home?.id) ===
        String(record.homeId) &&

      String(g.teams?.away?.id) ===
        String(record.awayId) &&

      ["FT", "AOT"].includes(
        g.status?.short
      ) &&

      Number.isFinite(Date.parse(g.date)) &&
      Date.parse(g.date) > recorded &&
      Date.parse(g.date) < Date.now() &&

      Math.abs(
        Date.parse(g.date) - kickoff
      ) <= 3 * 3600000
    );

    if (alternatives.length === 1) {
      game = alternatives[0];
    }
  }
}

if (!game) continue;

settle(record, game);

if (["hit", "miss"].includes(record.status)) {

  record.resultSource =
    game.source === "BALLDONTLIE"
      ? "BALLDONTLIE"
      : "API-SPORTS";

  record.resultGameId =
    String(game.id);
}
    }

    const added = register(
      records,
      matches
    );

    await save(records);

    return {

      ...summarize(records),

      added

    };
  }

  // V154 - SEGMENTED OBSERVED RESULTS

async function getStats() {

  const records = await load();

  const families = {
    basketDynamic: [],
    basketLegacy: [],
    hockey: [],
    baseball: [],
    other: []
  };

  const byLeague = new Map();

  for (const record of records) {

    const family =
      record.sport === "basketball"
        ? (
          String(record.marketKey)
            .startsWith("b140_")
          ? "basketDynamic"
          : "basketLegacy"
        )
        : (
          ["hockey", "baseball"]
            .includes(record.sport)
          ? record.sport
          : "other"
        );

    families[family].push(record);

    const leagueId =
      String(record.leagueId ?? "ND");

    const key =
      family + "|" + leagueId;

    if (!byLeague.has(key)) {

      byLeague.set(key, {
        family,
        leagueId,
        records: []
      });
    }

    byLeague.get(key)
      .records.push(record);
  }

  return {

    ...summarize(records),

    families: Object.fromEntries(
      Object.entries(families).map(
        ([key, list]) =>
          [key, summarize(list)]
      )
    ),

    leagues: Array.from(
      byLeague.values(),
      group => ({
        family: group.family,
        leagueId: group.leagueId,
        ...summarize(group.records)
      })
    )
  };
}

  return Object.freeze({

    update,

    getStats,

    getFrequency,

summarize

  });

})();
