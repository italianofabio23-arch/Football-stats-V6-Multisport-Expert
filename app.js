
"use strict";

const STORAGE = {
  settings: "v6_multi_settings",
  matches: "v6_multi_matches",
  update: "v6_multi_last_update"
};

const SPORTS = {
  basketball: "Basket",
  hockey: "Hockey",
  baseball: "Baseball"
};

function byId(id) {
  return document.getElementById(id);
}

function readStorage(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}


function writeStorage(key, value) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify(value)
    );
    return true;
  } catch (error) {
    console.warn("Storage error:", error);
    return false;
  }
}
// V92.7.3 - MULTISPORT RESULTS ENGINE

function v927SettleMultisport(archives) {

  try {
    const key = "v92_multisport_simulation_ledger";
    const raw = localStorage.getItem(key);

    if (raw === null) return;

    const rows = JSON.parse(raw);

    if (!Array.isArray(rows)) return;

    const now = Date.now();
    let updated = 0;

    for (const x of rows) {

      if (
        !x ||
        x.approvalMode !== "simulation" ||
        x.validated !== true ||
        x.status !== "pending" ||
        !["hockey", "baseball"].includes(x.sport)
      ) continue;

      const kickoff = Date.parse(x.kickoff);
      const recorded = Date.parse(x.recordedAt);

      if (!(recorded < kickoff && kickoff < now)) {
        continue;
      }

      if ([x.leagueId, x.season, x.homeId, x.awayId]
        .some(v => v == null)) continue;

      const engine = x.sport === "hockey"
        ? HOCKEY_ENGINE
        : BASEBALL_ENGINE;

      const games = archives[x.sport]?.games || [];

      const outcomes = [];

      for (const g of games) {

        if (
          !g ||
          x.sport + "_" + g.id !==
            String(x.fixtureId) ||
          String(g.teams?.home?.id) !==
            String(x.homeId) ||
          String(g.teams?.away?.id) !==
            String(x.awayId) ||
          String(g.league?.id) !==
            String(x.leagueId) ||
          String(g.league?.season ?? g.season) !==
            String(x.season) ||
          Date.parse(g.date) !== kickoff
        ) continue;

        const analysis = engine.analyze({
          id: x.fixtureId,
          sport: x.sport,
          homeId: x.homeId,
          awayId: x.awayId,
          date: new Date(kickoff + 1).toISOString()
        }, [g]);

        if (!analysis) continue;

        const result = ANTI_FALSE.getFrequency(
          analysis, x.marketKey
        );

        if (
          result?.sample === 1 &&
          [0, 1].includes(result.hits)
        ) {
          outcomes.push(result.hits);
        }
      }

      if (
        !outcomes.length ||
        !outcomes.every(v => v === outcomes[0])
      ) continue;

      x.won = outcomes[0] === 1;
      x.status = "settled";
      x.settledAt = new Date(now).toISOString();

      updated++;
    }

    if (updated > 0) {
      if (!writeStorage(key, rows)) {
        throw new Error("Esiti non salvati");
      }

      console.log("V92.7.3 Esiti verificati:", updated);
    }

  } catch (error) {
    console.warn("V92.7.3 Results:", error);
  }
  }

const savedSettings = readStorage(
  STORAGE.settings, {}
) || {};

const state = {
  sport: "basketball",

  days: [1, 2].includes(savedSettings.days)
  ? savedSettings.days
  : 2,

  topOnly: false,

  matches: readStorage(
    STORAGE.matches, []
  ),

  lastUpdate: readStorage(
    STORAGE.update, null
  )
};

if (!Array.isArray(state.matches)) {
  state.matches = [];
}

function saveSettings() {
  return writeStorage(STORAGE.settings, {
    sport: state.sport,
    days: state.days,
    topOnly: state.topOnly
  });
}


async function saveMatches(matches) {

  if (!Array.isArray(matches)) {
    return false;
  }

  const updatedAt =
    new Date().toISOString();

  let indexedSaved = false;
  let localSaved = false;

  try {

    indexedSaved =
      await SMART_CACHE.saveMatches(
        matches,
        updatedAt
      );

  } catch (error) {

    console.warn(
      "Smart Cache salvataggio:", error
    );
  }

  localSaved = writeStorage(
    STORAGE.matches,
    matches
  );

  if (localSaved) {

    localSaved = writeStorage(
      STORAGE.update,
      updatedAt
    );
  }

  if (!indexedSaved && !localSaved) {

    setText(
      "searchStatus",
      "Errore: memoria non disponibile."
    );

    return false;
  }

  state.matches = matches;
  state.lastUpdate = updatedAt;

  renderDashboard();

  setText(
    "cacheStatus",
    indexedSaved
      ? "SMART CACHE 2.0 ATTIVA"
      : "MEMORIA LOCALE"
  );

  setText(
    "searchStatus",
    matches.length +
    " partite salvate in memoria."
  );

  return true;
      }


function setText(id, value) {
  const element = byId(id);

  if (element) {
    element.textContent = value;
  }
}

function validDate(match) {
  const date = new Date(match.date);

  if (!Number.isFinite(date.getTime())) {
    return false;
  }

  const now = new Date();

  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + state.days);

  return date >= now && date < end;
}

function availableMatches() {
  return state.matches.filter(match => {

    if (
  !match ||
  match.sport !== "basketball" ||
  String(match.league || "").trim().toUpperCase() !== "NBA"
) {
  return false;
    }

    if (!validDate(match)) {
      return false;
    }

    return ![
      "finished",
      "cancelled",
      "postponed",
      "live"
    ].includes(match.status);
  });
}

// V130 SMART ANOMALY FILTER
function filteredMatches() {

  const memory = readStorage(
    "v6_predictive_validation_v114", {}
  ) || {};

  return availableMatches().filter(match => {

    if (
      state.sport !== "all" &&
      match.sport !== state.sport
    ) return false;

    if (match.status !== "scheduled")
      return false;

// V170 - BASKET SOLO STUDIO
if (match.sport === "basketball") return false;
    
    const analysis =
      match.basketAnalysis ||
      match.hockeyAnalysis ||
      match.baseballAnalysis;

    if (!analysis?.sufficientData)
      return false;

    const candidates =
      ANOMALY_DETECTOR.detect(match);

    return candidates.some(candidate => {

      const key = [
        match.sport,
        match.leagueId,
        candidate.key
      ].join("|");

      const check =
        memory.leagueMarkets?.[key];

      return (
        check?.anomalyPassed === true &&
        check?.predictivePassed === true &&
        !!check.training &&
        !!check.holdout &&
        !!check.holdoutCheck
      );
    });
  });
        }

function updateSportButtons() {
  document.querySelectorAll(
    ".sport-card"
  ).forEach(button => {

    const active =
      button.dataset.sport === state.sport;

    button.classList.toggle(
      "active", active
    );

    button.setAttribute(
      "aria-pressed", String(active)
    );
  });
}

function updateDateButtons() {
  document.querySelectorAll(
    ".date-button"
  ).forEach(button => {

    const active =
      Number(button.dataset.days)
      === state.days;

    button.classList.toggle(
      "active", active
    );

    button.setAttribute(
      "aria-pressed", String(active)
    );
  });

  byId("topOnly").checked = state.topOnly;
}

function updateSportCounts() {
  const matches = availableMatches();

  Object.keys(SPORTS).forEach(sport => {

    const count = matches.filter(
      match => match.sport === sport
    ).length;

    setText(
      sport + "Count",
      count + " partite salvate"
    );
  });
}

function addText(parent, tag, text, css) {
  const element = document.createElement(tag);

  element.textContent = text;

  if (css) {
    element.className = css;
  }

  parent.appendChild(element);

  return element;
}


function appendStats(card, panel) {

  const details =
    document.createElement("details");

  details.className = "stats-details";

  addText(
    details,
    "summary",
    "📊 MOSTRA STATISTICHE"
  );

  details.appendChild(panel);

  card.appendChild(details);
}

    
function renderMatches() {

  const container = byId("resultsContainer");

  container.replaceChildren();

  const heading = document.querySelector(
    ".results-panel .section-header h2"
  );

  if (heading) {
  heading.textContent = state.topOnly
    ? "ANOMALIE TOP"
    : "TENDENZE STATISTICHE RILEVATE";
}

const matches = state.topOnly
  ? filteredMatches()
  : availableMatches().filter(match => {

      if (
        state.sport !== "all" &&
        match.sport !== state.sport
      ) return false;

      if (match.status !== "scheduled")
        return false;

      if (!(Date.parse(match.date) > Date.now()))
        return false;

      const analysis =
        match.basketAnalysis ||
        match.hockeyAnalysis ||
        match.baseballAnalysis;

      if (!analysis?.sufficientData)
        return false;

    
return ANOMALY_DETECTOR
  .detect(match).length > 0;
});

setText("resultsCount", matches.length);
  // V171 - MULTISPORT RECOVERY GUARDIAN

const recovery = document.createElement("details");

recovery.open = true;

recovery.style.cssText =
  "padding:14px;margin:12px 0;" +
  "border:1px solid #38bdf8;" +
  "border-radius:12px;background:#0b1524;";

addText(
  recovery,
  "summary",
  "🛡️ MULTISPORT RECOVERY GUARDIAN"
).style.color = "#38bdf8";

for (const [sport, league, label] of [
  ["basketball", "NBA", "🏀 NBA"],
  ["basketball", "EUROLEAGUE", "🏀 EUROLEAGUE"],
  ["hockey", null, "🏒 HOCKEY"],
  ["baseball", null, "⚾ BASEBALL"]
]) {

  const received = availableMatches().filter(m =>
    m.sport === sport &&
    m.status === "scheduled" &&
    (!league ||
      String(m.league || "")
        .trim().toUpperCase() === league)
  );

  const ready = received.filter(m => {
    const analysis =
      m.basketAnalysis ||
      m.hockeyAnalysis ||
      m.baseballAnalysis;

    return analysis?.sufficientData === true;
  });

  const visible = received.filter(m =>
    matches.some(x => x.id === m.id)
  );

  recovery.appendChild(
    document.createElement("hr")
  );

  addText(recovery, "h3", label);

  addText(recovery, "p",
    "Partite future salvate: " + received.length);

  addText(recovery, "p",
    "Dati sufficienti: " + ready.length);

  addText(recovery, "p",
    "Visibili: " + visible.length);

  addText(recovery, "p",
    "Escluse dai filtri: " +
    (received.length - visible.length));

  if (!received.length) {
    addText(recovery, "small",
      "Nessuna partita futura in memoria."
    ).style.color = "#fb923c";
  }
}

const scanReport = window.v171ScanReport;

if (Array.isArray(scanReport)) {
  const log = addText(
    recovery, "p", scanReport.join("\n")
  );

  log.style.whiteSpace = "pre-wrap";
}

container.appendChild(recovery);
    
// V170 - BASKET PREDICTIVE DASHBOARD
const basketPanel = document.createElement("div");

basketPanel.style.cssText =
  "padding:14px;margin:12px 0;" +
  "border:1px solid #ff9100;" +
  "border-radius:12px;background:#0b1524;";

addText(
  basketPanel,
  "h2",
  "🏀 V170 BASKET PREDICTIVE EXPERT"
).style.color = "#ff9100";

addText(
  basketPanel,
  "p",
  "Validazione predittiva in verifica."
);

const basketFuture = availableMatches().filter(m =>
  m.sport === "basketball" &&
  m.status === "scheduled"
);

// V90 - MULTISPORT STUDY FEED
try {
  const study = [];

  for (const m of basketFuture) {
    const a = m.basketAnalysis;
    const age = Date.now() - Date.parse(a?.analyzedAt);

    if (!["NBA", "NCAA"].includes(
          String(m.league || "").trim().toUpperCase()) ||
        !a?.sufficientData || !m.id ||
        !(age >= 0 && age < 86400000)) continue;

    const markets = ANOMALY_DETECTOR.detect(m)
      .filter(c => typeof c.key === "string" &&
        c.key.startsWith("b140_") &&
        Number.isFinite(c.historicalFrequency))
      .map(c => {
        const base = a.leagueComparisonV168?.[c.key] ??
          a.leagueComparisonV169?.[c.key];
        const valid = Number.isInteger(base?.sample) &&
          base.sample >= 100 &&
          Number.isInteger(base.hits) &&
          base.hits >= 0 && base.hits <= base.sample;
        const rate = valid ? 100 * base.hits / base.sample : null;

        return {
          category: "basket",
          label: c.market,
          evidence: "historical",
          strength: c.historicalFrequency,
          homeFrequency: c.homeFrequency,
          awayFrequency: c.awayFrequency,
          homeSamples: c.homeSample,
          awaySamples: c.awaySample,
          leagueFrequency: rate,
          leagueSamples: valid ? base.sample : null,
          difference: valid ? c.historicalFrequency - rate : null,
          reason: "Tendenza storica Basket; solo studio."
        };
      });

    if (markets.length) study.push({
      fixtureId: m.id,
      sport: "basketball",
      status: "study",
      home: m.home,
      away: m.away,
      league: m.league,
      date: m.date,
      markets
    });
  }

  localStorage.setItem("v90_study_multisport", JSON.stringify({
    version: "V90-STUDY",
    source: "multisport",
    generatedAt: new Date().toISOString(),
    matches: study
  }));
} catch (error) {
  console.warn("V90 Multisport Studio:", error);
}

  
addText(
  basketPanel,
  "h3",
  "📅 RIEPILOGO GIORNALIERO"
);

for (let i = 0; i < state.days; i++) {
  const day = new Date();
  day.setHours(0,0,0,0);
  day.setDate(day.getDate() + i);

  const end = new Date(day);
  end.setDate(end.getDate() + 1);

  const daily = basketFuture.filter(m =>
    Date.parse(m.date) >= day.getTime() &&
    Date.parse(m.date) < end.getTime()
  );

  addText(
    basketPanel,
    "h3",
    day.toLocaleDateString("it-IT")
  );

  for (const league of ["NBA","EUROLEAGUE"]) {
    const games = daily.filter(m =>
      String(m.league || "").trim().toUpperCase() === league
    );

    const analyzed = games.filter(m =>
      m.basketAnalysis?.sufficientData === true
    );

    addText(
      basketPanel,
      "p",
      league + ": " + games.length +
      " partite | Analizzabili: " + analyzed.length
    );
  }
}

addText(
  basketPanel,
  "small",
  "Conteggi della memoria disponibile, non garanzia di copertura API."
);

// V170 - CONTROLLO ARCHIVIO BASKET
const studyRaw = readStorage("v170_basket_study_history", []);
const studyRows = (Array.isArray(studyRaw) ? studyRaw : [])
  .filter(x => x && x.source === "historical-study-v170" &&
    Date.parse(x.analyzedAt) <= Date.parse(x.recordedAt) &&
    Date.parse(x.recordedAt) < Date.parse(x.kickoff));

const studySettled = studyRows.filter(x =>
  x.status === "settled" &&
  typeof x.won === "boolean" &&
  Date.parse(x.settledAt) > Date.parse(x.kickoff) &&
  Date.parse(x.settledAt) <= Date.now()
);

addText(basketPanel, "h3", "📊 ARCHIVIO V170");
addText(basketPanel, "p",
  "Analisi registrate: " + studyRows.length);
addText(basketPanel, "p",
  "In attesa: " + studyRows.filter(x =>
    x.status === "pending").length);
addText(basketPanel, "p",
  "Esiti verificati: " + studySettled.length);

const studyGroups = new Map();

for (const x of studySettled) {
  const key = JSON.stringify([
    x.leagueId, x.season, x.market
  ]);
  if (!studyGroups.has(key)) {
    studyGroups.set(key, new Map());
  }
  const group = studyGroups.get(key);
  const matchKey = JSON.stringify([
    x.matchId, x.homeId, x.awayId
  ]);
  if (!group.has(matchKey) ||
      Date.parse(x.recordedAt) <
      Date.parse(group.get(matchKey).recordedAt)) {
    group.set(matchKey, x);
  }
}

const studyDetails = document.createElement("details");
addText(studyDetails, "summary",
  "Frequenze osservate e Wilson (" + studyGroups.size + ")");

for (const [key, group] of studyGroups) {
  const [league, season, market] = JSON.parse(key);
  const n = group.size;
  const wins = [...group.values()].filter(x => x.won).length;
  const p = wins / n;
  const z = 1.96;
  const lower = Math.max(0,
    (p + z*z/(2*n) - z*Math.sqrt(
      p*(1-p)/n + z*z/(4*n*n)
    )) / (1 + z*z/n)
  );
  const label = BASKET_ENGINE.marketDefinition(market)?.label || market;
  addText(studyDetails, "p",
    "Lega " + league + " | " + season + " | " + label +
    " | Esiti: " + wins + "/" + n +
    " | Frequenza: " + (100*p).toFixed(1) + "%" +
    " | Wilson: " + (100*lower).toFixed(1) + "%");
}

addText(studyDetails, "small",
  "Statistiche descrittive, non probabilità della prossima partita.");
basketPanel.appendChild(studyDetails);

  
// V170 - CONTROLLO TEMPORALE BASKET
const temporalGroups = new Map();

for (const x of studyRows) {
  const key = JSON.stringify([
    String(x.leagueId), String(x.season), x.market
  ]);
  if (!temporalGroups.has(key)) {
    temporalGroups.set(key, new Map());
  }

  const group = temporalGroups.get(key);
  const old = group.get(x.matchId);

  if (!old || Date.parse(x.recordedAt) <
      Date.parse(old.recordedAt)) {
    group.set(x.matchId, x);
  }
}

const temporalPanel = document.createElement("details");
const temporalTitle = addText(temporalPanel, "summary",
  "Verifica temporale V170");

const verifiedSet = new Set(studySettled);
let completedGroups = 0;

for (const [key, group] of temporalGroups) {
  const ordered = [...group.values()].sort((a,b) =>
    Date.parse(a.recordedAt) - Date.parse(b.recordedAt) ||
    String(a.id).localeCompare(String(b.id))
  );

  const first = ordered.slice(0,50);
  if (first.length < 50 ||
      !first.every(x => verifiedSet.has(x))) continue;

  const cutoff = Math.max(...first.map(x =>
    Date.parse(x.settledAt)));

  const next = ordered.slice(50).filter(x =>
    Date.parse(x.recordedAt) > cutoff
  ).slice(0,50);

  if (next.length < 50 ||
      !next.every(x => verifiedSet.has(x))) continue;

  completedGroups++;

  const [league, season, market] = JSON.parse(key);
  const label = BASKET_ENGINE.marketDefinition(market)?.label || market;
  const firstWins = first.filter(x => x.won).length;
  const nextWins = next.filter(x => x.won).length;

// V170 - STABILITY CONTROL
const firstRate = firstWins / first.length * 100;
const nextRate = nextWins / next.length * 100;

const drift = Math.abs(firstRate - nextRate);

addText(
  temporalPanel,
  "p",
  "Variazione tra periodi: " +
  drift.toFixed(1) + " punti percentuali"
);

addText(
  temporalPanel,
  "small",
  "Confronto delle frequenze osservate - solo studio"
).style.color = "#ffad32";

  
  addText(temporalPanel, "p",
    "Lega " + league + " | " + season + " | " + label +
    " | Primo periodo: " + firstWins + "/50" +
    " | Periodo successivo: " + nextWins + "/50");
}

temporalTitle.textContent += " (" + completedGroups +
  "/" + temporalGroups.size + " gruppi completi)";

addText(temporalPanel, "small",
  "Due gruppi cronologici da 50 partite distinte. " +
  "Gli esiti mancanti non vengono scartati per completare il test. " +
  "Verifica descrittiva, non certificazione predittiva.");

basketPanel.appendChild(temporalPanel);

  
container.appendChild(basketPanel);

  
 
// V162 - NBA FIXTURE MONITOR
const nba = state.matches.filter(m =>
  m?.sport === "basketball" &&
  String(m.league || "").trim().toUpperCase() === "NBA" &&
  validDate(m) &&
  m.status === "scheduled"
);

const visibleNBA = new Set(
  matches.filter(m =>
    m.sport === "basketball" &&
    String(m.league).trim().toUpperCase() === "NBA"
  ).map(m => m.id)
);

const nbaPanel = document.createElement("details");

nbaPanel.style.cssText =
  "padding:14px;margin:12px 0;" +
  "border:1px solid #ff9100;" +
  "border-radius:12px;color:#ff9100;";

const nbaTitle = document.createElement("summary");

nbaTitle.textContent =
  "NBA: " + nba.length +
  " in programma | " +
  visibleNBA.size + " visibili nei risultati";

nbaPanel.append(nbaTitle);
// V164 - NBA DIRECT HISTORY RECOVERY

const recoveryBtn = document.createElement("button");

recoveryBtn.type = "button";
recoveryBtn.textContent = "🏀 RICALCOLA NBA (0 API)";

recoveryBtn.style.cssText =
  "width:100%;padding:14px;margin:12px 0;" +
  "background:#ea580c;color:white;border:0;" +
  "border-radius:10px;font-weight:bold;";

nbaPanel.append(recoveryBtn);

recoveryBtn.onclick = async () => {

  const search = byId("searchButton");
  const ai = byId("aiAnalysis");

  if (search.disabled || ai.disabled) return;

  recoveryBtn.disabled = true;
  search.disabled = true;
  ai.disabled = true;

  try {

    const base = (await SMART_CACHE.load(
      "nba_bdl_valid_v150_2026"
    ))?.data;

    const daily = (await SMART_CACHE.load(
      "nba_bdl_daily_v153_2026"
    ))?.data;

    if (!Array.isArray(base?.games)) {
      throw new Error("Archivio NBA validato non trovato");
    }

    const unique = new Map();

    for (const archive of [base, daily]) {

      if (
        archive?.source !== "BALLDONTLIE" ||
        archive.season !== "2026" ||
        !Number.isFinite(archive.validatedAt)
      ) continue;

      for (const g of archive.games || []) {

        if (
          g.source === "BALLDONTLIE" &&
          g.league?.season === "2026-2027" &&
          String(g.league?.name).toUpperCase() === "NBA"
        ) {
          const key = [
            String(g.nbaDate).slice(0, 10),
            g.teams?.home?.id,
            g.teams?.away?.id
          ].join("|");

          unique.set(key, g);
        }
      }
    }

    const now = Date.now();

    const history = BASKET_ENGINE.prepareHistory(
      [...unique.values()], now
    ).filter(g =>
      Date.parse(g.date) >= now - 60 * 86400000
    );

    const results = new Map();
    const lines = [];
    let ready = 0;

    for (const m of nba) {

      if (!validDate(m)) continue;

      const games = history.filter(g =>
        String(g.league?.id) === String(m.leagueId)
      );

      const a = BASKET_ENGINE.analyze(m, games);

      lines.push(
        m.home + " - " + m.away +
        ": " + (a?.home?.last20?.sample || 0) +
        "/20 - " +
        (a?.away?.last20?.sample || 0) + "/20"
      );

      if (a?.sufficientData) {
        results.set(m.id, a);
        ready++;
      }
    }

    if (results.size) {

      const saved = await saveMatches(
        state.matches.map(m =>
          results.has(m.id)
            ? {...m, basketAnalysis: results.get(m.id)}
            : m
        )
      );

      if (!saved) {
        throw new Error("Salvataggio NBA non riuscito");
      }
    }

    alert([
      "NBA DIRECT RECOVERY V164",
      "Archivio base: " + base.games.length,
      "Storico recente: " + history.length,
      "NBA analizzabili: " + ready + "/" + nba.length,
      "",
      ...lines
    ].join("\n"));

  } catch (error) {

    alert("NBA V164: " + error.message);

  } finally {

    recoveryBtn.disabled = false;
    search.disabled = false;
    ai.disabled = false;
  }
};
for (const m of nba) {
  const item = document.createElement("p");

  item.textContent =
    m.home + " - " + m.away +
    " | " +
    new Date(m.date).toLocaleString("it-IT") +
    " | " +
    (visibleNBA.has(m.id)
      ? "Tendenza rilevata"
      : !m.basketAnalysis?.sufficientData
        ? "Dati insufficienti"
        : "Esclusa dai filtri o senza tendenze");

  nbaPanel.append(item);
}

container.append(nbaPanel);
  if (!matches.length) {

    addText(
      container,
      "p",
      state.topOnly
        ? "Nessuna anomalia TOP verificata."
        : "Nessuna partita futura disponibile."
    );

    return;
  }

  const colors = {
    basketball: "#ff9100",
    hockey: "#00c8ff",
    baseball: "#ff394c"
  };

  const icons = {
    basketball: "🏀",
    hockey: "🏒",
    baseball: "⚾"
  };

  function createTeam(name, logo) {

    const team = document.createElement("div");

    team.style.cssText =
      "flex:1;min-width:0;text-align:center;";

    try {

      const url = new URL(logo);

      if (
        url.protocol === "https:" &&
        url.hostname.endsWith(".api-sports.io")
      ) {

        const img = document.createElement("img");

        img.src = url.href;
        img.alt = "";
        img.loading = "lazy";

        img.style.cssText =
          "width:45px;height:45px;" +
          "object-fit:contain;margin-bottom:8px;";

        img.onerror = () => img.remove();

        team.appendChild(img);
      }

    } catch {}

    const title = addText(
      team,
      "strong",
      name || "Squadra"
    );

    title.style.cssText =
      "display:block;font-size:13px;" +
      "overflow-wrap:anywhere;";

    return team;
  }

  matches.forEach(match => {

    const card = document.createElement("article");

    card.className = "match-card";

    card.style.borderLeftColor =
      colors[match.sport];

    addText(
      card,
      "small",
      icons[match.sport] + " " +
      SPORTS[match.sport].toUpperCase() +
      " • " + (match.league || "")
    ).style.color = colors[match.sport];

    addText(
      card,
      "p",
      new Date(match.date).toLocaleString(
        "it-IT",
        { timeZone: "Europe/Rome" }
      )
    );

    const teams = document.createElement("div");

    teams.style.cssText =
      "display:flex;align-items:center;" +
      "gap:10px;padding:15px 0;";

    teams.appendChild(
      createTeam(match.home, match.homeLogo)
    );

    addText(teams, "strong", "VS", "warning");

    teams.appendChild(
      createTeam(match.away, match.awayLogo)
    );

    card.appendChild(teams);
 
    const currentAnalysis =
      match.basketAnalysis ||
      match.hockeyAnalysis ||
      match.baseballAnalysis;

    const candidates =
      ANOMALY_DETECTOR.detect(match);

    const outcomeBox =
      document.createElement("div");

    outcomeBox.className = "outcome-box";

    addText(
      outcomeBox,
      "div",
      "ANOMALY DETECTOR",
      "outcome-title"
    );

    if (candidates.length) {

      addText(
        outcomeBox,
        "div",
        "TENDENZE RILEVATE",
        "outcome-value"
      ).style.color = "#29df94";

      for (const candidate of candidates) {

        const item =
          document.createElement("div");

        item.style.cssText =
          "margin-top:12px;" +
          "padding:12px;" +
          "background:#10251f;" +
          "border:1px solid #29df9455;" +
          "border-radius:10px;";

        addText(
          item,
          "strong",
          candidate.market
        ).style.color = "#29df94";

        addText(
          item,
          "p",
          "Frequenza storica minima: " +
          candidate.historicalFrequency +
          "%"
        );

        addText(
          item,
          "small",
          "Casa: " +
          candidate.homeHits + "/" +
          candidate.homeSample +
          " | Ospite: " +
          candidate.awayHits + "/" +
          candidate.awaySample
        );

        addText(
          item,
          "p",
          "Ultime 5: " +
          candidate.recentHome +
          " / " +
          candidate.recentAway
        );

              const memory = readStorage(
          "v6_predictive_validation_v114",
          {}
        );

        const validationKey = [
          match.sport,
          match.leagueId,
          candidate.key
        ].join("|");

        const check =
          memory?.leagueMarkets?.[validationKey];

        if (check) {

          addText(
            item,
            "p",
            "Backtesting: " +
            check.hits + "/" + check.sample +
            " (" + check.frequency + "%)"
          );

          addText(
            item,
            "p",
            "Limite Wilson: " +
            check.reliability.lowerBound + "%"
          );

        }

                const positive =
          check?.reliability?.status ===
          "observed_signal";

        const anomaly =
          check?.anomalyPassed === true;

        // V168 - NBA LEAGUE COMPARISON DISPLAY

const baselineAvailable =
  Number.isFinite(check?.baselineFrequency) &&
  Number.isFinite(check?.lift);

if (baselineAvailable) {

  addText(item, "p",
    "Riferimento backtest: " +
    check.baselineFrequency + "%");

  addText(item, "p",
    "Scostamento backtest: " +
    (check.lift > 0 ? "+" : "") +
    check.lift + " punti %");
}

// V169 - MULTISPORT COMPARISON DISPLAY

const nbaBase =
  currentAnalysis?.leagueComparisonV168?.[candidate.key];

const base = nbaBase ??
  currentAnalysis?.leagueComparisonV169?.[candidate.key];

const directAvailable =
  Number.isInteger(base?.sample) &&
  Number.isInteger(base?.hits) &&
  base.sample >= 100 &&
  base.hits >= 0 &&
  base.hits <= base.sample;

if (directAvailable) {

  const rate = base.hits / base.sample * 100;

  const delta =
    candidate.historicalFrequency - rate;

  addText(item, "p",
    "Frequenza " + match.league + ": " +
    rate.toFixed(1) + "% (" +
    base.hits + "/" + base.sample + ")");

  addText(item, "p",
    "Scostamento descrittivo: " +
    (delta > 0 ? "+" : "") +
    delta.toFixed(1) + " punti %");

  addText(item, "p",
    (nbaBase
      ? "Ultimi 60 giorni"
      : "Stagione selezionata") +
    "; escluse le due squadre. " +
    "Confronto non predittivo.");

} else if (base) {

  addText(item, "p",
    "Campione campionato insufficiente: " +
    base.sample + "/100");
}


// V170 - PREDICTIVE SAFETY FILTER
const validated =
  match.sport !== "basketball" &&
  anomaly &&
  check?.predictivePassed === true;

const label = match.sport === "basketball"
  ? "ANOMALIA STORICA - SOLO STUDIO V170"
  : validated
    ? "VALIDAZIONE STORICA SUPERATA"
    : "VALIDAZIONE INSUFFICIENTE";

addText(item, "small", label).style.color =
  validated ? "#29df94" : "#ffad32";
        

        outcomeBox.appendChild(item);
      }

    } else {

      addText(
        outcomeBox,
        "div",
        !currentAnalysis
          ? "IN ATTESA"
          : "NO BET",
        "outcome-value"
      );

      addText(
        outcomeBox,
        "div",
        !currentAnalysis
          ? "Analisi non ancora eseguita."
          : !currentAnalysis.sufficientData
            ? "Storico disponibile: " +
              (currentAnalysis.home?.last20?.sample || 0) +
              " casa / " +
              (currentAnalysis.away?.last20?.sample || 0) +
              " ospite. Campione insufficiente."
            : "Nessuna tendenza supera i filtri.",
        "outcome-note"
      );
    }

    card.appendChild(outcomeBox);
    
    
    if (
      match.sport === "basketball" &&
      match.basketAnalysis
    ) {

      const analysis = match.basketAnalysis;

      const home = analysis.home.last20;
      const away = analysis.away.last20;

      function format(value) {

        return Number.isFinite(value)
          ? value.toFixed(1)
          : "—";
      }

      const panel =
        document.createElement("div");

      panel.style.cssText =
        "background:#090e16;" +
        "padding:12px;" +
        "border-radius:10px;" +
                "border:1px solid #283142;" +
        "margin:10px 0;";

      addText(
        panel,
        "strong",
        "BASKET ENGINE 1.0",
        "warning"
      );

      addText(
        panel,
        "p",
        "Campione storico: " +
        home.sample + " casa / " +
        away.sample + " ospite"
      );

      function statRow(label, h, a) {

        const row =
          document.createElement("div");

        row.style.cssText =
          "display:grid;" +
          "grid-template-columns:" +
          "1fr 2fr 1fr;" +
          "align-items:center;" +
          "text-align:center;" +
          "gap:5px;" +
          "padding:10px 0;" +
          "font-size:12px;" +
          "border-bottom:1px solid #283142;";

        addText(
          row,
          "strong",
          format(h),
          "warning"
        );

        addText(
          row,
          "span",
          label
        );

        addText(
          row,
          "strong",
          format(a),
          "warning"
        );

        panel.appendChild(row);
      }

      statRow(
        "Punti segnati",
        home.pointsFor,
        away.pointsFor
      );

      statRow(
        "Punti subiti",
        home.pointsAgainst,
        away.pointsAgainst
      );

      statRow(
        "Totale partita",
        home.totalPoints,
        away.totalPoints
      );

      statRow(
        "Totale 1° tempo",
        home.firstHalf,
        away.firstHalf
      );

      statRow(
        "Totale 2° tempo",
        home.secondHalf,
        away.secondHalf
      );

      statRow(
        "Totale 1° quarto",
        home.quarters?.q1,
        away.quarters?.q1
      );

      statRow(
        "Totale 2° quarto",
        home.quarters?.q2,
        away.quarters?.q2
      );

      statRow(
        "Totale 3° quarto",
        home.quarters?.q3,
        away.quarters?.q3
      );

      statRow(
        "Totale 4° quarto",
        home.quarters?.q4,
        away.quarters?.q4
      );

      statRow(
        "Vittorie storiche %",
        home.winRate?.percentage,
        away.winRate?.percentage
      );

      statRow(
        "2T > 1T (%)",
        home.morePointsSecondHalf?.percentage,
        away.morePointsSecondHalf?.percentage
      );

      addText(
        panel,
        "p",
        "Partite con dati dei tempi: " +
        home.completeHalfSample +
        " / " +
        away.completeHalfSample
      );

      addText(
        panel,
        "p",
        "Scontri diretti disponibili: " +
        (analysis.h2h?.sample || 0)
      );

      addText(
        panel,
        "strong",
        analysis.sufficientData
          ? "CAMPIONE MINIMO RAGGIUNTO"
          : "DATI STORICI INSUFFICIENTI",
        analysis.sufficientData
          ? "positive"
          : "warning"
      );

      addText(
        panel,
        "p",
        "ESITO: NON ANCORA VALIDATO",
        "warning"
      );

      addText(
        panel,
        "small",
        "Medie e frequenze storiche. " +
        "Non sono probabilita future."
      );

      appendStats(card, panel);

    
    } else if (
      match.sport === "hockey" &&
      match.hockeyAnalysis
    ) {

      const analysis = match.hockeyAnalysis;

      const home = analysis.home.last20;
      const away = analysis.away.last20;

      const panel =
        document.createElement("div");

      panel.style.cssText =
        "background:#090e16;" +
        "padding:12px;" +
        "border-radius:10px;" +
        "border:1px solid #00c8ff55;" +
        "margin:10px 0;";

      addText(
        panel,
        "strong",
        "HOCKEY ENGINE 1.0"
      ).style.color = "#00c8ff";

      addText(
        panel,
        "p",
        "Campione storico: " +
        home.sample + " casa / " +
        away.sample + " ospite"
      );

      function format(value) {

        return Number.isFinite(value)
          ? value.toFixed(1)
          : "—";
      }

      function statRow(label, h, a) {

        const row =
          document.createElement("div");

        row.style.cssText =
          "display:grid;" +
          "grid-template-columns:1fr 2fr 1fr;" +
          "text-align:center;" +
          "align-items:center;" +
          "gap:5px;" +
          "padding:10px 0;" +
          "font-size:12px;" +
          "border-bottom:1px solid #283142;";

        addText(
          row,
          "strong",
          format(h)
        ).style.color = "#00c8ff";

        addText(row, "span", label);

        addText(
          row,
          "strong",
          format(a)
        ).style.color = "#00c8ff";

        panel.appendChild(row);
      }

      statRow(
        "Gol segnati",
        home.goalsFor,
        away.goalsFor
      );

      statRow(
        "Gol subiti",
        home.goalsAgainst,
        away.goalsAgainst
      );

      statRow(
        "Gol totali",
        home.totalGoals,
        away.totalGoals
      );

      statRow(
        "Gol 1° periodo",
        home.periods?.p1,
        away.periods?.p1
      );

      statRow(
        "Gol 2° periodo",
        home.periods?.p2,
        away.periods?.p2
      );

      statRow(
        "Gol 3° periodo",
        home.periods?.p3,
        away.periods?.p3
      );

      statRow(
        "Over 4.5 (%)",
        home.over45?.percentage,
        away.over45?.percentage
      );

      statRow(
        "Over 5.5 (%)",
        home.over55?.percentage,
        away.over55?.percentage
      );

      statRow(
        "Over 6.5 (%)",
        home.over65?.percentage,
        away.over65?.percentage
      );

      statRow(
        "Squadra Over 1.5 (%)",
        home.teamOver15?.percentage,
        away.teamOver15?.percentage
      );

      statRow(
        "Squadra Over 2.5 (%)",
        home.teamOver25?.percentage,
        away.teamOver25?.percentage
      );

      statRow(
        "Vittorie storiche (%)",
        home.winRate?.percentage,
        away.winRate?.percentage
      );

      addText(
        panel,
        "p",
        "Campione tempi regolamentari: " +
        home.regulationSample +
        " / " +
        away.regulationSample
      );

      addText(
        panel,
        "p",
        "Partite con periodi completi: " +
        home.completePeriodSample +
        " / " +
        away.completePeriodSample
      );

      addText(
        panel,
        "p",
        "Scontri diretti: " +
        (analysis.h2h?.sample || 0)
      );

      addText(
        panel,
        "strong",
        analysis.sufficientData
          ? "CAMPIONE MINIMO RAGGIUNTO"
          : "DATI STORICI INSUFFICIENTI",
        analysis.sufficientData
          ? "positive"
          : "warning"
      );

      addText(
        panel,
        "p",
        "ESITO: NON ANCORA VALIDATO",
        "warning"
      );

      addText(
        panel,
        "small",
        "Gol nei tempi regolamentari. " +
        "Frequenze storiche, non pronostici."
      );

      appendStats(card, panel);

    
    } else if (
      match.sport === "baseball" &&
      match.baseballAnalysis
    ) {

      const analysis =
        match.baseballAnalysis;

      const home = analysis.home.last20;
      const away = analysis.away.last20;

      const panel =
        document.createElement("div");

      panel.style.cssText =
        "background:#090e16;" +
        "padding:12px;" +
        "border-radius:10px;" +
        "border:1px solid #ff394c55;" +
        "margin:10px 0;";

      addText(
        panel,
        "strong",
        "BASEBALL ENGINE 1.0"
      ).style.color = "#ff394c";

      addText(
        panel,
        "p",
        "Campione storico: " +
        home.sample + " casa / " +
        away.sample + " ospite"
      );

      function format(value) {

        return Number.isFinite(value)
          ? value.toFixed(1)
          : "—";
      }

      function statRow(label, h, a) {

        const row =
          document.createElement("div");

        row.style.cssText =
          "display:grid;" +
          "grid-template-columns:1fr 2fr 1fr;" +
          "text-align:center;" +
          "align-items:center;" +
          "gap:5px;" +
          "padding:10px 0;" +
          "font-size:12px;" +
          "border-bottom:1px solid #283142;";

        addText(
          row,
          "strong",
          format(h)
        ).style.color = "#ff394c";

        addText(
          row,
          "span",
          label
        );

        addText(
          row,
          "strong",
          format(a)
        ).style.color = "#ff394c";

        panel.appendChild(row);
      }

      statRow(
        "Runs segnati",
        home.runsFor,
        away.runsFor
      );

      statRow(
        "Runs subiti",
        home.runsAgainst,
        away.runsAgainst
      );

      statRow(
        "Runs totali",
        home.totalRuns,
        away.totalRuns
      );

      statRow(
        "Over 6.5 (%)",
        home.over65?.percentage,
        away.over65?.percentage
      );

      statRow(
        "Over 7.5 (%)",
        home.over75?.percentage,
        away.over75?.percentage
      );

      statRow(
        "Over 8.5 (%)",
        home.over85?.percentage,
        away.over85?.percentage
      );

      statRow(
        "Over 9.5 (%)",
        home.over95?.percentage,
        away.over95?.percentage
      );

      statRow(
        "Squadra Over 2.5 (%)",
        home.teamOver25?.percentage,
        away.teamOver25?.percentage
      );

      statRow(
        "Squadra Over 3.5 (%)",
        home.teamOver35?.percentage,
        away.teamOver35?.percentage
      );

      statRow(
        "Run 1° inning (%)",
        home.firstInningRun?.percentage,
        away.firstInningRun?.percentage
      );

      statRow(
        "Zero run 1° inning (%)",
        home.firstInningNoRun?.percentage,
        away.firstInningNoRun?.percentage
      );

      statRow(
        "Runs primi 5 inning",
        home.firstFiveAverage,
        away.firstFiveAverage
      );

      statRow(
        "Vittorie storiche (%)",
        home.winRate?.percentage,
        away.winRate?.percentage
      );

      for (let i = 1; i <= 9; i++) {

        statRow(
          "Runs " + i + "° inning",
          home.innings?.[i],
          away.innings?.[i]
        );
      }

      addText(
        panel,
        "p",
        "Campione 1° inning: " +
        home.firstInningSample +
        " / " +
        away.firstInningSample
      );

      addText(
        panel,
        "p",
        "Campione primi 5 inning: " +
        home.firstFiveSample +
        " / " +
        away.firstFiveSample
      );

      addText(
        panel,
        "p",
        "Scontri diretti: " +
        (analysis.h2h?.sample || 0)
      );

      addText(
        panel,
        "strong",
        analysis.sufficientData
          ? "CAMPIONE MINIMO RAGGIUNTO"
          : "DATI STORICI INSUFFICIENTI",
        analysis.sufficientData
          ? "positive"
          : "warning"
      );

      addText(
        panel,
        "p",
        "ESITO: NON ANCORA VALIDATO",
        "warning"
      );

      addText(
        panel,
        "small",
        "Medie e frequenze storiche. " +
        "Non sono probabilita future."
      );

      appendStats(card, panel);

    } else if (match.anomaly) {
      
         

      addText(
        card,
        "strong",
        match.anomaly,
        "positive"
      );

      if (
        Number.isFinite(match.probability) &&
        match.probability >= 0 &&
        match.probability <= 100
      ) {

        addText(
          card,
          "h2",
          match.probability.toFixed(1) + "%"
        );
      }

    } else {

      addText(
        card,
        "p",
        "ANALISI IN ATTESA",
        "warning"
      );
    }
    

    addText(
      card,
      "small",
      "Dati memorizzati • Smart Cache"
    );

    container.appendChild(card);
  });
      }


function updateCacheStatus() {

  setText(
    "systemStatus",
    "● INTERFACCIA ATTIVA"
  );

  setText(
    "cacheStatus",
    "SMART CACHE LOCALE"
  );

  const date = new Date(state.lastUpdate);

  if (
    state.lastUpdate &&
    Number.isFinite(date.getTime())
  ) {

    setText(
      "lastUpdate",
      "Ultimo salvataggio: " +
      date.toLocaleString("it-IT")
    );

  } else {

    setText(
      "lastUpdate",
      "Ultimo aggiornamento: nessuno"
    );
  }
}

function renderNBAClean() {
  const box = byId("resultsContainer");
  const matches = availableMatches()
    .filter(m => m.status === "scheduled");

  const technical = document.createElement("details");
  addText(technical, "summary", "⚙️ Dettagli tecnici");
  technical.append(...box.childNodes);

  const heading = document.querySelector(
    ".results-panel .section-header h2"
  );

  if (heading) heading.textContent = "Risultati";

  setText("resultsCount", matches.length + " partite");

  const approved = document.createElement("article");
  approved.className = "match-card";
  approved.style.borderColor = "#22c55e";

  addText(approved, "h3",
    "🟢 APPROVATE DAL SISTEMA (0)").style.color = "#22c55e";

  addText(approved, "p",
    "Nessun segnale NBA validato dal motore.");

  box.appendChild(approved);

  const title = addText(box, "h3", "Partite proposte");
  addText(box, "small", "Frequenze storiche ≥70% · Da studiare");

  let count = 0;

  for (const match of matches) {
    const a = match.basketAnalysis;
    const age = Date.now() - Date.parse(a?.analyzedAt);

    if (!a?.sufficientData ||
        !(age >= 0 && age < 86400000)) continue;

    const home = a.home.last20;
    const away = a.away.last20;
    const rows = [];

    function addMarket(label, h, v) {
      if (!h || !v || h.sample < 10 || v.sample < 10) return;

      const p = Math.min(
        100 * h.hits / h.sample,
        100 * v.hits / v.sample
      );

      if (Number.isFinite(p) && p >= 70 && p <= 100) {
        rows.push({ label, percentage: Math.floor(p) });
      }
    }

    addMarket(match.home + " vincente",
      home.winRate, away.lossRate);

    addMarket(match.away + " vincente",
      home.lossRate, away.winRate);
function marginFrequency(summary, field, test) {
  const values = (
    summary?.marketSamples?.[field] || []
  ).filter(Number.isFinite);

  return {
    sample: values.length,
    hits: values.filter(test).length
  };
}

addMarket(
  match.home + " vincente 1T",
  marginFrequency(home, "halfMargin", v => v > 0),
  marginFrequency(away, "halfMargin", v => v < 0)
);

addMarket(
  match.away + " vincente 1T",
  marginFrequency(home, "halfMargin", v => v < 0),
  marginFrequency(away, "halfMargin", v => v > 0)
);

function addHandicap(team, own, opponent, field, lines, period) {
  for (const line of lines) {
    const before = rows.length;

    addMarket(
      team + " Handicap " +
      (line > 0 ? "+" : "") + line + period,

      marginFrequency(own, field, v => v + line > 0),

      marginFrequency(opponent, field, v => -v + line > 0)
    );

    if (rows.length > before) break;
  }
}

const fullLines = [-10.5, -7.5, -4.5, -1.5, 1.5, 4.5, 7.5, 10.5];
const halfLines = [-5.5, -3.5, -1.5, 1.5, 3.5, 5.5];

function addUnambiguousHandicap(field, lines, period) {
  const start = rows.length;

  addHandicap(match.home, home, away,
    field, lines, period);

  addHandicap(match.away, away, home,
    field, lines, period);

  // Evita selezioni ambigue su entrambe le squadre
  if (rows.length - start === 2) {
    rows.splice(start, 2);
  }
}

addUnambiguousHandicap("margin", fullLines, "");
addUnambiguousHandicap("halfMargin", halfLines, " 1T");

addMarket(
  "Più punti nel primo tempo",
  home.morePointsFirstHalf,
  away.morePointsFirstHalf
);

addMarket(
  "Più punti nel secondo tempo",
  home.morePointsSecondHalf,
  away.morePointsSecondHalf
);

for (const market of BASKET_ENGINE.dynamicMarkets(a)) {
  if (!["total", "h1", "q1", "q2", "q3", "q4"]
      .includes(market.type)) continue;

  addMarket(
    market.label,
    BASKET_ENGINE.marketFrequency(
      home, market.key, "home"
    ),
    BASKET_ENGINE.marketFrequency(
      away, market.key, "away"
    )
  );
}

    if (!rows.length) continue;
    count++;

    const card = document.createElement("article");
    card.className = "match-card";

    addText(card, "small", "🇺🇸 NBA · " +
      new Date(match.date).toLocaleString("it-IT", {
        timeZone: "Europe/Rome"
      }));

    addText(card, "h3", match.home + " – " + match.away);

    rows.sort((a, b) => b.percentage - a.percentage);

const sections = [
  ["full", "🏀 PARTITA INTERA", "#38bdf8"],
  ["half", "⏱️ PRIMO TEMPO", "#c4b5fd"],
  ["quarters", "📊 QUARTI", "#f0abfc"],
  ["compare", "⚡ CONFRONTO TEMPI", "#67e8f9"]
];

function marketSection(label) {
  if (/più punti nel/i.test(label)) return "compare";
  if (/quarto/i.test(label)) return "quarters";
  if (/\b1T\b/.test(label)) return "half";
  return "full";
}

for (const [type, name, sectionColor] of sections) {

  const group = rows.filter(item =>
    marketSection(item.label) === type
  );

  if (!group.length) continue;

  addText(card, "h4", name).style.cssText =
    "color:" + sectionColor +
    ";margin:14px 0 6px;font-size:13px;";

  for (const item of group) {

    const color = /handicap/i.test(item.label)
      ? "#fb923c"
      : /vincente/i.test(item.label)
        ? "#38bdf8"
        : type === "quarters"
          ? "#f0abfc"
          : type === "compare"
            ? "#67e8f9"
            : "#c4b5fd";

    const row = document.createElement("div");

    row.style.cssText =
      "display:flex;justify-content:space-between;" +
      "align-items:center;gap:12px;padding:12px;" +
      "margin:6px 0;border-radius:8px;" +
      "background:#101827;border-left:3px solid " +
      color;

    const label = item.label
      .replace(/\b1T\b/g, "")
      .replace(/\s+/g, " ")
      .trim();

    addText(row, "span", label)
      .style.color = color;

    addText(row, "strong", item.percentage + "%")
      .style.cssText =
      "color:#fbbf24;font-size:20px;white-space:nowrap;";

    card.appendChild(row);
  }
}

    box.appendChild(card);
  }

  title.textContent = "Partite proposte (" + count + ")";

  if (!count) {
    addText(box, "p", "Nessuna frequenza idonea disponibile.");
  }
  // V180 - NBA PLAYER EXPERT

  const playerPanel = document.createElement("article");
  playerPanel.className = "match-card";
  playerPanel.style.borderColor = "#38bdf8";

  addText(playerPanel, "h3",
    "🏀 NBA PLAYER EXPERT").style.color = "#38bdf8";

  const playerStatus = addText(
    playerPanel, "small", "Caricamento statistiche..."
  );

  box.appendChild(playerPanel);

  void (async () => {
    try {
      const saved = await SMART_CACHE.load(
        "nba_player_history_v177"
      );

      if (!playerPanel.isConnected) return;

      const now = Date.now();

      const games = [...new Map(
        (saved?.data?.games || [])
          .filter(g =>
            Date.parse(g.date) < now &&
            Date.parse(g.date) > now - 60 * 86400000
          )
          .map(g => [String(g.id), g])
      ).values()].sort(
        (a, b) => Date.parse(b.date) - Date.parse(a.date)
      );

      playerStatus.textContent =
        "Partite archiviate: " + games.length +
        " · Medie storiche, non previsioni";

      const minutes = value => {
        const m = /^(\d+)(?::([0-5]\d))?$/
          .exec(String(value ?? "").trim());

        return m ? Number(m[1]) +
          Number(m[2] || 0) / 60 : 0;
      };

      for (const match of matches.filter(
        m => Date.parse(m.date) > now
      )) {
        const details = document.createElement("details");
        details.style.margin = "14px 0";

        addText(details, "summary",
          match.home + " – " + match.away
        ).style.cssText =
          "color:#38bdf8;font-weight:bold;cursor:pointer;";

        for (const [teamId, teamName] of [
          [match.homeId, match.home],
          [match.awayId, match.away]
        ]) {
          const id = String(teamId);

          const history = games.filter(g =>
            String(g.home) === id ||
            String(g.away) === id
          ).slice(0, 20);

          addText(details, "h4", teamName)
            .style.color = "#fbbf24";

          if (!history.length) {
            addText(details, "small",
              "Storico giocatori non disponibile.");
            continue;
          }

          const recentIds = new Set(
            (history[0].players || [])
              .filter(p =>
                String(p.teamId) === id &&
                minutes(p.minutes) > 0
              )
              .map(p => String(p.playerId))
          );

          const totals = new Map();

          for (const game of history) {
            for (const p of game.players || []) {

              const pid = String(p.playerId);
              const min = minutes(p.minutes);

              if (String(p.teamId) !== id ||
                  !recentIds.has(pid) ||
                  min <= 0 ||
                  ![p.points, p.assists, p.rebounds]
                    .every(v =>
                      Number.isInteger(v) && v >= 0
                    )) continue;

                            const x = totals.get(pid) || {
                name: p.name,
                n: 0,
                min: 0,
                pts: 0,
                ast: 0,
                reb: 0,
                samples: []
              };

              x.n++;
              x.min += min;
              x.pts += p.points;
              x.ast += p.assists;
              x.reb += p.rebounds;

              x.samples.push({
                pts: p.points,
                ast: p.assists,
                reb: p.rebounds
              });

              totals.set(pid, x);
            }
          }

          const players = [...totals.values()].sort(
            (a, b) => b.min / b.n - a.min / a.n
          );

          addText(details, "small",
            "Giocatori dell'ultima partita archiviata. " +
            "Formazione non confermata.");

          const markets = [
            {
              key: "pts",
              name: "Punti",
              color: "#38bdf8",
              lines: [10, 15, 20, 25, 30, 35]
            },
            {
              key: "ast",
              name: "Assist",
              color: "#c4b5fd",
              lines: [3, 5, 7, 10]
            },
            {
              key: "reb",
              name: "Rimbalzi",
              color: "#fb923c",
              lines: [4, 6, 8, 10, 12]
            }
          ];

          for (const p of players) {
            const row = document.createElement("div");

            row.style.cssText =
              "background:#101827;padding:12px;" +
              "margin:8px 0;border-radius:8px;" +
              "border-left:3px solid #38bdf8;";

            addText(row, "strong", p.name);

            addText(row, "small",
              p.n + " presenze · " +
              (p.min / p.n).toFixed(1) + " min medi"
            ).style.display = "block";

            for (const market of markets) {
              addText(row, "div",
                market.name + ": " +
                (p[market.key] / p.n).toFixed(1)
              ).style.color = market.color;
            }

            if (p.n < 10) {

              addText(row, "small",
                "⏳ Raccolta storico: " + p.n +
                "/10 presenze"
              ).style.color = "#fbbf24";

            } else {

              addText(row, "h4",
                "📊 FREQUENZE STORICHE"
              ).style.color = "#38bdf8";

              let signals = 0;

              for (const market of markets) {
                for (const line of [...market.lines].reverse()) {

                  const hits = p.samples.filter(
                    x => x[market.key] >= line
                  ).length;

                  const rate = hits / p.n;

                  if (rate < 0.70) continue;

                  const z = 1.96;
                  const n = p.n;

                  const wilson = (
                    rate + z*z/(2*n) -
                    z*Math.sqrt(
                      rate*(1-rate)/n + z*z/(4*n*n)
                    )
                  ) / (1 + z*z/n);

                  addText(row, "div",
                    market.name + " " + line + "+: " +
                    Math.round(rate * 100) + "%"
                  ).style.cssText =
                    "color:" + market.color +
                    ";font-weight:bold;font-size:18px;";

                  addText(row, "small",
                    hits + "/" + n +
                    " · Wilson: " +
                    Math.floor(wilson * 100) + "%"
                  ).style.display = "block";

                  signals++;
                  break;
                }
              }

              if (!signals) {
                addText(row, "small",
                  "Nessuna frequenza superiore o uguale al 70%.");
              }
            }

            details.appendChild(row);
          }
        }

        playerPanel.appendChild(details);
      }

    } catch (error) {
      playerStatus.textContent =
        "Archivio giocatori non disponibile.";
    }
  })();
  box.appendChild(technical);
}

function renderDashboard() {
  updateSportButtons();
  updateDateButtons();
  updateSportCounts();
  updateCacheStatus();
  renderMatches();
  renderNBAClean();
}

function selectSport(sport) {

  state.sport = "basketball";

  saveSettings();
  renderDashboard();
}

function selectDays(days) {

if (![1, 2].includes(days)) {
    
    return;
  }

  state.days = days;

  saveSettings();
  renderDashboard();
}



async function scanMatches() {

  const button = byId("searchButton");

  if (button.disabled) return;

  button.disabled = true;

  try {
    if (autoHistoryTask) {
      await autoHistoryTask;
    }
    if (!API_CLIENT.hasToken()) {

      await connectApi();

      if (!API_CLIENT.hasToken()) {
        return;
      }
    }

    const selectedSports =
      state.sport === "all"
        ? Object.keys(SPORTS)
        : [state.sport];

    const selectedDays = Math.min(2, state.days);

    const dates = [];

    for (let i = 0; i < selectedDays; i++) {

      const day = new Date();

      day.setDate(day.getDate() + i);

      const date =
        day.getFullYear() + "-" +
        String(day.getMonth() + 1)
          .padStart(2, "0") + "-" +
        String(day.getDate())
          .padStart(2, "0");

      dates.push(date);
    }

    let downloaded = [];

    const report = [];

    let completed = 0;

    let successful = 0;

    const total =
      selectedSports.length * dates.length;

    for (const sport of selectedSports) {

      let sportCount = 0;

      for (const date of dates) {

        completed++;

        setText(
          "searchStatus",
          "Scansione " +
          SPORTS[sport] +
          " • " + date +
          " • " + completed +
          "/" + total
        );

        try {

          const data =
            await API_CLIENT.getGames(
              sport,
              date
            );

          if (!Array.isArray(data.games)) {

            throw new Error(
              "Dati API non validi"
            );
          }

          const normalized =
  SPORTS_DATA.normalizeGames(
    sport,
    data.games
  ).filter(match =>
    match.sport === "basketball" &&
    String(match.league || "")
      .trim().toUpperCase() === "NBA"
  );

          downloaded.push(
            ...normalized
          );

          sportCount += normalized.length;

          successful++;

        } catch (error) {

          report.push(
            SPORTS[sport] +
            " " + date +
            ": " + error.message
          );
        }
      }

      report.push(
        SPORTS[sport] +
        ": " + sportCount +
        " partite acquisite"
      );
    }

    if (successful > 0) {

      const merged =
        SPORTS_DATA.mergeMatches(
          state.matches,
          downloaded
        );

      const saved =
        await saveMatches(merged);

      if (!saved) {

        throw new Error(
          "Salvataggio non riuscito"
        );
      }
    }

    try {

      const status =
        await API_CLIENT.getStatus();

      if (Array.isArray(status.sports)) {

        renderApiStatus(status.sports);
      }

    } catch (error) {

      console.warn(
        "API Guardian:", error
      );
    }

    setText(
      "searchStatus",
      successful > 0
        ? "Scansione terminata • " +
          downloaded.length +
          " partite acquisite • " +
          successful + "/" + total +
          " ricerche riuscite"
        : "Scansione non riuscita. " +
          "Memoria precedente conservata."
    );

    window.v171ScanReport = report.slice();
    setText(
      "analysisReport",
      "V6 MULTISPORT EXPERT\n\n" +
      report.join("\n") +
      "\n\nArchivio: " +
      state.matches.length +
      " partite memorizzate"
    );
    // V135 SMART SCAN RECOVERY
return successful === total && total > 0;

  } catch (error) {

    setText(
      "searchStatus",
      "Errore: " + error.message
    );

  } finally {

    button.disabled = false;
  }
}



function bindEvents() {

  document.querySelectorAll(
    ".sport-card"
  ).forEach(button => {

    button.addEventListener(
      "click",
      () => selectSport(button.dataset.sport)
    );
  });

  document.querySelectorAll(
    ".date-button"
  ).forEach(button => {

    button.addEventListener(
      "click",
      () => selectDays(
        Number(button.dataset.days)
      )
    );
  });

  byId("topOnly").addEventListener(
    "change",
    event => {

      state.topOnly = event.target.checked;

      saveSettings();
      renderDashboard();
    }
  );

    byId("searchButton").addEventListener(
    "click",
    async () => {
      await scanMatches();
      await runBasketAnalysis();
    }
  );

  
  byId("budgetSettings").addEventListener(
    "click",
    configureBankroll
  );

  byId("openBankroll").addEventListener(
    "click",
    openBankrollManager
  );

  renderBankroll();

  window.addEventListener(
    "resize",
    drawBankrollChart
  );

  
  byId("settingsButton").addEventListener(
    "click",
    connectApi
  );

  
  byId("aiAnalysis").addEventListener(
    "click",
    runBasketAnalysis
  );

  
  byId("antiFalse").addEventListener(
    "click",
    openAntiFalse
  );

  
  byId("historyButton").addEventListener(
    "click",
    openBacktest
  );

  byId("valueBet").addEventListener(
    "click",
    openValueBet
  );

  byId("calculateValue").addEventListener(
    "click",
    calculateManualValue
  );

  
    byId("betGuide").addEventListener(
    "click",
    openExpertAgent
  );
}



async function openExpertAgent() {

  const panel =
    byId("agentPanel");

  const content =
    byId("agentContent");

  panel.hidden = !panel.hidden;

  if (panel.hidden) return;

  content.textContent =
    "Controllo statistico in corso...";

  panel.scrollIntoView({

    behavior: "smooth",

    block: "start"

  });

  try {

    const matches =
      availableMatches().filter(

        match =>
          match.status === "scheduled"

      );

    const stats =
      await ANTI_FALSE.getStats();

    content.replaceChildren();

    let sufficient = 0;
    let insufficient = 0;
    let waiting = 0;
    let candidateCount = 0;
    let observedSignals = 0;
let confirmedSignals = 0;
let linkedMarkets = 0;
let missingMarkets = 0;
let rejectedMarkets = 0;
const coverageMap = new Map();
    for (const match of matches) {

      const analysis =

        match.basketAnalysis ||

        match.hockeyAnalysis ||

        match.baseballAnalysis;

      if (!analysis) {

        waiting++;
        continue;
      }

      if (!analysis.sufficientData) {

      insufficient++;

const coverageKey = [
  match.sport,
  match.leagueId
].join("|");

if (!coverageMap.has(coverageKey)) {
  coverageMap.set(coverageKey, {
    sport: match.sport,
    leagueId: match.leagueId,
    league: match.league || match.leagueName ||
      String(match.leagueId),
    missing: 0
  });
}

coverageMap.get(coverageKey).missing++;

        continue;
      }

      sufficient++;

      const candidates =
        ANOMALY_DETECTOR.detect(match);

      for (const candidate of candidates) {

        candidateCount++;

                const memory = readStorage(
          "v6_predictive_validation_v114",
          {}
        );

        const key = [
          match.sport,
          match.leagueId,
          candidate.key
        ].join("|");

        const check =
          memory?.leagueMarkets?.[key];
if (!check) {
  missingMarkets++;
} else {
  linkedMarkets++;

  if (check.anomalyPassed !== true) {
    rejectedMarkets++;
  }
}
            if (
  check?.anomalyPassed === true &&
  check?.training &&
  check?.holdout &&
  check?.holdoutCheck
) {
          observedSignals++;

          const card =
            document.createElement("div");

          card.className = "af-item";

          card.style.cssText =
            "border:1px solid #29df94;" +
            "margin:12px 0;padding:16px;" +
            "border-radius:12px;";

          addText(
            card, "h3",
            "ANOMALIA SELEZIONATA"
          ).style.color = "#29df94";

          addText(
            card, "p",
                        match.home + " vs " +
            match.away
          );

          addText(
            card, "p",
                        candidate.market || candidate.key
          );
// V137 HYBRID RECENT FORM
const formKeys = {
  basketball: ["pointsFor", "pointsAgainst"],
  hockey: ["goalsFor", "goalsAgainst"],
  baseball: ["runsFor", "runsAgainst"]
};

const keys = formKeys[match.sport];

if (keys) {
  addText(card, "h3", "FORMA RECENTE");

  for (const [label, team] of [
    ["Casa", analysis.home],
    ["Trasferta", analysis.away]
  ]) {
    for (const n of [5, 10, 20]) {
      const row = team?.["last" + n];

      const valid =
        row?.sample >= n &&
        Number.isFinite(row[keys[0]]) &&
        Number.isFinite(row[keys[1]]);

      addText(
        card, "p",
        label + " ultime " + n + ": " +
        (valid
          ? row[keys[0]].toFixed(1) +
            " fatti / " +
            row[keys[1]].toFixed(1) +
            " subiti"
          : "Dati insufficienti")
      );
    }
  }
}
              // V137 HOME AWAY PERFORMANCE
if (keys) {
  addText(card, "h3", "CASA / TRASFERTA");

  for (const [label, row] of [
    ["Squadra casa", analysis.home?.atHome],
    ["Squadra ospite", analysis.away?.awayGames]
  ]) {
    const valid =
      row?.sample >= 5 &&
      Number.isFinite(row[keys[0]]) &&
      Number.isFinite(row[keys[1]]);

    addText(
      card, "p",
      label + ": " +
      (valid
        ? row[keys[0]].toFixed(1) +
          " fatti / " +
          row[keys[1]].toFixed(1) +
          " subiti | Campione: " +
          row.sample
        : "Dati insufficienti")
    );
  }
}
              // V138 HYBRID MATCH CONTEXT
addText(card, "h3", "CONTESTO PARTITA");

addText(
  card, "p",
  "Campionato: " +
  (match.league || "Non disponibile")
);

addText(
  card, "p",
  "Fase: " +
  (match.stage ?? "Non disponibile")
);

addText(
  card, "p",
  "Turno: " +
  (match.round ?? "Non disponibile")
);
              // V138 REST & RECOVERY DISPLAY
addText(card, "h3", "REST & RECOVERY");

for (const side of ["home", "away"]) {
  const hours = analysis.restHours?.[side];

  const valid =
    Number.isFinite(hours) && hours >= 0;

  addText(
    card, "p",
    (side === "home" ? "Casa: " : "Trasferta: ") +
    (valid
      ? hours + " ore | " +
        (hours / 24).toFixed(1) + " giorni"
      : "Dati non disponibili")
  );
}
          addText(
  card, "p",
  "Storico 70%: " +
  check.training.frequency + "% | " +
  check.training.hits + "/" +
  check.training.sample
);

addText(
  card, "p",
  "Verifica 30%: " +
  check.holdout.frequency + "% | " +
  check.holdout.hits + "/" +
  check.holdout.sample
).style.color = "#29df94";

addText(
  card, "p",
  "Wilson verifica: " +
  check.holdoutCheck.lowerBound + "%"
);

addText(
  card, "p",
  "Vantaggio indipendente: +" +
  check.holdoutLift + " punti %"
);

const confirmed =
  
match.sport !== "basketball" &&
  
  check.predictivePassed === true;
if (confirmed) {
  confirmedSignals++;
}
const signalColor =
  confirmed ? "#29df94" : "#ffad32";

card.style.borderColor = signalColor;

card.querySelector("h3").textContent =
  confirmed
    ? "ANOMALIA CONFERMATA"
    : "ANOMALIA IN OSSERVAZIONE";

card.querySelector("h3").style.color =
  signalColor;

addText(
  card, "h3",
  confirmed
    ? "TEST 70/30 SUPERATO"
    : "TEST 70/30 NON SUPERATO"
).style.color = signalColor;

addText(
  card, "small",
  confirmed
    ? "CONTROLLO QUOTA PRELIMINARE"
    : "NO BET - VERIFICA INSUFFICIENTE"
).style.color = signalColor;
if (!confirmed) {

  const reasons = [];

  const phases = [
    ["Training", check.training,
      check.trainingCheck,
      check.trainingBaselineSample,
      check.trainingLift],

    ["Holdout", check.holdout,
      check.holdoutCheck,
      check.holdoutBaselineSample,
      check.holdoutLift]
  ];

  for (const [name, part, test, base, lift] of phases) {

    if ((part?.sample || 0) < 50)
      reasons.push(name + ": campione " +
        (part?.sample || 0) + "/50");

    if ((test?.observedRate ?? 0) < 80)
      reasons.push(name + ": frequenza sotto 80%");

    if ((test?.lowerBound ?? 0) < 65)
      reasons.push(name + ": Wilson sotto 65%");

    if ((base || 0) < 100)
      reasons.push(name + ": campione campionato " +
        (base || 0) + "/100");

    if (lift == null || lift < 8)
      reasons.push(name + ": vantaggio insufficiente");
  }

  addText(card, "h3",
    "MOTIVI ESCLUSIONE"
  ).style.color = "#ffad32";

  for (const reason of reasons) {
    addText(card, "p",
      "❌ " + reason
    ).style.color = "#ffad32";
  }
}
          const oddsInput = document.createElement("input");

oddsInput.type = "number";
oddsInput.min = "1.01";
oddsInput.step = "0.01";
oddsInput.placeholder = "Inserisci quota bookmaker";

oddsInput.style.cssText =
  "width:100%;padding:14px;margin-top:15px;" +
  "background:#1b2435;color:white;" +
  "border:1px solid #29df94;" +
  "border-radius:10px;font-size:18px;";

card.appendChild(oddsInput);

const oddsButton = document.createElement("button");

oddsButton.textContent = "CONTROLLA QUOTA";

oddsButton.style.cssText =
  "width:100%;padding:14px;margin-top:10px;" +
  "background:#ff6500;color:white;" +
  "border:0;border-radius:10px;" +
  "font-weight:bold;";

card.appendChild(oddsButton);

const oddsResult = document.createElement("p");

card.appendChild(oddsResult);

oddsButton.type = "button";

function invalidateStudioQuote() {
  const key = "v6_studio_multisport_feed_v1";

  const id = [
    match.sport,
    match.id,
    candidate.key
  ].join("|");

  const stored = readStorage(key, []);

  if (Array.isArray(stored)) {
    return writeStorage(
      key,
      stored.filter(item => item.id !== id)
    );
  }

  return false;
}

oddsInput.addEventListener(
  "input", invalidateStudioQuote
);

oddsButton.onclick = () => {

  if (!invalidateStudioQuote()) {
    oddsResult.textContent =
      "Errore aggiornamento quote Studio.";
    return;
  }

  const odds = VALUE_BET_ENGINE.parseOdds(
    oddsInput.value
  );

  if (!Number.isFinite(odds) || odds <= 1) {
    oddsResult.textContent =
      "Inserisci una quota valida.";
    oddsResult.style.color = "#ffad32";
    return;
  }
// V136 HYBRID ODDS FILTER
if (odds < 1.25) {
  oddsResult.textContent =
    "NO BET - Quota inferiore a 1.25";
  oddsResult.style.color = "#ff5555";
  return;
}
  // V136 HYBRID QUOTE CLASS
const quotaClass =
  odds >= 1.50 && odds <= 2.30
    ? "Fascia singola"
    : odds >= 1.25 && odds < 1.50
      ? "Fascia multipla"
      : "Quota fuori fascia standard";

const implied = 100 / odds;

  const reference =
    check.holdoutCheck?.lowerBound;

  oddsResult.style.whiteSpace = "pre-line";
  oddsResult.style.lineHeight = "1.7";

  if (
    !Number.isFinite(reference) ||
    reference <= 0 ||
    reference > 100
  ) {
    oddsResult.style.color = "#ffad32";

    oddsResult.textContent =
      "Probabilita implicita: " +
      implied.toFixed(2) + "%\n" +
      "NO BET - RIFERIMENTO NON DISPONIBILE";

    return;
  }

  const fairOdds = 100 / reference;
  const edge = reference - implied;

  
const validated =
  match.sport !== "basketball" &&
  check.predictivePassed === true;
  

  let status = "";

  if (!validated) {
    status = "NO BET - TEST NON SUPERATO";
    oddsResult.style.color = "#ffad32";

  } else if (edge < 5) {
    status = "NO BET - MARGINE INSUFFICIENTE";
    oddsResult.style.color = "#ff5555";

  } else {
    status = "CONTROLLO PRELIMINARE SUPERATO";
    oddsResult.style.color = "#29df94";
  }
// V86 - STUDIO MULTISPORT EXPORT

if (
  validated &&
  edge >= 5 &&
  check.anomalyPassed === true &&
  match.status === "scheduled" &&
  Date.parse(match.date) > Date.now()
) {
  const studioKey = "v6_studio_multisport_feed_v1";

  const stored = readStorage(studioKey, []);

  const selection = {
    id: [
      match.sport,
      match.id,
      candidate.key
    ].join("|"),

    fixtureId: match.id,
    sport: match.sport,
    home: match.home,
    away: match.away,
    league: match.league || "",
    kickoff: match.date,

    market: candidate.market || candidate.key,
    marketKey: candidate.key,

    odds,
    fairOdds,
    reference,
    edge,

    frequency: check.holdout.frequency,
    sampleSize: check.holdout.sample,

    validated: true,
    source: "V6 MULTISPORT EXPERT",
    quoteSource: "manual",
    quoteAt: new Date().toISOString()
  };

  const previous = Array.isArray(stored)
    ? stored : [];

  const selections = previous.filter(item =>
    item.id !== selection.id &&
    Date.parse(item.kickoff) > Date.now()
  );

  selections.unshift(selection);

  const saved = writeStorage(
    studioKey,
    selections.slice(0, 100)
  );

  console.log("V86 Studio Export:", saved);
  // V92.7.2 - MULTISPORT VALIDATED LEDGER

try {
  const now = Date.now();

  if (
    saved &&
    selection.validated === true &&
    ["hockey", "baseball"].includes(selection.sport) &&
    Number.isFinite(selection.frequency) &&
    selection.frequency >= 75 &&
    selection.frequency <= 100 &&
    Number.isInteger(selection.sampleSize) &&
    selection.sampleSize >= 6 &&
    selection.odds >= 1.25 &&
    selection.odds <= 2.30 &&
    selection.reference - 100 / selection.odds >= 5 &&
    Date.parse(selection.kickoff) > now
  ) {

    const ledgerKey =
      "v92_multisport_simulation_ledger";

    const ledger = JSON.parse(
      localStorage.getItem(ledgerKey) || "[]"
    );

    if (!Array.isArray(ledger)) {
      throw new Error("Archivio non valido");
    }

    if (!ledger.some(x => x.id === selection.id)) {

      ledger.push({
        ...selection,
        leagueId: match.leagueId,
        season: match.season,
        homeId: match.homeId,
        awayId: match.awayId,
        approvalMode: "simulation",
        recordedAt: new Date(now).toISOString(),
        status: "pending",
        won: null,
        settledAt: null
      });

      if (!writeStorage(ledgerKey, ledger)) {
        throw new Error("Salvataggio non riuscito");
      }

      console.log("V92.7.2: Selezione registrata");
    }
  }

} catch (error) {
  console.warn("V92 Multisport Ledger:", error);
                                 }
    }
  oddsResult.textContent =
    "Quota inserita: " +
    odds.toFixed(2) + "\n" +
"Categoria quota: " + quotaClass + "\n" +
    "Probabilita implicita: " +
    implied.toFixed(2) + "%\n" +
    "Riferimento Wilson: " +
    reference.toFixed(2) + "%\n" +
    "Quota teorica: " +
    fairOdds.toFixed(2) + "\n" +
    "Margine statistico: " +
    edge.toFixed(2) + " punti %\n\n" +
    status + "\n" +
    "Valutazione statistica indicativa.";
};

content.appendChild(card);
                }
      }
    }

    const grid =
      document.createElement("div");

    grid.className = "af-grid";

    const items = [

      ["Partite disponibili", matches.length],

      ["Dati sufficienti", sufficient],

      ["Storico insufficiente", insufficient],

      ["Analisi in attesa", waiting],

      ["Tendenze rilevate", candidateCount],
["Mercati collegati", linkedMarkets],

["Mercati senza storico", missingMarkets],

["Mercati senza anomalia", rejectedMarkets],
      ["Segnali storici positivi", observedSignals],

      ["Test predittivi superati", confirmedSignals],

["Anomalie in osservazione",
  observedSignals - confirmedSignals],

["Pronostici validati", 0],

      ["Richieste API aggiuntive", 0]

    ];

    for (const [label, value] of items) {

  const item = document.createElement("div");

  item.className = "af-item";

  addText(item, "small", label);
  addText(item, "strong", String(value));

  grid.appendChild(item);
}

content.appendChild(grid);

const coverageRanking =
  Array.from(coverageMap.values())
    .sort((a, b) => b.missing - a.missing);

const coverageBox =
  document.createElement("div");

coverageBox.style.cssText =
  "padding:16px;margin-top:20px;" +
  "border:1px solid #29df94;" +
  "border-radius:14px;background:#111d2b;";

addText(
  coverageBox, "h3",
  "SMART COVERAGE V125"
).style.color = "#29df94";

const coveragePercent = matches.length
  ? (sufficient / matches.length) * 100
  : 0;

addText(
  coverageBox, "p",
  "Copertura statistica: " +
  coveragePercent.toFixed(1) + "%"
);

addText(
  coverageBox, "p",
  "Campionati con dati insufficienti: " +
  coverageRanking.length
);

addText(
  coverageBox, "h3",
  "PRIORITA RECUPERO STORICO"
).style.color = "#ffad32";

for (const item of coverageRanking.slice(0, 15)) {

  const sportIcon =
    item.sport === "basketball" ? "🏀" :
    item.sport === "hockey" ? "🏒" : "⚾";

  addText(
    coverageBox, "p",
    sportIcon + " " + item.league +
    " | ID: " + item.leagueId +
    " | Partite scoperte: " + item.missing
  );
const priorityButton =
  document.createElement("button");

priorityButton.type = "button";

priorityButton.textContent =
  "SELEZIONA CAMPIONATO";

priorityButton.style.cssText =
  "width:100%;padding:12px;" +
  "margin:8px 0 16px;" +
  "background:#ff6500;color:white;" +
  "border:0;border-radius:10px;" +
  "font-weight:bold;";

priorityButton.onclick = () => {

  loadMultiSeasonLeagues();

  const select = byId("multiSeasonLeague");

  const option = Array.from(select.options)
    .find(opt => {
      const [sport, league] =
        opt.value.split("|");

      return sport === item.sport &&
        league === String(item.leagueId);
    });

  if (!option) {
    alert("Campionato non disponibile.");
    return;
  }

  select.value = option.value;

  const details = select.closest("details");

  if (details) details.open = true;

  select.scrollIntoView({
    behavior: "smooth",
    block: "center"
  });
};

coverageBox.appendChild(priorityButton);
}

content.appendChild(coverageBox);

    addText(

      content,

      "h3",

      "CONTROLLO DEL MODELLO",

      "warning"

    );

    addText(

      content,

      "p",

      "Nessuna proposta validata disponibile."

    );

    addText(

      content,

      "p",

      "Singola e doppia non disponibili " +

      "senza probabilita validate."

    );

    addText(

      content,

      "small",

      "Il sistema utilizza dati statistici " +

      "e controlli di affidabilita."

    );

  } catch (error) {

    content.textContent =

      "Errore Expert Agent: " +

      error.message;
  }
}


function openValueBet() {

  const panel =
    byId("valueBetPanel");

  panel.hidden = !panel.hidden;

  if (!panel.hidden) {

    panel.scrollIntoView({

      behavior: "smooth",

      block: "start"

    });
  }
}

function calculateManualValue() {

  const content =
    byId("valueBetContent");

  content.replaceChildren();

  const odds =
    byId("manualOdds").value;

  const result =
    VALUE_BET_ENGINE.evaluate(
      odds,
      null
    );

  if (result.status === "invalid") {

    addText(

      content,

      "strong",

      "Inserisci una quota valida superiore a 1.",

      "warning"

    );

    return;
  }

  const grid =
    document.createElement("div");

  grid.className = "af-grid";

  const items = [

    [
      "Quota inserita",
      result.odds.toFixed(2)
    ],

    [
      "Probabilita implicita",
      result.impliedProbability + "%"
    ],

    [
      "Probabilita modello",
      "—"
    ],

    [
      "Quota equa",
      "—"
    ],

    [
      "Valore atteso",
      "—"
    ],

    [
      "Differenza probabilita",
      "—"
    ]

  ];

  for (const [label, value] of items) {

    const item =
      document.createElement("div");

    item.className = "af-item";

    addText(
      item,
      "small",
      label
    );

    addText(
      item,
      "strong",
      value
    );

    grid.appendChild(item);
  }

  content.appendChild(grid);

  addText(

    content,

    "h3",

    "MODELLO NON VALIDATO",

    "warning"

  );

  addText(

    content,

    "p",

    "La quota e stata acquisita. " +

    "Valore atteso non disponibile " +

    "senza probabilita attendibili."

  );
}

  
function appendReliability(item, market) {

  const result =
    RELIABILITY_ENGINE.evaluate(market);

  const panel =
    document.createElement("div");

  panel.style.cssText =

    "margin-top:12px;" +

    "padding:12px;" +

    "background:#101820;" +

    "border-radius:8px;" +

    "border:1px solid #283142;";

  const color =

    result.status === "observed_signal"

      ? "#29df94"

      : result.status === "weak"

        ? "#ff394c"

        : "#ffb347";

  addText(

    panel,

    "strong",

    result.label

  ).style.color = color;

  addText(

    panel,

    "p",

    "Campione: " +

    (result.sample || 0) +

    " / " +

    RELIABILITY_ENGINE.CONFIG.minSample

  );

  if (result.lowerBound !== null) {

    addText(

      panel,

      "p",

      "Limite inferiore: " +

      result.lowerBound + "%"

    );

    addText(

      panel,

      "p",

      "Limite superiore: " +

      result.upperBound + "%"

    );

    const track =
      document.createElement("div");

    track.style.cssText =

      "height:8px;" +

      "background:#283142;" +

      "border-radius:8px;" +

      "overflow:hidden;";

    const bar =
      document.createElement("div");

    bar.style.cssText =

      "height:100%;" +

      "background:" + color + ";" +

      "width:" + result.lowerBound + "%;";

    track.appendChild(bar);

    panel.appendChild(track);
  }

  addText(

    panel,

    "small",

    "Validazione predittiva non completata."

  );

  item.appendChild(panel);
}

    
async function renderAntiFalse() {

  const content =
    byId("antiFalseContent");

  content.replaceChildren();

  try {

    const stats =
      await ANTI_FALSE.getStats();

    addText(
      content,
      "div",
      stats.hitRate === null
        ? "—"
        : stats.hitRate + "%",
      "af-score"
    );

    addText(
      content,
      "p",
      "Frequenza complessiva (tutti i mercati, incluso storico)"
    );

    const grid =
      document.createElement("div");

    grid.className = "af-grid";

    const items = [

      [
        "Registrate",
        stats.registered,
        "#ffffff"
      ],

      [
        "In attesa",
        stats.pending,
        "#ffb347"
      ],

      [
        "Confermate",
        stats.hits,
        "#29df94"
      ],

      [
        "Non confermate",
        stats.misses,
        "#ff394c"
      ],

      [
        "Non verificabili",
        stats.unverified,
        "#ffb347"
      ],

      [
        "Escluse",
        stats.excluded,
        "#a9b9cf"
      ]

    ];

    for (const [label, value, color] of items) {

      const item =
        document.createElement("div");

      item.className = "af-item";

      addText(item, "small", label);

      addText(
        item,
        "strong",
        String(value)
      ).style.color = color;

      grid.appendChild(item);
    }

    content.appendChild(grid);

  // V154 - ANTI-FALSE FAMILY AND LEAGUE REPORT

const familyLabels = {
  basketDynamic: "🏀 BASKET - MERCATI DINAMICI",
  basketLegacy: "📦 BASKET - ALTRI MERCATI / STORICO",
  hockey: "🏒 HOCKEY",
  baseball: "⚾ BASEBALL",
  other: "ALTRI SPORT"
};

for (const [key, label] of
  Object.entries(familyLabels)) {

  const family = stats.families?.[key];

  if (
    !family ||
    (key === "other" && !family.registered)
  ) continue;

  addText(content, "h3", label);

  const item =
    document.createElement("div");

  item.className = "af-market";

  addText(item, "p",
    "Registrate: " + family.registered +
    " | In attesa: " + family.pending
  );

  addText(item, "p",
    "Confermate: " + family.hits +
    " | Non confermate: " + family.misses
  );

  addText(item, "p",
    "Non verificabili: " + family.unverified +
    " | Escluse: " + family.excluded
  );

  addText(item, "strong",
    "Frequenza osservata: " +
    (family.hitRate === null
      ? "N/D"
      : family.hitRate + "%")
  );

  content.appendChild(item);

  for (const league of
    (stats.leagues || []).filter(
      entry => entry.family === key
    )) {

    const details =
      document.createElement("details");

    details.className = "af-market";

    addText(details, "summary",
      "Campionato ID " + league.leagueId +
      " | Verificate: " + league.settled +
      "/" + league.registered +
      " | In attesa: " + league.pending
    );

    for (const market of
      Object.values(league.markets)) {

      const row =
        document.createElement("div");

      addText(row, "strong", market.market);

      addText(row, "p",
        market.hits + "/" + market.sample +
        " confermate (" + market.hitRate + "%)"
      );

      appendReliability(row, market);

      details.appendChild(row);
    }

    content.appendChild(details);
  }
}

    addText(
      content,
      "p",
      stats.settled < 30
        ? "CAMPIONE DI VERIFICA INSUFFICIENTE"
        : "RISCONTRI DISPONIBILI - DA VALIDARE",
      "warning"
    );

    addText(
      content,
      "small",
      "Le frequenze osservate non sono " +
      "probabilita di vincita futura."
    );

  } catch (error) {

    addText(
      content,
      "p",
      "Errore registro: " +
      error.message,
      "warning"
    );
  }
}

async function openAntiFalse() {

  const panel =
    byId("antiFalsePanel");

  panel.hidden = !panel.hidden;

  if (!panel.hidden) {

    await renderAntiFalse();

    panel.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  }
}


async function openBacktest() {

  const panel =
    byId("backtestPanel");

  const content =
    byId("backtestContent");

  const button =
    byId("historyButton");

  if (button.disabled) return;

  if (!panel.hidden) {

    panel.hidden = true;
    return;
  }

  panel.hidden = false;
  button.disabled = true;

  content.textContent =
    "Backtesting in corso...";

  panel.scrollIntoView({

    behavior: "smooth",

    block: "start"

  });

  try {

    if (autoHistoryTask) {

      await autoHistoryTask;
    }

    const archives =
      await API_CLIENT.getAllArchives(
        60,
        false
      );

    const result =
      await BACKTESTING_ENGINE.run(
        archives
      );

        // V114 - Predictive Memory

    try {
      localStorage.setItem(
        "v6_predictive_validation_v114",
        JSON.stringify({
          version: "2.0",
          generatedAt: result.generatedAt,
          leagueMarkets: result.leagueMarkets || {}
        })
      );
    } catch (error) {
      console.warn(
        "Predictive Memory:",
        error.message
      );
    }
    // V132 SMART VALIDATION REFRESH
renderDashboard();
    const stats = result.summary;

    content.replaceChildren();

    // V113 - Predictive Validation

    const leagueChecks =
      Object.entries(result.leagueMarkets || {});

    const positiveSignals =
      leagueChecks.filter(([key, item]) =>
        item.reliability?.status ===
        "observed_signal"
      );

    addText(
      content,
      "h3",
      "PREDICTIVE VALIDATION 2.0"
    );

    addText(
      content,
      "p",
      "Mercati verificati: " +
      leagueChecks.length
    );

    addText(
      content,
      "p",
      "Segnali storici positivi: " +
      positiveSignals.length
    );
const trainingOK = leagueChecks.filter(
  ([key, item]) => item.trainingPassed === true
);

const holdoutOK = leagueChecks.filter(
  ([key, item]) => item.holdoutPassed === true
);

const predictiveOK = leagueChecks.filter(
  ([key, item]) => item.predictivePassed === true
);

addText(
  content, "h3",
  "DIAGNOSTICA PREDITTIVA V120"
);

addText(
  content, "p",
  "Storico 70% superato: " + trainingOK.length
);

addText(
  content, "p",
  "Verifica 30% superata: " + holdoutOK.length
);

addText(
  content, "p",
  "Entrambi superati: " + predictiveOK.length
);

    // V131 SMART PREDICTIVE DIAGNOSTIC
for (const [key, item] of leagueChecks) {

  const reasons = (phase) => {

    const data = item[phase];
    const check = item[phase + "Check"];
    const lift = item[phase + "Lift"];
    const baseline =
      item[phase + "BaselineSample"];

    const issues = [];

    if ((data?.sample || 0) < 50)
      issues.push("Campione insufficiente");

    if ((check?.observedRate || 0) < 80)
      issues.push("Frequenza inferiore a 80%");

    if ((check?.lowerBound || 0) < 65)
      issues.push("Wilson inferiore a 65%");

    if ((baseline || 0) < 100)
      issues.push("Baseline insufficiente");

    if (!Number.isFinite(lift) || lift < 8)
      issues.push("Vantaggio insufficiente");

    return issues.join(" / ") || 
      "Controllare esito motore";
  };

  const block = addText(
    content, "p",
    key +
    "\nTRAINING 70%: " +
    (item.trainingPassed
      ? "SUPERATO" : reasons("training")) +
    "\nCampione: " + item.training.sample +
    " | Lift: " + (item.trainingLift ?? "N/D") +
    "\nHOLDOUT 30%: " +
    (item.holdoutPassed
      ? "SUPERATO" : reasons("holdout")) +
    "\nCampione: " + item.holdout.sample +
    " | Lift: " + (item.holdoutLift ?? "N/D")
  );

  block.style.whiteSpace = "pre-line";
  block.style.color = item.predictivePassed
    ? "#29df94" : "#ffad32";
}
    for (const [key, item] of positiveSignals) {

      addText(
        content,
        "p",
        key +
        " | Campione: " + item.sample +
        " | Frequenza: " + item.frequency + "%" +
        " | Wilson: " +
        item.reliability.lowerBound + "%"
      );
    }
    
    // V107 - Diagnostica archivio reale

    const diagnostic =
      document.createElement("pre");

    diagnostic.style.cssText =
      "color:#36e0ad;" +
      "white-space:pre-wrap;" +
      "padding:15px;" +
      "border:1px solid #36e0ad;" +
      "border-radius:12px;";

    const seasonRecords =
      await SMART_CACHE.loadSeasonArchives()
        .catch(() => null);

    diagnostic.textContent = [
      "DIAGNOSTICA V107",
      "",
      "Stagioni in cache: " +
        (seasonRecords === null
          ? "ERRORE LETTURA"
          : seasonRecords.length),

      "Partite stagionali: " +
        (seasonRecords || []).reduce(
          (sum, item) =>
            sum + (item.games?.length || 0),
          0
        ),

      "",
      "DATI INVIATI AL BACKTESTING",

      "Basket: " +
        (archives.basketball?.games?.length || 0),

      "Hockey: " +
        (archives.hockey?.games?.length || 0),

      "Baseball: " +
        (archives.baseball?.games?.length || 0)

    ].join("\n");

    content.appendChild(diagnostic);
    

    addText(

      content,

      "div",

      stats.hitRate === null
        ? "—"
        : stats.hitRate + "%",

      "af-score"

    );

    addText(
      content,
      "p",
      "Frequenza dei riscontri retrospettivi"
    );

    const grid =
      document.createElement("div");

    grid.className = "af-grid";

    const items = [

      [
        "Tendenze rilevate",
        stats.registered
      ],

      [
        "Verificate",
        stats.settled
      ],

      [
        "Confermate",
        stats.hits
      ],

      [
        "Non confermate",
        stats.misses
      ],

      [
        "Non verificabili",
        stats.unverified
      ],

      [
        "Richieste API",
        0
      ]

    ];

    for (const [label, value] of items) {

      const item =
        document.createElement("div");

      item.className = "af-item";

      addText(item, "small", label);

      addText(
        item,
        "strong",
        String(value)
      );

      grid.appendChild(item);
    }

    content.appendChild(grid);

    addText(
      content,
      "h3",
      "ANALISI PER SPORT"
    );

    for (
      const [sport, data] of
        Object.entries(result.sports)
    ) {

      const item =
        document.createElement("div");

      item.className = "af-market";

      addText(
        item,
        "strong",
        SPORTS[sport]
      );

      addText(
        item,
        "p",
        "Partite storiche: " +
        data.historicalGames
      );

      addText(
        item,
        "p",
        "Partite testate: " +
        data.tested
      );

      addText(
        item,
        "p",
        "Dati sufficienti: " +
        data.sufficient
      );

      addText(
        item,
        "p",
        "Tendenze: " +
        data.candidates
      );

      addText(
        item,
        "small",
        "Errori: " + data.errors
      );

      content.appendChild(item);
    }

    addText(
      content,
      "h3",
      "RISCONTRI PER MERCATO"
    );

    for (
      const market of
        Object.values(stats.markets)
    ) {

      const item =
        document.createElement("div");

      item.className = "af-market";

      addText(
        item,
        "strong",
        SPORTS[market.sport] +
        " - " + market.market
      );

      addText(
        item,
        "p",
        market.hits + "/" +
        market.sample +
        " confermate"
      );

      addText(
        item,
        "strong",
        market.hitRate + "%"
      );
      appendReliability(item, market);
      content.appendChild(item);
    }

    addText(

      content,

      "p",

      stats.settled < 30

        ? "CAMPIONE INSUFFICIENTE"

        : "RISCONTRI RETROSPETTIVI DA VALIDARE",

      "warning"

    );

    addText(
      content,
      "small",
      "Simulazione storica. " +
      "Non rappresenta una probabilita futura."
    );

  } catch (error) {

    content.textContent =
      "Errore Backtesting: " +
      error.message;

  } finally {

    button.disabled = false;
  }
}


async function runBasketAnalysis() {
  const button = byId("aiAnalysis");
  const search = byId("searchButton");

  if (button.disabled || search.disabled) {
    return;
  }

  button.disabled = true;
  search.disabled = true;

  try {

    if (!API_CLIENT.hasToken()) {

      await connectApi();

      if (!API_CLIENT.hasToken()) return;
    }

    setText(
      "searchStatus",
      "Aggiornamento archivi Multisport..."
    );
    if (autoHistoryTask) {
      await autoHistoryTask;
    }
    const archives =
      await API_CLIENT.getAllArchives(60);

    const report = [];

    let errors = 0;
    let requests = 0;

    for (const sport of Object.keys(SPORTS)) {

      const archive = archives[sport];

      if (!archive) continue;

      errors += archive.errors || 0;
      requests += archive.requests || 0;

      report.push(
        SPORTS[sport] + ": " +
        archive.games.length +
        " risultati storici"
      );

      report.push(
        "Giorni in memoria: " +
        archive.cachedDays
      );

      report.push(
        ...(archive.report || [])
      );

      report.push("");
    }

    const basket =
      archives.basketball;

    const history =
      basket?.games || [];

    const groups = new Map();

    for (const game of history) {

      const key =
        game.league?.id + "_" +
        (game.league?.season || game.season);

      if (!groups.has(key)) {
        groups.set(key, []);
      }

      groups.get(key).push(game);
    }

    const matches = availableMatches()
      .filter(match =>
        match.sport === "basketball" &&
        match.status === "scheduled" &&
        match.leagueId &&
        match.season
      );

    const results = new Map();

    let analyzed = 0;
    let sufficient = 0;

    // V167 - NBA AUTOMATIC HISTORY
let nbaDirect = [];

try {
  const unique = new Map();

  for (const key of [
    "nba_bdl_valid_v150_2026",
    "nba_bdl_daily_v153_2026"
  ]) {
    const data =
      (await SMART_CACHE.load(key))?.data;

    if (
      data?.source !== "BALLDONTLIE" ||
      data.sport !== "basketball" ||
      data.season !== "2026" ||
      !Number.isFinite(data.validatedAt) ||
      !Array.isArray(data.games)
    ) continue;

    for (const g of data.games) {
      if (
        g?.source !== "BALLDONTLIE" ||
        g.league?.season !== "2026-2027" ||
        String(g.league?.name)
          .trim().toUpperCase() !== "NBA" ||
        !["FT", "AOT"].includes(g.status?.short)
      ) continue;

      const day =
        String(g.nbaDate || "").slice(0, 10);

      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;

      const home = g.teams?.home?.id;
      const away = g.teams?.away?.id;

      if (home == null || away == null) continue;

      unique.set(
        [day, home, away].join("|"), g
      );
    }
  }

  nbaDirect = BASKET_ENGINE.prepareHistory(
    [...unique.values()], Date.now()
  );

} catch (error) {
  report.push("NBA V167: " + error.message);
}

report.push(
  "NBA V167 - Archivio diretto: " +
  nbaDirect.length
);
// V171.7.1 - NCAA HISTORY LOADER

let ncaaDirect = [];

try {

  ncaaDirect = await v171LoadNCAAHistory();

  report.push(
    "NCAA V171.7.1 - Archivio compatibile: " +
    ncaaDirect.length + " partite"
  );

} catch (error) {

  report.push(
    "NCAA V171.7.1: " + error.message
  );
}
// V170 - VERIFICA ESITI BASKET
try {
  const key = "v170_basket_study_history";
  const rows = readStorage(key, []);
  const now = Date.now();
  const identity = (league, season, home, away, date) =>
    JSON.stringify([String(league), String(season),
      String(home), String(away), Date.parse(date)]);

  const finals = new Map();

  for (const g of [...history, ...nbaDirect]) {
    const h = g?.scores?.home?.total;
    const a = g?.scores?.away?.total;
    if (!["FT","AOT"].includes(g?.status?.short) ||
        !Number.isInteger(h) || !Number.isInteger(a) ||
        h <= 0 || a <= 0 || h === a ||
        !g.league?.id || !g.league?.season ||
        !g.teams?.home?.id || !g.teams?.away?.id ||
        !(Date.parse(g.date) < now)) continue;

    const id = identity(g.league.id, g.league.season,
      g.teams.home.id, g.teams.away.id, g.date);
    if (!finals.has(id)) finals.set(id, []);
    finals.get(id).push(g);
  }

  let verified = 0;
  if (Array.isArray(rows)) {
    for (const x of rows) {
      if (!x || x.source !== "historical-study-v170" ||
          x.status !== "pending" ||
          !(Date.parse(x.analyzedAt) <= Date.parse(x.recordedAt)) ||
          !(Date.parse(x.recordedAt) < Date.parse(x.kickoff)) ||
          !(Date.parse(x.kickoff) < now)) continue;

      const id = identity(x.leagueId, x.season,
        x.homeId, x.awayId, x.kickoff);
      const outcomes = [];

      for (const g of finals.get(id) || []) {
        if ("basketball_" + g.id !== x.matchId &&
            g.source !== "BALLDONTLIE") continue;

        const actual = BASKET_ENGINE.analyze({
          sport: "basketball",
          leagueId: x.leagueId, season: x.season,
          homeId: x.homeId, awayId: x.awayId,
          date: new Date(Date.parse(g.date) + 1).toISOString()
        }, [g]);

        const f = BASKET_ENGINE.marketFrequency(
          actual?.home?.last20, x.market, "home"
        );
        if (f?.sample === 1 && [0,1].includes(f.hits)) {
          outcomes.push(f.hits);
        }
      }

      if (!outcomes.length ||
          !outcomes.every(v => v === outcomes[0])) continue;

      x.status = "settled";
      x.won = outcomes[0] === 1;
      x.settledAt = new Date(now).toISOString();
      verified++;
    }

    if (verified && !writeStorage(key, rows)) {
      console.warn("V170: esiti non salvati");
    }
  }
} catch (error) {
  console.warn("V170 verifica esiti:", error);
}

    
for (const match of matches) {

  const isNBA = String(match.league)
    .trim().toUpperCase() === "NBA";

  const now = Date.now();

  const recentCutoff =
    now - 60 * 86400000;

  // V171.1 - SMART NBA HISTORY RECOVERY

const sameSeason = g =>
  String(g.league?.id) ===
    String(match.leagueId) &&
  String(g.league?.season ?? "") ===
    String(match.season) &&
  Date.parse(g.date) < now &&
  (!isNBA ||
    Date.parse(g.date) >= recentCutoff);

const direct = nbaDirect.filter(sameSeason);

try {

// V171.7.1 - NCAA ANALYSIS ACTIVATION

const isNCAA =
  String(match.league || "")
    .trim().toUpperCase() === "NCAA";

let games = history.filter(sameSeason);

const ncaaGames = isNCAA
  ? ncaaDirect.filter(sameSeason)
  : [];

if (ncaaGames.length > 0) {
  games = ncaaGames;
}

let analysis = BASKET_ENGINE.analyze(
  match, games
);

if (isNCAA && analysis) {

  analysis.historySource = ncaaGames.length
    ? "CollegeBasketballData"
    : "API-SPORTS";

  report.push(
    "V171.7.1 NCAA: " +
    match.home + " - " + match.away +
    " | Casa: " +
    (analysis.home?.last20?.sample || 0) +
    "/20 | Ospite: " +
    (analysis.away?.last20?.sample || 0) +
    "/20 | " + analysis.historySource
  );
}

  if (isNBA && direct.length) {

    const alternative = BASKET_ENGINE.analyze(
      match, direct
    );

    const quality = a => Math.min(
      a?.home?.last20?.sample || 0,
      a?.away?.last20?.sample || 0
    );

    if (
      alternative &&
      quality(alternative) >= quality(analysis)
    ) {
      games = direct;
      analysis = alternative;
    }
  }

  if (isNBA) {
    report.push(
      "V171.1 NBA: " +
      match.home + " - " + match.away +
      " | Casa: " +
      (analysis?.home?.last20?.sample || 0) +
      "/20 | Ospite: " +
      (analysis?.away?.last20?.sample || 0) +
      "/20"
    );
  }

        if (!analysis) continue;
// V168 - NBA LEAGUE COMPARISON

if (isNBA && direct.length && analysis.sufficientData) {

  const candidates = ANOMALY_DETECTOR.detect({
    ...match,
    basketAnalysis: analysis
  }).filter(c => c.key.startsWith("b140_"));

  const comparison = {};

  const excluded = new Set([
    String(match.homeId),
    String(match.awayId)
  ]);

  for (const c of candidates) {
    comparison[c.key] = {
      hits: 0,
      sample: 0
    };
  }

  if (candidates.length) {

    for (const g of games) {

      const h = g.teams?.home?.id;
      const a = g.teams?.away?.id;

      if (
        h == null ||
        a == null ||
        excluded.has(String(h)) ||
        excluded.has(String(a))
      ) continue;

      const outcome = BASKET_ENGINE.analyze({
        ...match,
        homeId: h,
        awayId: a,
        date: new Date(Date.parse(g.date) + 1)
          .toISOString()
      }, [g]);

      for (const c of candidates) {

        const f = BASKET_ENGINE.marketFrequency(
          outcome?.home?.last20,
          c.key,
          "home"
        );

        if (
          f?.sample !== 1 ||
          ![0, 1].includes(f.hits)
        ) continue;

        comparison[c.key].sample++;
        comparison[c.key].hits += f.hits;
      }
    }
  }

  analysis.leagueComparisonV168 = comparison;
}
       if (!isNBA) {
  analysis.leagueComparisonV169 = v169LeagueComparison(
    match, analysis, games, BASKET_ENGINE
  );
        }
      if (
  analysis.home.last20.sample ||
  analysis.away.last20.sample
) {
  analyzed++;
      }

        if (analysis.sufficientData) {
          sufficient++;
        }

        results.set(
          match.id,
          analysis
        );

      } catch (error) {

        errors++;

        console.warn(
          "Analisi Basket:",
          match.id,
          error.message
        );
      }
    }

    const hockeyHistory =
      archives.hockey?.games || [];

    const hockeyResults = new Map();

    let hockeyAnalyzed = 0;
    let hockeySufficient = 0;

    const hockeyMatches =
      availableMatches().filter(match =>
        match.sport === "hockey" &&
        match.status === "scheduled" &&
        match.leagueId &&
        match.season
      );

    for (const match of hockeyMatches) {

      const games = hockeyHistory.filter(game =>
  String(game.league?.id) ===
  String(match.leagueId) &&
  Number.isFinite(new Date(game.date).getTime()) &&
  new Date(game.date).getTime() < Date.now()
);

      try {

        const analysis =
          HOCKEY_ENGINE.analyze(
            match,
            games
          );

        if (!analysis) continue;
analysis.leagueComparisonV169 = v169LeagueComparison(
  match, analysis, games, HOCKEY_ENGINE
);
        hockeyResults.set(
          match.id,
          analysis
        );

        if (
          analysis.home.last20.sample ||
          analysis.away.last20.sample
        ) {
          hockeyAnalyzed++;
        }

        if (analysis.sufficientData) {
          hockeySufficient++;
        }

      } catch (error) {

        errors++;

        console.warn(
          "Hockey Engine:",
          error.message
        );
      }
    }

    if (hockeyResults.size) {

      const updatedHockey =
        state.matches.map(match =>
          hockeyResults.has(match.id)
            ? {
                ...match,
                hockeyAnalysis:
                  hockeyResults.get(match.id)
              }
            : match
        );

      if (!(await saveMatches(updatedHockey))) {

        throw new Error(
          "Salvataggio Hockey non riuscito"
        );
      }
    }

    report.push(
      "HOCKEY ENGINE 1.0\n" +
      "Partite analizzate: " +
      hockeyAnalyzed +
      "\nDati sufficienti: " +
      hockeySufficient
    );

    
    const baseballHistory =
      archives.baseball?.games || [];

    const baseballResults = new Map();

    let baseballAnalyzed = 0;
    let baseballSufficient = 0;

    const baseballMatches =
      availableMatches().filter(match =>
        match.sport === "baseball" &&
        match.status === "scheduled" &&
        match.leagueId &&
        match.season
      );

    for (const match of baseballMatches) {

      const games = baseballHistory.filter(game =>
  String(game.league?.id) ===
  String(match.leagueId) &&
  Number.isFinite(new Date(game.date).getTime()) &&
  new Date(game.date).getTime() < Date.now()
);

      try {

        const analysis =
          BASEBALL_ENGINE.analyze(
            match,
            games
          );

        if (!analysis) continue;
analysis.leagueComparisonV169 = v169LeagueComparison(
  match, analysis, games, BASEBALL_ENGINE
);
        baseballResults.set(
          match.id,
          analysis
        );

        if (
          analysis.home.last20.sample ||
          analysis.away.last20.sample
        ) {
          baseballAnalyzed++;
        }

        if (analysis.sufficientData) {
          baseballSufficient++;
        }

      } catch (error) {

        errors++;

        console.warn(
          "Baseball Engine:",
          error.message
        );
      }
    }

    if (baseballResults.size) {

      const updatedBaseball =
        state.matches.map(match =>
          baseballResults.has(match.id)
            ? {
                ...match,
                baseballAnalysis:
                  baseballResults.get(match.id)
              }
            : match
        );

      if (!(await saveMatches(updatedBaseball))) {

        throw new Error(
          "Salvataggio Baseball non riuscito"
        );
      }
    }

    report.push(
      "BASEBALL ENGINE 1.0\n" +
      "Partite analizzate: " +
      baseballAnalyzed +
      "\nDati sufficienti: " +
      baseballSufficient
    );

    
    if (results.size) {

      const updated = state.matches.map(
        match => results.has(match.id)
          ? {
              ...match,
              basketAnalysis:
                results.get(match.id)
            }
          : match
      );

      state.topOnly = false;

      saveSettings();

      if (!(await saveMatches(updated))) {
        throw new Error(
          "Salvataggio analisi non riuscito"
        );
      }
      
// V170 - ARCHIVIO ANALISI PRE-PARTITA
try {
  const key = "v170_basket_study_history";
  const previous = readStorage(key, []);
  const ledger = new Map(
    (Array.isArray(previous) ? previous : [])
      .filter(x => x && typeof x.id === "string")
      .map(x => [x.id, x])
  );

  const now = Date.now();

  for (const m of updated) {
    const analysis = results.get(m.id);
    const kickoff = Date.parse(m.date);
    const analyzedAt = Date.parse(analysis?.analyzedAt);

    if (
      m.sport !== "basketball" ||
      m.status !== "scheduled" ||
      !analysis?.sufficientData ||
      !m.leagueId || !m.season ||
      !m.homeId || !m.awayId || !m.id ||
      !(kickoff > now) ||
      !Number.isFinite(analyzedAt) ||
      analyzedAt > now
    ) continue;

    for (const c of ANOMALY_DETECTOR.detect({
      ...m, basketAnalysis: analysis
    })) {
      if (
        !/^b140_(home|away|total|h1|h2|q1|q2|q3|q4)_(over|under)_\d+$/.test(c.key) ||
        !Number.isFinite(c.historicalFrequency) ||
        c.historicalFrequency < 0 ||
        c.historicalFrequency > 100
      ) continue;

      const id = JSON.stringify([
        m.id, m.leagueId, m.season,
        m.homeId, m.awayId, m.date, c.key
      ]);

      if (ledger.has(id)) continue;

      ledger.set(id, {
        id, matchId: m.id,
        leagueId: m.leagueId,
        season: m.season,
        homeId: m.homeId,
        awayId: m.awayId,
        home: m.home, away: m.away,
        kickoff: m.date,
        market: c.key,
        historicalFrequency: c.historicalFrequency,
        analyzedAt: analysis.analyzedAt,
        recordedAt: new Date(now).toISOString(),
        status: "pending",
        source: "historical-study-v170"
      });
    }
  }

  if (!writeStorage(key, [...ledger.values()])) {
    console.warn("V170: archivio analisi non salvato");
  }
} catch (error) {
  console.warn("V170 archivio Basket:", error);
}
      
    }

    try {

      const status =
        await API_CLIENT.getStatus();

      if (Array.isArray(status.sports)) {
        renderApiStatus(status.sports);
      }

    } catch {}

    
    let anomalyMatches = 0;
    let anomalyCount = 0;

    for (const match of availableMatches()) {

      if (match.status !== "scheduled") {
        continue;
      }

      const candidates =
        ANOMALY_DETECTOR.detect(match);

      if (candidates.length) {

        anomalyMatches++;
        anomalyCount += candidates.length;
      }
    }

    // V132 DYNAMIC VALIDATION COUNTER
const validationMemory = readStorage(
  "v6_predictive_validation_v114", {}
) || {};

let validatedSignals = 0;

for (const match of availableMatches()) {

  if (match.status !== "scheduled")
    continue;

  const analysis =
    match.basketAnalysis ||
    match.hockeyAnalysis ||
    match.baseballAnalysis;

  if (!analysis?.sufficientData)
    continue;

  const candidates =
    ANOMALY_DETECTOR.detect(match);

  for (const candidate of candidates) {

    const key = [
      match.sport,
      match.leagueId,
      candidate.key
    ].join("|");

    const check =
      validationMemory.leagueMarkets?.[key];

    if (
      
match.sport !== "basketball" &&
      
      check?.anomalyPassed === true &&
      check?.predictivePassed === true &&
      check.training &&
      check.holdout &&
      check.holdoutCheck
    ) {
      validatedSignals++;
    }
  }
}
// V141 - BASKET DIAGNOSTIC GUARDIAN

const basketDiagnostic = availableMatches()
  .filter(match =>
    match.sport === "basketball" &&
    match.status === "scheduled" &&
    Date.parse(match.date) > Date.now()
  );

let basketSufficient = 0;
let basketModern = 0;
let basketQuarterData = 0;
let basketDynamicCount = 0;
let basketTrendCount = 0;

for (const match of basketDiagnostic) {

  const a = match.basketAnalysis;

  if (!a) continue;

  if (
    a.home?.last20?.marketSamples &&
    a.away?.last20?.marketSamples
  ) {
    basketModern++;
  }

  if (!a.sufficientData) continue;

  basketSufficient++;

  const markets =
    BASKET_ENGINE.dynamicMarkets(a);

  basketDynamicCount += markets.length;

  if (
    markets.some(m =>
      ["q1", "q2", "q3", "q4"]
        .includes(m.type)
    )
  ) {
    basketQuarterData++;
  }

  basketTrendCount +=
    ANOMALY_DETECTOR.detect(match).length;
}
// V145 - NBA RECENT HISTORY GUARDIAN

const nbaNow = Date.now();

const nbaHistory = BASKET_ENGINE
  .prepareHistory(history, nbaNow)
  .filter(game =>
    String(game.league?.name)
      .trim().toUpperCase() === "NBA"
  );

const nbaRecent = nbaHistory.filter(game =>
  Date.parse(game.date) >=
    nbaNow - 60 * 86400000
);

const nbaUpcoming = basketDiagnostic
  .filter(match =>
    String(match.league)
      .trim().toUpperCase() === "NBA"
  );

let nbaReady = 0;

const nbaDetails = [];

for (const match of nbaUpcoming) {

  const a = BASKET_ENGINE.analyze(
    match, nbaRecent
  );

  const homeN =
    a?.home?.last20?.sample || 0;

  const awayN =
    a?.away?.last20?.sample || 0;

  if (a?.sufficientData) {
    nbaReady++;
  }

  nbaDetails.push(
    match.home + " vs " + match.away +
    "\nStorico recente: " +
    homeN + "/20 - " +
    awayN + "/20"
  );
}

report.push(
  "\n🏀 NBA HISTORY GUARDIAN V145\n" +
  "Archivio NBA totale: " +
  nbaHistory.length +
  "\nRisultati ultimi 60 giorni: " +
  nbaRecent.length +
  "\nRisultati meno recenti: " +
  (nbaHistory.length - nbaRecent.length) +
  "\nPartite NBA future: " +
  nbaUpcoming.length +
  "\nStorico recente sufficiente: " +
  nbaReady +
  "\n\n" + nbaDetails.join("\n\n")
);
report.push(
  "\n🏀 BASKET DIAGNOSTIC V141\n" +
  "Partite future: " +
  basketDiagnostic.length +
  "\nAnalisi nuovo motore: " +
  basketModern +
  "\nStorico sufficiente: " +
  basketSufficient +
  "\nPartite con mercati quarti: " +
  basketQuarterData +
  "\nMercati dinamici esaminati: " +
  basketDynamicCount +
  "\nTendenze Basket rilevate: " +
  basketTrendCount
);
report.push(
  "\nANOMALY DETECTOR 2.0\n" +
  "Partite con tendenze: " +
  anomalyMatches +
  "\nTendenze rilevate: " +
  anomalyCount +
  "\nSegnali con test 70/30 superato: " +
  validatedSignals
);

    try {

      const freshMatches =
        availableMatches().filter(match =>

          results.has(match.id) ||

          hockeyResults.has(match.id) ||

          baseballResults.has(match.id)

        );

      const af = await ANTI_FALSE.update(
        freshMatches,
        archives
      );
v927SettleMultisport(archives);
      report.push(
        "\nANTI-FALSE 2.0\n" +
        "Nuove tendenze registrate: " +
        af.added +
        "\nTotale registro: " +
        af.registered +
        "\nConfermate: " + af.hits +
        "\nNon confermate: " + af.misses +
        "\nIn attesa: " + af.pending +
        "\nNon verificabili: " + af.unverified
      );

      if (!byId("antiFalsePanel").hidden) {

        await renderAntiFalse();
      }

    } catch (error) {

      errors++;

      report.push(
        "Errore Anti-False: " +
        error.message
      );
    }

    
    setText(
      "searchStatus",
      "NBA • Partite analizzate: " + analyzed +
" • Errori: " + errors
    );

    renderDashboard();
    


    setText(
      "analysisReport",
      "V6 SMART HISTORY 4.0\n\n" +
      report.join("\n") +
      "\n\nBASKET ENGINE 2.0\n" +
      "Partite analizzate: " + analyzed +
      "\nDati sufficienti: " + sufficient +
      "\nRichieste di aggiornamento: " +
      requests +
      "\nErrori: " + errors
    );
    

  } catch (error) {

    setText(
      "searchStatus",
      "Errore Multisport: " +
      error.message
    );

    setText("analysisReport", error.message);

  } finally {

    button.disabled = false;
    search.disabled = false;
  }
    }
          


async function connectApi() {
  await API_CLIENT.restoreToken();
  if (!API_CLIENT.hasToken()) {

    const token = prompt(
      "V6 MULTISPORT EXPERT\n\n" +
      "Inserisci il tuo ACCESS_TOKEN di Render:"
    );

    if (token === null) return;

    if (!API_CLIENT.setToken(token)) {

      alert("Token non valido.");
      return;
    }
  }

  const button = byId("settingsButton");

  button.disabled = true;

  setText(
    "totalAPI",
    "Connessione al server Render..."
  );

  try {

    const data =
      await API_CLIENT.getStatus();

    if (!Array.isArray(data.sports)) {

      throw new Error(
        "Risposta server non valida"
      );
    }

    renderApiStatus(data.sports);

    setText(
      "systemStatus",
      "● SERVER CONNESSO"
    );

    alert(
      "V6 MULTISPORT EXPERT\n\n" +
      "Connessione riuscita!\n" +
      "API Guardian collegato.\n" +
      "Nessuna chiamata sportiva consumata."
    );

  } catch (error) {

    setText(
      "totalAPI",
      "Errore: " + error.message
    );

    alert(error.message);

  } finally {

    button.disabled = false;
  }
}

function renderApiStatus(sports) {

  let totalRemaining = 0;
  let totalLimit = 0;
  let verified = 0;

  sports.forEach(item => {

    if (!SPORTS[item.sport]) return;

    const limit =
      Number.isFinite(item.limit) &&
      item.limit > 0
        ? item.limit
        : 100;

    const known =
      Number.isFinite(item.remaining);

    const remaining = known
      ? Math.max(
          0,
          Math.min(limit, item.remaining)
        )
      : null;

    setText(
      item.sport + "API",
      known
        ? remaining + " / " + limit
        : "— / " + limit
    );

    const progress = byId(
      item.sport + "Progress"
    );

    if (progress) {

      progress.max = limit;
      progress.value = known
        ? remaining
        : 0;
    }

    totalLimit += limit;

    if (known) {

      totalRemaining += remaining;
      verified++;
    }
  });

  setText(
    "totalAPI",
    verified === 3
      ? "Chiamate disponibili: " +
        totalRemaining + " / " + totalLimit
      : "Server connesso - Quote API da verificare"
  );
}



async function refreshGuardianStatus() {

  if (!API_CLIENT.hasToken()) {

    setText(
      "totalAPI",
      "API Guardian: collegamento da configurare"
    );

    return;
  }

  setText(
    "totalAPI",
    "API Guardian: verifica disponibilita..."
  );

  try {

    const data =
      await API_CLIENT.getStatus();

    if (!Array.isArray(data.sports)) {

      throw new Error(
        "Risposta server non valida"
      );
    }

    renderApiStatus(data.sports);

  } catch (error) {

    setText(
      "totalAPI",
      "API Guardian: " + error.message
    );
  }
}


let autoHistoryTask = null;

async function collectAutoHistory() {

  if (!API_CLIENT.hasToken()) {

    setText(
      "autoHistoryStatus",
      "AUTO HISTORY: collega prima le API"
    );

    return;
  }

  setText(
    "autoHistoryStatus",
    "AUTO HISTORY: controllo archivio..."
  );

  try {
// V153 - NBA AUTO HISTORY CONNECTION

let nbaAutoStatus;

try {
  await v183SyncNBACloud();
  nbaAutoStatus =
    await v153UpdateNBA();

} catch (error) {

  nbaAutoStatus =
    "NBA AUTO: " + error.message;

  console.warn(
    "NBA Auto History:", error
  );
}
    const archives =
      await API_CLIENT.getAllArchives(1);

    let total = 0;
    let requests = 0;
    let problems = 0;

    const report = [];

    for (const sport of Object.keys(SPORTS)) {

      const archive = archives[sport];

      if (!archive) {
        problems++;
        continue;
      }

      total += archive.games.length;

      requests += archive.requests || 0;

      if (

        archive.errors ||

        archive.missingDays ||

        (archive.report || []).some(
          item => item.startsWith(
            "Archivio non salvato"
          )
        )

      ) {
        problems++;
      }

      report.push(
        SPORTS[sport] + ": " +
        archive.games.length
      );
    }

    setText(
      "autoHistoryStatus",

      (problems
        ? "AUTO HISTORY: aggiornamento parziale"
        : "AUTO HISTORY 6.0 ATTIVA") +

      " | " + report.join(" | ") +

    " | Totale archivio: " + total +
" | Richieste API-Sports: " + requests +
" | " + nbaAutoStatus
    );

  } catch (error) {

    setText(
      "autoHistoryStatus",
      "AUTO HISTORY: " + error.message
    );
  }
}


async function initApp() {

  bindEvents();
  renderDashboard();

  const searchButton = byId("searchButton");

  searchButton.disabled = true;

  setText(
    "searchStatus",
    "Caricamento memoria Smart Cache..."
  );

  try {

    await SMART_CACHE.open();
    await API_CLIENT.restoreToken();
    const cached =
      await SMART_CACHE.loadMatches();

    if (
      cached &&
      Array.isArray(cached.matches)
    ) {

      const cachedTime =
        Date.parse(cached.lastUpdate) || 0;

      const localTime =
        Date.parse(state.lastUpdate) || 0;

      if (cachedTime >= localTime) {

        state.matches = cached.matches;
        state.lastUpdate = cached.lastUpdate;
      }
    }

    renderDashboard();

    setText(
      "cacheStatus",
      "SMART CACHE 2.0 ATTIVA"
    );

    setText(
      "searchStatus",
      state.matches.length +
      " partite recuperate dalla memoria. " +
      "0 chiamate API."
    );
        // V134 ANTI-FALSE AUTO VERIFY
autoHistoryTask = collectAutoHistory()
  .then(async () => {

    try {

      const archives =
        await API_CLIENT.getAllArchives(
          60, false
        );

      await ANTI_FALSE.update([], archives);
v927SettleMultisport(archives);
      if (!byId("antiFalsePanel").hidden) {
        await renderAntiFalse();
      }

    } catch (error) {
      console.warn("Anti-False V134:", error);
    }

    await refreshGuardianStatus();
  });
  } catch (error) {

    console.warn(
      "Smart Cache:", error
    );

    renderDashboard();

    setText(
      "cacheStatus",
      "MEMORIA LOCALE"
    );

    setText(
      "searchStatus",
      "IndexedDB non disponibile. " +
      "Utilizzo memoria locale."
    );

  } finally {

    searchButton.disabled = false;
  }

    if (!autoHistoryTask) {
    void refreshGuardianStatus();
    }
  // V128 SMART AUTO SCAN
const scanMemory = readStorage(
  "v6_auto_scan_v128", {}
) || {};

const scanDay = new Date().toDateString();

const scanRequired =
  scanMemory.day !== scanDay ||
  scanMemory.days !== state.days ||
  Date.now() - Number(scanMemory.at || 0)
    >= 6 * 60 * 60 * 1000;

  // V135 SMART AUTO SCAN
if (
  API_CLIENT.hasToken() &&
  (scanRequired || availableMatches().length === 0)
) {
  setText(
    "searchStatus",
    "V135 - Scansione automatica..."
  );

  const scanOK = await scanMatches();

  if (scanOK === true) {
    writeStorage("v6_auto_scan_v128", {
      day: scanDay,
      days: state.days,
      at: Date.now()
    });
  }
}
// V129 AUTOMATIC RECOVERY AND ANALYSIS
let recovered129 = 0;

if (API_CLIENT.hasToken()) {

  searchButton.disabled = true;
  byId("aiAnalysis").disabled = true;

  try {

    if (autoHistoryTask) {
      await autoHistoryTask;
    }

    recovered129 = await autoSmartLearning129();

  } finally {

    searchButton.disabled = false;
    byId("aiAnalysis").disabled = false;
  }
}

if (
  API_CLIENT.hasToken() &&
  (
    recovered129 > 0 ||
    scanRequired ||
    availableMatches().some(match =>
      match.status === "scheduled" &&
      !(
        match.basketAnalysis ||
        match.hockeyAnalysis ||
        match.baseballAnalysis
      )
    )
  )
) {

  await runBasketAnalysis();
}

if (recovered129 > 0) {

  const report129 = byId("analysisReport");

  report129.textContent +=
    "\n\nV129 AUTO SMART LEARNING" +
    "\nNuovi risultati recuperati: " +
    recovered129;
}
  console.info(
    "V6 MULTISPORT - SMART CACHE 2.0"
  );
}


document.addEventListener(
  "DOMContentLoaded",
  initApp
);
  // V129 AUTO SMART LEARNING
async function autoSmartLearning129() {

  if (!API_CLIENT.hasToken()) return 0;

  let recovered = 0;

  try {

    const status = await API_CLIENT.getStatus();
    const records = await SMART_CACHE.loadSeasonArchives();

    const day = new Date().toDateString();

    const memory = readStorage(
      "v6_auto_learning_129", {}
    ) || {};

    for (const sport of Object.keys(SPORTS)) {

      if (memory["v171_" + sport] === day) continue;

      const quota = status.sports?.find(
        item => item.sport === sport
      );

      if (!Number.isFinite(quota?.remaining) ||
          quota.remaining < 20) continue;

      const leagues = new Map();

      for (const match of availableMatches()) {

        if (match.sport !== sport ||
            match.status !== "scheduled" ||
            !match.leagueId ||
            !match.season) continue;

        const id = String(match.leagueId);

        // V133 SMART HISTORY PRIORITY
const item = leagues.get(id) || {
  id,
  season: String(match.season),
  count: 0,
  missing: 0
};

const analysis =
  match.basketAnalysis ||
  match.hockeyAnalysis ||
  match.baseballAnalysis;

item.count++;

if (!analysis?.sufficientData) {
  item.missing++;
}

leagues.set(id, item);
}

const ranked = [...leagues.values()]
  .sort((a, b) =>
    b.missing - a.missing ||
    b.count - a.count
  );

      let attempted = false;

      for (const league of ranked) {

        // V171.2 - SMART SEASON RECOVERY

const first = String(league.season);

const seasons = [...new Set([
  first,
  previousMultiSeason(first)
])];

for (const year of seasons) {

          const exists = records.some(r =>
            r.sport === sport &&
            String(r.league) === league.id &&
            String(r.season) === year &&
            r.games?.length > 0
          );

          if (exists) continue;

          memory["v171_" + sport] = day;

          if (!writeStorage(
            "v6_auto_learning_129", memory
          )) return recovered;

          attempted = true;

          setText(
            "searchStatus",
            "V129 - Recupero " +
            SPORTS[sport] + " " + year
          );

          try {

            const data =
              await API_CLIENT.getSeasonHistory(
                sport, league.id, year, 720
              );

            recovered += data.games.length;

          } catch (error) {
            console.warn("V129:", error);
          }

          break;
        }

        if (attempted) break;
      }
    }

  } catch (error) {
    console.warn("Auto Learning V129:", error);
  }

  return recovered;
}
// MULTISPORT SMART LEARNING 2.0

function loadMultiSeasonLeagues() {

  const select = byId("multiSeasonLeague");
  const leagues = new Map();

  for (const match of state.matches) {
    // V156 - SOLO NBA E NCAA
    if (
      match.sport === "basketball" &&
      !["NBA", "EUROLEAGUE", "EURO LEAGUE"].includes(
        String(match.league || "")
          .trim().toUpperCase()
      )
    ) continue;
    if (
      !SPORTS[match.sport] ||
      !match.leagueId ||
      !match.season
    ) continue;

    const key = [
      match.sport,
      match.leagueId,
      match.season
    ].join("|");

    leagues.set(
      key,
      SPORTS[match.sport] +
      " - " + match.league +
      " - " + match.season
    );
  }
  // V157 - NBA PERMANENT OPTION
  const hasNBA = [...leagues.values()].some(
    name => name === "Basket - NBA - 2026-2027"
  );

  if (!hasNBA) {
    leagues.set(
      "basketball|nba-bdl|2026-2027",
      "Basket - NBA - 2026-2027"
    );
  }
  select.replaceChildren();

  for (const [key, name] of leagues) {

    select.add(new Option(name, key));
  }

  setText(
    "multiSeasonReport",
    leagues.size
      ? "Campionati disponibili: " + leagues.size
      : "Effettua prima una scansione."
  );
}

function previousMultiSeason(season) {

  if (!/^\d{4}(-\d{4})?$/.test(season)) {
    throw new Error("Formato stagione non valido");
  }

  return season.split("-")
    .map(year => String(Number(year) - 1))
    .join("-");
}

async function runMultiSeasonLearning(btn) {

  const select = byId("multiSeasonLeague");
  const out = byId("multiSeasonReport");

  if (!select.value) {
    out.textContent = "Seleziona un campionato.";
    return;
  }
  // V157 - NBA DEDICATED SOURCE
  if (select.value === "basketball|nba-bdl|2026-2027") {
    nbaSeasonSelect.value = "2026";
    out.textContent =
      "NBA: utilizza IMPORTA STORICO NBA e poi VALIDA STORICO NBA.";
    return;
  }
  const [sport, league, season] =
    select.value.split("|");

  btn.disabled = true;
  select.disabled = true;

  try {

    await API_CLIENT.restoreToken();

    if (autoHistoryTask) {
      await autoHistoryTask;
    }

    
// V142 - NBA RECENT HISTORY

const isNBA =
  sport === "basketball" &&
  select.options[select.selectedIndex]
    ?.textContent.startsWith("Basket - NBA - ");

// V170 - SELECTED SEASON RECOVERY

if (isNBA) {
  out.textContent =
    "NBA: utilizza IMPORTA STORICO NBA e poi VALIDA STORICO NBA.";
  return;
}

const historicalSeason = String(season);

const previous =
  previousMultiSeason(historicalSeason);
    

    const archive = new Map();
    const report = [];

    let requests = 0;

    
for (const year of [historicalSeason, previous]) {
  
 out.textContent =
        "Recupero stagione " + year + "...";

      const data =
        await API_CLIENT.getSeasonHistory(
          sport,
          league,
          year,
          year === season ? 6 : 720
        );

      requests += data.requests;

      for (const game of data.games) {

        archive.set(String(game.id), game);
      }

      report.push(
        "Stagione " + year +
        ": " + data.games.length +
        " partite\nFonte: " + data.source
      );
    }

    out.textContent =
      "SMART LEARNING 2.0\n\n" +
      report.join("\n\n") +
      "\n\nTOTALE STORICO: " +
      archive.size +
      "\nRichieste al server: " +
      requests +
      "\n\nArchivio pronto per backtesting.";
// V127 SMART RECOVERY

if (archive.size > 0) {

  out.textContent +=
    "\n\nV127 - Aggiornamento analisi...";

  await runBasketAnalysis();

  out.textContent +=
    "\nControlla il report analisi " +
    "e aggiorna il backtesting da STORICO.";

} else {

  out.textContent +=
    "\n\nNessun nuovo dato disponibile.";
}
  } catch (error) {

    out.textContent =
      "SMART LEARNING: " + error.message;

  } finally {

    btn.disabled = false;
    select.disabled = false;
  }
      }
// V143 - MANUAL BASKET RECOVERY

const recoveryBtn =
  document.createElement("button");

recoveryBtn.type = "button";
recoveryBtn.className = "scan-button";

recoveryBtn.textContent =
  "🏀 RECUPERA STORICO BASKET";

recoveryBtn.style.marginTop = "12px";

byId("multiSeasonReport").before(
  recoveryBtn
);

recoveryBtn.onclick = async () => {

  const out = byId("multiSeasonReport");
  const search = byId("searchButton");
  const ai = byId("aiAnalysis");

  if (search.disabled || ai.disabled) {
    return;
  }

  recoveryBtn.disabled = true;
  search.disabled = true;
  ai.disabled = true;

  try {

    await API_CLIENT.restoreToken();

    if (autoHistoryTask) {
      await autoHistoryTask;
    }

    const status =
      await API_CLIENT.getStatus("basketball");

    const basket = status.sports?.find(
      item => item.sport === "basketball"
    );

    // V143.1 - API BUDGET DIAGNOSTIC

if (Array.isArray(status.sports)) {
  renderApiStatus(status.sports);
}

if (!Number.isFinite(basket?.remaining)) {
  throw new Error(
    "API BASKET: budget non verificabile."
  );
}

if (basket.remaining < 10) {
  throw new Error(
    "API BASKET: " +
    basket.remaining +
    " chiamate residue. Recupero sospeso."
  );
}

    out.textContent =
      "Recupero storico Basket...";

    const data =
      await API_CLIENT.getSportArchive(
        "basketball", 60, true, 3
      );

    out.textContent =
      "BASKET RECOVERY V143\n\n" +
      "Partite archiviate: " +
      data.games.length +
      "\nRichieste: " + data.requests +
      "\nErrori: " + data.errors +
      "\n\n" + data.report.join("\n");

  } catch (error) {

    out.textContent = error.message;

  } finally {

    recoveryBtn.disabled = false;
    search.disabled = false;
    ai.disabled = false;
  }
};
// V147 - NBA API TEST BUTTON

const nbaTestBtn =
  document.createElement("button");

nbaTestBtn.type = "button";
nbaTestBtn.className = "scan-button";

nbaTestBtn.textContent =
  "🏀 TEST NBA API";

nbaTestBtn.style.marginTop = "12px";

byId("multiSeasonReport").before(
  nbaTestBtn
);

nbaTestBtn.onclick = async () => {

  const out = byId("multiSeasonReport");

  nbaTestBtn.disabled = true;

  out.textContent =
    "Connessione BALLDONTLIE...";

  try {

    await API_CLIENT.restoreToken();

    const data =
      await API_CLIENT.testNBA();

    if (data.connected !== true) {

      throw new Error(
        "Connessione NBA non confermata"
      );
    }

    out.textContent =
      "NBA DUAL API V147\n\n" +
      "Connessione: OK\n" +
      "Fonte: " + data.source +
      "\nStagione: " + data.season +
      "\nPartite ricevute: " +
      data.received +
      "\nPartite concluse: " +
      data.completed +
      "\nPartite con dati quarti: " +
      data.withQuarters +
      "\n\nTEST COMPLETATO";

  } catch (error) {

    out.textContent =
      "NBA API: " + error.message;

  } finally {

    nbaTestBtn.disabled = false;
  }
};
const nbaPlayerTestBtn = document.createElement("button");

nbaPlayerTestBtn.type = "button";
nbaPlayerTestBtn.className = "scan-button";
nbaPlayerTestBtn.textContent = "🏀 TEST STATISTICHE GIOCATORI NBA";

nbaTestBtn.before(nbaPlayerTestBtn);

nbaPlayerTestBtn.onclick = async () => {
  const out = byId("multiSeasonReport");

  nbaPlayerTestBtn.disabled = true;
  nbaPlayerTestBtn.textContent = "⏳ TEST IN CORSO";

  try {
    await API_CLIENT.restoreToken();

    const data = await API_CLIENT.testNBAPlayers();

    out.textContent = JSON.stringify(data, null, 2);

    alert(data.message ||
      "Giocatori ricevuti: " + data.players);

  } catch (error) {
    alert("NBA PLAYER API: " + error.message);

  } finally {
    nbaPlayerTestBtn.disabled = false;
    nbaPlayerTestBtn.textContent =
      "🏀 TEST STATISTICHE GIOCATORI NBA";
  }
};
const nbaPlayerImportBtn = document.createElement("button");

nbaPlayerImportBtn.type = "button";
nbaPlayerImportBtn.className = "scan-button";
nbaPlayerImportBtn.textContent =
  "🏀 RECUPERA STORICO GIOCATORI NBA";

nbaPlayerTestBtn.after(nbaPlayerImportBtn);

nbaPlayerImportBtn.onclick = async () => {
  const out = byId("multiSeasonReport");
  const key = "nba_player_history_v177";

  nbaPlayerImportBtn.disabled = true;
  nbaPlayerImportBtn.textContent = "⏳ RECUPERO IN CORSO";

  try {
        const archives =
      await API_CLIENT.getAllArchives(60, false);

    const saved =
      (await SMART_CACHE.load(key))?.data;

    const records = new Map(
      (saved?.games || []).map(g => [String(g.id), g])
    );

    const fixtureKey = "nba_player_fixture_history_v179";

    const fixtureSaved =
      (await SMART_CACHE.load(fixtureKey))?.data;

    const days = fixtureSaved?.days || {};

    const known = new Map();
    const now = Date.now();

    const validGame = g =>
      /^[1-9]\d{0,12}$/.test(String(g?.id)) &&
      String(g.league?.name || "").trim().toUpperCase() === "NBA" &&
      g.teams?.home?.id != null &&
      g.teams?.away?.id != null &&
      ["FT", "AOT"].includes(g.status?.short) &&
      Date.parse(g.date) < now &&
      Date.parse(g.date) > now - 60 * 86400000;

    const addGames = list => {
      for (const g of list || []) {
        if (validGame(g)) {
          known.set(String(g.id), g);
        }
      }
    };

    addGames(archives.basketball?.games);

    for (const list of Object.values(days)) {
      addGames(list);
    }

        const checkedAt = fixtureSaved?.checkedAt || {};

    const todayStart = Date.parse(
      new Date(now).toISOString().slice(0, 10) +
      "T00:00:00Z"
    );

    for (const i of [1, 0]) {

      const date = new Date(now - i * 86400000)
        .toISOString().slice(0, 10);

      const lastScan = Number(checkedAt[date] || 0);

      if (i === 1 &&
          lastScan >= todayStart + 8 * 3600000) {
        continue;
      }

      if (now - lastScan < 4 * 3600000) {
        continue;
      }

      nbaPlayerImportBtn.textContent =
        "🔎 RICERCA NBA " + date;

      const response =
        await API_CLIENT.getGames("basketball", date);

      if (!Array.isArray(response.games)) {
        throw new Error("Archivio giornaliero non valido");
      }

      const merged = new Map(
        (days[date] || []).map(g => [String(g.id), g])
      );

      for (const g of response.games.filter(validGame)) {
        merged.set(String(g.id), g);
      }

      days[date] = [...merged.values()];
      checkedAt[date] = Date.now();

      await SMART_CACHE.save(fixtureKey, {
        days,
        checkedAt
      });

      addGames(days[date]);

      await new Promise(r => setTimeout(r, 1200));
    }

    const games = [...known.values()].sort(
      (a, b) => Date.parse(b.date) - Date.parse(a.date)
    );

    const batch = games
      .filter(g => !records.has(String(g.id)))
      .slice(0, 5);

    if (!batch.length) {
      alert(
        "NBA DEEP HISTORY\n" +
        "Giornate controllate: " + Object.keys(days).length +
        "\nPartite disponibili: " + games.length +
        "\nArchiviate: " + records.size
      );
      return;
    }

    let added = 0;
    let attempted = 0;

    for (const g of batch) {
      attempted++;

      nbaPlayerImportBtn.textContent =
        "⏳ RECUPERO " + attempted + "/" + batch.length;

      const id = String(g.id);

      const result =
        await API_CLIENT.getNBAPlayerHistory([id]);

      const home = String(g.teams?.home?.id);
      const away = String(g.teams?.away?.id);

      const players = [...new Map(
        (result.players || [])
          .filter(p =>
            p.gameId === id &&
            [home, away].includes(p.teamId)
          )
          .map(p => [p.playerId, p])
      ).values()];

      if (players.filter(p => p.teamId === home).length >= 5 &&
          players.filter(p => p.teamId === away).length >= 5) {

        records.set(id, {
          id,
          date: g.date,
          home,
          away,
          players
        });

        await SMART_CACHE.save(key, {
          games: [...records.values()]
        });

        added++;
      }

      if (attempted < batch.length) {
        await new Promise(r => setTimeout(r, 1200));
      }
    }

    out.textContent =
      "NBA PLAYER HISTORY\n" +
      "Partite disponibili: " + games.length +
      "\nNuove partite archiviate: " + added +
      "\nTotale archivio giocatori: " + records.size;

    alert(out.textContent);

  } catch (error) {
    alert("NBA PLAYER HISTORY: " + error.message);

  } finally {
    nbaPlayerImportBtn.disabled = false;
    nbaPlayerImportBtn.textContent =
      "🏀 RECUPERA STORICO GIOCATORI NBA";
  }
};
const nbaPlayerArchiveBtn = document.createElement("button");

nbaPlayerArchiveBtn.type = "button";
nbaPlayerArchiveBtn.className = "scan-button";
nbaPlayerArchiveBtn.textContent =
  "🛡️ BACKUP GIOCATORI NBA (0 API)";

nbaPlayerImportBtn.after(nbaPlayerArchiveBtn);

nbaPlayerArchiveBtn.onclick = async () => {
  try {
    const saved = await SMART_CACHE.load(
      "nba_player_history_v177"
    );

    const games = saved?.data?.games || [];

    if (!games.length) {
      alert("Archivio giocatori vuoto");
      return;
    }

    const players = new Set(
      games.flatMap(g =>
        (g.players || []).map(p => p.playerId)
      )
    );

    const report =
      "NBA PLAYER ARCHIVE\n" +
      "Partite archiviate: " + games.length +
      "\nGiocatori distinti: " + players.size;

    if (!confirm(report + "\n\nScaricare backup?")) return;

    const blob = new Blob(
      [JSON.stringify({ games }, null, 2)],
      { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "V6-NBA-PLAYER-BACKUP.json";

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 60000);

  } catch (error) {
    alert("NBA BACKUP: " + error.message);
  }
};
// V171.3.1 - NCAA API TEST

const ncaaTestBtn = document.createElement("button");

ncaaTestBtn.type = "button";
ncaaTestBtn.className = "scan-button";
ncaaTestBtn.textContent = "🏀 TEST NCAA API";
ncaaTestBtn.style.marginTop = "12px";

byId("multiSeasonReport").before(ncaaTestBtn);

ncaaTestBtn.onclick = async () => {

  const out = byId("multiSeasonReport");

  ncaaTestBtn.disabled = true;

  out.textContent = "Connessione NCAA...";

  try {

    await API_CLIENT.restoreToken();

    const data = await API_CLIENT.testNCAA();

    if (data.connected !== true) {
      throw new Error("Connessione non confermata");
    }

    out.textContent = [
      "NCAA DATA RECOVERY V171.3.1",
      "",
      "Connessione: OK",
      "Fonte: " + data.source,
      "Stagione: " + data.season,
      "Partite ricevute: " + data.received,
      "Partite concluse: " + data.completed,
      "Partite con periodi: " + data.withPeriods,
      "",
      data.completed > 0
        ? "TEST COMPLETATO"
        : "DATI STORICI NON DISPONIBILI"
    ].join("\n");

  } catch (error) {

    out.textContent = "NCAA API: " + error.message;

  } finally {

    ncaaTestBtn.disabled = false;
  }
};
// V171.4.1 - NCAA TEAM MAPPING

const ncaaMapBtn = document.createElement("button");

ncaaMapBtn.type = "button";
ncaaMapBtn.className = "scan-button";
ncaaMapBtn.textContent = "🏀 VERIFICA SQUADRE NCAA V171.4.3";
ncaaMapBtn.style.marginTop = "12px";

ncaaTestBtn.after(ncaaMapBtn);

ncaaMapBtn.onclick = async () => {

  const out = byId("multiSeasonReport");

  ncaaMapBtn.disabled = true;

  try {

    await API_CLIENT.restoreToken();

    const data = await API_CLIENT.getNCAATeams();

    if (
      data.source !== "CollegeBasketballData" ||
      data.season !== 2027 ||
      !Array.isArray(data.teams) ||
      !data.teams.length
    ) {
      throw new Error("Registro NCAA non valido");
    }

    // V171.4.2 - NCAA SMART ALIASES

const normalize = name => {

  const key = String(name || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");

  const aliases = {

    utrgv: "utriograndevalley",

    easttennesseest: "easttennesseestate",

    centralconnecticutstate: "centralconnecticut",

    ncgreensboro: "uncgreensboro",

    illinoischi: "uic",

    stlouisbillikens: "saintlouis",

    ualr: "littlerock",

    wiscmilwaukee: "milwaukee",

    stthomasminn: "stthomasminnesota",

    middletennst: "middletennessee",

    nebraskao: "omaha",

    samhoustonst: "samhouston",

    brighamyoung: "byu",

    seattle: "seattleu"

  };

  return Object.hasOwn(aliases, key)
    ? aliases[key]
    : key;
};

    const localTeams = new Map();

    for (const m of availableMatches()) {

      if (
        m.sport !== "basketball" ||
        String(m.league).trim().toUpperCase() !== "NCAA"
      ) continue;

      for (const [id, name] of [
        [m.homeId, m.home],
        [m.awayId, m.away]
      ]) {

        if (id == null || !normalize(name)) continue;

        if (!localTeams.has(String(id))) {
          localTeams.set(String(id), new Set());
        }

        localTeams.get(String(id)).add(name);
      }
    }

    const proposed = [];

    for (const [id, names] of localTeams) {

      const keys = [...names].map(normalize);

      const found = data.teams.filter(t =>
        [
          t.school,
          t.name,
          t.shortName,
          t.school + " " + (t.mascot || "")
        ].some(n =>
          keys.includes(normalize(n))
        )
      );

      proposed.push({
        id,
        name: [...names].join(" / "),
        found
      });
    }

    // V171.4.4 - NCAA MAPPING STORAGE

const report = [];
const mappings = [];

let matched = 0;

for (const x of proposed) {

  const unique = x.found.length === 1 &&
    proposed.filter(p =>
      p.found.some(t => t.id === x.found[0].id)
    ).length === 1;

  if (unique) {

    const team = x.found[0];

    mappings.push({
      localId: String(x.id),
      localName: x.name,
      ncaaId: team.id,
      school: team.school,
      conference: team.conference || null,
      status: "candidate"
    });

    matched++;

    report.push(
      "OK: " + x.name + " → " + team.school
    );

  } else {

    report.push(
      "DA VERIFICARE: " + x.name
    );
  }
}

if (mappings.length > 0) {

  await SMART_CACHE.save(
    "ncaa_team_mapping_v171_2027",
    {
      version: "171.4.4",
      source: "CollegeBasketballData",
      season: 2027,
      createdAt: new Date().toISOString(),
      teams: mappings
    }
  );

  report.unshift(
    "Associazioni salvate: " + mappings.length,
    "Memoria IndexedDB: OK",
    ""
  );
}

out.textContent = [
  "NCAA TEAM MAPPING V171.4.4",
      "",
      "Squadre nel registro: " + data.teams.length,
      "Squadre locali: " + localTeams.size,
      "Corrispondenze univoche: " + matched,
      "Da verificare: " + (localTeams.size - matched),
      "",
      ...report
    ].join("\n");

  } catch (error) {

    out.textContent = "NCAA MAPPING: " + error.message;

  } finally {

    ncaaMapBtn.disabled = false;
  }
};
// V171.5.1 - NCAA SMART HISTORY

const ncaaHistoryBtn =
  document.createElement("button");

ncaaHistoryBtn.type = "button";
ncaaHistoryBtn.className = "scan-button";

ncaaHistoryBtn.textContent =
  "🏀 IMPORTA STORICO NCAA";

ncaaHistoryBtn.style.marginTop = "12px";

ncaaMapBtn.after(ncaaHistoryBtn);

ncaaHistoryBtn.onclick = async () => {

  const out = byId("multiSeasonReport");

  ncaaHistoryBtn.disabled = true;

  try {

    await API_CLIENT.restoreToken();

    const DAY = 86400000;

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const iso = time =>
      new Date(time).toISOString().slice(0, 10);

    // V171.6.1 - NCAA HISTORY RANGE

const to = prompt(
  "Data finale storico NCAA (AAAA-MM-GG)",
  iso(today.getTime() - 15 * DAY)
);

if (to === null) return;

const end = Date.parse(to + "T00:00:00Z");

if (
  !Number.isFinite(end) ||
  iso(end) !== to ||
  end >= today.getTime() ||
  end - 13 * DAY < Date.parse("2026-07-01")
) {
  throw new Error("Data archivio non valida");
}

const from = iso(end - 13 * DAY);

    out.textContent = "Recupero storico NCAA...";

    const data = await API_CLIENT.getNCAAHistory(
      from, to
    );

    if (
      data.source !== "CollegeBasketballData" ||
      data.season !== 2027 ||
      data.from !== from ||
      data.to !== to ||
      !Array.isArray(data.games) ||
      data.accepted !== data.games.length
    ) {
      throw new Error("Archivio NCAA non valido");
    }

    const unique = new Set(
      data.games.map(g => String(g.id))
    );

    if (unique.size !== data.games.length) {
      throw new Error("Duplicati da verificare");
    }

    const periods = data.games.filter(g =>
      Array.isArray(g.homePeriodPoints) &&
      Array.isArray(g.awayPeriodPoints) &&
      g.homePeriodPoints.length >= 2 &&
      g.awayPeriodPoints.length >= 2
    ).length;

    if (data.games.length > 0) {

      await SMART_CACHE.save(
        "ncaa_stage_v171_2027_" + from + "_" + to,
        {
          ...data,
          importedAt: new Date().toISOString(),
          validated: false
        }
      );
    }

    out.textContent = [
      "NCAA SMART HISTORY V171.6.1",
      "",
      "Fonte: " + data.source,
      "Dal: " + from,
      "Al: " + to,
      "Partite ricevute: " + data.received,
      "Partite accettate: " + data.accepted,
      "Partite scartate: " + data.rejected,
      "Partite con periodi: " + periods,
      "",
      data.games.length
        ? "MEMORIA INDEXEDDB: OK"
        : "NESSUN RISULTATO DISPONIBILE",
      "Archivio da validare"
    ].join("\n");

  } catch (error) {

    out.textContent =
      "NCAA HISTORY: " + error.message;

  } finally {

    ncaaHistoryBtn.disabled = false;
  }
};
// V171.6 - NCAA HISTORY VALIDATOR

const ncaaValidateBtn =
  document.createElement("button");

ncaaValidateBtn.type = "button";
ncaaValidateBtn.className = "scan-button";

ncaaValidateBtn.textContent =
  "✅ VALIDA STORICO NCAA";

ncaaValidateBtn.style.marginTop = "12px";

ncaaHistoryBtn.after(ncaaValidateBtn);

ncaaValidateBtn.onclick = async () => {

  const out = byId("multiSeasonReport");

  ncaaValidateBtn.disabled = true;

  try {

    const endDate = prompt(
      "Data finale archivio NCAA (AAAA-MM-GG)",
      new Date(Date.now() - 86400000)
        .toISOString().slice(0, 10)
    );

    if (endDate === null) return;

    const end = Date.parse(
      endDate + "T00:00:00Z"
    );

    if (
      !Number.isFinite(end) ||
      new Date(end).toISOString()
        .slice(0, 10) !== endDate
    ) {
      throw new Error("Data non valida");
    }

    const from = new Date(
      end - 13 * 86400000
    ).toISOString().slice(0, 10);

    const stage = (await SMART_CACHE.load(
      "ncaa_stage_v171_2027_" +
      from + "_" + endDate
    ))?.data;

    const mapping = (await SMART_CACHE.load(
      "ncaa_team_mapping_v171_2027"
    ))?.data;

    if (
      stage?.source !== "CollegeBasketballData" ||
      stage.season !== 2027 ||
      !Array.isArray(stage.games) ||
      !stage.games.length
    ) {
      throw new Error("Archivio NCAA assente");
    }

    if (
      mapping?.season !== 2027 ||
      !Array.isArray(mapping.teams) ||
      !mapping.teams.length
    ) {
      throw new Error("Mapping NCAA assente");
    }

    const ids = new Set(
      mapping.teams.map(t => t.ncaaId)
    );

    const accepted = [];
    const seen = new Set();

    let rejected = 0;
    let duplicates = 0;
    let completePeriods = 0;
    let mappedBoth = 0;
    let mappedOne = 0;

    const valid = n =>
      Number.isInteger(n) && n >= 0;

    const sum = a =>
      a.reduce((total, n) => total + n, 0);

    for (const g of stage.games) {

      const date = Date.parse(g.startDate);

      if (
        !Number.isSafeInteger(g.id) ||
        g.season !== 2027 ||
        g.status !== "final" ||
        !Number.isFinite(date) ||
        date >= Date.now() ||
        date < Date.parse(from) ||
        date >= end + 86400000 ||
        !Number.isSafeInteger(g.homeTeamId) ||
        !Number.isSafeInteger(g.awayTeamId) ||
        g.homeTeamId === g.awayTeamId ||
        !valid(g.homePoints) ||
        !valid(g.awayPoints) ||
        g.homePoints === g.awayPoints ||
        g.homePoints === 0 ||
        g.awayPoints === 0
      ) {
        rejected++;
        continue;
      }

      if (seen.has(g.id)) {
        duplicates++;
        continue;
      }

      seen.add(g.id);

      const h = g.homePeriodPoints;
      const a = g.awayPeriodPoints;

      const periodsOK =
        Array.isArray(h) &&
        Array.isArray(a) &&
        h.length >= 2 &&
        h.length === a.length &&
        h.every(valid) &&
        a.every(valid) &&
        sum(h) === g.homePoints &&
        sum(a) === g.awayPoints;

      if (periodsOK) completePeriods++;

      const homeMapped = ids.has(g.homeTeamId);
      const awayMapped = ids.has(g.awayTeamId);

      if (homeMapped && awayMapped) {
        mappedBoth++;
      } else if (homeMapped || awayMapped) {
        mappedOne++;
      }

      accepted.push({
        ...g,
        periodsVerified: periodsOK
      });
    }

    if (!accepted.length) {
      throw new Error("Nessuna partita valida");
    }

    await SMART_CACHE.save(
      "ncaa_valid_v171_2027_" +
      from + "_" + endDate,
      {
        source: "CollegeBasketballData",
        season: 2027,
        from,
        to: endDate,
        validatedAt: new Date().toISOString(),
        games: accepted
      }
    );

    out.textContent = [
      "NCAA HISTORY VALIDATOR V171.6",
      "",
      "Partite controllate: " + stage.games.length,
      "Risultati validi: " + accepted.length,
      "Periodi coerenti: " + completePeriods,
      "Periodi non verificati: " +
        (accepted.length - completePeriods),
      "Entrambe le squadre associate: " + mappedBoth,
      "Una squadra associata: " + mappedOne,
      "Duplicati: " + duplicates,
      "Scartate: " + rejected,
      "",
      "MEMORIA INDEXEDDB: OK",
      "VALIDAZIONE COMPLETATA",
      "Richieste API: 0"
    ].join("\n");

  } catch (error) {

    out.textContent =
      "NCAA VALIDATOR: " + error.message;

  } finally {

    ncaaValidateBtn.disabled = false;
  }
};
// V171.6.2 - NCAA GLOBAL HISTORY

const ncaaGlobalBtn =
  document.createElement("button");

ncaaGlobalBtn.type = "button";
ncaaGlobalBtn.className = "scan-button";

ncaaGlobalBtn.textContent =
  "🏀 UNISCI ARCHIVI NCAA";

ncaaGlobalBtn.style.marginTop = "12px";

ncaaValidateBtn.after(ncaaGlobalBtn);

ncaaGlobalBtn.onclick = async () => {

  const out = byId("multiSeasonReport");

  ncaaGlobalBtn.disabled = true;

  try {

    const dates = [
      "2026-11-03",
      "2026-11-17",
      "2026-12-01",
      "2026-12-15"
    ];

    const unique = new Map();
    const report = [];
    const missing = [];

    for (const to of dates) {

      const from = new Date(
        Date.parse(to + "T00:00:00Z") -
        13 * 86400000
      ).toISOString().slice(0, 10);

      const archive = (await SMART_CACHE.load(
        "ncaa_valid_v171_2027_" +
        from + "_" + to
      ))?.data;

      if (
        archive?.source !== "CollegeBasketballData" ||
        archive.season !== 2027 ||
        archive.from !== from ||
        archive.to !== to ||
        !Array.isArray(archive.games) ||
        !archive.games.length
      ) {
        missing.push(to);
        continue;
      }

      for (const g of archive.games) {

        if (unique.has(String(g.id))) {
          throw new Error(
            "Duplicato tra archivi: " + g.id
          );
        }

        unique.set(String(g.id), g);
      }

      report.push(
        from + " / " + to +
        ": " + archive.games.length
      );
    }

    if (missing.length) {
      throw new Error(
        "Archivi mancanti: " + missing.join(", ")
      );
    }

    const games = [...unique.values()].sort(
      (a, b) =>
        Date.parse(a.startDate) -
        Date.parse(b.startDate)
    );

    const mapping = (await SMART_CACHE.load(
      "ncaa_team_mapping_v171_2027"
    ))?.data;

    if (
      mapping?.season !== 2027 ||
      !Array.isArray(mapping.teams)
    ) {
      throw new Error("Mapping NCAA assente");
    }

    let ready10 = 0;
    let ready20 = 0;

    for (const team of mapping.teams) {

      const sample = games.filter(g =>
        g.homeTeamId === team.ncaaId ||
        g.awayTeamId === team.ncaaId
      ).length;

      if (sample >= 10) ready10++;
      if (sample >= 20) ready20++;
    }

    await SMART_CACHE.save(
      "ncaa_global_valid_v171_2027",
      {
        source: "CollegeBasketballData",
        season: 2027,
        from: "2026-10-21",
        to: "2026-12-15",
        mergedAt: new Date().toISOString(),
        games
      }
    );

    out.textContent = [
      "NCAA GLOBAL HISTORY V171.6.2",
      "",
      ...report,
      "",
      "Archivi uniti: 4/4",
      "Totale storico: " + games.length,
      "Periodi coerenti: " +
        games.filter(g =>
          g.periodsVerified === true
        ).length,
      "",
      "Squadre associate: " +
        mapping.teams.length,
      "Squadre con almeno 10 partite: " +
        ready10,
      "Squadre con almeno 20 partite: " +
        ready20,
      "",
      "MEMORIA INDEXEDDB: OK",
      "ARCHIVIO UNIFICATO",
      "Richieste API: 0"
    ].join("\n");

  } catch (error) {

    out.textContent =
      "NCAA GLOBAL: " + error.message;

  } finally {

    ncaaGlobalBtn.disabled = false;
  }
};
// V171.7 - NCAA ENGINE ADAPTER

async function v171LoadNCAAHistory() {

  const archive = (await SMART_CACHE.load(
    "ncaa_global_valid_v171_2027"
  ))?.data;

  const mapping = (await SMART_CACHE.load(
    "ncaa_team_mapping_v171_2027"
  ))?.data;

  if (
    archive?.source !== "CollegeBasketballData" ||
    archive.season !== 2027 ||
    !Array.isArray(archive.games) ||
    mapping?.source !== "CollegeBasketballData" ||
    mapping.season !== 2027 ||
    !Array.isArray(mapping.teams)
  ) {
    throw new Error("Archivio NCAA non disponibile");
  }

  const ids = new Map();
  const localIds = new Set();

  for (const t of mapping.teams) {

    const local = String(t.localId);

    if (
      !/^\d+$/.test(local) ||
      !Number.isSafeInteger(t.ncaaId) ||
      t.ncaaId <= 0 ||
      ids.has(t.ncaaId) ||
      localIds.has(local)
    ) {
      throw new Error("Mapping NCAA incoerente");
    }

    ids.set(t.ncaaId, local);
    localIds.add(local);
  }

  const resolveId = id =>
    ids.get(id) || "ncaa-cbb-" + id;

  const valid = n =>
    Number.isInteger(n) && n >= 0;

  const sum = a =>
    a.reduce((total, n) => total + n, 0);

  const games = [];
  const seen = new Set();

  for (const g of archive.games) {

    const h = g.homePeriodPoints;
    const a = g.awayPeriodPoints;

    if (
      g.season !== 2027 ||
      g.status !== "final" ||
      !Number.isSafeInteger(g.id) ||
      seen.has(g.id) ||
      !Number.isFinite(Date.parse(g.startDate)) ||
      Date.parse(g.startDate) >= Date.now() ||
      !Number.isSafeInteger(g.homeTeamId) ||
      !Number.isSafeInteger(g.awayTeamId) ||
      g.homeTeamId === g.awayTeamId ||
      g.periodsVerified !== true ||
      !Array.isArray(h) ||
      !Array.isArray(a) ||
      h.length < 2 ||
      h.length !== a.length ||
      !h.every(valid) ||
      !a.every(valid) ||
      sum(h) !== g.homePoints ||
      sum(a) !== g.awayPoints ||
      g.homePoints === g.awayPoints
    ) continue;

    const overtime = h.length > 2;

    if (
      overtime &&
      h[0] + h[1] !== a[0] + a[1]
    ) continue;

    const scores = (p, total) => ({
      quarter_1: 0,
      quarter_2: p[0],
      quarter_3: 0,
      quarter_4: p[1],
      over_time: sum(p.slice(2)),
      total
    });

    seen.add(g.id);

    games.push({
      id: "cbb-" + g.id,
      source: "CollegeBasketballData",
      date: g.startDate,
      status: {
        short: overtime ? "AOT" : "FT"
      },
      league: {
        id: 116,
        name: "NCAA",
        season: "2026-2027"
      },
      teams: {
        home: {
          id: resolveId(g.homeTeamId)
        },
        away: {
          id: resolveId(g.awayTeamId)
        }
      },
      scores: {
        home: scores(h, g.homePoints),
        away: scores(a, g.awayPoints)
      }
    });
  }

  return games;
        }
// V171.7.2 - NCAA ENGINE DIAGNOSTIC

const ncaaDiagBtn =
  document.createElement("button");

ncaaDiagBtn.type = "button";
ncaaDiagBtn.className = "scan-button";

ncaaDiagBtn.textContent =
  "🏀 DIAGNOSTICA NCAA (0 API)";

ncaaDiagBtn.style.marginTop = "12px";

ncaaGlobalBtn.after(ncaaDiagBtn);

ncaaDiagBtn.onclick = async () => {

  const out = byId("multiSeasonReport");

  ncaaDiagBtn.disabled = true;

  try {

    const games = await v171LoadNCAAHistory();

    const matches = availableMatches()
      .filter(m =>
        m.sport === "basketball" &&
        m.status === "scheduled" &&
        String(m.league || "")
          .trim().toUpperCase() === "NCAA"
      );

    const report = [];
    let ready = 0;

    for (const m of matches) {

      const a = BASKET_ENGINE.analyze(
        m, games
      );

      const h = a?.home?.last20?.sample || 0;
      const v = a?.away?.last20?.sample || 0;

      if (a?.sufficientData) ready++;

      report.push(
        m.home + " - " + m.away +
        "\nCampionato: " + m.leagueId +
        " | Stagione: " + m.season +
        "\nCasa: " + h + "/20" +
        " | Ospite: " + v + "/20\n"
      );
    }

    out.textContent = [
      "NCAA ENGINE DIAGNOSTIC V171.7.2",
      "",
      "Storico compatibile: " + games.length,
      "Partite future: " + matches.length,
      "Analizzabili: " + ready,
      "",
      ...report,
      "Richieste API: 0"
    ].join("\n");

  } catch (error) {

    const lines = [
  "NCAA STORAGE GUARDIAN V171.7.4",
  "",
  "Errore: " + error.message,
  ""
];

for (const to of [
  "2026-11-03",
  "2026-11-17",
  "2026-12-01",
  "2026-12-15"
]) {

  const from = new Date(
    Date.parse(to + "T00:00:00Z") -
    13 * 86400000
  ).toISOString().slice(0, 10);

  for (const type of ["stage", "valid"]) {

    const record = (await SMART_CACHE.load(
      "ncaa_" + type + "_v171_2027_" +
      from + "_" + to
    ))?.data;

    lines.push(
      to + " | " +
      (type === "stage" ? "Originale" : "Validato") +
      ": " +
      (Array.isArray(record?.games)
        ? record.games.length + " partite"
        : "ASSENTE")
    );
  }
}

const mapping = (await SMART_CACHE.load(
  "ncaa_team_mapping_v171_2027"
))?.data;

lines.push(
  "",
  "Mapping: " +
  (mapping?.teams?.length || 0)
);

const persisted =
  await navigator.storage?.persisted?.();

lines.push(
  "Memoria persistente: " +
  (persisted ? "ATTIVA" : "NON CONFERMATA"),
  "Richieste API: 0"
);

out.textContent = lines.join("\n");

  } finally {

    ncaaDiagBtn.disabled = false;
  }
};
// V173.1 - EUROLEAGUE HISTORY & BACKUP

const euroBtn = document.createElement("button");

euroBtn.type = "button";
euroBtn.className = "scan-button";
euroBtn.textContent = "🏀 RECUPERA STORICO EUROLEAGUE";
euroBtn.style.marginTop = "12px";

ncaaDiagBtn.after(euroBtn);

const euroDownload = document.createElement("a");

euroDownload.textContent = "💾 SCARICA BACKUP EUROLEAGUE";
euroDownload.style.cssText =
  "display:none;color:#38bdf8;padding:15px;";

euroBtn.after(euroDownload);

let euroBackupUrl = null;

euroBtn.onclick = async () => {

  const out = byId("multiSeasonReport");

  euroBtn.disabled = true;

  try {

    await API_CLIENT.restoreToken();

    const matches = availableMatches().filter(m =>
      m.sport === "basketball" &&
      String(m.league || "")
        .toUpperCase()
        .replace(/\s/g, "") === "EUROLEAGUE"
    );

    const keys = new Set(
      matches.map(m =>
        String(m.leagueId) + "|" + String(m.season)
      )
    );

    if (keys.size !== 1) {
      throw new Error(
        "Campionato o stagione da verificare"
      );
    }

    const [league, season] =
      [...keys][0].split("|");

    out.textContent =
      "Recupero storico EuroLeague...";

    const data = await API_CLIENT.getSeasonHistory(
      "basketball",
      league,
      season,
      6
    );

    const games = BASKET_ENGINE.prepareHistory(
      data.games,
      Date.now()
    );

    if (!games.length) {
      throw new Error(
        "Nessun risultato storico disponibile"
      );
    }

    const backup = {
      version: "173.1",
      competition: "EUROLEAGUE",
      sport: "basketball",
      league,
      season,
      createdAt: new Date().toISOString(),
      games
    };

    if (euroBackupUrl) {
      URL.revokeObjectURL(euroBackupUrl);
    }

    euroBackupUrl = URL.createObjectURL(
      new Blob(
        [JSON.stringify(backup)],
        {type: "application/json"}
      )
    );

    euroDownload.href = euroBackupUrl;

    euroDownload.download =
      "EUROLEAGUE_BACKUP_" + season + ".json";

    euroDownload.style.display = "block";

    out.textContent = [
      "EUROLEAGUE HISTORY V173.1",
      "",
      "Campionato ID: " + league,
      "Stagione: " + season,
      "Fonte: " + data.source,
      "Risultati storici: " + games.length,
      "Richieste al server: " + data.requests,
      "",
      "BACKUP DISPONIBILE",
      "Archivio da validare"
    ].join("\n");

  } catch (error) {

    out.textContent =
      "EUROLEAGUE: " + error.message;

  } finally {

    euroBtn.disabled = false;
  }
};
// V174 - NHL HISTORY TEST

const nhlTestBtn = document.createElement("button");

nhlTestBtn.type = "button";
nhlTestBtn.className = "scan-button";
nhlTestBtn.textContent = "🏒 TEST STORICO NHL";
nhlTestBtn.style.marginTop = "12px";

euroDownload.after(nhlTestBtn);

nhlTestBtn.onclick = async () => {

  const out = byId("multiSeasonReport");

  nhlTestBtn.disabled = true;

  try {

    const matches = availableMatches().filter(m =>
      m.sport === "hockey" &&
      String(m.league || "")
        .trim().toUpperCase() === "NHL"
    );

    const match = matches.find(m =>
      m.leagueId && m.season
    );

    if (!match) {
      throw new Error("NHL non presente nel calendario");
    }

    await API_CLIENT.restoreToken();

    out.textContent = "Test storico NHL...";

    const data = await API_CLIENT.getSeasonHistory(
      "hockey",
      match.leagueId,
      match.season,
      6
    );

    const games = HOCKEY_ENGINE.prepareHistory(
      data.games,
      Date.now()
    );

    out.textContent = [
      "NHL HISTORY TEST V174",
      "",
      "Campionato ID: " + match.leagueId,
      "Stagione: " + match.season,
      "Partite future: " + matches.length,
      "Risultati storici: " + games.length,
      "Fonte: " + data.source,
      "Richieste server: " + data.requests
    ].join("\n");

  } catch (error) {

    out.textContent = "NHL: " + error.message;

  } finally {

    nhlTestBtn.disabled = false;
  }
};
// V148 - NBA TEAM MAPPING

function v148NbaName(value) {

  const name = String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

  const aliases = {
    laclippers: "losangelesclippers",
    lalakers: "losangeleslakers"
  };

  return aliases[name] || name;
}

async function v148NbaTeamMap(
  recover = false, backupEntries = []
) {

  const ids = new Map();
  const leagues = new Set();

  function add(name, id) {

    const key = v148NbaName(name);

    if (
      !key ||
      !/^\d+$/.test(String(id))
    ) return;

    if (!ids.has(key)) {
      ids.set(key, new Set());
    }

    ids.get(key).add(String(id));
  }

  function league(id) {

    if (/^\d+$/.test(String(id))) {
      leagues.add(String(id));
    }
  }

  const records =
    await SMART_CACHE.loadSeasonArchives();

  for (const record of records) {

    if (record.sport !== "basketball") {
      continue;
    }

    for (const game of record.games || []) {

      if (
        String(game.league?.name)
          .trim().toUpperCase() !== "NBA" ||
        game.source === "BALLDONTLIE"
      ) continue;

      league(game.league?.id);

      add(
        game.teams?.home?.name,
        game.teams?.home?.id
      );

      add(
        game.teams?.away?.name,
        game.teams?.away?.id
      );
    }
  }

    // V158 - NBA SMART HISTORY MAPPING
  const nbaArchive = await API_CLIENT.getSportArchive(
    "basketball", 60, false, 0
  );

  for (const game of nbaArchive.games || []) {
    if (
      String(game.league?.name || "")
        .trim().toUpperCase() !== "NBA" ||
      game.source === "BALLDONTLIE"
    ) continue;

    league(game.league?.id);

    add(
      game.teams?.home?.name,
      game.teams?.home?.id
    );

    add(
      game.teams?.away?.name,
      game.teams?.away?.id
    );
  }

  for (const match of state.matches) {

    if (
      match.sport !== "basketball" ||
      String(match.league)
        .trim().toUpperCase() !== "NBA"
    ) continue;

    league(match.leagueId);

    add(match.home, match.homeId);
    add(match.away, match.awayId);
  }

  const teams = new Map();
  const conflicts = [];

  for (const [name, values] of ids) {

    const id = [...values][0];

    const duplicate = [...ids].some(
      ([other, set]) =>
        other !== name && set.has(id)
    );

    if (values.size !== 1 || duplicate) {

      conflicts.push(name);
      continue;
    }

    teams.set(name, id);
  }

  if (leagues.size !== 1) {

    throw new Error(
      `NBA V149: ID trovati ${leagues.size} | ID: ${JSON.stringify([...leagues])}`
    );
  }

// V148 - NBA OFFICIAL TEAM FILTER

const official = new Set([

  "Atlanta Hawks",
  "Boston Celtics",
  "Brooklyn Nets",
  "Charlotte Hornets",
  "Chicago Bulls",
  "Cleveland Cavaliers",
  "Dallas Mavericks",
  "Denver Nuggets",
  "Detroit Pistons",
  "Golden State Warriors",
  "Houston Rockets",
  "Indiana Pacers",
  "LA Clippers",
  "Los Angeles Lakers",
  "Memphis Grizzlies",
  "Miami Heat",
  "Milwaukee Bucks",
  "Minnesota Timberwolves",
  "New Orleans Pelicans",
  "New York Knicks",
  "Oklahoma City Thunder",
  "Orlando Magic",
  "Philadelphia 76ers",
  "Phoenix Suns",
  "Portland Trail Blazers",
  "Sacramento Kings",
  "San Antonio Spurs",
  "Toronto Raptors",
  "Utah Jazz",
  "Washington Wizards"

].map(v148NbaName));

const excluded = [...teams.keys()]
  .filter(name => !official.has(name));

for (const name of excluded) {
  teams.delete(name);
}
// V183.7 - VERIFIED NBA MAPPING RECOVERY
if (
  teams.size === 29 &&
  !conflicts.some(n => official.has(n))
) {
  const name = [...official].find(
    n => !teams.has(n)
  );

  const records = [...backupEntries];

  for (const key of [
    "nba_bdl_valid_v150_2025",
    "nba_bdl_valid_v150_2026"
  ]) {
    const saved = await SMART_CACHE.load(key);
    if (saved?.data) {
      records.push([key, saved.data]);
    }
  }

  const candidates = new Map();

  for (const [key, data] of records) {
    if (
      !/^nba_bdl_valid_v150_202[56]$/.test(key) ||
      data?.source !== "BALLDONTLIE" ||
      data.season !== key.slice(-4) ||
      !Number.isFinite(data.validatedAt) ||
      !Array.isArray(data.games)
    ) continue;

    for (const g of data.games) {
      for (const side of ["home", "away"]) {
        const team = g.teams?.[side];

        if (v148NbaName(team?.name) !== name) {
          continue;
        }

        const id = String(team?.id);

        if (!/^\d+$/.test(id) ||
            [...teams.values()].includes(id)) {
          continue;
        }

        const verified = new Map(teams);
        verified.set(name, id);

        if (v150ValidateNBA(g, data.season, {
          teams: verified,
          leagueId: [...leagues][0]
        }) !== "valid") continue;

        if (!candidates.has(id)) {
          candidates.set(id, new Set());
        }

        candidates.get(id).add(String(g.id));
      }
    }
  }

  if (candidates.size === 1) {
    const [id, games] = [...candidates][0];

    if (games.size >= 3) {
      teams.set(name, id);
    }
  }
}
// V161 - NBA OFFICIAL TEAM REGISTRY
const leagueId = [...leagues][0];
const registryKey = "nba_team_registry_v161_" + leagueId;

let registry =
  (await SMART_CACHE.load(registryKey))?.data;

if (teams.size < 30 && !registry && recover) {

  await API_CLIENT.restoreToken();

  const status =
    await API_CLIENT.getStatus("basketball");

  const basket = status.sports?.find(
    s => s.sport === "basketball"
  );

  if (!(basket?.remaining >= 10)) {
    throw new Error(
      "NBA V161: budget insufficiente"
    );
  }

  setText(
    "multiSeasonReport",
    "NBA V161: recupero registro squadre..."
  );

  registry = await API_CLIENT.getNBATeams(
    leagueId, "2024-2025"
  );
}

if (registry) {

  if (
    registry.source !== "API-SPORTS" ||
    String(registry.league) !== leagueId ||
    !Array.isArray(registry.teams)
  ) {
    throw new Error("NBA: registro non valido");
  }

  const verified = new Map();

  for (const team of registry.teams) {

    const name = v148NbaName(team.name);
    const id = String(team.id);

    if (!official.has(name)) continue;
    if (!/^\d+$/.test(id)) continue;

    const known = ids.get(name);

    if (
      (known && [...known].some(v => v !== id)) ||
      (verified.has(name) &&
       verified.get(name) !== id)
    ) {
      throw new Error("NBA ID conflitto: " + name);
    }

    verified.set(name, id);
  }

  if (
    verified.size !== 30 ||
    new Set(verified.values()).size !== 30
  ) {
    throw new Error(
      "NBA V161: registro " +
      verified.size + "/30 squadre"
    );
  }

  await SMART_CACHE.save(registryKey, registry);

  for (const [name, id] of verified) {
    teams.set(name, id);
  }
}

const missing = [...official].filter(
  name => !teams.has(name)
);

if (missing.length) {
  throw new Error(
    "NBA V161: " + teams.size +
    "/30 squadre. Mancanti: " +
    missing.join(", ")
  );
}

return {
  leagueId: [...leagues][0],
  teams,
  conflicts: conflicts.filter(
    name => official.has(name)
  ),
  excluded
};
}
// V148 - NBA SCORE CONVERTER

function v148ConvertNBA(game, mapping) {

  const valid = n =>
    Number.isInteger(n) && n >= 0;

  if (
    !game ||
    !["2025", "2026"].includes(
      String(game.season)
    ) ||
    !/^\d+$/.test(String(game.id)) ||
    game.postponed ||
    (
      game.status_state
        ? game.status_state !== "final"
        : !/^Final\b/i.test(game.status || "")
    )
  ) return null;

  const homeName =
    game.home_team?.full_name;

  const awayName =
    game.visitor_team?.full_name;

  const homeId = mapping.teams.get(
    v148NbaName(homeName)
  );

  const awayId = mapping.teams.get(
    v148NbaName(awayName)
  );

  const date = Date.parse(game.datetime);

  if (
    !homeId ||
    !awayId ||
    homeId === awayId ||
    !Number.isFinite(date) ||
    date >= Date.now()
  ) return null;

  const homeTotal = game.home_team_score;
  const awayTotal = game.visitor_team_score;

  if (
    !valid(homeTotal) ||
    !valid(awayTotal) ||
    homeTotal === 0 ||
    awayTotal === 0 ||
    homeTotal === awayTotal
  ) return null;

  function scores(prefix, total) {

    const q = [1, 2, 3, 4].map(
      i => game[prefix + "_q" + i]
    );

    const ot = [1, 2, 3].map(
      i => game[prefix + "_ot" + i]
    );

    const overtime = ot.reduce(
      (sum, n) => sum + (valid(n) ? n : 0),
      0
    );

    const complete =
      q.every(valid) &&
      ot.every(n => n == null || valid(n)) &&
      q.reduce((a, b) => a + b, 0) +
        overtime === total;

    return {
      total,
      quarter_1: complete ? q[0] : null,
      quarter_2: complete ? q[1] : null,
      quarter_3: complete ? q[2] : null,
      quarter_4: complete ? q[3] : null,
      over_time: complete ? overtime : null
    };
  }

  const home = scores("home", homeTotal);

  const away = scores("visitor", awayTotal);

  const overtime =
    Number(game.period) > 4 ||
    (home.over_time ?? 0) > 0 ||
    (away.over_time ?? 0) > 0 ||
    /OT/i.test(game.status || "");

  const season = Number(game.season);

  return {

    id: "bdl_" + game.id,

    source: "BALLDONTLIE",

    date: new Date(date).toISOString(),

    league: {
      id: mapping.leagueId,
      name: "NBA",
      season: season + "-" + (season + 1)
    },

    teams: {
      home: {
        id: homeId,
        name: homeName
      },
      away: {
        id: awayId,
        name: awayName
      }
    },

    status: {
      short: overtime ? "AOT" : "FT"
    },

    scores: { home, away },

    nbaDate: game.date
  };
        }
// V148 - NBA PERSISTENT STAGING

async function v148SaveNBAPage(
  season, cursor, page, mapping
) {

  const year = String(season);

  if (!["2025", "2026"].includes(year)) {
    throw new Error(
      "Stagione NBA non valida"
    );
  }

  const key =
    "nba_bdl_stage_v148_" + year;

  const saved =
    await SMART_CACHE.load(key);

  const old = saved?.data || {
    season: year,
    games: [],
    nextCursor: null,
    cursors: [],
    pages: 0,
    rejected: 0,
    done: false
  };

  const current =
    cursor == null ? null : String(cursor);

  const next =
    page?.nextCursor == null
      ? null
      : String(page.nextCursor);

  if (
    old.done ||
    old.nextCursor !== current
  ) {
    throw new Error(
      "Pagina NBA gia elaborata o fuori sequenza"
    );
  }

  if (
    page?.source !== "BALLDONTLIE" ||
    String(page.season) !== year ||
    !Array.isArray(page.games) ||
    page.completed !== page.games.length ||
    page.games.length > 100
  ) {
    throw new Error(
      "Pagina NBA non valida"
    );
  }

  if (
    next !== null &&
    (
      !/^\d{1,15}$/.test(next) ||
      next === current ||
      old.cursors.includes(next)
    )
  ) {
    throw new Error(
      "Paginazione NBA incoerente"
    );
  }

  const games = new Map(
    old.games.map(
      g => [String(g.id), g]
    )
  );

  let rejected = 0;

  for (const raw of page.games) {

    const game =
      v148ConvertNBA(raw, mapping);

    if (!game) {
      rejected++;
      continue;
    }

    games.set(String(game.id), game);
  }

  const data = {
    ...old,
    games: [...games.values()],
    nextCursor: next,
    cursors: [...old.cursors, current],
    pages: old.pages + 1,
    rejected: old.rejected + rejected,
    done: next === null,
    updatedAt: Date.now()
  };

  await SMART_CACHE.save(key, data);

  return data;
}
// V148 - NBA HISTORY IMPORT BUTTON

const nbaImportBtn =
  document.createElement("button");

nbaImportBtn.type = "button";
nbaImportBtn.className = "scan-button";

nbaImportBtn.textContent =
  "🏀 IMPORTA STORICO NBA";

nbaImportBtn.style.marginTop = "12px";

const nbaSeasonSelect =
  document.createElement("select");

for (const year of ["2026", "2025"]) {

  const option =
    document.createElement("option");

  option.value = year;

  option.textContent =
    year + "-" + (Number(year) + 1);

  nbaSeasonSelect.append(option);
}

nbaSeasonSelect.setAttribute(
  "aria-label", "Stagione NBA"
);

nbaTestBtn.after(
  nbaSeasonSelect,
  nbaImportBtn
);

nbaImportBtn.onclick = async () => {

  const out = byId("multiSeasonReport");
  const year = nbaSeasonSelect.value;

  nbaImportBtn.disabled = true;
  nbaSeasonSelect.disabled = true;
  nbaTestBtn.disabled = true;

  try {

    out.textContent =
      "Controllo archivio NBA...";

    const mapping =
      await v148NbaTeamMap();

    if (
      mapping.teams.size < 30 ||
      mapping.conflicts.length
    ) {

      throw new Error(
        "Mapping da verificare: " +
        mapping.teams.size +
        " squadre, conflitti: " +
        (mapping.conflicts.join(", ") ||
        "nessuno")
      );
    }

    const saved = await SMART_CACHE.load(
      "nba_bdl_stage_v148_" + year
    );

    let data = saved?.data;

    // V149 - NBA AUTOMATIC PAGINATION

if (!data?.done) {

  await API_CLIENT.restoreToken();

  const pause = ms =>
    new Promise(resolve =>
      setTimeout(resolve, ms)
    );

  let importedPages = 0;

  while (
    !data?.done &&
    importedPages < 20
  ) {

    const elapsed =
      Date.now() - (data?.updatedAt || 0);

    const delay =
      Math.max(0, 16000 - elapsed);

    if (delay > 0) {

      out.textContent =
        "NBA: " +
        (data?.games.length || 0) +
        " partite salvate. " +
        "Pausa protezione API...";

      await pause(delay);
    }

    out.textContent =
      "NBA: " +
      (data?.games.length || 0) +
      " partite salvate. Recupero pagina " +
      ((data?.pages || 0) + 1) + "...";

    const cursor =
      data?.nextCursor ?? null;

    const page =
      await API_CLIENT.getNBAHistory(
        year, cursor
      );

    data = await v148SaveNBAPage(
      year, cursor, page, mapping
    );

    importedPages++;
  }
}

    const quarters = data.games.filter(g =>
      ["home", "away"].every(side =>
        [1, 2, 3, 4].every(q =>
          Number.isInteger(
            g.scores?.[side]?.["quarter_" + q]
          )
        )
      )
    ).length;

    out.textContent = [

      "NBA HISTORICAL IMPORT V148",

      "Stagione: " + year + "-" +
        (Number(year) + 1),

      "Squadre associate: " +
        mapping.teams.size,

      "Pagine salvate: " + data.pages,

      "Partite salvate: " +
        data.games.length,

      "Partite con 4 quarti completi: " +
        quarters,

      "Risultati scartati: " +
        data.rejected,

      data.done
        ? "Fine paginazione"
        : "Pagina salvata. Prossima pagina disponibile.",

      "Archivio di collaudo - non ancora attivo nel motore."

    ].join("\n");

  } catch (error) {

    out.textContent =
      "NBA IMPORT: " + error.message;

  } finally {

    nbaImportBtn.disabled = false;
    nbaSeasonSelect.disabled = false;
    nbaTestBtn.disabled = false;
  }
};
// V150 - NBA HISTORY VALIDATOR

function v150ValidateNBA(g, year, mapping) {

  const valid = n =>
    Number.isInteger(n) && n >= 0;

  if (
    !g ||
    g.source !== "BALLDONTLIE" ||
    !/^bdl_\d+$/.test(String(g.id)) ||
    g.league?.season !==
      year + "-" + (Number(year) + 1) ||
    String(g.league?.id) !==
      String(mapping.leagueId) ||
    !["FT", "AOT"].includes(g.status?.short)
  ) return "invalid";

  for (const side of ["home", "away"]) {

    const t = g.teams?.[side];

    const id = mapping.teams.get(
      v148NbaName(t?.name)
    );

    if (!id || id !== String(t?.id)) {
      return "invalid";
    }

    const s = g.scores?.[side];

    const q = [1, 2, 3, 4].map(
      i => s?.["quarter_" + i]
    );

    if (
      !valid(s?.total) ||
      s.total === 0 ||
      !q.every(valid) ||
      !valid(s.over_time) ||
      q.reduce((a, b) => a + b, 0) +
        s.over_time !== s.total
    ) return "invalid";
  }

  if (
    String(g.teams.home.id) ===
      String(g.teams.away.id) ||
    g.scores.home.total ===
      g.scores.away.total
  ) return "invalid";

  const time = Date.parse(g.date);

  const day =
    String(g.nbaDate || "").slice(0, 10);

  const dayTime =
    Date.parse(day + "T00:00:00Z");

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(time) ||
    time >= Date.now() ||
    !Number.isFinite(dayTime) ||
    Math.abs(time - dayTime) >
      48 * 3600000 ||
    day >= (Number(year) + 1) + "-07-01"
  ) return "invalid";

  const start = year === "2025"
    ? "2025-10-21"
    : "2026-10-20";

  if (day < start) return "preseason";

  return "valid";
}

const nbaValidateBtn =
  document.createElement("button");

nbaValidateBtn.type = "button";
nbaValidateBtn.className = "scan-button";

nbaValidateBtn.textContent =
  "✅ VALIDA STORICO NBA";

nbaValidateBtn.style.marginTop = "12px";

nbaImportBtn.after(nbaValidateBtn);

nbaValidateBtn.onclick = async () => {

  const out = byId("multiSeasonReport");

   if (nbaImportBtn.disabled) {
    alert("Attendi il completamento dell'importazione.");
    return;
  }

  nbaValidateBtn.disabled = true;
  nbaImportBtn.disabled = true;
  nbaSeasonSelect.disabled = true;

  nbaValidateBtn.textContent = "⏳ VALIDAZIONE IN CORSO";
  out.textContent = "Controllo archivio NBA...";

  try {
    const mapping = await v148NbaTeamMap(false);

    const lines = [
      "NBA HISTORY VALIDATOR V150"
    ];

    
for (const year of [nbaSeasonSelect.value]) {
  

      const saved = await SMART_CACHE.load(
        "nba_bdl_stage_v148_" + year
      );

      const data = saved?.data;

      if (
        !data?.done ||
        !Array.isArray(data.games)
      ) {
        throw new Error(
          "Archivio incompleto: " + year
        );
      }

      const games = new Map();

      let invalid = 0;
      let preseason = 0;
      let duplicate = 0;

      for (const g of data.games) {

        const check =
          v150ValidateNBA(g, year, mapping);

        if (check === "invalid") {
          invalid++;
          continue;
        }

        if (check === "preseason") {
          preseason++;
          continue;
        }

        const key = [
          g.nbaDate.slice(0, 10),
          g.teams.home.id,
          g.teams.away.id
        ].join("|");

        if (games.has(key)) {
          duplicate++;
          continue;
        }

        games.set(key, g);
      }

      const accepted = [...games.values()];

      await SMART_CACHE.save(
        "nba_bdl_valid_v150_" + year,
        {
          sport: "basketball",
          season: year,
          games: accepted,
          source: "BALLDONTLIE",
          validatedAt: Date.now()
        }
      );

      lines.push(
        "",
        year + "-" + (Number(year) + 1),
        "Controllate: " + data.games.length,
        "Valide: " + accepted.length,
        "Precampionato: " + preseason,
        "Incoerenti: " + invalid,
        "Duplicati: " + duplicate
      );
    }

        out.textContent =
      lines.join("\n") +
      "\n\nVALIDAZIONE COMPLETATA";

    alert(out.textContent);

  } catch (error) {
    out.textContent =
      "NBA VALIDATOR: " + error.message;

    alert(out.textContent);

  } finally {
    nbaValidateBtn.disabled = false;
    nbaImportBtn.disabled = false;
    nbaSeasonSelect.disabled = false;

    nbaValidateBtn.textContent =
      "✅ VALIDA STORICO NBA";
  }
};
// V153 - NBA DAILY HISTORY ENGINE

async function v153UpdateNBA() {

  const year = "2026";

  const key =
    "nba_bdl_daily_v153_" + year;

  const base = (await SMART_CACHE.load(
    "nba_bdl_valid_v150_" + year
  ))?.data;

  if (
    !Array.isArray(base?.games) ||
    !base.games.length
  ) {
    return "NBA AUTO: valida prima lo storico";
  }

  const old =
    (await SMART_CACHE.load(key))?.data || {};

  const DAY = 86400000;

  const iso = time =>
    new Date(time).toISOString().slice(0, 10);

  const parts = new Intl.DateTimeFormat(
    "en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }
  ).formatToParts(new Date());

  const part = name =>
    parts.find(p => p.type === name).value;

  const today =
    part("year") + "-" +
    part("month") + "-" +
    part("day");

  const end =
    Date.parse(today + "T00:00:00Z") - DAY;

  if (
    old.checkedDay === today &&
    old.coveredThrough === iso(end)
  ) {
    return "NBA AUTO: gia aggiornato";
  }

  const dates = base.games.map(g =>
    Date.parse(
      String(g.nbaDate).slice(0, 10) +
      "T00:00:00Z"
    )
  ).filter(Number.isFinite);

  if (!dates.length) {
    throw new Error("Date NBA mancanti");
  }

  const covered = Date.parse(
    (old.coveredThrough ||
      iso(Math.max(...dates))) +
    "T00:00:00Z"
  );

  const start =
    Math.min(end, covered - 2 * DAY);

  const stop =
    Math.min(end, start + 6 * DAY);

  const from = iso(start);
  const to = iso(stop);

  const mapping = await v148NbaTeamMap();

  const games = new Map(
    (old.games || []).map(
      g => [String(g.id), g]
    )
  );

  let cursor = null;
  let pages = 0;
  let checked = 0;

  const seen = new Set();

  do {

    if (pages >= 4) {
      throw new Error(
        "Paginazione NBA incompleta"
      );
    }

    if (pages > 0) {

      await new Promise(resolve =>
        setTimeout(resolve, 16000)
      );
    }

    const page =
      await API_CLIENT.getNBARecent(
        year, from, to, cursor
      );

    if (
      page?.source !== "BALLDONTLIE" ||
      String(page.season) !== year ||
      !Array.isArray(page.games) ||
      page.completed !== page.games.length ||
      page.games.length > 100
    ) {
      throw new Error(
        "Risposta NBA non valida"
      );
    }

    for (const raw of page.games) {

      const day =
        String(raw.date || "").slice(0, 10);

      if (day < from || day > to) {
        throw new Error(
          "Filtro date NBA non rispettato"
        );
      }

      const g = v148ConvertNBA(
        raw, mapping
      );

      if (
        !g ||
        v150ValidateNBA(g, year, mapping)
          !== "valid"
      ) {
        throw new Error(
          "Risultato NBA da verificare"
        );
      }

      games.set(String(g.id), g);

      checked++;
    }

    pages++;

    cursor = page.nextCursor == null
      ? null
      : String(page.nextCursor);

    if (cursor !== null) {

      if (
        !/^\d{1,15}$/.test(cursor) ||
        seen.has(cursor)
      ) {
        throw new Error(
          "Cursor NBA ripetuto o non valido"
        );
      }

      seen.add(cursor);
    }

  } while (cursor !== null);

  await SMART_CACHE.save(key, {

    sport: "basketball",
    season: year,
    source: "BALLDONTLIE",

    games: [...games.values()],

    validatedAt: Date.now(),
    coveredThrough: to,
    checkedDay: today
  });

  return "NBA AUTO: " + checked +
    " risultati verificati | Fino al " +
    to +
    (stop < end
      ? " | Recupero parziale"
      : " | Aggiornato");
}
// V86 - STUDIO EXPORT BUTTON

const studioExportBtn = document.createElement("button");

studioExportBtn.type = "button";
studioExportBtn.className = "scan-button";

studioExportBtn.textContent =
  "📺 ESPORTA SELEZIONI V6 STUDIO";

studioExportBtn.style.marginTop = "12px";

byId("multiCleanSettings").appendChild(studioExportBtn);

studioExportBtn.onclick = () => {

  const stored = readStorage(
    "v6_studio_multisport_feed_v1", []
  );

  const now = Date.now();

  const selections = Array.isArray(stored)
    ? stored.filter(item =>
        
["hockey", "baseball"].includes(item?.sport) &&
item.validated === true &&
      
        Number.isFinite(item.odds) &&
        item.odds >= 1.25 &&
        item.edge >= 5 &&
        Date.parse(item.kickoff) > now &&
        now - Date.parse(item.quoteAt) >= 0 &&
        now - Date.parse(item.quoteAt) <
          30 * 60 * 1000
      )
    : [];

  const payload = {
    version: "V86",
    source: "V6 MULTISPORT EXPERT",
    generatedAt: new Date().toISOString(),
    selections
  };

  const blob = new Blob(
    [JSON.stringify(payload, null, 2)],
    { type: "application/json" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = "V86-STUDIO-MULTISPORT.json";

  link.click();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
};
// V165 - NBA STORAGE PROTECTION

const v165Btn = document.createElement("button");

v165Btn.type = "button";
v165Btn.className = "scan-button";

v165Btn.textContent =
  "🛡️ PROTEGGI E BACKUP NBA";

v165Btn.style.marginTop = "12px";

nbaValidateBtn.after(v165Btn);

v165Btn.onclick = async () => {

  const out = byId("multiSeasonReport");

  v165Btn.disabled = true;

  try {

    let persistent = false;

    try {
      if (navigator.storage?.persisted) {
        persistent =
          await navigator.storage.persisted();
      }

      if (!persistent && navigator.storage?.persist) {
        persistent =
          await navigator.storage.persist();
      }
    } catch (error) {
      console.warn("NBA Storage:", error);
    }

    const keys = [
      "nba_bdl_stage_v148_2025",
      "nba_bdl_stage_v148_2026",
      "nba_bdl_valid_v150_2025",
      "nba_bdl_valid_v150_2026",
      "nba_bdl_daily_v153_2026"
    ];

    const labels = [
      "Originale 2025-2026",
      "Originale 2026-2027",
      "Validato 2025-2026",
      "Validato 2026-2027",
      "Aggiornamenti giornalieri"
    ];

    const records = {};

    const lines = [
      "NBA STORAGE PROTECTION V165",
      "Memoria persistente: " +
        (persistent ? "ATTIVA" : "NON CONCESSA"),
      "Richieste API: 0",
      ""
    ];

    for (let i = 0; i < keys.length; i++) {

      const saved = await SMART_CACHE.load(keys[i]);

      const data = saved?.data;

      if (Array.isArray(data?.games)) {

        records[keys[i]] = data;

        lines.push(
          labels[i] + ": " + data.games.length +
          " partite"
        );

      } else {

        lines.push(labels[i] + ": ASSENTE");
      }
    }

    if (Object.keys(records).length > 0) {

      const payload = {
        version: "V165",
        createdAt: new Date().toISOString(),
        records
      };

      const blob = new Blob(
        [JSON.stringify(payload)],
        { type: "application/json" }
      );

      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");

      link.href = url;

      link.download =
        "V6-NBA-BACKUP-" +
        new Date().toISOString().slice(0, 10) +
        ".json";

      document.body.append(link);

      link.click();

      link.remove();

      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 10000);

      lines.push("", "Download backup avviato");

    } else {

      lines.push("", "Nessun archivio da esportare");
    }

    out.textContent = lines.join("\n");

    } catch (error) {

    out.textContent =
      "NBA V165 ERRORE: " + error.message;

  } finally {

    v165Btn.disabled = false;
  }
};
// V166 - NBA BACKUP & RESTORE

const v166Btn = document.createElement("button");

v166Btn.type = "button";
v166Btn.className = "scan-button";

v166Btn.textContent =
  "📂 RIPRISTINA BACKUP NBA";

v166Btn.style.marginTop = "12px";

v165Btn.after(v166Btn);

const v166File = document.createElement("input");

v166File.type = "file";
v166File.accept = ".json,application/json";
v166File.hidden = true;

v166Btn.after(v166File);

v166Btn.onclick = () => {
  v166File.value = "";
  v166File.click();
};

v166File.onchange = async () => {

  const file = v166File.files[0];

  if (!file) return;

  const out = byId("multiSeasonReport");

  v166Btn.disabled = true;

  try {

    const payload = JSON.parse(await file.text());

    if (
      payload.version !== "V165" ||
      !payload.records ||
      typeof payload.records !== "object"
    ) {
      throw new Error("Backup NBA non valido");
    }

    const keys = [
      "nba_bdl_stage_v148_2025",
      "nba_bdl_stage_v148_2026",
      "nba_bdl_valid_v150_2025",
      "nba_bdl_valid_v150_2026",
      "nba_bdl_daily_v153_2026"
    ];

    const entries = keys
      .filter(k =>
        Object.hasOwn(payload.records, k)
      )
      .map(k => [k, payload.records[k]]);

    if (!entries.length) {
      throw new Error("Nessun archivio NBA");
    }

            const mapping = await v148NbaTeamMap(true, entries);

    if (
      mapping.teams.size !== 30 ||
      mapping.conflicts.length
    ) {
      throw new Error("Registro NBA da verificare");
    }

    for (const [key, data] of entries) {

      const year = key.slice(-4);

      if (
        !Array.isArray(data?.games) ||
        String(data.season) !== year ||
        !data.games.length
      ) {
        throw new Error("Archivio non valido: " + key);
      }

      if (key.includes("_stage_")) {

        if (data.done !== true) {
          throw new Error("Importazione incompleta");
        }

      } else if (
        data.source !== "BALLDONTLIE" ||
        data.sport !== "basketball" ||
        !Number.isFinite(data.validatedAt)
      ) {
        throw new Error("Validazione mancante");
      }

      const seen = new Set();

      for (const g of data.games) {

        if (
          v150ValidateNBA(g, year, mapping)
            !== "valid" ||
          String(g.league?.name)
            .trim().toUpperCase() !== "NBA"
        ) {
          throw new Error("Partita NBA non valida");
        }

        const id = [
          g.nbaDate.slice(0, 10),
          g.teams.home.id,
          g.teams.away.id
        ].join("|");

        if (seen.has(id)) {
          throw new Error("Duplicato nel backup");
        }

        seen.add(id);
      }
    }

    if (!confirm(
      "Ripristinare solo gli archivi mancanti?"
    )) return;

    const db = await SMART_CACHE.open();

    const lines = [];

    let restored = 0;
    let preserved = 0;

    await new Promise((resolve, reject) => {

      const tx = db.transaction(
        "records", "readwrite"
      );

      const store = tx.objectStore("records");

      for (const [key, data] of entries) {

        const request = store.get(key);

        request.onsuccess = () => {

          if (request.result) {

            preserved++;

            lines.push(key + ": CONSERVATO");

          } else {

            store.add({
              key,
              data,
              updatedAt: Date.now()
            });

            restored++;

            lines.push(
              key + ": " +
              data.games.length +
              " partite ripristinate"
            );
          }
        };
      }

      tx.oncomplete = () => resolve();

      tx.onerror = () => reject(tx.error);

      tx.onabort = () => reject(
        tx.error || new Error("Ripristino annullato")
      );
    });

    out.textContent = [
      "NBA BACKUP RESTORE V166",
      "Archivi ripristinati: " + restored,
      "Archivi conservati: " + preserved,
      "Richieste di partite API: 0",
      "",
      ...lines,
      "",
      "RIPRISTINO COMPLETATO"
    ].join("\n");
    out.textContent +=
      "\n\n" + await v183SyncNBACloud();
  } catch (error) {

    out.textContent =
      "NBA V166: " + error.message;

  } finally {

    v166Btn.disabled = false;
  }
};
    
// V169 - MULTISPORT LEAGUE COMPARISON

function v169LeagueComparison(
  match, analysis, games, engine
) {

  const result = {};

  if (
    !analysis?.sufficientData ||
    !engine ||
    !match.season
  ) return result;

  const analysisKey = {
    basketball: "basketAnalysis",
    hockey: "hockeyAnalysis",
    baseball: "baseballAnalysis"
  }[match.sport];

  if (!analysisKey) return result;

  const candidates = ANOMALY_DETECTOR.detect({
    ...match,
    [analysisKey]: analysis
  });

  for (const c of candidates) {
    result[c.key] = {
      hits: 0,
      sample: 0
    };
  }

  if (!candidates.length) return result;

  const cutoff = Math.min(
    Date.now(),
    Date.parse(match.date)
  );

  if (!Number.isFinite(cutoff)) return result;

  const exclude = new Set([
    String(match.homeId),
    String(match.awayId)
  ]);

  const source = engine.prepareHistory(
    games, cutoff
  ).filter(g =>
    String(g.league?.id) ===
      String(match.leagueId) &&

    String(g.league?.season ?? g.season ?? "") ===
      String(match.season) &&

    !exclude.has(String(g.teams?.home?.id)) &&
    !exclude.has(String(g.teams?.away?.id))
  );

  for (const g of source) {

    const homeId = g.teams?.home?.id;
    const awayId = g.teams?.away?.id;

    if (homeId == null || awayId == null) continue;

    const outcome = engine.analyze({
      ...match,
      homeId,
      awayId,
      date: new Date(
        Date.parse(g.date) + 1
      ).toISOString()
    }, [g]);

    if (!outcome) continue;

    for (const c of candidates) {

      const f = ANTI_FALSE.getFrequency(
        outcome, c.key
      );

      if (
        f?.sample !== 1 ||
        ![0, 1].includes(f.hits)
      ) continue;

      result[c.key].sample++;
      result[c.key].hits += f.hits;
    }
  }

  return result;
}
// V183 - NBA CLOUD SYNCHRONIZATION
let v183CloudTask = null;

function v183SyncNBACloud() {
  if (v183CloudTask) return v183CloudTask;

  v183CloudTask = (async () => {
    try {
      setText("cacheStatus",
        "NBA CLOUD: sincronizzazione...");

      const result =
        await SMART_CACHE.syncNBACloud();

      const counts = result.counts || {};

      const report = [
        "NBA CLOUD V183",
        result.errors
          ? "SINCRONIZZAZIONE PARZIALE"
          : "SINCRONIZZAZIONE OK",
        "",
        "NBA 2025-2026: " +
          (counts.nba_bdl_valid_v150_2025 || 0),
        "NBA 2026-2027: " +
          (counts.nba_bdl_valid_v150_2026 || 0),
        "Aggiornamenti giornalieri: " +
          (counts.nba_bdl_daily_v153_2026 || 0),
        "Partite giocatori: " +
          (counts.nba_player_history_v177 || 0),
        "Errori: " + result.errors,
        "Richieste API sportive: 0"
      ].join("\n");

      setText("cacheStatus",
        result.errors
          ? "NBA CLOUD: verifica sincronizzazione"
          : "NBA CLOUD: SINCRONIZZATO");

      return report;

    } catch (error) {
      setText("cacheStatus",
        "NBA CLOUD: memoria locale conservata");

      return "NBA CLOUD: " + error.message;
    }
  })().finally(() => {
    v183CloudTask = null;
  });

  return v183CloudTask;
}

const v183CloudBtn =
  document.createElement("button");

v183CloudBtn.type = "button";
v183CloudBtn.className = "scan-button";

v183CloudBtn.textContent =
  "☁️ SINCRONIZZA NBA CLOUD";

byId("multiSeasonReport").before(v183CloudBtn);

v183CloudBtn.onclick = async () => {
  v183CloudBtn.disabled = true;

  try {
    const report = await v183SyncNBACloud();
    byId("multiSeasonReport").textContent = report;
    renderDashboard();
    alert(report);
  } finally {
    v183CloudBtn.disabled = false;
  }
};
