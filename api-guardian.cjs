
"use strict";

const SPORTS = [
  "basketball",
  "hockey",
  "baseball"
];

const DAILY_LIMIT = 100;
const DAILY_RESERVE = 10;
const MINUTE_LIMIT = 9;

const records = Object.create(null);

function todayUTC() {
  return new Date()
    .toISOString()
    .slice(0, 10);
}

function getRecord(sport) {

  if (!SPORTS.includes(sport)) {
    throw new Error("Sport non valido");
  }

  const day = todayUTC();

  if (
    !records[sport] ||
    records[sport].day !== day
  ) {

    records[sport] = {
      day,
      used: 0,
      limit: DAILY_LIMIT,
      remaining: null,
      requests: [],
      busy: false,
      blockedUntil: 0,
      updatedAt: null
    };
  }

  return records[sport];
}

function updateQuota(sport, headers) {

  const record = getRecord(sport);

  const limit = headers.get(
    "x-ratelimit-requests-limit"
  );

  const remaining = headers.get(
    "x-ratelimit-requests-remaining"
  );

  if (
    limit !== null &&
    Number.isFinite(Number(limit))
  ) {
    record.limit = Number(limit);
  }

  if (
    remaining !== null &&
    Number.isFinite(Number(remaining))
  ) {
    record.remaining = Math.max(
      0,
      Number(remaining)
    );
  }

  record.updatedAt =
    new Date().toISOString();
}

function canRequest(sport) {

  const record = getRecord(sport);
  const now = Date.now();

  record.requests =
    record.requests.filter(
      time => now - time < 60000
    );

  if (record.busy) {
    return {
      allowed: false,
      reason: "Richiesta già in corso"
    };
  }

  if (now < record.blockedUntil) {
    return {
      allowed: false,
      reason: "Protezione API temporanea"
    };
  }

  if (
    record.used >=
    DAILY_LIMIT - DAILY_RESERVE
  ) {
    return {
      allowed: false,
      reason: "Limite ordinario raggiunto"
    };
  }

  if (
    record.remaining !== null &&
    record.remaining <= DAILY_RESERVE
  ) {
    return {
      allowed: false,
      reason: "Riserva API protetta"
    };
  }

  if (
    record.requests.length >= MINUTE_LIMIT
  ) {
    return {
      allowed: false,
      reason: "Limite al minuto raggiunto"
    };
  }

  return {
    allowed: true,
    reason: null
  };
}

async function guardedRequest(
  sport,
  request
) {

  const permission = canRequest(sport);

  if (!permission.allowed) {
    throw new Error(permission.reason);
  }

  const record = getRecord(sport);

  record.busy = true;
  record.used++;
  record.requests.push(Date.now());

  if (record.remaining !== null) {
    record.remaining = Math.max(
      0,
      record.remaining - 1
    );
  }

  try {

    const response = await request();

    updateQuota(
      sport,
      response.headers
    );

    if (response.status === 429) {

      record.blockedUntil =
        Date.now() + 60000;

      throw new Error(
        "Limite API raggiunto"
      );
    }

    return response;

  } finally {

    record.busy = false;
  }
}

function getStatus(sport) {

  const record = getRecord(sport);

  return {
    sport,
    limit: record.limit,
    remaining: record.remaining,
    localUsed: record.used,
    reserve: DAILY_RESERVE,
    updatedAt: record.updatedAt,
    busy: record.busy
  };
}

function getAllStatus() {

  return SPORTS.map(
    sport => getStatus(sport)
  );
}

module.exports = {
  guardedRequest,
  updateQuota,
  canRequest,
  getStatus,
  getAllStatus
};
