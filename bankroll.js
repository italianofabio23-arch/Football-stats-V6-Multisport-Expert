
"use strict";

const BANKROLL_KEY = "v6_multi_bankroll_v1";

function loadBankroll() {
  try {
    const saved = localStorage.getItem(
      BANKROLL_KEY
    );

    if (saved) {
      const data = JSON.parse(saved);

      if (
        Number.isFinite(data.initial) &&
        data.initial >= 0 &&
        Number.isFinite(data.stake) &&
        data.stake >= 0 &&
        Array.isArray(data.history)
      ) {
        return data;
      }
    }
  } catch (error) {
    console.error(error);
  }

  return {
    initial: 0,
    stake: 0,
    history: []
  };
}

let bankroll = loadBankroll();

function saveBankroll() {
  try {
    localStorage.setItem(
      BANKROLL_KEY,
      JSON.stringify(bankroll)
    );

    renderBankroll();

    return true;
  } catch (error) {
    alert("Errore nel salvataggio.");
    return false;
  }
}

function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

function money(value) {
  return value.toLocaleString("it-IT", {
    style: "currency",
    currency: "EUR"
  });
}

function getBankrollStats() {

  let profit = 0;
  let totalStaked = 0;
  let wins = 0;
  let losses = 0;

  bankroll.history.forEach(bet => {

    profit += bet.returned - bet.stake;
    totalStaked += bet.stake;

    if (bet.returned > bet.stake) {
      wins++;
    }

    if (bet.returned < bet.stake) {
      losses++;
    }
  });

  profit = roundMoney(profit);

  const balance = roundMoney(
    bankroll.initial + profit
  );

  const roi = totalStaked > 0
    ? profit / totalStaked * 100
    : 0;

  return {
    profit,
    balance,
    totalStaked,
    wins,
    losses,
    roi
  };
}

function renderBankroll() {

  const stats = getBankrollStats();

  const values = {
    initialBudget: money(bankroll.initial),
    currentBalance: money(stats.balance),
    netProfit: money(stats.profit),
    currentStake: money(bankroll.stake),
    bankrollROI: stats.roi.toFixed(2) + "%"
  };

  Object.entries(values).forEach(
    ([id, value]) => {
      const element =
        document.getElementById(id);

      if (element) {
        element.textContent = value;
      }
    }
  );

  const profitElement =
    document.getElementById("netProfit");

  if (profitElement) {
    profitElement.classList.toggle(
      "positive",
      stats.profit > 0
    );

    profitElement.classList.toggle(
      "negative",
      stats.profit < 0
    );
  }

  drawBankrollChart();
}

function configureBankroll() {

  if (bankroll.history.length > 0) {

    alert(
      "Il budget iniziale non può essere " +
      "modificato dopo la registrazione " +
      "dei risultati."
    );

    configureStake();
    return;
  }

  const input = prompt(
    "Inserisci il budget iniziale in euro:",
    bankroll.initial
  );

  if (input === null) return;

  const amount = Number(
    input.replace(",", ".")
  );

  if (
    !input.trim() ||
    !Number.isFinite(amount) ||
    amount < 0
  ) {
    alert("Importo non valido.");
    return;
  }

  bankroll.initial = roundMoney(amount);

  saveBankroll();
  configureStake();
}

function configureStake() {

  const input = prompt(
    "Inserisci lo stake fisso in euro:",
    bankroll.stake
  );

  if (input === null) return;

  const stake = Number(
    input.replace(",", ".")
  );

  const stats = getBankrollStats();

  if (
    !input.trim() ||
    !Number.isFinite(stake) ||
    stake < 0 ||
    stake > stats.balance
  ) {
    alert("Stake non valido.");
    return;
  }

  bankroll.stake = roundMoney(stake);

  saveBankroll();
}

function recordBankrollResult() {

  const stats = getBankrollStats();

  const stakeInput = prompt(
    "Importo della giocata conclusa:",
    bankroll.stake
  );

  if (stakeInput === null) return;

  const stake = roundMoney(
    Number(stakeInput.replace(",", "."))
  );

  if (
    !Number.isFinite(stake) ||
    stake <= 0 ||
    stake > stats.balance
  ) {
    alert("Importo non valido.");
    return;
  }

  const returnInput = prompt(
    "Importo incassato, stake incluso." +
    "\nInserisci 0 in caso di perdita."
  );

  if (returnInput === null) return;

  const returned = roundMoney(
    Number(returnInput.replace(",", "."))
  );

  if (
    !returnInput.trim() ||
    !Number.isFinite(returned) ||
    returned < 0
  ) {
    alert("Importo non valido.");
    return;
  }

  bankroll.history.push({
    date: new Date().toISOString(),
    stake,
    returned
  });

  if (saveBankroll()) {
    alert("Risultato registrato.");
  }
}

function openBankrollManager() {

  const stats = getBankrollStats();

  const option = prompt(
    "V6 BANKROLL MANAGER\n\n" +
    "Capitale: " + money(stats.balance) +
    "\nProfitto: " + money(stats.profit) +
    "\nVinte: " + stats.wins +
    "\nPerse: " + stats.losses +
    "\nROI: " + stats.roi.toFixed(2) + "%" +
    "\n\n1 - Imposta budget" +
    "\n2 - Modifica stake" +
    "\n3 - Registra risultato"
  );

  if (option === "1") {
    configureBankroll();
  }

  if (option === "2") {
    configureStake();
  }

  if (option === "3") {
    recordBankrollResult();
  }
}

function drawBankrollChart() {

  const canvas =
    document.getElementById("bankrollChart");

  if (!canvas) return;

  const ctx = canvas.getContext("2d");

  if (!ctx) return;

  canvas.width = canvas.clientWidth || 300;
  canvas.height = 120;

  const w = canvas.width;
  const h = canvas.height;

  ctx.clearRect(0, 0, w, h);

  const points = [bankroll.initial];

  let balance = bankroll.initial;

  bankroll.history.forEach(bet => {
    balance += bet.returned - bet.stake;
    points.push(balance);
  });

  if (points.length === 1) {
    points.push(points[0]);
  }

  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = Math.max(max - min, 1);

  ctx.strokeStyle = "#283142";
  ctx.lineWidth = 1;

  for (let i = 1; i <= 4; i++) {

    const y = i * h / 5;

    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  ctx.strokeStyle =
    balance >= bankroll.initial
      ? "#29df94"
      : "#ff3d35";

  ctx.lineWidth = 3;
  ctx.beginPath();

  points.forEach((value, index) => {

    const x = 8 +
      index / (points.length - 1) *
      (w - 16);

    const y = max === min
      ? h / 2
      : h - 12 -
        ((value - min) / range) * (h - 24);

    if (index === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  });

  ctx.stroke();
}
