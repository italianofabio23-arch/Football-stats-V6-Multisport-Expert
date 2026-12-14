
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

        // V119 - Chronological Holdout

const splitIndex = Math.floor(
  group.length * 0.70
);

const validationStart = Date.parse(
  group[splitIndex]?.game?.date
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
  Math.floor(kickoff / DAY) * DAY - DAY;

// V152 - NBA RECENT FORM BACKTEST

const isNBA =
  sport === "basketball" &&
  String(match.league)
    .trim().toUpperCase() === "NBA";

const recentStart =
  kickoff - 60 * DAY;

          const previous = group.filter(
            entry => {

              const date =
                Date.parse(
                  entry.game.date
                );

              if (
  !Number.isFinite(date) ||
  date >= cutoff ||
  (isNBA && date < recentStart)
) {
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
            // V115 - League Baseline

            const baselineKeys = {
              basketball: [
                "morePointsSecondHalf",
                "homeOver70", "awayOver70",
                "homeOver80", "awayOver80",
                "homeOver90", "awayOver90"
              ],
              hockey: [
                "over45", "over55", "over65",
                "under45", "under55", "under65",
                "thirdHighest",
                "homeOver2", "awayOver2",
                "homeOver3", "awayOver3"
              ],
              baseball: [
                "over65", "over75",
                "over85", "over95",
                "under75", "under85",
                "firstInningRun",
                "firstInningNoRun",
                "firstFiveOver35",
                "firstFiveOver45",
                "homeOver3", "awayOver3",
                "homeOver4", "awayOver4",
                "homeOver5", "awayOver5"
              ]
            };

            for (const key of [
              ...(baselineKeys[sport] || []),
              "homeWinner",
              "awayWinner"
            ]) {

              const value = outcome
                ? ANTI_FALSE.getFrequency(
                    outcome, key
                  )
                : null;

              if (
                value?.sample !== 1 ||
                ![0, 1].includes(value.hits)
              ) continue;

              const id = [
                match.leagueId, key
              ].join("|");

              stats.baseline ??= {};

stats.baseline[id] ??= {
  sample: 0,
  hits: 0,
  training: {
    sample: 0,
    hits: 0
  },
  holdout: {
    sample: 0,
    hits: 0
  }
};

const baselinePhase =
  Number.isFinite(validationStart) &&
  kickoff >= validationStart
    ? "holdout"
    : "training";

const base = stats.baseline[id];

base.sample++;
base.hits += value.hits;

base[baselinePhase].sample++;
base[baselinePhase].hits += value.hits;
            }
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

                date: match.date,

// V170 - STORICO BASKET DELLA STESSA COMPETIZIONE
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
              
    ? "holdout"
    : "training"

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
        // V140 - DYNAMIC BASKET LEAGUE BASELINE

if (sport === "basketball" && group.length) {

  const leagueId =
    String(group[0].match.leagueId);

  const keys = [...new Set(records
    .filter(r =>
      r.sport === sport &&
      String(r.leagueId) === leagueId &&
      r.marketKey.startsWith("b140_")
    )
    .map(r => r.marketKey))];

  stats.baseline ??= {};

  if (keys.length) {

    for (const {game, match} of group) {

      const kickoff = Date.parse(game.date);

      if (!Number.isFinite(kickoff)) continue;

      const outcome = engine.analyze({
        ...match,
        date: new Date(kickoff + 1)
          .toISOString()
      }, [game]);

      if (!outcome) continue;

      const phase = kickoff >= validationStart
        ? "holdout"
        : "training";

      for (const key of keys) {

        const value = ANTI_FALSE.getFrequency(
          outcome, key
        );

        if (
          value?.sample !== 1 ||
          ![0, 1].includes(value.hits)
        ) continue;

        const id = leagueId + "|" + key;

        const base = stats.baseline[id] ??= {
          sample: 0,
          hits: 0,
          training: {
            sample: 0,
            hits: 0
          },
          holdout: {
            sample: 0,
            hits: 0
          }
        };

        base.sample++;
        base.hits += value.hits;

        base[phase].sample++;
        base[phase].hits += value.hits;
      }
    }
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
      misses: 0,
      training: {
        sample: 0,
        hits: 0,
        misses: 0
      },
      holdout: {
        sample: 0,
        hits: 0,
        misses: 0
      }
    };
  }

  const item = leagueMarkets[key];

  const phase =
    record.validationPhase === "holdout"
      ? item.holdout
      : item.training;

  item.sample++;
  phase.sample++;

  if (record.status === "hit") {
    item.hits++;
    phase.hits++;
  } else {
    item.misses++;
    phase.misses++;
  }
}

for (const item of Object.values(leagueMarkets)) {
  for (const part of [
    item,
    item.training,
    item.holdout
  ]) {
    part.frequency = part.sample > 0
      ? Number(
          (part.hits / part.sample * 100).toFixed(1)
        )
      : null;
  }
}
        return {
      version: "2.0",

      generatedAt:
        new Date().toISOString(),

      sports: report,

            leagueMarkets: Object.fromEntries(
        Object.entries(leagueMarkets).map(
          ([key, item]) => {

            const [sport, leagueId, market] =
              key.split("|");

            const baseline =
              report[sport]?.baseline?.[
                leagueId + "|" + market
              ];

            const baseFrequency =
              baseline?.sample > 0
                ? baseline.hits /
                  baseline.sample * 100
                : null;

            const lift =
              baseFrequency !== null
                ? Number(
                    (item.frequency -
                     baseFrequency).toFixed(2)
                  )
                : null;

            const reliability =
              RELIABILITY_ENGINE.evaluate(item);
const trainingCheck =
  RELIABILITY_ENGINE.evaluate(item.training);

const holdoutCheck =
  RELIABILITY_ENGINE.evaluate(item.holdout);

const phaseLift = (part, base) => {
  if (!part?.sample || !base?.sample) {
    return null;
  }

  return Number((
    part.hits / part.sample * 100 -
    base.hits / base.sample * 100
  ).toFixed(2));
};

const trainingLift =
  phaseLift(item.training, baseline?.training);

const holdoutLift =
  phaseLift(item.holdout, baseline?.holdout);

const trainingPassed =
  trainingCheck.status === "observed_signal" &&
  (baseline?.training?.sample || 0) >= 100 &&
  trainingLift !== null &&
  trainingLift >= 8;

const holdoutPassed =
  holdoutCheck.status === "observed_signal" &&
  (baseline?.holdout?.sample || 0) >= 100 &&
  holdoutLift !== null &&
  holdoutLift >= 8;

const predictivePassed =
  trainingPassed && holdoutPassed;
            return [
              key,
              {
                ...item,
                reliability,
                baselineSample:
                  baseline?.sample || 0,
                baselineFrequency:
                  baseFrequency !== null
                    ? Number(
                        baseFrequency.toFixed(2)
                      )
                    : null,
      lift,
trainingBaselineSample:
  baseline?.training?.sample || 0,

holdoutBaselineSample:
  baseline?.holdout?.sample || 0,
trainingCheck,
holdoutCheck,

trainingLift,
holdoutLift,

trainingPassed,
holdoutPassed,
predictivePassed,

predictiveStatus:
  predictivePassed
    ? "HOLDOUT PASSED"
    : "NOT VALIDATED",

anomalyPassed:
  reliability.status ===
    "observed_signal" &&
  item.sample >= 50 &&
  (baseline?.sample || 0) >= 100 &&
  lift !== null &&
  lift >= 8
              }
            ];
          }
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
