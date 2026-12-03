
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

  async function save(key, data) {

    const db = await openDatabase();

    return new Promise(
      (resolve, reject) => {

        const transaction = db.transaction(
          STORE,
          "readwrite"
        );

        const store =
          transaction.objectStore(STORE);

        store.put({
          key,
          data,
          updatedAt: Date.now()
        });

        transaction.oncomplete = () => {
          resolve(true);
        };

        transaction.onerror = () => {
          reject(transaction.error);
        };

        transaction.onabort = () => {
          reject(transaction.error);
        };
      }
    );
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

