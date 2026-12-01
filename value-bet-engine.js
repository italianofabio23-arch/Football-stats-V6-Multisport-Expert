
"use strict";

const VALUE_BET_ENGINE = (() => {

  function parseOdds(value) {

    const odds = Number(
      String(value)
        .trim()
        .replace(",", ".")
    );

    return Number.isFinite(odds) &&
      odds > 1

        ? odds

        : null;
  }

  function evaluate(oddsInput, model) {

    const odds =
      parseOdds(oddsInput);

    if (odds === null) {

      return {

        status: "invalid",

        label: "QUOTA NON VALIDA"

      };
    }

    const impliedProbability =
      100 / odds;

    const base = {

      odds,

      impliedProbability:
        Number(
          impliedProbability.toFixed(2)
        ),

      probability: null,

      fairOdds: null,

      expectedValue: null,

      edge: null,

      validated: false

    };

    if (

      model?.validated !== true ||

      !Number.isFinite(
        model?.probability
      ) ||

      model.probability <= 0 ||

      model.probability > 100

    ) {

      return {

        ...base,

        status: "unvalidated",

        label: "MODELLO NON VALIDATO"

      };
    }

    const probability =
      model.probability;

    const fairOdds =
      100 / probability;

    const expectedValue =

      (
        odds * probability / 100 - 1
      ) * 100;

    const edge =

      probability -
      impliedProbability;

    return {

      ...base,

      probability,

      fairOdds:
        Number(fairOdds.toFixed(2)),

      expectedValue:
        Number(
          expectedValue.toFixed(2)
        ),

      edge:
        Number(edge.toFixed(2)),

      validated: true,

      status: expectedValue > 0
        ? "positive_estimate"
        : "nonpositive_estimate",

      label: expectedValue > 0
        ? "VALORE ATTESO STIMATO POSITIVO"
        : "VALORE ATTESO NON POSITIVO"

    };
  }

  return Object.freeze({

    evaluate,

    parseOdds

  });

})();
