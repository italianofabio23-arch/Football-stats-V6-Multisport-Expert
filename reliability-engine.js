
"use strict";

const RELIABILITY_ENGINE = (() => {

  const CONFIG = Object.freeze({

    minSample: 50,

    minObservedRate: 80,

    minLowerBound: 65,

    z: 1.96

  });

  function wilson(hits, sample) {

    if (

      !Number.isInteger(hits) ||

      !Number.isInteger(sample) ||

      sample <= 0 ||

      hits < 0 ||

      hits > sample

    ) return null;

    const p = hits / sample;

    const z = CONFIG.z;

    const z2 = z * z;

    const denominator =
      1 + z2 / sample;

    const center =
      p + z2 / (2 * sample);

    const margin =
      z * Math.sqrt(

        p * (1 - p) / sample +

        z2 / (4 * sample * sample)

      );

    return {

      lower: Math.max(
        0,
        (center - margin) /
        denominator * 100
      ),

      upper: Math.min(
        100,
        (center + margin) /
        denominator * 100
      )

    };
  }

  function evaluate(market) {

    const sample = market?.sample;

    const hits = market?.hits;

    const interval =
      wilson(hits, sample);

    if (!interval) {

      return {

        status: "insufficient",

        label: "DATI INSUFFICIENTI",

        observedRate: null,

        lowerBound: null,

        upperBound: null,

        probability: null,

        validated: false

      };
    }

    const observedRate =
      hits / sample * 100;

    let status = "insufficient";

    let label =
      "CAMPIONE INSUFFICIENTE";

    if (sample >= CONFIG.minSample) {

      if (

        observedRate >=
          CONFIG.minObservedRate &&

        interval.lower >=
          CONFIG.minLowerBound

      ) {

        status = "observed_signal";

        label =
          "SEGNALE STORICO POSITIVO";

      } else {

        status = "weak";

        label =
          "SEGNALE NON SUFFICIENTE";
      }
    }

    return {

      status,

      label,

      sample,

      hits,

      observedRate:
        Number(observedRate.toFixed(1)),

      lowerBound:
        Number(interval.lower.toFixed(1)),

      upperBound:
        Number(interval.upper.toFixed(1)),

      probability: null,

      validated: false

    };
  }

  function evaluateSummary(summary) {

    const markets = {};

    for (

      const [key, market] of

      Object.entries(
        summary?.markets || {}
      )

    ) {

      markets[key] = {

        ...market,

        reliability:
          evaluate(market)

      };
    }

    return markets;
  }

  return Object.freeze({

    wilson,

    evaluate,

    evaluateSummary,

    CONFIG

  });

})();
