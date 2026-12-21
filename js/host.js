import { ensureUser } from "./firebase-init.js";
import { loadFiles, validate, shuffle } from "./photos.js";
import { points } from "./scoring.js";
import { saveHost, loadHost, clearHost } from "./session.js";
import {
  createGame, getGameMeta, getState, watchPlayers, startRound, watchProgress,
  serverNow, getPlayers, showReveal, startPodium, finishPodium,
} from "./game-api.js";
import { startSnow, confetti } from "./fx.js";
startSnow();

const $ = (id) => document.getElementById(id);
const SECTIONS = ["prep", "lobby", "game", "reveal", "podium"];
const showOnly = (id) => SECTIONS.forEach((s) => $(s).classList.toggle("hidden", s !== id));

let photos = [];
let user = null;
let game = null;          // { code, order, secret, timerSec } : reste en mémoire de l'hôte
let players = {};
let voted = {};
let round = -1, deadline = null, advancing = false, unsubProgress = null;
let results = [], totals = {}, names = {}, revealI = 0;
let saved = null, resumePhotos = [];

ensureUser()
  .then(async (u) => { user = u; refreshStatus(); await checkSaved(); })
  .catch((e) => { $("status").textContent = "Erreur Firebase : " + e.message; });

/* ---------- Reprise ---------- */
async function checkSaved() {
  saved = loadHost();
  if (!saved) return;
  const meta = await getGameMeta(saved.code);
  if (!meta || meta.hostUid !== user.uid) { clearHost(); saved = null; return; }
  $("resumeCode").textContent = saved.code;
  $("resumeBox").classList.remove("hidden");
}

$("resumeFiles").addEventListener("change", (e) => {
  resumePhotos = loadFiles(e.target.files);
  const byName = new Map(resumePhotos.map((p) => [p.name, p]));
  const missing = saved.order.filter((o) => !byName.has(o.name)).map((o) => o.name);
  $("resumeStatus").innerHTML = missing.length
    ? `<ul class="errors"><li>Photos introuvables : ${missing.map(escapeHtml).join(", ")}</li></ul>`
    : `<p class="okmsg">✅ Les ${saved.order.length} photos sont là.</p>`;
  $("resumeBtn").disabled = missing.length > 0;
});

$("resumeDrop").addEventListener("click", () => {
  if (!confirm("Abandonner cette partie ? Les joueurs ne pourront plus la continuer.")) return;
  clearHost();
  saved = null;
  $("resumeBox").classList.add("hidden");
});

$("resumeBtn").addEventListener("click", async () => {
  $("resumeBtn").disabled = true;
  try {
    const byName = new Map(resumePhotos.map((p) => [p.name, p]));
    game = {
      code: saved.code,
      timerSec: saved.timerSec,
      order: saved.order.map((o) => o.id),
      secret: Object.fromEntries(saved.order.map((o) => [o.id, { url: byName.get(o.name).url, year: o.year }])),
    };
    const state = (await getState(game.code)) || { phase: "lobby" };
    showLobby(game.code);

    if (state.phase === "playing") {
      showOnly("game");
      await goRound(state.roundIndex, state.roundDeadline ?? null);
    } else if (state.phase === "reveal" || state.phase === "podium") {
      round = -2;
      await loadResults();
      if (state.phase === "reveal") { showOnly("reveal"); await showStep(state.revealIndex ?? 0); }
      else await showPodium(state.podiumDone === true);
    }
  } catch (e) {
    $("resumeStatus").innerHTML = `<ul class="errors"><li>Erreur : ${escapeHtml(e.message)}</li></ul>`;
    $("resumeBtn").disabled = false;
  }
});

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
  const { errors, warnings } = validate(photos);
  const box = $("status");
  if (!photos.length) { box.innerHTML = ""; $("create").disabled = true; return; }
  const info = warnings.map((w) => `<p class="okmsg">ℹ️ ${escapeHtml(w)}</p>`).join("");
  box.innerHTML = errors.length
    ? `<ul class="errors">${errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul>${info}`
    : `<p class="okmsg">✅ ${photos.length} photos, prêt !</p>${info}`;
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
    // Table de reprise : uniquement dans le navigateur de l'hôte
    saveHost({ code, timerSec, order: shuffled.map((p) => ({ id: p.id, name: p.name, year: p.year })) });
    showLobby(code);
  } catch (e) {
    $("status").textContent = "Erreur : " + e.message;
    $("create").disabled = false;
  }
});

/* ---------- Lobby ---------- */
function showLobby(code) {
  showOnly("lobby");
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
    $("start").disabled = list.length < 1 || round !== -1;
    check();
  });
}

/* ---------- Déroulement des manches ---------- */
$("start").addEventListener("click", async () => {
  showOnly("game");
  await goRound(0);
});

$("skip").addEventListener("click", () => {
  if (!advancing && round >= 0) { advancing = true; goRound(round + 1); }
});

// resumeDeadline : undefined = nouvelle manche ; null ou nombre = reprise d'une manche en cours
async function goRound(i, resumeDeadline) {
  unsubProgress?.();
  if (i >= game.order.length) {
    round = -2;
    showOnly("reveal");
    await beginReveal();
    return;
  }
  const resuming = resumeDeadline !== undefined;
  round = i;
  voted = {};
  deadline = resuming ? resumeDeadline : game.timerSec > 0 ? serverNow() + game.timerSec * 1000 : null;
  setPhoto($("photo"), game.secret[game.order[i]].url);
  $("roundInfo").textContent = `Manche ${i + 1} / ${game.order.length}`;
  unsubProgress = watchProgress(game.code, i, (v) => { voted = v; check(); });
  if (!resuming) await startRound(game.code, i, deadline);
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
  const left = deadline ? Math.max(0, Math.ceil((deadline - serverNow()) / 1000)) : null;
  $("countdown").textContent = left === null ? "" : "⏱ " + left;
  $("countdown").classList.toggle("urgent", left !== null && left <= 5);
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

async function loadResults() {
  const out = computeResults(await getPlayers(game.code));
  results = out.res;
  names = out.names;
}

async function beginReveal() {
  await new Promise((r) => setTimeout(r, 1500)); // laisse arriver un éventuel dernier vote
  await loadResults();
  await showStep(0);
}

async function showStep(i) {
  revealI = i;
  const r = results[i];
  const scores = Object.fromEntries(r.rows.map((x) => [x.uid, x.pts]));
  await showReveal(game.code, i, { year: r.year, scores });

  $("rvInfo").textContent = `Photo ${i + 1} / ${results.length}`;
  const y = $("rvYear");
  y.textContent = r.year;
  y.classList.remove("pop"); void y.offsetWidth; y.classList.add("pop");
  setPhoto($("rvPhoto"), r.url);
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
    else await showPodium(state.podiumDone === true);
  } finally {
    $("rvNext").disabled = false;
  }
});

let podiumRows = [], podiumShown = 0;

function podiumLi(r, fresh) {
  const medal = r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : r.rank + ".";
  const li = document.createElement("li");
  li.className = (r.rank === 1 ? "first " : "") + (fresh ? "fresh" : "");
  li.innerHTML = `<span>${medal} ${escapeHtml(names[r.uid] || "?")}</span><span>${r.total} pts</span>`;
  return li;
}

function updatePodiumButton() {
  const left = podiumRows.length - podiumShown;
  $("podiumNext").textContent = left === 1 ? "Révéler le vainqueur 🏆" : "Joueur suivant";
  $("podiumHint").textContent = left === 1
    ? "Plus qu'un joueur…"
    : `Encore ${left} joueurs à dévoiler, du dernier au premier.`;
}

function endPodiumUI() {
  $("podiumNext").classList.add("hidden");
  $("newGame").classList.remove("hidden");
  $("podiumHint").textContent = "";
}

async function showPodium(alreadyDone = false) {
  showOnly("podium");

  const sorted = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  let rank = 0, prev = null;
  podiumRows = sorted.map(([uid, total], idx) => {
    if (total !== prev) { rank = idx + 1; prev = total; }
    return { uid, total, rank };
  });

  const list = $("podiumList");
  list.innerHTML = "";
  $("podiumNext").classList.remove("hidden");
  $("newGame").classList.add("hidden");

  if (alreadyDone) {
    // Reprise après la fin : tout est déjà révélé, on affiche le classement complet
    podiumShown = podiumRows.length;
    podiumRows.forEach((r) => list.append(podiumLi(r, false)));
    endPodiumUI();
    return;
  }

  podiumShown = 0;
  updatePodiumButton();
  await startPodium(game.code);
}

$("podiumNext").addEventListener("click", async () => {
  if (podiumShown >= podiumRows.length) return;
  $("podiumNext").disabled = true;
  try {
    // On part de la fin du classement : dernier d'abord, vainqueur en dernier
    const row = podiumRows[podiumRows.length - 1 - podiumShown];
    podiumShown++;
    $("podiumList").prepend(podiumLi(row, true));
    if (row.rank === 1) confetti();

    if (podiumShown >= podiumRows.length) {
      endPodiumUI();
      await finishPodium(game.code, totals);
    } else {
      updatePodiumButton();
    }
  } catch (e) {
    $("podiumHint").textContent = "Erreur : " + e.message;
  } finally {
    $("podiumNext").disabled = false;
  }
});

$("newGame").addEventListener("click", () => {
  clearHost();
  location.reload();
});
function setPhoto(img, url) {
  img.classList.remove("enter");
  img.src = url;
  void img.offsetWidth; // force le navigateur à rejouer l'animation
  img.classList.add("enter");
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}