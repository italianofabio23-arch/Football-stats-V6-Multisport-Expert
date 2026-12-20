
"use strict";

const SMART_CACHE = (() => {

  const DB_NAME = "V6_Multisport_Expert";
  const DB_VERSION = 1;
  const STORE = "records";

  let dbPromise = null;

  function openDatabase() {

    if (dbPromise) return dbPromise;

    dbPromise = new Promise(
      (resolve, reject) => {

        const request = indexedDB.open(
          DB_NAME,
          DB_VERSION
        );

        request.onupgradeneeded = () => {

          const db = request.result;

          if (
            !db.objectStoreNames.contains(STORE)
          ) {
            db.createObjectStore(STORE, {
              keyPath: "key"
            });
          }
        };

        request.onsuccess = () => {

          const db = request.result;

          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };

          resolve(db);
        };

        request.onerror = () => {
          reject(request.error);
        };
      }
    ).catch(error => {
      dbPromise = null;
      throw error;
    });

    return dbPromise;
  }

    // V183 - NBA CLOUD STORAGE
  const NBA_KEYS = new Set([
    "nba_bdl_valid_v150_2025",
    "nba_bdl_valid_v150_2026",
    "nba_bdl_daily_v153_2026",
    "nba_player_history_v177"
  ]);

  function mergeNBA(old, next) {
    if (!Array.isArray(old?.games)) return next;
    if (!Array.isArray(next?.games)) return old;

    const games = new Map(
      next.games.map(g => [String(g.id), g])
    );

    for (const g of old.games) {
      games.set(String(g.id), g);
    }

    const newer =
      (next.coveredThrough || "") >
      (old.coveredThrough || "");

    return {
      ...(newer
        ? { ...old, ...next }
        : { ...next, ...old }),
      games: [...games.values()]
    };
  }

  async function saveLocal(key, data, remote = false) {
    const db = await openDatabase();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      let saved = data;

      const put = value => {
        saved = value;
        store.put({
          key,
          data: value,
          updatedAt: Date.now()
        });
      };

      if (NBA_KEYS.has(key)) {
        const request = store.get(key);

        request.onsuccess = () => {
          const old = request.result?.data;
          put(remote
            ? mergeNBA(data, old)
            : mergeNBA(old, data));
        };
      } else {
        put(data);
      }

      tx.oncomplete = () => resolve(saved);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async function save(key, data) {
    const saved = await saveLocal(key, data);

    if (NBA_KEYS.has(key) && saved?.games?.length) {
      try {
        if (await API_CLIENT.restoreToken()) {
          const merged = await API_CLIENT.saveNBACloud(
            key, saved
          );

          if (Array.isArray(merged?.games)) {
            await saveLocal(key, merged, true);
          }
        }
      } catch (error) {
        console.warn("NBA CLOUD BACKUP:", error.message);
      }
    }

    return true;
  }

  async function syncNBACloud() {
    if (!await API_CLIENT.restoreToken()) {
      return { counts: {}, errors: 1 };
    }

    const rows = await API_CLIENT.getNBACloud();

    if (!Array.isArray(rows)) {
      throw new Error("Archivio cloud non valido");
    }

    const counts = {};
    let errors = 0;

    for (const key of NBA_KEYS) {
      try {
        const local = (await load(key))?.data;

        let remote = rows.find(
          row => row.archive_key === key
        )?.payload;

        const ids = new Set(
          (remote?.games || [])
            .map(g => String(g.id))
        );

        if (local?.games?.length && (
          local.games.some(g =>
            !ids.has(String(g.id))
          ) ||
          (local.coveredThrough || "") >
          (remote?.coveredThrough || "")
        )) {
          remote = await API_CLIENT.saveNBACloud(
            key, local
          );
        }

        if (remote?.games?.length) {
          const merged = await saveLocal(
            key, remote, true
          );

          counts[key] = merged.games.length;
        } else {
          counts[key] = 0;
        }

      } catch (error) {
        errors++;
        console.warn(
          "NBA CLOUD SYNC:", key, error.message
        );
      }
    }

    return { counts, errors };
  }

  async function load(key) {

    const db = await openDatabase();

    return new Promise(
      (resolve, reject) => {

        const transaction = db.transaction(
          STORE,
          "readonly"
        );

        const store =
          transaction.objectStore(STORE);

        const request = store.get(key);

        request.onsuccess = () => {
          resolve(request.result || null);
        };

        request.onerror = () => {
          reject(request.error);
        };

        transaction.onabort = () => {
          reject(transaction.error);
        };
      }
    );
  }

  async function saveMatches(
    matches,
    lastUpdate
  ) {

    if (!Array.isArray(matches)) {
      return false;
    }

    return save("matches", {
      matches,
      lastUpdate:
        lastUpdate ||
        new Date().toISOString()
    });
  }

  async function loadMatches() {

    const record = await load("matches");

    if (
      !record ||
      !record.data ||
      !Array.isArray(record.data.matches)
    ) {
      return null;
    }

    return record.data;
  }

  async function saveStatistics(
    sport,
    teamId,
    data
  ) {

    return save(
      "stats_" + sport + "_" + teamId,
      data
    );
  }

  async function loadStatistics(
    sport,
    teamId,
    maxAgeHours = 24
  ) {

    const record = await load(
      "stats_" + sport + "_" + teamId
    );

    if (!record) return null;

    const ageHours =
      (Date.now() - record.updatedAt) /
      3600000;

    return {
      data: record.data,
      ageHours,
      expired: ageHours >= maxAgeHours
    };
  }

  async function saveAnalysis(
    sport,
    matchId,
    analysis
  ) {

    return save(
      "analysis_" + sport + "_" + matchId,
      analysis
    );
  }

  async function loadAnalysis(
    sport,
    matchId
  ) {

    return load(
      "analysis_" + sport + "_" + matchId
    );
  }

  
  // SMART LEARNING 4.0
  // Lettura archivio stagioni storiche

  async function loadSeasonArchives() {

    const db = await openDatabase();

    return new Promise((resolve, reject) => {

      const transaction = db.transaction(
        STORE,
        "readonly"
      );

      const store =
        transaction.objectStore(STORE);

      const records = [];

      const range = IDBKeyRange.bound(
        "season_history_v1_",
        "season_history_v1_\uffff"
      );

      const request = store.openCursor(range);

      request.onsuccess = () => {

        const cursor = request.result;

        if (!cursor) return;

        const record = cursor.value;

        if (
          Array.isArray(record.data?.games)
        ) {
          records.push(record.data);
        }

        cursor.continue();
      };

      transaction.oncomplete = () => {
        resolve(records);
      };

      transaction.onerror = () => {
        reject(transaction.error);
      };

      transaction.onabort = () => {
        reject(transaction.error);
      };
    });
  }

  return Object.freeze({
    open: openDatabase,
        save,
    syncNBACloud,
    load,
    saveMatches,
    loadMatches,
    saveStatistics,
    loadStatistics,
    saveAnalysis,
    loadAnalysis,
    loadSeasonArchives
  });

})();

