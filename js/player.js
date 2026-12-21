import { ensureUser } from "./firebase-init.js";
import {
  getGameMeta, getPhase, getPlayer, joinGame,
  watchPresence, watchState, watchPlayer, submitVote, serverNow,
  watchReveal, watchTotals,
} from "./game-api.js";
import { saveSession, loadSession, clearSession } from "./session.js";

const $ = (id) => document.getElementById(id);
const screens = ["s-code", "s-name", "s-game"];
const show = (id) => screens.forEach((s) => $(s).classList.toggle("hidden", s !== id));
const fail = (msg) => { $("err").textContent = msg; };

let user = null;
let pending = null;
let code = null;
let total = 0;
let player = null;
let state = {};
let selected = null;
navigator.vibrate?.(60);  
let selectedRound = null;
let submitting = false;
let reveal = null, revealIdx = null, unsubReveal = null;
let totals = null, unsubTotals = null;

boot().catch((e) => { fail("Erreur : " + e.message); show("s-code"); });

async function boot() {
  user = await ensureUser();
  const saved = loadSession();
  const fromUrl = (new URLSearchParams(location.search).get("code") || "").toUpperCase();
  const c = fromUrl || saved?.code;
  if (!c) return show("s-code");
  await enter(c);
}

$("codeBtn").addEventListener("click", () => {
  const c = $("codeIn").value.trim().toUpperCase();
  if (c) enter(c).catch((e) => fail("Erreur : " + e.message));
});

async function enter(c) {
  fail("");
  const meta = await getGameMeta(c);
  if (!meta) {
    clearSession();
    fail(`Aucune partie avec le code ${c}.`);
    return show("s-code");
  }
  total = meta.config.rounds;
  const years = meta.config.years;

  const existing = await getPlayer(c, user.uid);
  if (existing) return play(c);

  if ((await getPhase(c)) !== "lobby") {
    fail("Cette partie a déjà commencé.");
    return show("s-code");
  }
  pending = { code: c, years };
  $("nameIn").value = loadSession()?.name || "";
  show("s-name");
}

$("nameBtn").addEventListener("click", async () => {
  const name = $("nameIn").value.trim();
  if (!name) return fail("Choisis un pseudo.");
  $("nameBtn").disabled = true;
  try {
    await joinGame(pending.code, user.uid, name, pending.years);
    saveSession({ code: pending.code, name });
    await play(pending.code);
  } catch (e) {
    fail("Erreur : " + e.message);
  } finally {
    $("nameBtn").disabled = false;
  }
});

async function play(c) {
  code = c;
  const me = await getPlayer(c, user.uid);
  saveSession({ code: c, name: me.name });
  watchPresence(c, user.uid);
  watchState(c, (s) => { state = s; syncExtras(); render(); });
  watchPlayer(c, user.uid, (p) => { player = p; render(); });
  show("s-game");
}

// Abonnements dépendant de la phase : résultat de la photo en cours, puis totaux
function syncExtras() {
  if (state.phase === "reveal" && state.revealIndex !== revealIdx) {
    unsubReveal?.();
    revealIdx = state.revealIndex;
    reveal = null;
    unsubReveal = watchReveal(code, revealIdx, (r) => { reveal = r; render(); });
  }
  if (state.phase === "podium" && !unsubTotals) {
    unsubTotals = watchTotals(code, (t) => { totals = t; render(); });
  }
}

/* ---------- Logique de vote ---------- */
const remaining = () => [...(player?.remaining || [])].sort((a, b) => a - b);
const myVote = () => player?.votes?.[state.roundIndex];
const expired = () => state.roundDeadline && serverNow() >= state.roundDeadline;
const canVote = () =>
  state.phase === "playing" && player && !myVote() && !expired() && !submitting;

$("years").addEventListener("click", (e) => {
  const el = e.target.closest("[data-y]");
  if (!el || !canVote()) return;
  selected = Number(el.dataset.y);
  selectedRound = state.roundIndex;
  render();
});

$("voteBtn").addEventListener("click", async () => {
  if (!canVote() || selected === null || selectedRound !== state.roundIndex) return;
  submitting = true;
  render();
  try {
    await submitVote(code, user.uid, state.roundIndex, selected, remaining());
    selected = null;
  } catch (e) {
    fail("Vote non enregistré : " + e.message);
  } finally {
    submitting = false;
    render();
  }
});

/* ---------- Affichage ---------- */
const LABELS = {
  lobby: "En attente",
  playing: "En cours",
  reveal: "Révélation",
  podium: "Terminé",
};

function revealMessage() {
  const i = state.revealIndex;
  if (!reveal) return "Regarde la télé !";
  const v = player.votes?.[i];
  const pts = reveal.scores?.[user.uid] ?? 0;
  const head = `Photo ${i + 1} / ${total} : c'était ${reveal.year}. `;
  return head + (v ? `Tu as répondu ${v.year} → +${pts} pts` : "Pas de vote → 0 pt");
}

function podiumMessage() {
  if (!totals) return "Merci d'avoir joué !";
  const mine = totals[user.uid] ?? 0;
  const rank = 1 + Object.values(totals).filter((t) => t > mine).length;
  const n = Object.keys(totals).length;
  return `${rank === 1 ? "🏆 " : ""}Tu termines ${rank}${rank === 1 ? "er" : "e"} sur ${n} avec ${mine} points !`;
}

function render() {
  if (!player) return;
  const rem = remaining();
  $("hello").textContent = "Salut " + player.name + " 👋";
  $("phase").textContent = LABELS[state.phase] || "…";
  $("left").textContent = rem.length;

  const playing = state.phase === "playing";
  const voted = playing && myVote();
  const sel = selectedRound === state.roundIndex ? selected : null;
  const open = canVote();

  let msg = "";
  if (state.phase === "lobby") msg = "L'hôte va bientôt lancer la partie…";
  else if (playing && voted) msg = `Vote enregistré ✅ (${myVote().year}). Regarde la télé !`;
  else if (playing && expired()) msg = "Temps écoulé, tu as laissé passer cette manche.";
  else if (playing) msg = `Manche ${state.roundIndex + 1} / ${total} : quelle année ?`;
  else if (state.phase === "reveal") msg = revealMessage();
  else if (state.phase === "podium") msg = podiumMessage();
  $("msg").textContent = msg;

  const showGrid = state.phase === "lobby" || playing;
  $("yearsTitle").classList.toggle("hidden", !showGrid);
  $("years").classList.toggle("hidden", !showGrid);
    const counts = new Map();
  for (const y of rem) counts.set(y, (counts.get(y) || 0) + 1); // rem est trié
  $("years").innerHTML = [...counts]
    .map(([y, n]) => `<div class="year ${open ? "" : "locked"} ${sel === y ? "sel" : ""}" data-y="${y}">${y}${n > 1 ? `<small class="x">×${n}</small>` : ""}</div>`)
    .join("");
  const btn = $("voteBtn");
  btn.classList.toggle("hidden", !playing);
  btn.disabled = !(open && sel !== null);
  btn.textContent = sel !== null ? `Valider ${sel}` : "Choisis une année";
}

setInterval(() => {
  if (state.phase !== "playing" || !state.roundDeadline) { $("timer").textContent = ""; return; }
  const s = Math.max(0, Math.ceil((state.roundDeadline - serverNow()) / 1000));
  $("timer").textContent = "⏱ " + s;
  if (s === 0) render();
}, 250);