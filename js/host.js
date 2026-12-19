import { ensureUser } from "./firebase-init.js";
import { loadFiles, validate, shuffle } from "./photos.js";
import { points } from "./scoring.js";
import {
  createGame, watchPlayers, startRound, watchProgress, serverNow,
  getPlayers, showReveal, endGame,
} from "./game-api.js";

const $ = (id) => document.getElementById(id);
let photos = [];
let user = null;
let game = null;          // { code, order, secret, timerSec } : reste en mémoire de l'hôte
let players = {};
let voted = {};
let round = -1, deadline = null, advancing = false, unsubProgress = null;
let results = [], totals = {}, revealI = 0;

ensureUser()
  .then((u) => { user = u; refreshStatus(); })
  .catch((e) => { $("status").textContent = "Erreur Firebase : " + e.message; });

/* ---------- Préparation ---------- */
$("files").addEventListener("change", (e) => {
  photos = loadFiles(e.target.files);
  renderGrid();
  refreshStatus();
});

function renderGrid() {
  const grid = $("grid");
  grid.innerHTML = "";
  for (const p of photos) {
    const card = document.createElement("div");
    card.className = "card";
    const img = document.createElement("img");
    img.src = p.url;
    const input = document.createElement("input");
    input.type = "number";
    input.placeholder = "Année";
    input.value = p.year ?? "";
    input.addEventListener("input", () => {
      p.year = input.value ? Number(input.value) : null;
      refreshStatus();
    });
    card.append(img, input);
    grid.append(card);
  }
}

function refreshStatus() {
  const { errors } = validate(photos);
  const box = $("status");
  if (!photos.length) { box.innerHTML = ""; $("create").disabled = true; return; }
  box.innerHTML = errors.length
    ? `<ul class="errors">${errors.map((e) => `<li>${e}</li>`).join("")}</ul>`
    : `<p class="okmsg">✅ ${photos.length} photos, ${photos.length} années uniques. Prêt !</p>`;
  $("create").disabled = errors.length > 0 || !user;
}

$("create").addEventListener("click", async () => {
  $("create").disabled = true;
  try {
    const shuffled = shuffle(photos).map((p, i) => ({ ...p, id: "p" + String(i + 1).padStart(2, "0") }));
    const years = photos.map((p) => p.year).sort((a, b) => a - b);
    const timerSec = Number($("timer").value) || 0;
    const config = { years, rounds: years.length, timerSec };

    const code = await createGame(user.uid, config, shuffled.map((p) => p.id));
    game = {
      code,
      timerSec,
      order: shuffled.map((p) => p.id),
      secret: Object.fromEntries(shuffled.map((p) => [p.id, { url: p.url, year: p.year }])),
    };
    showLobby(code);
  } catch (e) {
    $("status").textContent = "Erreur : " + e.message;
    $("create").disabled = false;
  }
});

/* ---------- Lobby ---------- */
function showLobby(code) {
  $("prep").classList.add("hidden");
  $("lobby").classList.remove("hidden");
  $("code").textContent = code;

  const url = new URL("play.html?code=" + code, location.href).href;
  $("joinUrl").textContent = url;
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  $("qr").innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2 });

  watchPlayers(code, (p) => {
    players = p;
    const list = Object.values(p);
    $("count").textContent = list.length;
    $("players").innerHTML = list
      .map((x) => `<span class="chip ${x.connected ? "" : "off"}">${escapeHtml(x.name)}</span>`)
      .join("");
    $("start").disabled = list.length < 1 || round >= 0;
    check();
  });
}

/* ---------- Déroulement des manches ---------- */
$("start").addEventListener("click", async () => {
  $("lobby").classList.add("hidden");
  $("game").classList.remove("hidden");
  await goRound(0);
});

$("skip").addEventListener("click", () => {
  if (!advancing && round >= 0) { advancing = true; goRound(round + 1); }
});

async function goRound(i) {
  unsubProgress?.();
  if (i >= game.order.length) {
    round = -2;
    $("game").classList.add("hidden");
    $("reveal").classList.remove("hidden");
    await beginReveal();
    return;
  }
  round = i;
  voted = {};
  deadline = game.timerSec > 0 ? serverNow() + game.timerSec * 1000 : null;
  $("photo").src = game.secret[game.order[i]].url;
  $("roundInfo").textContent = `Manche ${i + 1} / ${game.order.length}`;
  unsubProgress = watchProgress(game.code, i, (v) => { voted = v; check(); });
  await startRound(game.code, i, deadline);
  advancing = false;
}

function check() {
  if (round < 0 || advancing) return;
  const connected = Object.entries(players).filter(([, p]) => p.connected).map(([uid]) => uid);
  const nbVoted = connected.filter((uid) => voted[uid]).length;
  $("votes").textContent = `${nbVoted} / ${connected.length} ont voté`;

  const allDone = connected.length > 0 && nbVoted === connected.length;
  const timeUp = deadline !== null && serverNow() >= deadline;
  if (allDone || timeUp) { advancing = true; goRound(round + 1); }
}

setInterval(() => {
  if (round < 0) return;
  $("countdown").textContent = deadline
    ? "⏱ " + Math.max(0, Math.ceil((deadline - serverNow()) / 1000))
    : "";
  check();
}, 250);

/* ---------- Révélation ---------- */
function computeResults(all) {
  const N = game.order.length;
  const res = game.order.map((id, i) => {
    const { url, year } = game.secret[id];
    const rows = Object.entries(all)
      .map(([uid, p]) => {
        const v = p.votes?.[i];
        return { uid, name: p.name, vote: v ? v.year : null, pts: v ? points(v.year, year, v.r, N) : 0 };
      })
      .sort((a, b) => b.pts - a.pts);
    return { url, year, rows };
  });
  totals = {};
  for (const uid of Object.keys(all)) totals[uid] = 0;
  for (const r of res) for (const x of r.rows) totals[x.uid] += x.pts;
  return { res, names: Object.fromEntries(Object.entries(all).map(([u, p]) => [u, p.name])) };
}

let names = {};

async function beginReveal() {
  await new Promise((r) => setTimeout(r, 1500)); // laisse arriver un éventuel dernier vote
  const all = await getPlayers(game.code);
  const out = computeResults(all);
  results = out.res;
  names = out.names;
  await showStep(0);
}

async function showStep(i) {
  revealI = i;
  const r = results[i];
  const scores = Object.fromEntries(r.rows.map((x) => [x.uid, x.pts]));
  await showReveal(game.code, i, { year: r.year, scores });

  $("rvInfo").textContent = `Photo ${i + 1} / ${results.length}`;
  $("rvYear").textContent = r.year;
  $("rvPhoto").src = r.url;
  $("rvRows").innerHTML = r.rows
    .map((x) => {
      const d = x.vote === null ? null : Math.abs(x.vote - r.year);
      const emoji = d === 0 ? " 🎯" : d >= 5 ? " 😬" : "";
      const answer = x.vote === null ? "—" : x.vote;
      return `<div class="row ${d === 0 ? "exact" : ""}">
        <span>${escapeHtml(x.name)} : ${answer}${emoji}</span>
        <span class="pts">+${x.pts}</span></div>`;
    })
    .join("");
  $("rvNext").textContent = i < results.length - 1 ? "Photo suivante" : "Voir le podium 🏆";
}

$("rvNext").addEventListener("click", async () => {
  $("rvNext").disabled = true;
  try {
    if (revealI < results.length - 1) await showStep(revealI + 1);
    else await showPodium();
  } finally {
    $("rvNext").disabled = false;
  }
});

async function showPodium() {
  await endGame(game.code, totals);
  $("reveal").classList.add("hidden");
  $("podium").classList.remove("hidden");

  const sorted = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  let rank = 0, prev = null;
  $("podiumList").innerHTML = sorted
    .map(([uid, total], idx) => {
      if (total !== prev) { rank = idx + 1; prev = total; }
      const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : rank + ".";
      return `<li class="${rank === 1 ? "first" : ""}"><span>${medal} ${escapeHtml(names[uid] || "?")}</span><span>${total} pts</span></li>`;
    })
    .join("");
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}