
"use strict";

const BACKTESTING_ENGINE = (() => {

  const DAY = 86400000;

  const ENGINES = {

    basketball: BASKET_ENGINE,

    hockey: HOCKEY_ENGINE,

    baseball: BASEBALL_ENGINE

  };

  const ANALYSIS_KEYS = {

    basketball: "basketAnalysis",

    hockey: "hockeyAnalysis",

    baseball: "baseballAnalysis"

  };

  async function run(archives) {

    const records = [];

    const report = {};

    for (
      const sport of Object.keys(ENGINES)
    ) {

      const engine = ENGINES[sport];

      const games = engine.prepareHistory(

        archives[sport]?.games || [],

        Date.now()

      );

      const groups = new Map();

      const stats = {

        historicalGames: games.length,

        tested: 0,

        sufficient: 0,

        candidates: 0,

        errors: 0

      };

      report[sport] = stats;

      for (const game of games) {

        const match =
          SPORTS_DATA.normalizeGame(
            sport,
            game
          );

        if (

          !match ||
          !match.leagueId ||
          !match.season ||
          match.homeId == null ||
          match.awayId == null

        ) continue;

        const key = String(match.leagueId);

        if (!groups.has(key)) {

          groups.set(key, []);
        }

        groups.get(key).push({

          game,

          match

        });
      }

      for (
        const group of groups.values()
      ) {

        group.sort((a, b) =>

          Date.parse(a.game.date) -

          Date.parse(b.game.date)

        );

        for (const target of group) {

          const { game, match } =
            target;

          const kickoff =
            Date.parse(game.date);

          if (
            !Number.isFinite(kickoff)
          ) continue;

          const cutoff =

            Math.floor(kickoff / DAY) *

            DAY - DAY;

          const previous = group.filter(
            entry => {

              const date =
                Date.parse(
                  entry.game.date
                );

              if (date >= cutoff) {
                return false;
              }

              const homeId =
                String(entry.match.homeId);

              const awayId =
                String(entry.match.awayId);

              return [

                String(match.homeId),

                String(match.awayId)

              ].some(id =>

                id === homeId ||

                id === awayId

              );
            }
          ).map(entry => entry.game);

          stats.tested++;

          if (stats.tested % 50 === 0) {

            await new Promise(
              resolve =>
                setTimeout(resolve, 0)
            );
          }

          try {

            const analysis =
              engine.analyze(

                match,

                previous

              );

            if (
              !analysis?.sufficientData
            ) continue;

            stats.sufficient++;

            const simulated = {

              ...match,

              [ANALYSIS_KEYS[sport]]:
                analysis

            };

            const candidates =
              ANOMALY_DETECTOR.detect(
                simulated
              );

            if (!candidates.length) {
              continue;
            }

            const outcome =
              engine.analyze(

                {
                  ...match,

                  date: new Date(
                    kickoff + 1
                  ).toISOString()
                },

                [game]

              );

            for (
              const candidate of candidates
            ) {

              const result = outcome

                ? ANTI_FALSE.getFrequency(
                    outcome,
                    candidate.key
                  )

                : null;

              let status = "unverified";

              if (

                result?.sample === 1 &&

                [0, 1].includes(
                  result.hits
                )

              ) {

                status =
                  result.hits === 1
                    ? "hit"
                    : "miss";
              }

              records.push({

                id:

                  match.id + "|" +

                  candidate.key,

                sport,

                matchId: match.id,

                leagueId: match.leagueId,

                market: candidate.market,

                marketKey: candidate.key,

                historicalFrequency:
                  candidate.historicalFrequency,

                status,

                date: match.date

              });

              stats.candidates++;
            }

          } catch (error) {

            stats.errors++;

            console.warn(
              "Backtesting:",
              match.id,
              error.message
            );
          }
        }
      }
    }
const leagueMarkets = {};

for (const record of records) {
  if (!["hit", "miss"].includes(record.status)) {
    continue;
  }

  const key = [
    record.sport,
    record.leagueId,
    record.marketKey
  ].join("|");

  if (!leagueMarkets[key]) {
    leagueMarkets[key] = {
      sample: 0,
      hits: 0,
      misses: 0
    };
  }

  const item = leagueMarkets[key];

  item.sample++;

  if (record.status === "hit") {
    item.hits++;
  } else {
    item.misses++;
  }
}

for (const item of Object.values(leagueMarkets)) {
  item.frequency = Number(
    (item.hits / item.sample * 100).toFixed(1)
  );
}
        return {
      version: "2.0",

      generatedAt:
        new Date().toISOString(),

      sports: report,

      leagueMarkets: Object.fromEntries(
        Object.entries(leagueMarkets).map(
          ([key, item]) => [
            key,
            {
              ...item,
              reliability:
                RELIABILITY_ENGINE.evaluate(item)
            }
          ]
        )
      ),

      summary:
        ANTI_FALSE.summarize(records)
    };
  }

  return Object.freeze({

    run

  });

})();
